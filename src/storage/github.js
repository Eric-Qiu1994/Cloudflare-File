function cleanRepo(raw) {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function ghHeaders(token) {
  return {
    Authorization: `Bearer ${String(token || '').trim().replace(/^Bearer\s+/i, '')}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Cloudflare-File-Worker',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function encodePath(p) {
  return p.split('/').map(encodeURIComponent).join('/');
}

export async function upload({ channel, key, bytes }) {
  const cfg = channel.config;
  const repo = cleanRepo(cfg.repo);
  if (!cfg.token || !repo || !repo.includes('/')) {
    throw new Error('GitHub channel requires token and repo (owner/repo).');
  }
  const branch = String(cfg.branch || 'main').trim() || 'main';
  const prefix = String(cfg.prefix || '').replace(/^\/+|\/+$/g, '');
  const storageKey = prefix ? `${prefix}/${key}` : key;
  const apiBase = String(cfg.apiBase || 'https://api.github.com').replace(/\/+$/, '');

  const res = await fetch(`${apiBase}/repos/${repo}/contents/${encodePath(storageKey)}`, {
    method: 'PUT',
    headers: { ...ghHeaders(cfg.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `Upload ${storageKey}`,
      content: bytesToBase64(bytes),
      branch,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`GitHub upload failed (${res.status}): ${data.message || ''}`);
  }
  return { storageKey, meta: { sha: data.content?.sha || '', branch, repo } };
}

export async function download({ channel, storageKey, meta }) {
  const cfg = channel.config;
  const repo = cleanRepo(meta?.repo || cfg.repo);
  const branch = meta?.branch || String(cfg.branch || 'main').trim() || 'main';
  const apiBase = String(cfg.apiBase || 'https://api.github.com').replace(/\/+$/, '');

  const res = await fetch(
    `${apiBase}/repos/${repo}/contents/${encodePath(storageKey)}?ref=${encodeURIComponent(branch)}`,
    {
      headers: {
        ...ghHeaders(cfg.token),
        Accept: 'application/vnd.github.raw+json',
      },
    }
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub download failed (${res.status})`);
  return {
    body: res.body,
    size: Number(res.headers.get('Content-Length') || 0) || undefined,
    mimeType: res.headers.get('Content-Type') || 'application/octet-stream',
    status: 200,
    headers: {},
  };
}

export async function remove({ channel, storageKey, meta }) {
  const cfg = channel.config;
  const repo = cleanRepo(meta?.repo || cfg.repo);
  if (!cfg.token || !repo) return;
  const branch = meta?.branch || String(cfg.branch || 'main').trim() || 'main';
  const apiBase = String(cfg.apiBase || 'https://api.github.com').replace(/\/+$/, '');
  let sha = meta?.sha || '';
  if (!sha) {
    const info = await fetch(
      `${apiBase}/repos/${repo}/contents/${encodePath(storageKey)}?ref=${encodeURIComponent(branch)}`,
      { headers: ghHeaders(cfg.token) }
    ).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    sha = info?.sha || '';
  }
  if (!sha) return;
  await fetch(`${apiBase}/repos/${repo}/contents/${encodePath(storageKey)}`, {
    method: 'DELETE',
    headers: { ...ghHeaders(cfg.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: `Delete ${storageKey}`, sha, branch }),
  }).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  const repo = cleanRepo(cfg.repo);
  if (!cfg.token || !repo || !repo.includes('/')) {
    return { ok: false, message: '请填写 GitHub Token 和仓库名（如 owner/repo）' };
  }
  const apiBase = String(cfg.apiBase || 'https://api.github.com').replace(/\/+$/, '');
  const res = await fetch(`${apiBase}/repos/${repo}`, { headers: ghHeaders(cfg.token) });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    return { ok: false, message: `GitHub 连接失败 (${res.status}): ${d.message || '请检查仓库名与 Token 权限'}` };
  }
  return { ok: true, message: `GitHub 仓库 ${repo} 连接正常` };
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  const repo = cleanRepo(cfg.repo);
  if (!cfg.token || !repo || !repo.includes('/')) {
    throw new Error('GitHub 渠道缺少 Token 或仓库名');
  }
  const branch = String(cfg.branch || 'main').trim() || 'main';
  const prefix = String(cfg.prefix || '').replace(/^\/+|\/+$/g, '');
  const apiBase = String(cfg.apiBase || 'https://api.github.com').replace(/\/+$/, '');
  const res = await fetch(
    `${apiBase}/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    { headers: ghHeaders(cfg.token) }
  );
  if (res.status === 404) return [];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`GitHub 扫描失败 (${res.status}): ${data.message || ''}`);
  const stripPrefix = prefix ? `${prefix}/` : '';
  const out = [];
  for (const item of data.tree || []) {
    if (item.type !== 'blob' || !item.path) continue;
    if (stripPrefix && !item.path.startsWith(stripPrefix)) continue;
    const rel = stripPrefix ? item.path.slice(stripPrefix.length) : item.path;
    const parts = rel.split('/').filter(Boolean);
    const name = parts[parts.length - 1];
    if (!name) continue;
    out.push({
      path: rel,
      name,
      size: Number(item.size || 0),
      mimeType: '',
      storageKey: item.path,
      meta: { sha: item.sha || '', branch, repo },
    });
    if (out.length >= maxItems) break;
  }
  return out;
}
