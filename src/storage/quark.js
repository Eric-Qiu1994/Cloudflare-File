// 夸克网盘 (Quark Drive / drive-pc.quark.cn)

const API_BASE = 'https://drive-pc.quark.cn/1/clouddrive';

function quarkHeaders(cfg) {
  return {
    Cookie: String(cfg.cookie || '').trim(),
    Referer: 'https://pan.quark.cn/',
    Origin: 'https://pan.quark.cn',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  };
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  if (!cfg.cookie) throw new Error('夸克网盘缺少 Cookie');
  const pdirFid = String(cfg.rootFolderId || '0').trim() || '0';
  const now = Date.now();
  const baseHeaders = { ...quarkHeaders(cfg), 'Content-Type': 'application/json' };

  const preRes = await fetch(`${API_BASE}/file/upload/pre?pr=ucpro&fr=pc`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({
      ccp_hash_update: true,
      dir_name: '',
      file_name: key,
      format_type: mimeType || 'application/octet-stream',
      l_created_at: now,
      l_updated_at: now,
      pdir_fid: pdirFid,
      size: bytes.byteLength,
    }),
  });
  const pre = await preRes.json().catch(() => ({}));
  if (!preRes.ok || pre.status !== 200 || !pre.data) {
    throw new Error(`夸克网盘预上传失败 (${preRes.status}): ${pre.message || ''}`);
  }
  const d = pre.data;
  if (d.finish && d.fid) {
    return { storageKey: d.fid, meta: { name: key } };
  }

  const uploadUrl = d.upload_url
    ? (d.upload_url.startsWith('http') ? d.upload_url : `https://${d.bucket}.${d.upload_url.replace(/^https?:\/\//, '')}/${d.obj_key}`)
    : '';
  if (uploadUrl) {
    const mime = mimeType || 'application/octet-stream';
    const xOssDate = new Date().toUTCString();
    const authRes = await fetch(`${API_BASE}/file/upload/auth?pr=ucpro&fr=pc`, {
      method: 'POST',
      headers: baseHeaders,
      body: JSON.stringify({
        auth_info: d.auth_info,
        auth_meta: `PUT\n\n${mime}\n${xOssDate}\nx-oss-date:${xOssDate}\n/${d.bucket}/${d.obj_key}`,
        task_id: d.task_id,
      }),
    });
    const authData = await authRes.json().catch(() => ({}));
    const authKey = authData.data?.auth_key || '';
    const putHeaders = { 'Content-Type': mime, 'x-oss-date': xOssDate };
    if (authKey) putHeaders.Authorization = authKey;
    const putRes = await fetch(uploadUrl, { method: 'PUT', headers: putHeaders, body: bytes });
    if (!putRes.ok) throw new Error(`夸克网盘写入分片失败 (${putRes.status})`);
  }

  const finRes = await fetch(`${API_BASE}/file/upload/finish?pr=ucpro&fr=pc`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ obj_key: d.obj_key, task_id: d.task_id }),
  });
  const fin = await finRes.json().catch(() => ({}));
  if (!finRes.ok || (fin.status !== undefined && fin.status !== 200)) {
    throw new Error(`夸克网盘完成上传失败 (${finRes.status}): ${fin.message || ''}`);
  }
  return { storageKey: fin.data?.fid || d.fid || d.task_id, meta: { name: key } };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const res = await fetch(`${API_BASE}/file/download?pr=ucpro&fr=pc`, {
    method: 'POST',
    headers: { ...quarkHeaders(cfg), 'Content-Type': 'application/json' },
    body: JSON.stringify({ fids: [storageKey] }),
  });
  const data = await res.json().catch(() => ({}));
  const dlUrl = data.data?.[0]?.download_url;
  if (!res.ok || !dlUrl) return null;

  const headers = quarkHeaders(cfg);
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;
  const fileRes = await fetch(dlUrl, { method: 'GET', headers, redirect: 'follow' });
  if (!fileRes.ok && fileRes.status !== 206) throw new Error(`夸克网盘下载失败 (${fileRes.status})`);
  const outHeaders = {};
  if (fileRes.headers.get('Content-Range')) outHeaders['Content-Range'] = fileRes.headers.get('Content-Range');
  return {
    body: fileRes.body,
    size: Number(fileRes.headers.get('Content-Length') || data.data?.[0]?.size || 0) || undefined,
    mimeType: fileRes.headers.get('Content-Type') || 'application/octet-stream',
    status: fileRes.status,
    headers: outHeaders,
  };
}

export async function remove({ channel, storageKey }) {
  const cfg = channel.config;
  if (!cfg.cookie || !storageKey) return;
  await fetch(`${API_BASE}/file/delete?pr=ucpro&fr=pc`, {
    method: 'POST',
    headers: { ...quarkHeaders(cfg), 'Content-Type': 'application/json' },
    body: JSON.stringify({ action_type: 2, filelist: [storageKey], exclude_fids: [] }),
  }).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.cookie) return { ok: false, message: '请填写夸克网盘 Cookie（在 pan.quark.cn F12 复制）' };
  const pdirFid = String(cfg.rootFolderId || '0').trim() || '0';
  const res = await fetch(
    `${API_BASE}/file/sort?pr=ucpro&fr=pc&pdir_fid=${encodeURIComponent(pdirFid)}&_page=1&_size=1`,
    { headers: quarkHeaders(cfg) }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.status !== undefined && data.status !== 200)) {
    return { ok: false, message: `夸克网盘连接失败 (${res.status}): ${data.message || '请检查 Cookie 是否有效'}` };
  }
  return { ok: true, message: `夸克网盘连接正常 (目录 ${pdirFid})` };
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  if (!cfg.cookie) throw new Error('夸克网盘缺少 Cookie');
  const rootId = String(cfg.rootFolderId || '0').trim() || '0';
  const out = [];
  const queue = [{ parentId: rootId, relPrefix: '' }];

  while (queue.length && out.length < maxItems) {
    const { parentId, relPrefix } = queue.shift();
    let page = 1;
    const size = 100;
    while (out.length < maxItems) {
      const res = await fetch(
        `${API_BASE}/file/sort?pr=ucpro&fr=pc&pdir_fid=${encodeURIComponent(parentId)}&_page=${page}&_size=${size}`,
        { headers: quarkHeaders(cfg) }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || (data.status !== undefined && data.status !== 200)) {
        throw new Error(`夸克网盘扫描失败 (${res.status}): ${data.message || ''}`);
      }
      const list = data.data?.list || [];
      for (const item of list) {
        const name = item.file_name;
        if (!item.fid || !name) continue;
        const relPath = relPrefix ? `${relPrefix}/${name}` : name;
        if (item.dir) {
          queue.push({ parentId: item.fid, relPrefix: relPath });
        } else {
          out.push({
            path: relPath,
            name,
            size: Number(item.size || 0),
            mimeType: item.format_type || '',
            storageKey: item.fid,
            meta: { name },
          });
          if (out.length >= maxItems) break;
        }
      }
      if (list.length < size) break;
      page++;
    }
  }
  return out;
}
