function authHeader(config) {
  if (!config.username) return {};
  const token = btoa(`${config.username}:${config.password || ''}`);
  return { Authorization: `Basic ${token}` };
}

function targetUrl(config, key) {
  const base = String(config.url || '').replace(/\/+$/, '');
  const basePath = String(config.basePath || '').replace(/^\/+|\/+$/g, '');
  const rel = [basePath, key.replace(/^\/+/, '')].filter(Boolean).join('/');
  const encoded = rel.split('/').map(encodeURIComponent).join('/');
  return `${base}/${encoded}`;
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  if (!cfg.url) throw new Error('WebDAV channel requires url.');
  const url = targetUrl(cfg, key);
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      ...authHeader(cfg),
      'Content-Type': mimeType || 'application/octet-stream',
    },
    body: bytes,
  });
  if (!res.ok && res.status !== 201 && res.status !== 204) {
    throw new Error(`WebDAV upload failed (${res.status})`);
  }
  return { storageKey: key, meta: {} };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const headers = { ...authHeader(cfg) };
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;

  const res = await fetch(targetUrl(cfg, storageKey), { method: 'GET', headers });
  if (res.status === 404) return null;
  if (!res.ok && res.status !== 206) {
    throw new Error(`WebDAV download failed (${res.status})`);
  }
  const outHeaders = {};
  if (res.headers.get('Content-Range')) outHeaders['Content-Range'] = res.headers.get('Content-Range');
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
  if (!cfg.url) return;
  await fetch(targetUrl(cfg, storageKey), {
    method: 'DELETE',
    headers: authHeader(cfg),
  }).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.url) return { ok: false, message: '请填写 WebDAV URL' };
  const res = await fetch(targetUrl(cfg, ''), {
    method: 'PROPFIND',
    headers: { ...authHeader(cfg), Depth: '0' },
  });
  if (!res.ok && res.status !== 207) {
    return { ok: false, message: `WebDAV 连接失败 (${res.status})` };
  }
  return { ok: true, message: 'WebDAV 连接正常' };
}
