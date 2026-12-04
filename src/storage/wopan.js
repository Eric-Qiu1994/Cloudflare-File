// 中国联通云盘 (WoPan / pan.wo.cn)

const DEFAULT_API_BASE = 'https://panservice.mail.wo.cn/api-file/api/v1';

function apiBase(cfg) {
  return String(cfg.apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, '');
}

function woHeaders(cfg) {
  const tok = String(cfg.accessToken || '').trim();
  return {
    'Content-Type': 'application/json',
    AccessToken: tok,
    Authorization: tok,
  };
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  if (!cfg.accessToken) throw new Error('中国联通云盘缺少 Access Token');
  const base = apiBase(cfg);
  const parentId = String(cfg.rootFolderId || '0').trim() || '0';

  const initRes = await fetch(`${base}/file/initUpload`, {
    method: 'POST',
    headers: woHeaders(cfg),
    body: JSON.stringify({
      parentDirectoryId: parentId,
      fileName: key,
      fileSize: bytes.byteLength,
    }),
  });
  const init = await initRes.json().catch(() => ({}));
  const payload = init.data || init;
  if (!initRes.ok || (!payload.fid && !payload.uploadUrl && !payload.fileId)) {
    throw new Error(`联通云盘初始化上传失败 (${initRes.status}): ${init.msg || init.message || ''}`);
  }

  if (payload.uploadUrl) {
    const putRes = await fetch(payload.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType || 'application/octet-stream' },
      body: bytes,
    });
    if (!putRes.ok) throw new Error(`联通云盘写入失败 (${putRes.status})`);
  }

  let fileId = payload.fid || payload.fileId || '';
  if (payload.uploadId) {
    const compRes = await fetch(`${base}/file/completeUpload`, {
      method: 'POST',
      headers: woHeaders(cfg),
      body: JSON.stringify({ uploadId: payload.uploadId, parentDirectoryId: parentId, fileName: key }),
    });
    const comp = await compRes.json().catch(() => ({}));
    if (!compRes.ok) throw new Error(`联通云盘完成上传失败 (${compRes.status})`);
    fileId = comp.data?.fid || comp.data?.fileId || comp.fid || fileId;
  }

  return { storageKey: String(fileId || key), meta: {} };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const base = apiBase(cfg);
  const res = await fetch(`${base}/file/getDownloadUrl`, {
    method: 'POST',
    headers: woHeaders(cfg),
    body: JSON.stringify({ fid: storageKey, fileId: storageKey }),
  });
  const data = await res.json().catch(() => ({}));
  const dlUrl = data.data?.downloadUrl || data.data?.url || data.downloadUrl;
  if (!res.ok || !dlUrl) return null;

  const headers = {};
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;
  const fileRes = await fetch(dlUrl, { method: 'GET', headers, redirect: 'follow' });
  if (!fileRes.ok && fileRes.status !== 206) throw new Error(`联通云盘下载失败 (${fileRes.status})`);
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
  if (!cfg.accessToken || !storageKey) return;
  await fetch(`${apiBase(cfg)}/file/delete`, {
    method: 'POST',
    headers: woHeaders(cfg),
    body: JSON.stringify({ fileIds: [storageKey], fids: [storageKey] }),
  }).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.accessToken) return { ok: false, message: '请填写中国联通云盘 Access Token' };
  const parentId = String(cfg.rootFolderId || '0').trim() || '0';
  const res = await fetch(`${apiBase(cfg)}/file/list`, {
    method: 'POST',
    headers: woHeaders(cfg),
    body: JSON.stringify({ parentDirectoryId: parentId, pageNum: 0, pageSize: 1 }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.status !== undefined && data.status !== 200 && data.code !== 0 && data.code !== 200)) {
    return { ok: false, message: `联通云盘连接失败 (${res.status}): ${data.msg || data.message || '请检查 Token 或改用 OpenList 网关'}` };
  }
  return { ok: true, message: '中国联通云盘连接正常' };
}
