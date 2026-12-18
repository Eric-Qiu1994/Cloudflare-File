// 夸克网盘 (Quark Drive / drive-pc.quark.cn)

const API_BASE = 'https://drive-pc.quark.cn/1/clouddrive';

function quarkHeaders(cfg) {
  return {
    Cookie: String(cfg.cookie || '').trim(),
    Referer: 'https://pan.quark.cn/',
    Origin: 'https://pan.quark.cn',
    Accept: 'application/json, text/plain, */*',
    // 模拟夸克官方 PC Electron 客户端 UA，避免网页端 UA 触发 23018 大文件(>100MB)下载限制
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) quark-cloud-drive/2.5.20 Chrome/100.0.4896.160 Electron/18.3.5.4-b478491100 Safari/537.36 Channel/pckk_other_ch',
  };
}

function buildQuarkOssPutUrl(d, partNumber = 1) {
  const rawBase = String(d.upload_url || '').trim().replace(/\/+$/, '');
  const objKey = String(d.obj_key || '').replace(/^\/+/, '');
  const canonicalResource = `/${d.bucket}/${objKey}${d.upload_id ? `?partNumber=${partNumber}&uploadId=${d.upload_id}` : ''}`;
  if (/^https?:\/\/[^/]+\/.+/i.test(rawBase)) {
    const sep = rawBase.includes('?') ? '&' : '?';
    const url = d.upload_id && !rawBase.includes('uploadId=')
      ? `${rawBase}${sep}partNumber=${partNumber}&uploadId=${encodeURIComponent(d.upload_id)}`
      : rawBase;
    return { url, canonicalResource };
  }
  const host = rawBase.replace(/^https?:\/\//i, '').split('/')[0];
  const bucketHost = d.bucket && !host.startsWith(`${d.bucket}.`) ? `${d.bucket}.${host}` : host;
  const qs = d.upload_id ? `?partNumber=${partNumber}&uploadId=${encodeURIComponent(d.upload_id)}` : '';
  return {
    url: `https://${bucketHost}/${objKey}${qs}`,
    canonicalResource,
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

  if (d.upload_url && d.bucket && d.obj_key) {
    const mime = mimeType || 'application/octet-stream';
    const xOssDate = new Date().toUTCString();
    const ossUa = 'aliyun-sdk-js/6.6.1 Chrome 98.0.4758.102 on Windows 10 64-bit';
    const { url: uploadUrl, canonicalResource } = buildQuarkOssPutUrl(d, 1);
    const authRes = await fetch(`${API_BASE}/file/upload/auth?pr=ucpro&fr=pc&uc_param_str=`, {
      method: 'POST',
      headers: baseHeaders,
      body: JSON.stringify({
        auth_info: d.auth_info,
        auth_meta: `PUT\n\n${mime}\n${xOssDate}\nx-oss-date:${xOssDate}\nx-oss-user-agent:${ossUa}\n${canonicalResource}`,
        task_id: d.task_id,
      }),
    });
    const authData = await authRes.json().catch(() => ({}));
    if (!authRes.ok || (authData.status !== undefined && authData.status !== 200)) {
      throw new Error(`夸克网盘获取上传签名失败 (${authRes.status}): ${authData.message || ''}`);
    }
    const authKey = authData.data?.auth_key || '';
    const putHeaders = {
      'Content-Type': mime,
      'x-oss-date': xOssDate,
      'x-oss-user-agent': ossUa,
    };
    if (authKey) putHeaders.Authorization = authKey;
    const putRes = await fetch(uploadUrl, { method: 'PUT', headers: putHeaders, body: bytes });
    if (!putRes.ok) {
      const errTxt = (await putRes.text().catch(() => '')).slice(0, 160);
      throw new Error(`夸克网盘写入分片失败 (${putRes.status})${errTxt ? ': ' + errTxt : ''}`);
    }
  }

  const finRes = await fetch(`${API_BASE}/file/upload/finish?pr=ucpro&fr=pc&uc_param_str=`, {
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
  const reqHeaders = { ...quarkHeaders(cfg), 'Content-Type': 'application/json' };
  let res, data = {}, item = null, dlUrl = '';
  for (const fr of ['pc', 'android', 'ios']) {
    res = await fetch(`${API_BASE}/file/download?pr=ucpro&fr=${fr}&uc_param_str=`, {
      method: 'POST',
      headers: reqHeaders,
      body: JSON.stringify({ fids: [storageKey] }),
    });
    data = await res.json().catch(() => ({}));
    if (res.status === 404 || data.code === 41008) return null;
    item = Array.isArray(data.data) ? data.data[0] : null;
    dlUrl = item?.download_url || '';
    if (res.ok && dlUrl) break;
    if (data.code !== 23018 && !/download file size limit/i.test(data.message || '')) break;
  }
  if (!res.ok || !dlUrl) {
    if (data.code === 23018 || /download file size limit/i.test(data.message || '')) {
      throw new Error('夸克网盘限制该文件通过网页接口直接下载 (23018: download file size limit)，大文件需使用夸克官方客户端下载，或改用 OpenList 挂载夸克后接入本云盘');
    }
    throw new Error(`夸克网盘获取下载链接失败 (${data.code || data.status || res.status}): ${data.message || '请更新夸克 Cookie 后重试'}`);
  }

  const headers = quarkHeaders(cfg);
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;
  const fileRes = await fetch(dlUrl, { method: 'GET', headers, redirect: 'follow' });
  if (!fileRes.ok && fileRes.status !== 206) throw new Error(`夸克网盘下载失败 (${fileRes.status})`);
  const outHeaders = {};
  if (fileRes.headers.get('Content-Range')) outHeaders['Content-Range'] = fileRes.headers.get('Content-Range');
  return {
    body: fileRes.body,
    size: Number(fileRes.headers.get('Content-Length') || item?.size || 0) || undefined,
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

export async function renameFile({ channel, storageKey, meta, newName }) {
  const cfg = channel.config;
  if (!cfg.cookie || !storageKey) return null;
  const res = await fetch(`${API_BASE}/file/rename?pr=ucpro&fr=pc&uc_param_str=`, {
    method: 'POST',
    headers: { ...quarkHeaders(cfg), 'Content-Type': 'application/json' },
    body: JSON.stringify({ fid: storageKey, file_name: newName }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.status !== undefined && data.status !== 200)) {
    throw new Error(`夸克网盘重命名失败 (${res.status}): ${data.message || ''}`);
  }
  return { storageKey, meta: { ...(meta || {}), name: newName } };
}

export async function moveFile({ channel, storageKey, meta, targetRelParts = [] }) {
  const cfg = channel.config;
  if (!cfg.cookie || !storageKey) return null;
  let pdir = String(cfg.rootFolderId || '0').trim() || '0';
  const hdrs = { ...quarkHeaders(cfg), 'Content-Type': 'application/json' };
  for (const part of targetRelParts) {
    if (!part) continue;
    const listRes = await fetch(
      `${API_BASE}/file/sort?pr=ucpro&fr=pc&pdir_fid=${encodeURIComponent(pdir)}&_page=1&_size=200`,
      { headers: quarkHeaders(cfg) }
    );
    const listData = await listRes.json().catch(() => ({}));
    const existing = (listData.data?.list || []).find((x) => x.dir && x.file_name === part);
    if (existing?.fid) {
      pdir = existing.fid;
      continue;
    }
    const mkRes = await fetch(`${API_BASE}/file?pr=ucpro&fr=pc&uc_param_str=`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ pdir_fid: pdir, file_name: part, dir_init_lock: false, dir_path: '' }),
    });
    const mkData = await mkRes.json().catch(() => ({}));
    if (!mkRes.ok || !mkData.data?.fid) {
      throw new Error(`夸克网盘创建目录失败 (${mkRes.status}): ${mkData.message || ''}`);
    }
    pdir = mkData.data.fid;
  }
  const mvRes = await fetch(`${API_BASE}/file/move?pr=ucpro&fr=pc&uc_param_str=`, {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ action_type: 1, to_pdir_fid: pdir, filelist: [storageKey], exclude_fids: [] }),
  });
  const mvData = await mvRes.json().catch(() => ({}));
  if (!mvRes.ok || (mvData.status !== undefined && mvData.status !== 200)) {
    throw new Error(`夸克网盘移动失败 (${mvRes.status}): ${mvData.message || ''}`);
  }
  return { storageKey, meta };
}

export async function createFolder({ channel, relParts = [] }) {
  const cfg = channel.config;
  if (!cfg.cookie || !relParts.length) return null;
  let pdir = String(cfg.rootFolderId || '0').trim() || '0';
  const hdrs = { ...quarkHeaders(cfg), 'Content-Type': 'application/json' };
  for (const part of relParts) {
    if (!part) continue;
    const listRes = await fetch(
      `${API_BASE}/file/sort?pr=ucpro&fr=pc&pdir_fid=${encodeURIComponent(pdir)}&_page=1&_size=200`,
      { headers: quarkHeaders(cfg) }
    );
    const listData = await listRes.json().catch(() => ({}));
    const existing = (listData.data?.list || []).find((x) => x.dir && x.file_name === part);
    if (existing?.fid) {
      pdir = existing.fid;
      continue;
    }
    const mkRes = await fetch(`${API_BASE}/file?pr=ucpro&fr=pc&uc_param_str=`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ pdir_fid: pdir, file_name: part, dir_init_lock: false, dir_path: '' }),
    });
    const mkData = await mkRes.json().catch(() => ({}));
    if (!mkRes.ok || !mkData.data?.fid) {
      throw new Error(`夸克网盘创建目录失败 (${mkRes.status}): ${mkData.message || ''}`);
    }
    pdir = mkData.data.fid;
  }
  return { ok: true, fid: pdir };
}

export async function moveFolder({ channel, oldRelParts = [], newRelParts = [] }) {
  const cfg = channel.config;
  if (!cfg.cookie || !oldRelParts.length || !newRelParts.length) return null;
  const rootFid = String(cfg.rootFolderId || '0').trim() || '0';
  let folderFid = rootFid;
  for (const part of oldRelParts) {
    const listRes = await fetch(
      `${API_BASE}/file/sort?pr=ucpro&fr=pc&pdir_fid=${encodeURIComponent(folderFid)}&_page=1&_size=200`,
      { headers: quarkHeaders(cfg) }
    );
    const listData = await listRes.json().catch(() => ({}));
    const found = (listData.data?.list || []).find((x) => x.dir && x.file_name === part);
    if (!found?.fid) return null;
    folderFid = found.fid;
  }
  const hdrs = { ...quarkHeaders(cfg), 'Content-Type': 'application/json' };
  const oldParent = oldRelParts.slice(0, -1).join('/');
  const newParentParts = newRelParts.slice(0, -1);
  if (oldParent !== newParentParts.join('/')) {
    const toPdir = newParentParts.length ? (await createFolder({ channel, relParts: newParentParts }))?.fid || rootFid : rootFid;
    const mvRes = await fetch(`${API_BASE}/file/move?pr=ucpro&fr=pc&uc_param_str=`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ action_type: 1, to_pdir_fid: toPdir, filelist: [folderFid], exclude_fids: [] }),
    });
    if (!mvRes.ok) throw new Error(`夸克网盘移动文件夹失败 (${mvRes.status})`);
  }
  const oldName = oldRelParts[oldRelParts.length - 1];
  const newName = newRelParts[newRelParts.length - 1];
  if (oldName !== newName) {
    await fetch(`${API_BASE}/file/rename?pr=ucpro&fr=pc&uc_param_str=`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ fid: folderFid, file_name: newName }),
    });
  }
  return { ok: true, idBased: true };
}
