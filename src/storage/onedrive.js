// Microsoft OneDrive / SharePoint (Graph API v1.0, supports Global & 21Vianet China)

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
  const token = await getAccessToken(cfg);
  const { graph } = endpoints(cfg);
  const headers = { Authorization: `Bearer ${token}` };
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;

  const itemUrl = meta?.itemId
    ? `${graph}/me/drive/items/${encodeURIComponent(meta.itemId)}/content`
    : `${graph}/me/drive/root:/${encodeGraphPath(storageKey)}:/content`;
  const res = await fetch(itemUrl, { method: 'GET', headers, redirect: 'follow' });
  if (res.status === 404) return null;
  if (!res.ok && res.status !== 206) throw new Error(`OneDrive download failed (${res.status})`);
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
