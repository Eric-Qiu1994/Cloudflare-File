import { toHex } from '../utils.js';

function getBase(cfg) {
  return String(cfg.apiBase || 'https://huggingface.co').replace(/\/+$/, '');
}

function getRepoType(cfg) {
  const t = String(cfg.repoType || 'dataset').toLowerCase();
  if (t === 'model' || t === 'space' || t === 'dataset') return t;
  return 'dataset';
}

function getPlural(repoType) {
  return `${repoType}s`;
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
  const repoType = getRepoType(cfg);
  const repo = String(cfg.repo || '').trim().replace(/^\/+|\/+$/g, '');
  const branch = encodeURIComponent(String(cfg.branch || 'main').trim() || 'main');
  const repoPrefix = repoType === 'model' ? repo : `${getPlural(repoType)}/${repo}`;
  return `${base}/${repoPrefix}/resolve/${branch}/${encodePath(storageKey)}`;
}

async function uploadLfsObject(cfg, oid, bytes) {
  const base = getBase(cfg);
  const repoType = getRepoType(cfg);
  const repo = String(cfg.repo || '').trim().replace(/^\/+|\/+$/g, '');
  const repoPrefix = repoType === 'model' ? repo : `${getPlural(repoType)}/${repo}`;
  const batchUrl = `${base}/${repoPrefix}.git/info/lfs/objects/batch`;

  const batchRes = await fetch(batchUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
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

export async function upload({ channel, key, bytes }) {
  const cfg = channel.config;
  if (!cfg.token || !cfg.repo) {
    throw new Error('Hugging Face channel requires token and repo (e.g. username/my-dataset).');
  }
  const base = getBase(cfg);
  const repoType = getRepoType(cfg);
  const plural = getPlural(repoType);
  const repo = String(cfg.repo).trim().replace(/^\/+|\/+$/g, '');
  const branch = String(cfg.branch || 'main').trim() || 'main';
  const prefix = String(cfg.prefix || '').replace(/^\/+|\/+$/g, '');
  const storageKey = prefix ? `${prefix}/${key}` : key;
  const auth = { Authorization: `Bearer ${cfg.token}` };

  // 1. Preupload check to determine regular vs LFS mode
  const preRes = await fetch(`${base}/api/${plural}/${repo}/preupload/${encodeURIComponent(branch)}`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      files: [{ path: storageKey, size: bytes.byteLength, sample: bytesToBase64(bytes.subarray(0, 512)) }],
    }),
  });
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
    await uploadLfsObject(cfg, oid, bytes);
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

  return { storageKey, meta: { uploadMode } };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const headers = {};
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;

  const res = await fetch(resolveFileUrl(cfg, storageKey), {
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

export async function remove({ channel, storageKey }) {
  const cfg = channel.config;
  if (!cfg.token || !cfg.repo) return;
  const base = getBase(cfg);
  const plural = getPlural(getRepoType(cfg));
  const repo = String(cfg.repo).trim().replace(/^\/+|\/+$/g, '');
  const branch = String(cfg.branch || 'main').trim() || 'main';
  const body =
    JSON.stringify({ key: 'header', value: { summary: `Delete ${storageKey}`, description: '' } }) +
    '\n' +
    JSON.stringify({ key: 'deletedFile', value: { path: storageKey } }) +
    '\n';

  await fetch(`${base}/api/${plural}/${repo}/commit/${encodeURIComponent(branch)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/x-ndjson',
    },
    body,
  }).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.token || !cfg.repo) {
    return { ok: false, message: '请填写 Access Token 和仓库名（如 username/my-dataset）' };
  }
  const base = getBase(cfg);
  const repoType = getRepoType(cfg);
  const plural = getPlural(repoType);
  const repo = String(cfg.repo).trim().replace(/^\/+|\/+$/g, '');
  const res = await fetch(`${base}/api/${plural}/${repo}`, {
    headers: { Authorization: `Bearer ${cfg.token}` },
  });
  if (!res.ok) {
    return { ok: false, message: `Hugging Face 连接失败 (${res.status})，请检查 Token 权限与仓库名` };
  }
  return { ok: true, message: `Hugging Face ${repoType} 仓库 ${repo} 连接正常` };
}
