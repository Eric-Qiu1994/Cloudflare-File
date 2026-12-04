// 电信天翼云盘 (189Cloud / cloud.189.cn Open API)

const DEFAULT_API_BASE = 'https://cloud.189.cn/api/open';

function apiBase(cfg) {
  return String(cfg.apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, '');
}

function formatCookie(raw) {
  const s = String(raw || '').trim().replace(/^["']|["']$/g, '');
  if (!s) return '';
  // Allow pasting either full Cookie header or just the COOKIE_LOGIN_USER value
  if (!s.includes('=')) return `COOKIE_LOGIN_USER=${s}`;
  return s;
}

function cloudHeaders(cfg) {
  return {
    Cookie: formatCookie(cfg.cookie),
    Accept: 'application/json;charset=UTF-8',
    'Sign-Type': '1',
    Referer: 'https://cloud.189.cn/',
  };
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  if (!cfg.cookie) throw new Error('天翼云盘缺少 Cookie');
  const base = apiBase(cfg);
  const folderId = String(cfg.rootFolderId || '-11').trim() || '-11';

  const initRes = await fetch(
    `${base}/file/initMultiUpload.action?parentFolderId=${encodeURIComponent(folderId)}&fileName=${encodeURIComponent(key)}&fileSize=${bytes.byteLength}&sliceSize=${bytes.byteLength}`,
    { method: 'GET', headers: cloudHeaders(cfg) }
  );
  const init = await initRes.json().catch(() => ({}));
  if (!initRes.ok || (init.res_code !== undefined && init.res_code !== 0)) {
    throw new Error(`天翼云盘初始化上传失败 (${initRes.status}): ${init.res_message || ''}`);
  }

  const uploadFileId = init.data?.uploadFileId || init.uploadFileId;
  const uploadUrl = init.data?.uploadUrl || init.uploadUrl;
  if (uploadUrl) {
    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType || 'application/octet-stream' },
      body: bytes,
    });
    if (!putRes.ok) throw new Error(`天翼云盘写入失败 (${putRes.status})`);
  }

  let fileId = init.data?.fileId || init.fileId || uploadFileId || '';
  if (uploadFileId) {
    const compRes = await fetch(
      `${base}/file/commitMultiUploadFile.action?uploadFileId=${encodeURIComponent(uploadFileId)}`,
      { method: 'GET', headers: cloudHeaders(cfg) }
    );
    const comp = await compRes.json().catch(() => ({}));
    if (!compRes.ok) throw new Error(`天翼云盘提交上传失败 (${compRes.status})`);
    fileId = comp.file?.id || comp.userFileId || fileId;
  }

  return { storageKey: String(fileId), meta: { name: key } };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const base = apiBase(cfg);
  const res = await fetch(
    `${base}/file/getFileDownloadUrl.action?fileId=${encodeURIComponent(storageKey)}`,
    { method: 'GET', headers: cloudHeaders(cfg) }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.fileDownloadUrl) return null;

  const headers = {};
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;
  const fileRes = await fetch(data.fileDownloadUrl, { method: 'GET', headers, redirect: 'follow' });
  if (!fileRes.ok && fileRes.status !== 206) throw new Error(`天翼云盘下载失败 (${fileRes.status})`);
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

export async function remove({ channel, storageKey, meta }) {
  const cfg = channel.config;
  if (!cfg.cookie || !storageKey) return;
  const taskInfos = JSON.stringify([{ fileId: storageKey, fileName: meta?.name || '', isFolder: 0 }]);
  await fetch(`${apiBase(cfg)}/batch/createBatchTask.action`, {
    method: 'POST',
    headers: { ...cloudHeaders(cfg), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ type: 'DELETE', taskInfos }),
  }).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  const cookie = formatCookie(cfg.cookie);
  if (!cookie) return { ok: false, message: '请填写天翼云盘 COOKIE_LOGIN_USER 或完整 Cookie' };
  if (!cookie.includes('COOKIE_LOGIN_USER=')) {
    return { ok: false, message: 'Cookie 中缺少 COOKIE_LOGIN_USER（该字段为 HttpOnly，请按 F12 → Application → Cookies → https://cloud.189.cn 复制 COOKIE_LOGIN_USER 的值，不要用 document.cookie）' };
  }
  const folderId = String(cfg.rootFolderId || '-11').trim() || '-11';
  const res = await fetch(
    `${apiBase(cfg)}/file/listFiles.action?pageSize=1&pageNum=1&mediaType=0&folderId=${encodeURIComponent(folderId)}&iconOption=5&orderBy=lastOpTime&descending=true`,
    { headers: cloudHeaders(cfg) }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.res_code !== undefined && data.res_code !== 0) || data.errorCode) {
    const detail = data.errorMsg || data.res_message || data.errorCode || '请检查 COOKIE_LOGIN_USER 是否过期';
    return { ok: false, message: `天翼云盘连接失败 (${res.status}): ${detail}` };
  }
  return { ok: true, message: `电信天翼云盘连接正常 (目录 ${folderId})` };
}
