// Yandex.Disk Official REST API v1 (https://cloud-api.yandex.net/v1/disk)

const API_BASE = 'https://cloud-api.yandex.net/v1/disk';

function authHeaders(cfg) {
  const tok = String(cfg.token || '').trim().replace(/^OAuth\s+/i, '');
  return { Authorization: `OAuth ${tok}` };
}

function buildDiskPath(cfg, key) {
  let root = String(cfg.rootPath || 'disk:/CloudflareFile').trim().replace(/\/+$/, '');
  if (!root.startsWith('disk:') && !root.startsWith('app:')) {
    root = 'disk:/' + root.replace(/^\/+/, '');
  }
  const cleanKey = String(key || '').replace(/^\/+/, '');
  return cleanKey ? `${root}/${cleanKey}` : root;
}

async function ensureFolder(cfg) {
  const root = buildDiskPath(cfg, '');
  if (root === 'disk:' || root === 'disk:/') return;
  await fetch(`${API_BASE}/resources?path=${encodeURIComponent(root)}`, {
    method: 'PUT',
    headers: authHeaders(cfg),
  }).catch(() => {});
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  if (!cfg.token) throw new Error('Yandex Disk channel requires OAuth token.');
  await ensureFolder(cfg);
  const path = buildDiskPath(cfg, key);
  const res = await fetch(
    `${API_BASE}/resources/upload?path=${encodeURIComponent(path)}&overwrite=true`,
    { headers: authHeaders(cfg) }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.href) {
    throw new Error(`Yandex Disk upload init failed (${res.status}): ${data.message || data.description || ''}`);
  }
  const putRes = await fetch(data.href, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType || 'application/octet-stream' },
    body: bytes,
  });
  if (!putRes.ok) throw new Error(`Yandex Disk PUT failed (${putRes.status})`);
  return { storageKey: path, meta: {} };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const res = await fetch(
    `${API_BASE}/resources/download?path=${encodeURIComponent(storageKey)}`,
    { headers: authHeaders(cfg) }
  );
  if (res.status === 404) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.href) return null;

  const headers = {};
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;
  const fileRes = await fetch(data.href, { method: 'GET', headers, redirect: 'follow' });
  if (!fileRes.ok && fileRes.status !== 206) throw new Error(`Yandex Disk download failed (${fileRes.status})`);
  const outHeaders = {};
  if (fileRes.headers.get('Content-Range')) outHeaders['Content-Range'] = fileRes.headers.get('Content-Range');
  return {
    body: fileRes.body,
    size: Number(fileRes.headers.get('Content-Length') || 0) || undefined,
    mimeType: fileRes.headers.get('Content-Type') || 'application/octet-stream',
    status: fileRes.status,
    headers: outHeaders,
  };
}

export async function remove({ channel, storageKey }) {
  const cfg = channel.config;
  if (!cfg.token || !storageKey) return;
  await fetch(
    `${API_BASE}/resources?path=${encodeURIComponent(storageKey)}&permanently=true`,
    { method: 'DELETE', headers: authHeaders(cfg) }
  ).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.token) return { ok: false, message: '请填写 Yandex Disk OAuth Token' };
  const res = await fetch(API_BASE, { headers: authHeaders(cfg) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, message: `Yandex 云盘连接失败 (${res.status}): ${data.message || data.description || ''}` };
  const totalGb = data.total_space ? (data.total_space / (1024 ** 3)).toFixed(1) : '?';
  const usedGb = data.used_space ? (data.used_space / (1024 ** 3)).toFixed(2) : '0';
  return { ok: true, message: `Yandex 云盘连接正常（已用 ${usedGb} GB / 共 ${totalGb} GB）` };
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  if (!cfg.token) throw new Error('Yandex Disk 缺少 OAuth Token');
  const rootPath = buildDiskPath(cfg, '');
  const out = [];
  const queue = [{ path: rootPath, relPrefix: '' }];

  while (queue.length && out.length < maxItems) {
    const { path: curPath, relPrefix } = queue.shift();
    let offset = 0;
    const limit = 100;
    while (out.length < maxItems) {
      const res = await fetch(
        `${API_BASE}/resources?path=${encodeURIComponent(curPath)}&limit=${limit}&offset=${offset}`,
        { headers: authHeaders(cfg) }
      );
      if (res.status === 404) break;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Yandex 扫描失败 (${res.status}): ${data.message || ''}`);
      const items = data._embedded?.items || [];
      for (const item of items) {
        if (!item.name || !item.path) continue;
        const relPath = relPrefix ? `${relPrefix}/${item.name}` : item.name;
        if (item.type === 'dir') {
          queue.push({ path: item.path, relPrefix: relPath });
        } else if (item.type === 'file') {
          out.push({
            path: relPath,
            name: item.name,
            size: Number(item.size || 0),
            mimeType: item.mime_type || '',
            storageKey: item.path,
            meta: {},
          });
          if (out.length >= maxItems) break;
        }
      }
      if (items.length < limit) break;
      offset += items.length;
    }
  }
  return out;
}

export async function renameFile({ channel, storageKey, meta, newName }) {
  const cfg = channel.config;
  if (!cfg.token || !storageKey) return null;
  const idx = storageKey.lastIndexOf('/');
  const dir = idx > 0 ? storageKey.slice(0, idx) : 'disk:';
  const newPath = `${dir}/${newName}`;
  const res = await fetch(
    `${API_BASE}/resources/move?from=${encodeURIComponent(storageKey)}&path=${encodeURIComponent(newPath)}&overwrite=true`,
    { method: 'POST', headers: authHeaders(cfg) }
  );
  if (!res.ok) throw new Error(`Yandex 重命名失败 (${res.status})`);
  return { storageKey: newPath, meta };
}

export async function moveFile({ channel, storageKey, meta, fileName, targetRelParts = [] }) {
  const cfg = channel.config;
  if (!cfg.token || !storageKey) return null;
  const idx = storageKey.lastIndexOf('/');
  const curName = idx >= 0 ? storageKey.slice(idx + 1) : fileName;
  const dstDir = buildDiskPath(cfg, targetRelParts.join('/'));
  const newPath = `${dstDir}/${curName}`;
  if (newPath === storageKey) return null;
  await fetch(`${API_BASE}/resources?path=${encodeURIComponent(dstDir)}`, {
    method: 'PUT',
    headers: authHeaders(cfg),
  }).catch(() => {});
  const res = await fetch(
    `${API_BASE}/resources/move?from=${encodeURIComponent(storageKey)}&path=${encodeURIComponent(newPath)}&overwrite=true`,
    { method: 'POST', headers: authHeaders(cfg) }
  );
  if (!res.ok) throw new Error(`Yandex 移动失败 (${res.status})`);
  return { storageKey: newPath, meta };
}

export async function createFolder({ channel, relParts = [] }) {
  const cfg = channel.config;
  if (!cfg.token || !relParts.length) return null;
  const acc = [];
  for (const part of relParts) {
    acc.push(part);
    const dirPath = buildDiskPath(cfg, acc.join('/'));
    await fetch(`${API_BASE}/resources?path=${encodeURIComponent(dirPath)}`, {
      method: 'PUT',
      headers: authHeaders(cfg),
    }).catch(() => {});
  }
  return { ok: true };
}
