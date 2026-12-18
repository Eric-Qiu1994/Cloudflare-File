// 百度网盘 Open Platform API (pan.baidu.com xpan + pcs)

const PAN_API = 'https://pan.baidu.com/rest/2.0/xpan';
const PCS_API = 'https://d.pcs.baidu.com/rest/2.0/pcs';

async function getAccessToken(cfg) {
  if (cfg.accessToken && String(cfg.accessToken).trim() && !cfg.refreshToken) {
    return String(cfg.accessToken).trim();
  }
  if (cfg.refreshToken) {
    if (cfg.clientId && cfg.clientSecret) {
      const qs = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: String(cfg.refreshToken).trim(),
        client_id: String(cfg.clientId).trim(),
        client_secret: String(cfg.clientSecret).trim(),
      });
      const res = await fetch(`https://openapi.baidu.com/oauth/2.0/token?${qs.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.access_token) return data.access_token;
      throw new Error(`百度网盘刷新 Token 失败: ${data.error_description || data.error || res.status}`);
    }
    const tokenUrl = String(cfg.oauthTokenUrl || 'https://api.oplist.org/alist/baidu/token').trim();
    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: String(cfg.refreshToken).trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.access_token) return data.access_token;
    if (cfg.accessToken && String(cfg.accessToken).trim()) return String(cfg.accessToken).trim();
    throw new Error(`百度网盘刷新 Token 失败: ${data.error_description || data.error || res.status}`);
  }
  throw new Error('百度网盘缺少 Access Token 或 Refresh Token');
}

function buildRemotePath(cfg, key) {
  const root = '/' + String(cfg.rootPath || '/apps/CloudflareFile').replace(/^\/+|\/+$/g, '');
  const cleanKey = String(key || '').replace(/^\/+/, '');
  return root === '/' ? `/${cleanKey}` : `${root}/${cleanKey}`;
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const remotePath = buildRemotePath(cfg, key);

  // 1. Precreate (split into 4 MB slices for Baidu PCS superfile2 limits)
  const SLICE_SIZE = 4 * 1024 * 1024;
  const totalSlices = Math.max(1, Math.ceil(bytes.byteLength / SLICE_SIZE));
  const preBlockList = Array.from({ length: totalSlices }, () => '5910a591dd8fc18c32a8f3df4fdc1761');
  const preRes = await fetch(`${PAN_API}/file?method=precreate&access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      path: remotePath,
      size: String(bytes.byteLength),
      isdir: '0',
      autoinit: '1',
      rtype: '3',
      block_list: JSON.stringify(preBlockList),
    }),
  });
  const pre = await preRes.json().catch(() => ({}));
  if (!preRes.ok || (pre.errno && pre.errno !== 0)) {
    throw new Error(`百度网盘预创建失败 (${pre.errno || preRes.status}): ${pre.errmsg || ''}`);
  }

  // 2. Upload slices via superfile2
  const uploadedMd5s = [];
  for (let seq = 0; seq < totalSlices; seq++) {
    const start = seq * SLICE_SIZE;
    const end = Math.min(bytes.byteLength, start + SLICE_SIZE);
    const slice = bytes.subarray(start, end);
    const fd = new FormData();
    fd.append('file', new Blob([slice], { type: mimeType || 'application/octet-stream' }), key);
    const upQs = new URLSearchParams({
      method: 'upload',
      access_token: token,
      type: 'tmpfile',
      path: remotePath,
      uploadid: pre.uploadid || '',
      partseq: String(seq),
    });
    const upRes = await fetch(`${PCS_API}/superfile2?${upQs.toString()}`, { method: 'POST', body: fd });
    const upData = await upRes.json().catch(() => ({}));
    if (!upRes.ok || !upData.md5) {
      throw new Error(`百度网盘分片上传失败 (${upData.error_code || upRes.status}): ${upData.error_msg || ''}`);
    }
    uploadedMd5s.push(upData.md5);
  }

  // 3. Create (finalize)
  const createRes = await fetch(`${PAN_API}/file?method=create&access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      path: remotePath,
      size: String(bytes.byteLength),
      isdir: '0',
      uploadid: pre.uploadid || '',
      rtype: '3',
      block_list: JSON.stringify(uploadedMd5s),
    }),
  });
  const created = await createRes.json().catch(() => ({}));
  if (!createRes.ok || (created.errno && created.errno !== 0) || !created.fs_id) {
    throw new Error(`百度网盘合并文件失败 (${created.errno || createRes.status}): ${created.errmsg || ''}`);
  }

  return { storageKey: String(created.fs_id), meta: { path: created.path || remotePath } };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const qs = new URLSearchParams({
    method: 'filemetas',
    access_token: token,
    fsids: JSON.stringify([Number(storageKey) || storageKey]),
    dlink: '1',
  });
  const metaRes = await fetch(`${PAN_API}/multimedia?${qs.toString()}`);
  const meta = await metaRes.json().catch(() => ({}));
  const dlink = meta.list?.[0]?.dlink;
  if (!metaRes.ok || !dlink) return null;

  const headers = { 'User-Agent': 'pan.baidu.com' };
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;
  const sep = dlink.includes('?') ? '&' : '?';
  const fileRes = await fetch(`${dlink}${sep}access_token=${encodeURIComponent(token)}`, {
    method: 'GET',
    headers,
    redirect: 'follow',
  });
  if (!fileRes.ok && fileRes.status !== 206) throw new Error(`百度网盘下载失败 (${fileRes.status})`);
  const outHeaders = {};
  if (fileRes.headers.get('Content-Range')) outHeaders['Content-Range'] = fileRes.headers.get('Content-Range');
  return {
    body: fileRes.body,
    size: Number(fileRes.headers.get('Content-Length') || meta.list?.[0]?.size || 0) || undefined,
    mimeType: fileRes.headers.get('Content-Type') || 'application/octet-stream',
    status: fileRes.status,
    headers: outHeaders,
  };
}

export async function remove({ channel, meta }) {
  const cfg = channel.config;
  if (!meta?.path) return;
  try {
    const token = await getAccessToken(cfg);
    await fetch(`${PAN_API}/file?method=filemanager&access_token=${encodeURIComponent(token)}&opera=delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ async: '2', filelist: JSON.stringify([meta.path]) }),
    });
  } catch {}
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.accessToken && !cfg.refreshToken) {
    return { ok: false, message: '请填写百度网盘 Refresh Token 或 Access Token' };
  }
  const token = await getAccessToken(cfg);
  const res = await fetch(`${PAN_API}/nas?method=uinfo&access_token=${encodeURIComponent(token)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.errno && data.errno !== 0)) {
    return { ok: false, message: `百度网盘连接失败 (${data.errno || res.status}): ${data.errmsg || ''}` };
  }
  return { ok: true, message: `百度网盘 (${data.baidu_name || data.netdisk_name || 'OK'}) 连接正常` };
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const rootDir = buildRemotePath(cfg, '').replace(/\/+$/, '') || '/';
  const out = [];
  const queue = [{ dir: rootDir, relPrefix: '' }];

  while (queue.length && out.length < maxItems) {
    const { dir, relPrefix } = queue.shift();
    let start = 0;
    const limit = 200;
    while (out.length < maxItems) {
      const qs = new URLSearchParams({
        method: 'list',
        access_token: token,
        dir,
        start: String(start),
        limit: String(limit),
      });
      const res = await fetch(`${PAN_API}/file?${qs.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (data.errno === -9) break;
      if (!res.ok || (data.errno && data.errno !== 0)) {
        throw new Error(`百度网盘扫描失败 (${data.errno || res.status}): ${data.errmsg || ''}`);
      }
      const list = data.list || [];
      for (const item of list) {
        const name = item.server_filename;
        if (!name) continue;
        const relPath = relPrefix ? `${relPrefix}/${name}` : name;
        if (Number(item.isdir) === 1) {
          queue.push({ dir: item.path, relPrefix: relPath });
        } else {
          out.push({
            path: relPath,
            name,
            size: Number(item.size || 0),
            mimeType: '',
            storageKey: String(item.fs_id),
            meta: { path: item.path },
          });
          if (out.length >= maxItems) break;
        }
      }
      if (list.length < limit) break;
      start += list.length;
    }
  }
  return out;
}

export async function renameFile({ channel, storageKey, meta, newName }) {
  const cfg = channel.config;
  if (!meta?.path) return null;
  const token = await getAccessToken(cfg);
  const res = await fetch(`${PAN_API}/file?method=filemanager&access_token=${encodeURIComponent(token)}&opera=rename`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ async: '2', filelist: JSON.stringify([{ path: meta.path, newname: newName }]) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.errno && data.errno !== 0)) {
    throw new Error(`百度网盘重命名失败 (${data.errno || res.status}): ${data.errmsg || ''}`);
  }
  const idx = meta.path.lastIndexOf('/');
  const dir = idx > 0 ? meta.path.slice(0, idx) : '';
  return { storageKey, meta: { ...(meta || {}), path: `${dir}/${newName}` } };
}

export async function moveFile({ channel, storageKey, meta, fileName, targetRelParts = [] }) {
  const cfg = channel.config;
  if (!meta?.path) return null;
  const token = await getAccessToken(cfg);
  const dstDir = buildRemotePath(cfg, targetRelParts.join('/')).replace(/\/+$/, '') || '/';
  const idx = meta.path.lastIndexOf('/');
  const srcDir = idx > 0 ? meta.path.slice(0, idx) : '/';
  const curName = meta.path.slice(idx + 1) || fileName;
  if (srcDir === dstDir) return null;
  if (targetRelParts.length) {
    await createFolder({ channel, relParts: targetRelParts }).catch(() => {});
  }
  const res = await fetch(`${PAN_API}/file?method=filemanager&access_token=${encodeURIComponent(token)}&opera=move`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      async: '2',
      filelist: JSON.stringify([{ path: meta.path, dest: dstDir, newname: curName, ondup: 'overwrite' }]),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.errno && data.errno !== 0)) {
    throw new Error(`百度网盘移动失败 (${data.errno || res.status}): ${data.errmsg || ''}`);
  }
  return { storageKey, meta: { ...(meta || {}), path: dstDir === '/' ? `/${curName}` : `${dstDir}/${curName}` } };
}

export async function createFolder({ channel, relParts = [] }) {
  const cfg = channel.config;
  if (!relParts.length) return null;
  const token = await getAccessToken(cfg);
  const acc = [];
  for (const part of relParts) {
    acc.push(part);
    const dirPath = buildRemotePath(cfg, acc.join('/')).replace(/\/+$/, '');
    await fetch(`${PAN_API}/file?method=create&access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ path: dirPath, isdir: '1', rtype: '0' }),
    }).catch(() => {});
  }
  return { ok: true };
}
