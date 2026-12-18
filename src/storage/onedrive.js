// Microsoft OneDrive / SharePoint (Graph API v1.0, supports Global & 21Vianet China)

const tokenCache = new Map(); // cacheKey -> { token, exp }
const dlUrlCache = new Map(); // cacheKey -> { url, exp }

function endpoints(cfg) {
  if (cfg.region === 'cn') {
    return {
      auth: 'https://login.chinacloudapi.cn/common/oauth2/v2.0/token',
      graph: 'https://microsoftgraph.chinacloudapi.cn/v1.0',
    };
  }
  return {
    auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    graph: 'https://graph.microsoft.com/v1.0',
  };
}

async function getAccessToken(cfg) {
  if (!cfg.clientId || !cfg.clientSecret || !cfg.refreshToken) {
    throw new Error('OneDrive channel requires clientId, clientSecret, and refreshToken.');
  }
  const cacheKey = `${cfg.region || 'global'}:${cfg.clientId}:${String(cfg.refreshToken).slice(-12)}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.exp > Date.now()) {
    return cached.token;
  }
  const { auth } = endpoints(cfg);
  const body = new URLSearchParams({
    client_id: String(cfg.clientId).trim(),
    client_secret: String(cfg.clientSecret).trim(),
    refresh_token: String(cfg.refreshToken).trim(),
    grant_type: 'refresh_token',
  });
  const res = await fetch(auth, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`OneDrive token refresh failed: ${data.error_description || data.error || res.status}`);
  }
  const ttlMs = Math.max(60, (Number(data.expires_in) || 3600) - 120) * 1000;
  tokenCache.set(cacheKey, { token: data.access_token, exp: Date.now() + ttlMs });
  return data.access_token;
}

function fullPath(cfg, key) {
  const root = String(cfg.rootPath || 'CloudflareFile').replace(/^\/+|\/+$/g, '');
  const cleanKey = String(key || '').replace(/^\/+/, '');
  return [root, cleanKey].filter(Boolean).join('/');
}

function encodeGraphPath(p) {
  return p.split('/').map(encodeURIComponent).join('/');
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const { graph } = endpoints(cfg);
  const storageKey = fullPath(cfg, key);
  const encoded = encodeGraphPath(storageKey);

  // Simple upload <= 4MB; upload session > 4MB (supports up to 100MB in Worker)
  if (bytes.byteLength <= 4 * 1024 * 1024) {
    const res = await fetch(`${graph}/me/drive/root:/${encoded}:/content`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': mimeType || 'application/octet-stream',
      },
      body: bytes,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`OneDrive upload failed (${res.status}): ${data.error?.message || ''}`);
    return { storageKey, meta: { itemId: data.id || '' } };
  }

  const sessRes = await fetch(`${graph}/me/drive/root:/${encoded}:/createUploadSession`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }),
  });
  const sess = await sessRes.json().catch(() => ({}));
  if (!sessRes.ok || !sess.uploadUrl) {
    throw new Error(`OneDrive createUploadSession failed (${sessRes.status}): ${sess.error?.message || ''}`);
  }

  const chunkSize = 10 * 1024 * 1024; // multiple of 320 KiB
  let itemId = '';
  for (let start = 0; start < bytes.byteLength; start += chunkSize) {
    const end = Math.min(bytes.byteLength, start + chunkSize);
    const slice = bytes.subarray(start, end);
    const putRes = await fetch(sess.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Length': String(slice.byteLength),
        'Content-Range': `bytes ${start}-${end - 1}/${bytes.byteLength}`,
      },
      body: slice,
    });
    const d = await putRes.json().catch(() => ({}));
    if (!putRes.ok) throw new Error(`OneDrive chunk upload failed (${putRes.status})`);
    if (d.id) itemId = d.id;
  }
  return { storageKey, meta: { itemId } };
}

export async function download({ channel, storageKey, meta, request }) {
  const cfg = channel.config;
  const range = request?.headers?.get('Range');
  const dlKey = `${channel.id || 0}:${meta?.itemId || storageKey}`;

  // Fast path: reuse cached Microsoft CDN download URL (eliminates OAuth + Graph hop per Range chunk)
  const cachedDl = dlUrlCache.get(dlKey);
  if (cachedDl && cachedDl.exp > Date.now()) {
    const cdnHeaders = range ? { Range: range } : {};
    const cdnRes = await fetch(cachedDl.url, { method: 'GET', headers: cdnHeaders, redirect: 'follow' });
    if (cdnRes.ok || cdnRes.status === 206) {
      const outHeaders = {};
      if (cdnRes.headers.get('Content-Range')) outHeaders['Content-Range'] = cdnRes.headers.get('Content-Range');
      if (cdnRes.headers.get('Accept-Ranges')) outHeaders['Accept-Ranges'] = cdnRes.headers.get('Accept-Ranges');
      return {
        body: cdnRes.body,
        size: Number(cdnRes.headers.get('Content-Length') || 0) || undefined,
        mimeType: cdnRes.headers.get('Content-Type') || 'application/octet-stream',
        status: cdnRes.status,
        headers: outHeaders,
      };
    }
    dlUrlCache.delete(dlKey);
  }

  const token = await getAccessToken(cfg);
  const { graph } = endpoints(cfg);
  const itemUrl = meta?.itemId
    ? `${graph}/me/drive/items/${encodeURIComponent(meta.itemId)}/content`
    : `${graph}/me/drive/root:/${encodeGraphPath(storageKey)}:/content`;

  // Capture 302 Location to cache direct CDN URL for subsequent Range chunks
  const probe = await fetch(itemUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(range ? { Range: range } : {}) },
    redirect: 'manual',
  });
  if (probe.status === 404) return null;

  const location = probe.headers.get('Location');
  let res = probe;
  if (location && (probe.status === 301 || probe.status === 302 || probe.status === 307)) {
    dlUrlCache.set(dlKey, { url: location, exp: Date.now() + 10 * 60 * 1000 });
    res = await fetch(location, {
      method: 'GET',
      headers: range ? { Range: range } : {},
      redirect: 'follow',
    });
  }
  if (res.status === 404) return null;
  if (!res.ok && res.status !== 206) throw new Error(`OneDrive download failed (${res.status})`);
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
  const cfg = channel.config;
  if (!cfg.refreshToken) return;
  try {
    const token = await getAccessToken(cfg);
    const { graph } = endpoints(cfg);
    const itemUrl = meta?.itemId
      ? `${graph}/me/drive/items/${encodeURIComponent(meta.itemId)}`
      : `${graph}/me/drive/root:/${encodeGraphPath(storageKey)}`;
    await fetch(itemUrl, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
  } catch {}
}

export async function initUploadSession({ channel, key }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const { graph } = endpoints(cfg);
  const storageKey = fullPath(cfg, key);
  const encoded = encodeGraphPath(storageKey);
  const sessRes = await fetch(`${graph}/me/drive/root:/${encoded}:/createUploadSession`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }),
  });
  const sess = await sessRes.json().catch(() => ({}));
  if (!sessRes.ok || !sess.uploadUrl) {
    throw new Error(`OneDrive createUploadSession failed (${sessRes.status}): ${sess.error?.message || ''}`);
  }
  return { uploadId: sess.uploadUrl, storageKey };
}

export async function uploadSessionPart({ uploadUrl, partNumber, start, end, totalSize, body, contentLength }) {
  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Length': String(contentLength),
      'Content-Range': `bytes ${start}-${end}/${totalSize}`,
    },
    body,
  });
  if (putRes.status === 404 || putRes.status === 410) {
    const err = new Error(`OneDrive upload session expired (${putRes.status})`);
    err.expired = true;
    throw err;
  }
  const data = await putRes.json().catch(() => ({}));
  if (!putRes.ok) {
    throw new Error(`OneDrive chunk upload failed (${putRes.status}): ${data.error?.message || ''}`);
  }
  return {
    partNumber: Number(partNumber),
    etag: data.id || `od-part-${partNumber}`,
    itemId: data.id || '',
  };
}

export async function abortUploadSession({ uploadUrl }) {
  if (!uploadUrl) return;
  await fetch(uploadUrl, { method: 'DELETE' }).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.clientId || !cfg.clientSecret || !cfg.refreshToken) {
    return { ok: false, message: '请填写 OneDrive Client ID、Client Secret 和 Refresh Token' };
  }
  const token = await getAccessToken(cfg);
  const { graph } = endpoints(cfg);
  const res = await fetch(`${graph}/me/drive`, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, message: `OneDrive 连接失败 (${res.status}): ${data.error?.message || ''}` };
  return { ok: true, message: `OneDrive (${data.owner?.user?.displayName || data.driveType || 'OK'}) 连接正常` };
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const { graph } = endpoints(cfg);
  const root = String(cfg.rootPath || 'CloudflareFile').replace(/^\/+|\/+$/g, '');
  const rootUrl = root
    ? `${graph}/me/drive/root:/${encodeGraphPath(root)}:/children?$top=200`
    : `${graph}/me/drive/root/children?$top=200`;

  const out = [];
  const queue = [{ url: rootUrl, relPrefix: '' }];
  while (queue.length && out.length < maxItems) {
    const { url, relPrefix } = queue.shift();
    let nextUrl = url;
    while (nextUrl && out.length < maxItems) {
      const res = await fetch(nextUrl, { headers: { Authorization: `Bearer ${token}` } });
      if (res.status === 404) break;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`OneDrive 扫描失败 (${res.status}): ${data.error?.message || ''}`);
      for (const item of data.value || []) {
        const name = item.name;
        if (!name) continue;
        const relPath = relPrefix ? `${relPrefix}/${name}` : name;
        if (item.folder) {
          queue.push({
            url: `${graph}/me/drive/items/${encodeURIComponent(item.id)}/children?$top=200`,
            relPrefix: relPath,
          });
        } else if (item.file) {
          out.push({
            path: relPath,
            name,
            size: Number(item.size || 0),
            mimeType: item.file.mimeType || '',
            storageKey: fullPath(cfg, relPath),
            meta: { itemId: item.id || '' },
          });
          if (out.length >= maxItems) break;
        }
      }
      nextUrl = data['@odata.nextLink'] || '';
    }
  }
  return out;
}

export async function renameFile({ channel, storageKey, meta, newName }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !storageKey) return null;
  const token = await getAccessToken(cfg);
  const { graph } = endpoints(cfg);
  const itemUrl = meta?.itemId
    ? `${graph}/me/drive/items/${encodeURIComponent(meta.itemId)}`
    : `${graph}/me/drive/root:/${encodeGraphPath(storageKey)}`;
  const res = await fetch(itemUrl, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OneDrive 重命名失败 (${res.status}): ${data.error?.message || ''}`);
  const idx = storageKey.lastIndexOf('/');
  const dir = idx > 0 ? storageKey.slice(0, idx) : '';
  return { storageKey: dir ? `${dir}/${newName}` : newName, meta: { ...(meta || {}), itemId: data.id || meta?.itemId || '' } };
}

export async function moveFile({ channel, storageKey, meta, fileName, targetRelParts = [] }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !storageKey) return null;
  const token = await getAccessToken(cfg);
  const { graph } = endpoints(cfg);
  const dstDir = fullPath(cfg, targetRelParts.join('/'));
  const idx = storageKey.lastIndexOf('/');
  const curName = idx >= 0 ? storageKey.slice(idx + 1) : fileName;
  const newKey = dstDir ? `${dstDir}/${curName}` : curName;
  if (newKey === storageKey) return null;
  if (targetRelParts.length) {
    await createFolder({ channel, relParts: targetRelParts }).catch(() => {});
  }
  const itemUrl = meta?.itemId
    ? `${graph}/me/drive/items/${encodeURIComponent(meta.itemId)}`
    : `${graph}/me/drive/root:/${encodeGraphPath(storageKey)}`;
  const parentPath = dstDir ? `/drive/root:/${encodeGraphPath(dstDir)}` : '/drive/root';
  const res = await fetch(itemUrl, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ parentReference: { path: parentPath } }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OneDrive 移动失败 (${res.status}): ${data.error?.message || ''}`);
  return { storageKey: newKey, meta: { ...(meta || {}), itemId: data.id || meta?.itemId || '' } };
}

export async function createFolder({ channel, relParts = [] }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !relParts.length) return null;
  const token = await getAccessToken(cfg);
  const { graph } = endpoints(cfg);
  const acc = [];
  for (const part of relParts) {
    const parentPath = fullPath(cfg, acc.join('/'));
    const childrenUrl = parentPath
      ? `${graph}/me/drive/root:/${encodeGraphPath(parentPath)}:/children`
      : `${graph}/me/drive/root/children`;
    await fetch(childrenUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: part, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }),
    }).catch(() => {});
    acc.push(part);
  }
  return { ok: true };
}

export async function moveFolder({ channel, oldRelParts = [], newRelParts = [] }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !oldRelParts.length || !newRelParts.length) return null;
  const token = await getAccessToken(cfg);
  const { graph } = endpoints(cfg);
  const oldPath = fullPath(cfg, oldRelParts.join('/'));
  const newParentParts = newRelParts.slice(0, -1);
  if (newParentParts.length) await createFolder({ channel, relParts: newParentParts }).catch(() => {});
  const dstDir = fullPath(cfg, newParentParts.join('/'));
  const parentPath = dstDir ? `/drive/root:/${encodeGraphPath(dstDir)}` : '/drive/root';
  const newName = newRelParts[newRelParts.length - 1];
  const res = await fetch(`${graph}/me/drive/root:/${encodeGraphPath(oldPath)}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName, parentReference: { path: parentPath } }),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`OneDrive 移动文件夹失败 (${res.status})`);
  const newPath = fullPath(cfg, newRelParts.join('/'));
  return { ok: true, oldPrefix: oldPath, newPrefix: newPath };
}
