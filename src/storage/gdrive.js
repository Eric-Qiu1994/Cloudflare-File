// Google Drive API v3 (OAuth2 Refresh Token)

async function getAccessToken(cfg) {
  if (!cfg.clientId || !cfg.clientSecret || !cfg.refreshToken) {
    throw new Error('Google Drive channel requires clientId, clientSecret, and refreshToken.');
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: String(cfg.clientId).trim(),
      client_secret: String(cfg.clientSecret).trim(),
      refresh_token: String(cfg.refreshToken).trim(),
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`Google Drive token refresh failed: ${data.error_description || data.error || res.status}`);
  }
  return data.access_token;
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const boundary = 'cf_file_boundary_' + Date.now();
  const metadata = { name: key };
  if (cfg.folderId && String(cfg.folderId).trim()) {
    metadata.parents = [String(cfg.folderId).trim()];
  }
  const enc = new TextEncoder();
  const part1 = enc.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType || 'application/octet-stream'}\r\n\r\n`
  );
  const part2 = enc.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(part1.byteLength + bytes.byteLength + part2.byteLength);
  body.set(part1, 0);
  body.set(bytes, part1.byteLength);
  body.set(part2, part1.byteLength + bytes.byteLength);

  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) {
    throw new Error(`Google Drive upload failed (${res.status}): ${data.error?.message || ''}`);
  }
  return { storageKey: data.id, meta: { name: data.name || key } };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const headers = { Authorization: `Bearer ${token}` };
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;

  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(storageKey)}?alt=media`, {
    method: 'GET',
    headers,
  });
  if (res.status === 404) return null;
  if (!res.ok && res.status !== 206) throw new Error(`Google Drive download failed (${res.status})`);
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
  if (!cfg.refreshToken || !storageKey) return;
  try {
    const token = await getAccessToken(cfg);
    await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(storageKey)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {}
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.clientId || !cfg.clientSecret || !cfg.refreshToken) {
    return { ok: false, message: '请填写 Google Drive Client ID、Client Secret 和 Refresh Token' };
  }
  const token = await getAccessToken(cfg);
  const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, message: `Google Drive 连接失败 (${res.status}): ${data.error?.message || ''}` };
  return { ok: true, message: `Google Drive (${data.user?.emailAddress || 'OK'}) 连接正常` };
}
