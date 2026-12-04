// 光鸭云盘 (GuangYaPan / Xunlei Drive v1 API)

const DEFAULT_API_BASE = 'https://api-pan.xunlei.com/drive/v1';
const DEFAULT_AUTH_URL = 'https://xluser-ssl.xunlei.com/v1/auth/token';

async function getAccessToken(cfg) {
  if (cfg.accessToken && String(cfg.accessToken).trim() && !cfg.refreshToken) {
    return String(cfg.accessToken).trim().replace(/^Bearer\s+/i, '');
  }
  if (cfg.refreshToken) {
    const res = await fetch(String(cfg.authUrl || DEFAULT_AUTH_URL).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        refresh_token: String(cfg.refreshToken).trim(),
        client_id: String(cfg.clientId || '').trim(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.access_token) return data.access_token;
    if (cfg.accessToken && String(cfg.accessToken).trim()) {
      return String(cfg.accessToken).trim().replace(/^Bearer\s+/i, '');
    }
    throw new Error(`光鸭云盘刷新令牌失败 (${res.status}): ${data.error_description || data.error || ''}`);
  }
  throw new Error('光鸭云盘缺少 Access Token 或 Refresh Token');
}

function buildHeaders(cfg, token) {
  const h = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  if (cfg.clientId) h['X-Client-Id'] = String(cfg.clientId).trim();
  if (cfg.deviceId) h['X-Device-Id'] = String(cfg.deviceId).trim();
  return h;
}

function apiBase(cfg) {
  return String(cfg.apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, '');
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const base = apiBase(cfg);
  const parentId = String(cfg.rootFolderId || '').trim();

  const createRes = await fetch(`${base}/files`, {
    method: 'POST',
    headers: buildHeaders(cfg, token),
    body: JSON.stringify({
      kind: 'drive#file',
      name: key,
      parent_id: parentId,
      size: bytes.byteLength,
      upload_type: 'UPLOAD_TYPE_RESUMABLE',
      params: { with_upload_url: 'true' },
    }),
  });
  const created = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !created.file?.id) {
    throw new Error(`光鸭云盘创建上传失败 (${createRes.status}): ${created.error_description || created.message || ''}`);
  }

  const uploadUrl = created.resumable?.params?.upload_url || created.upload_url;
  if (uploadUrl) {
    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType || 'application/octet-stream' },
      body: bytes,
    });
    if (!putRes.ok) throw new Error(`光鸭云盘数据写入失败 (${putRes.status})`);
  }

  return { storageKey: created.file.id, meta: { name: created.file.name || key } };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const base = apiBase(cfg);

  const res = await fetch(`${base}/files/${encodeURIComponent(storageKey)}`, {
    headers: buildHeaders(cfg, token),
  });
  if (res.status === 404) return null;
  const info = await res.json().catch(() => ({}));
  const dlUrl = info.web_content_link || info.medias?.[0]?.link?.url;
  if (!res.ok || !dlUrl) return null;

  const headers = {};
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;
  const fileRes = await fetch(dlUrl, { method: 'GET', headers, redirect: 'follow' });
  if (!fileRes.ok && fileRes.status !== 206) throw new Error(`光鸭云盘下载失败 (${fileRes.status})`);
  const outHeaders = {};
  if (fileRes.headers.get('Content-Range')) outHeaders['Content-Range'] = fileRes.headers.get('Content-Range');
  return {
    body: fileRes.body,
    size: Number(fileRes.headers.get('Content-Length') || info.size || 0) || undefined,
    mimeType: fileRes.headers.get('Content-Type') || 'application/octet-stream',
    status: fileRes.status,
    headers: outHeaders,
  };
}

export async function remove({ channel, storageKey }) {
  const cfg = channel.config;
  if (!storageKey) return;
  try {
    const token = await getAccessToken(cfg);
    await fetch(`${apiBase(cfg)}/files:batchTrash`, {
      method: 'POST',
      headers: buildHeaders(cfg, token),
      body: JSON.stringify({ ids: [storageKey] }),
    });
  } catch {}
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.accessToken && !cfg.refreshToken) {
    return { ok: false, message: '请填写光鸭云盘 Access Token 或 Refresh Token' };
  }
  const token = await getAccessToken(cfg);
  const parentId = String(cfg.rootFolderId || '').trim();
  const res = await fetch(
    `${apiBase(cfg)}/files?parent_id=${encodeURIComponent(parentId)}&limit=1`,
    { headers: buildHeaders(cfg, token) }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, message: `光鸭云盘连接失败 (${res.status}): ${data.error_description || data.message || ''}` };
  }
  return { ok: true, message: '光鸭云盘连接正常' };
}
