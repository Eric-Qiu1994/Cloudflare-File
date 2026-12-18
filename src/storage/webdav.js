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

function decodeXmlStr(s) {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  if (!cfg.url) throw new Error('WebDAV 渠道缺少 URL');
  const rootUrl = targetUrl(cfg, '');
  const rootPath = new URL(rootUrl).pathname.replace(/\/+$/, '') || '/';
  const out = [];
  const queue = [{ url: rootUrl.replace(/\/+$/, '') + '/', relPrefix: '' }];
  const visited = new Set([rootPath]);

  while (queue.length && out.length < maxItems) {
    const cur = queue.shift();
    const res = await fetch(cur.url, {
      method: 'PROPFIND',
      headers: { ...authHeader(cfg), Depth: '1', 'Content-Type': 'application/xml' },
    });
    if (!res.ok && res.status !== 207) {
      throw new Error(`WebDAV 扫描失败 (${res.status})`);
    }
    const xml = await res.text();
    const blocks = xml.match(/<(?:[a-zA-Z0-9_-]+:)?response\b[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?response>/gi) || [];
    for (const blk of blocks) {
      const hrefM = blk.match(/<(?:[a-zA-Z0-9_-]+:)?href>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?href>/i);
      if (!hrefM) continue;
      let hrefPath;
      try {
        const rawHref = decodeXmlStr(hrefM[1].trim());
        hrefPath = rawHref.startsWith('http') ? new URL(rawHref).pathname : rawHref;
      } catch {
        continue;
      }
      const normPath = hrefPath.replace(/\/+$/, '') || '/';
      if (visited.has(normPath)) continue;
      visited.add(normPath);

      const isDir = /<(?:[a-zA-Z0-9_-]+:)?collection\b/i.test(blk) || hrefPath.endsWith('/');
      const decodedSeg = decodeURIComponent(normPath.split('/').pop() || '');
      if (!decodedSeg) continue;
      const relPath = cur.relPrefix ? `${cur.relPrefix}/${decodedSeg}` : decodedSeg;
      if (isDir) {
        const dirUrl = new URL(cur.url);
        dirUrl.pathname = normPath + '/';
        queue.push({ url: dirUrl.toString(), relPrefix: relPath });
      } else {
        const lenM = blk.match(/<(?:[a-zA-Z0-9_-]+:)?getcontentlength>(\d+)<\/(?:[a-zA-Z0-9_-]+:)?getcontentlength>/i);
        const typeM = blk.match(/<(?:[a-zA-Z0-9_-]+:)?getcontenttype>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?getcontenttype>/i);
        out.push({
          path: relPath,
          name: decodedSeg,
          size: lenM ? Number(lenM[1]) : 0,
          mimeType: typeM ? decodeXmlStr(typeM[1].trim()) : '',
          storageKey: relPath,
          meta: {},
        });
        if (out.length >= maxItems) break;
      }
    }
  }
  return out;
}

export async function renameFile({ channel, storageKey, meta, newName }) {
  const cfg = channel.config;
  if (!cfg.url || !storageKey) return null;
  const idx = storageKey.lastIndexOf('/');
  const newKey = idx >= 0 ? `${storageKey.slice(0, idx)}/${newName}` : newName;
  const res = await fetch(targetUrl(cfg, storageKey), {
    method: 'MOVE',
    headers: { ...authHeader(cfg), Destination: targetUrl(cfg, newKey), Overwrite: 'T' },
  });
  if (!res.ok && res.status !== 201 && res.status !== 204) throw new Error(`WebDAV 重命名失败 (${res.status})`);
  return { storageKey: newKey, meta };
}

export async function moveFile({ channel, storageKey, meta, fileName, targetRelParts = [] }) {
  const cfg = channel.config;
  if (!cfg.url || !storageKey) return null;
  const idx = storageKey.lastIndexOf('/');
  const curName = idx >= 0 ? storageKey.slice(idx + 1) : fileName;
  const newKey = [...targetRelParts.filter(Boolean), curName].join('/');
  if (newKey === storageKey) return null;
  let acc = '';
  for (const part of targetRelParts.filter(Boolean)) {
    acc = acc ? `${acc}/${part}` : part;
    await fetch(targetUrl(cfg, acc) + '/', { method: 'MKCOL', headers: authHeader(cfg) }).catch(() => {});
  }
  const res = await fetch(targetUrl(cfg, storageKey), {
    method: 'MOVE',
    headers: { ...authHeader(cfg), Destination: targetUrl(cfg, newKey), Overwrite: 'T' },
  });
  if (!res.ok && res.status !== 201 && res.status !== 204) throw new Error(`WebDAV 移动失败 (${res.status})`);
  return { storageKey: newKey, meta };
}

export async function createFolder({ channel, relParts = [] }) {
  const cfg = channel.config;
  if (!cfg.url || !relParts.length) return null;
  let acc = '';
  for (const part of relParts) {
    acc = acc ? `${acc}/${part}` : part;
    await fetch(targetUrl(cfg, acc) + '/', { method: 'MKCOL', headers: authHeader(cfg) }).catch(() => {});
  }
  return { ok: true };
}
