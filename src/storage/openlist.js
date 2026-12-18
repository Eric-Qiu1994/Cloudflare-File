// OpenList / OpenList-Worker / AList Gateway Adapter
// Connects to any deployed OpenList instance to access 40+ cloud drives (Baidu, Quark, 115, 123, Tianyi, PikPak, etc.)

function getBase(cfg) {
  return String(cfg.url || '').trim().replace(/\/+$/, '');
}

async function getToken(cfg) {
  if (cfg.token && String(cfg.token).trim()) return String(cfg.token).trim();
  const base = getBase(cfg);
  if (!base || !cfg.username || !cfg.password) {
    throw new Error('OpenList channel requires url and token (or username + password).');
  }
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: String(cfg.username).trim(), password: String(cfg.password) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.code !== 200 || !data.data?.token) {
    throw new Error(`OpenList 登录失败: ${data.message || res.status}`);
  }
  return data.data.token;
}

function buildRemotePath(cfg, key) {
  const mount = '/' + String(cfg.mountPath || '').replace(/^\/+|\/+$/g, '');
  const cleanKey = String(key || '').replace(/^\/+/, '');
  return mount === '/' ? `/${cleanKey}` : `${mount}/${cleanKey}`;
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  const base = getBase(cfg);
  const token = await getToken(cfg);
  const remotePath = buildRemotePath(cfg, key);

  const res = await fetch(`${base}/api/fs/put`, {
    method: 'PUT',
    headers: {
      Authorization: token,
      'File-Path': encodeURIComponent(remotePath),
      'Content-Type': mimeType || 'application/octet-stream',
      'Content-Length': String(bytes.byteLength),
    },
    body: bytes,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.code !== 200) {
    throw new Error(`OpenList 上传失败 (${res.status}): ${data.message || ''}`);
  }
  return { storageKey: remotePath, meta: {} };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const base = getBase(cfg);
  const token = await getToken(cfg);

  const infoRes = await fetch(`${base}/api/fs/get`, {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: storageKey, password: cfg.dirPassword || '' }),
  });
  const info = await infoRes.json().catch(() => ({}));
  if (info.code !== 200 || !info.data?.raw_url) return null;

  const headers = {};
  if (info.data.header && typeof info.data.header === 'object') {
    for (const [hk, hv] of Object.entries(info.data.header)) {
      if (Array.isArray(hv) && hv[0]) headers[hk] = String(hv[0]);
      else if (typeof hv === 'string' && hv) headers[hk] = hv;
    }
  }
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;
  const fileRes = await fetch(info.data.raw_url, { method: 'GET', headers, redirect: 'follow' });
  if (!fileRes.ok && fileRes.status !== 206) throw new Error(`OpenList 下载失败 (${fileRes.status})`);
  const outHeaders = {};
  if (fileRes.headers.get('Content-Range')) outHeaders['Content-Range'] = fileRes.headers.get('Content-Range');
  return {
    body: fileRes.body,
    size: Number(fileRes.headers.get('Content-Length') || info.data.size || 0) || undefined,
    mimeType: fileRes.headers.get('Content-Type') || 'application/octet-stream',
    status: fileRes.status,
    headers: outHeaders,
  };
}

export async function remove({ channel, storageKey }) {
  const cfg = channel.config;
  const base = getBase(cfg);
  if (!base || !storageKey) return;
  try {
    const token = await getToken(cfg);
    const idx = storageKey.lastIndexOf('/');
    const dir = idx > 0 ? storageKey.slice(0, idx) : '/';
    const name = storageKey.slice(idx + 1);
    await fetch(`${base}/api/fs/remove`, {
      method: 'POST',
      headers: { Authorization: token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir, names: [name] }),
    });
  } catch {}
}

export async function test({ channel }) {
  const cfg = channel.config;
  const base = getBase(cfg);
  if (!base) return { ok: false, message: '请填写 OpenList / AList 服务地址' };
  const token = await getToken(cfg);
  const mount = '/' + String(cfg.mountPath || '').replace(/^\/+|\/+$/g, '');
  const res = await fetch(`${base}/api/fs/list`, {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: mount, page: 1, per_page: 1, password: cfg.dirPassword || '' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.code !== 200) {
    return { ok: false, message: `OpenList 连接失败: ${data.message || res.status}` };
  }
  return { ok: true, message: `OpenList 路径 ${mount} 连接正常` };
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  const base = getBase(cfg);
  if (!base) throw new Error('请填写 OpenList / AList 服务地址');
  const token = await getToken(cfg);
  const mount = '/' + String(cfg.mountPath || '').replace(/^\/+|\/+$/g, '');
  const out = [];
  const queue = [{ dir: mount, relPrefix: '' }];

  while (queue.length && out.length < maxItems) {
    const { dir, relPrefix } = queue.shift();
    let page = 1;
    const perPage = 100;
    while (out.length < maxItems) {
      const res = await fetch(`${base}/api/fs/list`, {
        method: 'POST',
        headers: { Authorization: token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: dir, page, per_page: perPage, password: cfg.dirPassword || '' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.code !== 200) {
        throw new Error(`OpenList 扫描失败 (${res.status}): ${data.message || ''}`);
      }
      const content = data.data?.content || [];
      for (const item of content) {
        if (!item.name) continue;
        const relPath = relPrefix ? `${relPrefix}/${item.name}` : item.name;
        const full = dir === '/' ? `/${item.name}` : `${dir}/${item.name}`;
        if (item.is_dir) {
          queue.push({ dir: full, relPrefix: relPath });
        } else {
          out.push({
            path: relPath,
            name: item.name,
            size: Number(item.size || 0),
            mimeType: '',
            storageKey: full,
            meta: {},
          });
          if (out.length >= maxItems) break;
        }
      }
      if (content.length < perPage) break;
      page++;
    }
  }
  return out;
}

export async function renameFile({ channel, storageKey, meta, newName }) {
  const cfg = channel.config;
  const base = getBase(cfg);
  if (!base || !storageKey) return null;
  const token = await getToken(cfg);
  const res = await fetch(`${base}/api/fs/rename`, {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: storageKey, name: newName }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.code !== 200) throw new Error(`OpenList 重命名失败: ${data.message || res.status}`);
  const idx = storageKey.lastIndexOf('/');
  const dir = idx > 0 ? storageKey.slice(0, idx) : '';
  return { storageKey: `${dir}/${newName}`, meta };
}

export async function moveFile({ channel, storageKey, meta, targetRelParts = [] }) {
  const cfg = channel.config;
  const base = getBase(cfg);
  if (!base || !storageKey) return null;
  const token = await getToken(cfg);
  const idx = storageKey.lastIndexOf('/');
  const srcDir = idx > 0 ? storageKey.slice(0, idx) : '/';
  const curName = storageKey.slice(idx + 1);
  const dstDir = buildRemotePath(cfg, targetRelParts.join('/')).replace(/\/+$/, '') || '/';
  if (srcDir === dstDir) return null;
  await fetch(`${base}/api/fs/mkdir`, {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: dstDir }),
  }).catch(() => {});
  const res = await fetch(`${base}/api/fs/move`, {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ src_dir: srcDir, dst_dir: dstDir, names: [curName] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.code !== 200) throw new Error(`OpenList 移动失败: ${data.message || res.status}`);
  return { storageKey: dstDir === '/' ? `/${curName}` : `${dstDir}/${curName}`, meta };
}

export async function createFolder({ channel, relParts = [] }) {
  const cfg = channel.config;
  const base = getBase(cfg);
  if (!base || !relParts.length) return null;
  const token = await getToken(cfg);
  let acc = [];
  for (const part of relParts) {
    acc.push(part);
    const dirPath = buildRemotePath(cfg, acc.join('/')).replace(/\/+$/, '') || '/';
    await fetch(`${base}/api/fs/mkdir`, {
      method: 'POST',
      headers: { Authorization: token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: dirPath }),
    }).catch(() => {});
  }
  return { ok: true };
}
