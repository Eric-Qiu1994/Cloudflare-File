import { toHex } from '../utils.js';

function cleanToken(cfg) {
  return String(cfg.token || '').trim().replace(/^Bearer\s+/i, '').trim();
}

function normalizeRepo(cfg) {
  let raw = String(cfg.repo || '').trim();
  let repoType = String(cfg.repoType || 'dataset').toLowerCase();
  if (repoType !== 'model' && repoType !== 'space' && repoType !== 'dataset') {
    repoType = 'dataset';
  }
  // Allow users to paste full URLs like https://huggingface.co/datasets/user/repo
  raw = raw.replace(/^https?:\/\/[^/]+\//i, '').replace(/^\/+|\/+$/g, '');
  if (raw.startsWith('datasets/')) {
    repoType = 'dataset';
    raw = raw.slice('datasets/'.length);
  } else if (raw.startsWith('spaces/')) {
    repoType = 'space';
    raw = raw.slice('spaces/'.length);
  } else if (raw.startsWith('models/')) {
    repoType = 'model';
    raw = raw.slice('models/'.length);
  }
  raw = raw.replace(/\/tree\/.*$/i, '').replace(/\/blob\/.*$/i, '').replace(/\.git$/i, '');
  return { repo: raw, repoType, plural: `${repoType}s` };
}

function getBase(cfg) {
  return String(cfg.apiBase || 'https://huggingface.co').trim().replace(/\/+$/, '') || 'https://huggingface.co';
}

function encodePath(p) {
  return p.split('/').map(encodeURIComponent).join('/');
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function sha256Hex(bytes) {
  return toHex(await crypto.subtle.digest('SHA-256', bytes));
}

function resolveFileUrl(cfg, storageKey) {
  const base = getBase(cfg);
  const { repo, repoType, plural } = normalizeRepo(cfg);
  const branch = encodeURIComponent(String(cfg.branch || 'main').trim() || 'main');
  const repoPrefix = repoType === 'model' ? repo : `${plural}/${repo}`;
  return `${base}/${repoPrefix}/resolve/${branch}/${encodePath(storageKey)}`;
}

async function uploadLfsObject(cfg, oid, bytes) {
  const base = getBase(cfg);
  const token = cleanToken(cfg);
  const { repo, repoType, plural } = normalizeRepo(cfg);
  const repoPrefix = repoType === 'model' ? repo : `${plural}/${repo}`;
  const batchUrl = `${base}/${repoPrefix}.git/info/lfs/objects/batch`;

  const batchRes = await fetch(batchUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.git-lfs+json',
      'Content-Type': 'application/vnd.git-lfs+json',
    },
    body: JSON.stringify({
      operation: 'upload',
      transfers: ['basic'],
      hash_algo: 'sha256',
      objects: [{ oid, size: bytes.byteLength }],
    }),
  });
  const batch = await batchRes.json().catch(() => ({}));
  if (!batchRes.ok || !Array.isArray(batch.objects) || !batch.objects[0]) {
    throw new Error(`Hugging Face LFS batch failed (${batchRes.status})`);
  }

  const obj = batch.objects[0];
  if (obj.error) throw new Error(`Hugging Face LFS error: ${obj.error.message || obj.error.code}`);

  const uploadAction = obj.actions?.upload;
  if (uploadAction?.href) {
    const putRes = await fetch(uploadAction.href, {
      method: 'PUT',
      headers: uploadAction.header || {},
      body: bytes,
    });
    if (!putRes.ok) {
      throw new Error(`Hugging Face LFS PUT failed (${putRes.status})`);
    }
  }

  const verifyAction = obj.actions?.verify;
  if (verifyAction?.href) {
    await fetch(verifyAction.href, {
      method: 'POST',
      headers: { 'Content-Type': 'application/vnd.git-lfs+json', ...(verifyAction.header || {}) },
      body: JSON.stringify({ oid, size: bytes.byteLength }),
    });
  }
}

async function getWhoamiName(base, token) {
  const res = await fetch(`${base}/api/whoami-v2`, {
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
  if (!res?.ok) return '';
  const data = await res.json().catch(() => null);
  return data?.name || '';
}

async function resolveFullRepo(base, token, cfg) {
  const norm = normalizeRepo(cfg);
  if (norm.repo && !norm.repo.includes('/')) {
    const user = await getWhoamiName(base, token);
    if (user) norm.repo = `${user}/${norm.repo}`;
  }
  return norm;
}

async function tryCreateRepo(base, token, repoType, repo, isPrivate = true) {
  const parts = repo.split('/');
  if (parts.length !== 2) return { ok: false, status: 400, detail: '仓库名格式应为 用户名/仓库名' };
  const [owner, name] = parts;
  const whoamiName = await getWhoamiName(base, token);
  const payload = { type: repoType, name, private: isPrivate !== false };
  if (whoamiName && whoamiName.toLowerCase() !== owner.toLowerCase()) {
    payload.organization = owner;
  }
  const createRes = await fetch(`${base}/api/repos/create`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (createRes.ok) return { ok: true, created: true };
  const errJson = await createRes.json().catch(() => null);
  return { ok: false, status: createRes.status, detail: errJson?.error || errJson?.message || `HTTP ${createRes.status}` };
}

export async function upload({ channel, key, bytes }) {
  const cfg = channel.config;
  const token = cleanToken(cfg);
  const base = getBase(cfg);
  const { repo, repoType, plural } = await resolveFullRepo(base, token, cfg);
  if (!token || !repo || !repo.includes('/')) {
    throw new Error('Hugging Face channel requires token and repo (format: username/repo or repo).');
  }
  const branch = String(cfg.branch || 'main').trim() || 'main';
  const prefix = String(cfg.prefix || '').replace(/^\/+|\/+$/g, '');
  const storageKey = prefix ? `${prefix}/${key}` : key;
  const auth = { Authorization: `Bearer ${token}` };
  const isPrivate = cfg.isPrivate !== false;

  // 1. Preupload check; auto-create private repo if 404
  const preUrl = `${base}/api/${plural}/${repo}/preupload/${encodeURIComponent(branch)}`;
  const preBody = JSON.stringify({
    files: [{ path: storageKey, size: bytes.byteLength, sample: bytesToBase64(bytes.subarray(0, 512)) }],
  });
  let preRes = await fetch(preUrl, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: preBody,
  });
  if (preRes.status === 404) {
    const created = await tryCreateRepo(base, token, repoType, repo, isPrivate);
    if (!created.ok && created.status !== 409) {
      throw new Error(`Hugging Face auto-create repo failed (${created.status}): ${created.detail}`);
    }
    preRes = await fetch(preUrl, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: preBody,
    });
  }
  let uploadMode = 'regular';
  if (preRes.ok) {
    const preData = await preRes.json().catch(() => ({}));
    uploadMode = preData?.files?.[0]?.uploadMode || 'regular';
  }

  // 2. Build NDJSON commit payload
  const headerLine = JSON.stringify({
    key: 'header',
    value: { summary: `Upload ${storageKey}`, description: '' },
  });

  let fileLine;
  if (uploadMode === 'lfs') {
    const oid = await sha256Hex(bytes);
    await uploadLfsObject({ ...cfg, repo, repoType }, oid, bytes);
    fileLine = JSON.stringify({
      key: 'lfsFile',
      value: { path: storageKey, algo: 'sha256', oid, size: bytes.byteLength },
    });
  } else {
    fileLine = JSON.stringify({
      key: 'file',
      value: { content: bytesToBase64(bytes), path: storageKey, encoding: 'base64' },
    });
  }

  const commitRes = await fetch(`${base}/api/${plural}/${repo}/commit/${encodeURIComponent(branch)}`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/x-ndjson' },
    body: `${headerLine}\n${fileLine}\n`,
  });
  if (!commitRes.ok) {
    throw new Error(`Hugging Face commit failed (${commitRes.status}): ${await commitRes.text().catch(() => '')}`);
  }

  return { storageKey, meta: { uploadMode, repo, repoType } };
}

export async function download({ channel, storageKey, meta, request }) {
  const cfg = meta?.repo ? { ...channel.config, repo: meta.repo, repoType: meta.repoType || channel.config.repoType } : channel.config;
  const token = cleanToken(cfg);
  const base = getBase(cfg);
  const resolved = await resolveFullRepo(base, token, cfg);
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;

  const res = await fetch(resolveFileUrl({ ...cfg, repo: resolved.repo, repoType: resolved.repoType }, storageKey), {
    method: 'GET',
    headers,
    redirect: 'follow',
  });
  if (res.status === 404) return null;
  if (!res.ok && res.status !== 206) {
    throw new Error(`Hugging Face download failed (${res.status})`);
  }

  const outHeaders = {};
  if (res.headers.get('Content-Range')) outHeaders['Content-Range'] = res.headers.get('Content-Range');
  if (res.headers.get('Accept-Ranges')) outHeaders['Accept-Ranges'] = res.headers.get('Accept-Ranges');

  return {
    body: res.body,
    size: Number(res.headers.get('Content-Length') || 0) || undefined,
    mimeType: res.headers.get('Content-Type') || 'application/octet-stream',
    status: res.status,
    headers: outHeaders,
  };
}

export async function remove({ channel, storageKey, meta }) {
  const cfg = meta?.repo ? { ...channel.config, repo: meta.repo, repoType: meta.repoType || channel.config.repoType } : channel.config;
  const token = cleanToken(cfg);
  const base = getBase(cfg);
  const { repo, plural } = await resolveFullRepo(base, token, cfg);
  if (!token || !repo) return;
  const branch = String(cfg.branch || 'main').trim() || 'main';
  const body =
    JSON.stringify({ key: 'header', value: { summary: `Delete ${storageKey}`, description: '' } }) +
    '\n' +
    JSON.stringify({ key: 'deletedFile', value: { path: storageKey } }) +
    '\n';

  await fetch(`${base}/api/${plural}/${repo}/commit/${encodeURIComponent(branch)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/x-ndjson',
    },
    body,
  }).catch(() => {});
}

export async function initLfsUpload({ channel, key, size, oid }) {
  const cfg = channel.config;
  const token = cleanToken(cfg);
  const base = getBase(cfg);
  const { repo, repoType, plural } = await resolveFullRepo(base, token, cfg);
  if (!token || !repo || !repo.includes('/')) {
    throw new Error('Hugging Face channel requires token and repo.');
  }
  const branch = String(cfg.branch || 'main').trim() || 'main';
  const prefix = String(cfg.prefix || '').replace(/^\/+|\/+$/g, '');
  const storageKey = prefix ? `${prefix}/${key}` : key;
  const isPrivate = cfg.isPrivate !== false;
  const repoPrefix = repoType === 'model' ? repo : `${plural}/${repo}`;
  const batchUrl = `${base}/${repoPrefix}.git/info/lfs/objects/batch`;
  const batchBody = JSON.stringify({
    operation: 'upload',
    transfers: ['multipart', 'basic'],
    hash_algo: 'sha256',
    objects: [{ oid, size }],
  });
  const batchHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.git-lfs+json',
    'Content-Type': 'application/vnd.git-lfs+json',
  };

  let batchRes = await fetch(batchUrl, { method: 'POST', headers: batchHeaders, body: batchBody });
  if (batchRes.status === 404) {
    const created = await tryCreateRepo(base, token, repoType, repo, isPrivate);
    if (!created.ok && created.status !== 409) {
      throw new Error(`Hugging Face auto-create repo failed (${created.status}): ${created.detail}`);
    }
    batchRes = await fetch(batchUrl, { method: 'POST', headers: batchHeaders, body: batchBody });
  }
  const batch = await batchRes.json().catch(() => ({}));
  if (!batchRes.ok || !Array.isArray(batch.objects) || !batch.objects[0]) {
    throw new Error(`Hugging Face LFS batch failed (${batchRes.status}): ${batch.message || batch.error || ''}`);
  }
  const obj = batch.objects[0];
  if (obj.error) throw new Error(`Hugging Face LFS error: ${obj.error.message || obj.error.code}`);

  const uploadAction = obj.actions?.upload;
  if (!uploadAction?.href) {
    return { mode: 'already_exists', storageKey, repo, repoType, branch };
  }

  if (batch.transfer === 'multipart' && uploadAction.header?.chunk_size) {
    const chunkSize = Number(uploadAction.header.chunk_size);
    const parts = [];
    for (const [k, v] of Object.entries(uploadAction.header)) {
      if (/^\d+$/.test(k) && typeof v === 'string') {
        parts.push({ partNumber: Number(k), url: v });
      }
    }
    parts.sort((a, b) => a.partNumber - b.partNumber);
    return {
      mode: 'multipart',
      storageKey,
      repo,
      repoType,
      branch,
      chunkSize,
      parts,
      completionUrl: uploadAction.href,
    };
  }

  return {
    mode: 'basic',
    storageKey,
    repo,
    repoType,
    branch,
    uploadUrl: uploadAction.href,
    uploadHeaders: uploadAction.header || {},
    verifyUrl: obj.actions?.verify?.href || '',
    verifyHeaders: obj.actions?.verify?.header || {},
  };
}

export async function commitLfsFile({ channel, repo, repoType, storageKey, oid, size }) {
  const cfg = channel.config;
  const token = cleanToken(cfg);
  const base = getBase(cfg);
  const plural = `${repoType || 'dataset'}s`;
  const branch = String(cfg.branch || 'main').trim() || 'main';
  const body =
    JSON.stringify({ key: 'header', value: { summary: `Upload ${storageKey}`, description: '' } }) +
    '\n' +
    JSON.stringify({ key: 'lfsFile', value: { path: storageKey, algo: 'sha256', oid, size } }) +
    '\n';
  const res = await fetch(`${base}/api/${plural}/${repo}/commit/${encodeURIComponent(branch)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-ndjson' },
    body,
  });
  if (!res.ok) {
    throw new Error(`Hugging Face commit failed (${res.status}): ${await res.text().catch(() => '')}`);
  }
}

export async function test({ channel }) {
  const cfg = channel.config;
  const token = cleanToken(cfg);
  const base = getBase(cfg);
  const { repo, repoType, plural } = await resolveFullRepo(base, token, cfg);
  if (!token || !repo || !repo.includes('/')) {
    return { ok: false, message: '请填写有效的 Access Token（Write 权限）和仓库名（如 my-drive 或 username/my-drive）' };
  }
  const isPrivate = cfg.isPrivate !== false;
  const res = await fetch(`${base}/api/${plural}/${repo}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.ok) {
    return { ok: true, message: `Hugging Face ${repoType} 仓库 ${repo} 连接正常` };
  }
  if (res.status === 404) {
    const created = await tryCreateRepo(base, token, repoType, repo, isPrivate);
    if (created.ok) {
      return { ok: true, message: `仓库 ${repo} 不存在，已自动创建${isPrivate ? '私有' : '公开'} ${repoType} 仓库并连接成功` };
    }
    if (created.status === 409) {
      return { ok: false, message: `仓库 ${repo} 已存在，但当前 Token 无权访问该私有仓库（请使用 Write 权限 Token 或在细粒度 Token 中授权该仓库）` };
    }
    return { ok: false, message: `仓库 ${repo} 不存在，且自动创建失败 (${created.status}: ${created.detail})；请确认 Token 具备 Write 权限` };
  }
  const errJson = await res.json().catch(() => null);
  const detail = errJson?.error || errJson?.message || `HTTP ${res.status}`;
  return { ok: false, message: `Hugging Face 连接失败 (${res.status}): ${detail}（请检查仓库类型 ${repoType}、仓库名 ${repo} 及 Token 权限）` };
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  const token = cleanToken(cfg);
  const base = getBase(cfg);
  const { repo, repoType, plural } = await resolveFullRepo(base, token, cfg);
  if (!token || !repo || !repo.includes('/')) {
    throw new Error('Hugging Face 渠道缺少有效的 Token 或仓库名');
  }
  const branch = String(cfg.branch || 'main').trim() || 'main';
  const prefix = String(cfg.prefix || '').replace(/^\/+|\/+$/g, '');
  const treePath = prefix ? `/${encodePath(prefix)}` : '';
  const url = `${base}/api/${plural}/${repo}/tree/${encodeURIComponent(branch)}${treePath}?recursive=true`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return [];
  const data = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(data)) {
    throw new Error(`Hugging Face 扫描失败 (${res.status})`);
  }
  const out = [];
  const stripPrefix = prefix ? `${prefix}/` : '';
  for (const item of data) {
    if (item.type !== 'file' || !item.path) continue;
    const rel = stripPrefix && item.path.startsWith(stripPrefix) ? item.path.slice(stripPrefix.length) : item.path;
    const parts = rel.split('/').filter(Boolean);
    const name = parts[parts.length - 1];
    if (!name || name === '.gitattributes') continue;
    out.push({
      path: rel,
      name,
      size: Number(item.size || 0),
      mimeType: '',
      storageKey: item.path,
      meta: { uploadMode: item.lfs ? 'lfs' : 'api', repo, repoType },
    });
    if (out.length >= maxItems) break;
  }
  return out;
}
