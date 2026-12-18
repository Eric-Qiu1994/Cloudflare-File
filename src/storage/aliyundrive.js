// AliyunDrive OpenAPI (compatible with OpenList / AList Refresh Token flow)

const API_BASE = 'https://openapi.alipan.com';

async function getAccessToken(cfg) {
  if (!cfg.refreshToken) throw new Error('阿里云盘渠道缺少 Refresh Token');
  const tokenUrl = String(cfg.oauthTokenUrl || 'https://api.oplist.org/alist/ali_open/token').trim();
  const payload = {
    grant_type: 'refresh_token',
    refresh_token: String(cfg.refreshToken).trim(),
  };
  if (cfg.clientId) payload.client_id = String(cfg.clientId).trim();
  if (cfg.clientSecret) payload.client_secret = String(cfg.clientSecret).trim();

  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`阿里云盘刷新 Token 失败: ${data.message || data.error || res.status}`);
  }
  return data.access_token;
}

async function getDriveId(token, cfg) {
  const res = await fetch(`${API_BASE}/adrive/v1.0/user/getDriveInfo`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`获取阿里云盘 drive_id 失败 (${res.status}): ${data.message || ''}`);
  if (cfg.driveType === 'backup') return data.backup_drive_id || data.default_drive_id;
  return data.resource_drive_id || data.default_drive_id;
}

export async function upload({ channel, key, bytes }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const driveId = await getDriveId(token, cfg);
  const parentFileId = String(cfg.rootFolderId || 'root').trim() || 'root';

  const createRes = await fetch(`${API_BASE}/adrive/v1.0/openFile/create`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      drive_id: driveId,
      parent_file_id: parentFileId,
      name: key,
      type: 'file',
      check_name_mode: 'auto_rename',
      size: bytes.byteLength,
      part_info_list: [{ part_number: 1 }],
    }),
  });
  const created = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !created.file_id) {
    throw new Error(`阿里云盘创建上传失败 (${createRes.status}): ${created.message || ''}`);
  }

  const uploadUrl = created.part_info_list?.[0]?.upload_url;
  if (uploadUrl) {
    const putRes = await fetch(uploadUrl, { method: 'PUT', body: bytes });
    if (!putRes.ok) throw new Error(`阿里云盘分片写入失败 (${putRes.status})`);
  }

  if (created.upload_id) {
    const compRes = await fetch(`${API_BASE}/adrive/v1.0/openFile/complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ drive_id: driveId, file_id: created.file_id, upload_id: created.upload_id }),
    });
    if (!compRes.ok) throw new Error(`阿里云盘完成上传失败 (${compRes.status})`);
  }

  return { storageKey: created.file_id, meta: { driveId } };
}

export async function download({ channel, storageKey, meta, request }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const driveId = meta?.driveId || (await getDriveId(token, cfg));

  const urlRes = await fetch(`${API_BASE}/adrive/v1.0/openFile/getDownloadUrl`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ drive_id: driveId, file_id: storageKey }),
  });
  const info = await urlRes.json().catch(() => ({}));
  if (urlRes.status === 404 || !info.url) return null;

  const headers = {};
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;
  const fileRes = await fetch(info.url, { method: 'GET', headers });
  if (!fileRes.ok && fileRes.status !== 206) throw new Error(`阿里云盘下载失败 (${fileRes.status})`);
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
  if (!cfg.refreshToken || !storageKey) return;
  try {
    const token = await getAccessToken(cfg);
    const driveId = meta?.driveId || (await getDriveId(token, cfg));
    await fetch(`${API_BASE}/adrive/v1.0/openFile/recyclebin/trash`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ drive_id: driveId, file_id: storageKey }),
    });
  } catch {}
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.refreshToken) return { ok: false, message: '请填写阿里云盘 Open Refresh Token' };
  const token = await getAccessToken(cfg);
  const driveId = await getDriveId(token, cfg);
  return { ok: true, message: `阿里云盘 Open 连接正常 (drive_id: ${driveId})` };
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const driveId = await getDriveId(token, cfg);
  const rootId = String(cfg.rootFolderId || 'root').trim() || 'root';
  const out = [];
  const queue = [{ parentId: rootId, relPrefix: '' }];

  while (queue.length && out.length < maxItems) {
    const { parentId, relPrefix } = queue.shift();
    let marker = '';
    do {
      const res = await fetch(`${API_BASE}/adrive/v1.0/openFile/list`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drive_id: driveId,
          parent_file_id: parentId,
          limit: 100,
          marker: marker || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`阿里云盘扫描失败 (${res.status}): ${data.message || ''}`);
      for (const item of data.items || []) {
        if (!item.file_id || !item.name) continue;
        const relPath = relPrefix ? `${relPrefix}/${item.name}` : item.name;
        if (item.type === 'folder') {
          queue.push({ parentId: item.file_id, relPrefix: relPath });
        } else {
          out.push({
            path: relPath,
            name: item.name,
            size: Number(item.size || 0),
            mimeType: item.mime_type || '',
            storageKey: item.file_id,
            meta: { driveId },
          });
          if (out.length >= maxItems) break;
        }
      }
      marker = data.next_marker || '';
    } while (marker && out.length < maxItems);
  }
  return out;
}

export async function renameFile({ channel, storageKey, meta, newName }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !storageKey) return null;
  const token = await getAccessToken(cfg);
  const driveId = meta?.driveId || (await getDriveId(token, cfg));
  const res = await fetch(`${API_BASE}/adrive/v1.0/openFile/update`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ drive_id: driveId, file_id: storageKey, name: newName }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`阿里云盘重命名失败 (${res.status}): ${data.message || ''}`);
  return { storageKey, meta: { ...(meta || {}), driveId } };
}

export async function moveFile({ channel, storageKey, meta, targetRelParts = [] }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !storageKey) return null;
  const token = await getAccessToken(cfg);
  const driveId = meta?.driveId || (await getDriveId(token, cfg));
  let parentId = String(cfg.rootFolderId || 'root').trim() || 'root';
  for (const part of targetRelParts) {
    if (!part) continue;
    const listRes = await fetch(`${API_BASE}/adrive/v1.0/openFile/list`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ drive_id: driveId, parent_file_id: parentId, limit: 100 }),
    });
    const listData = await listRes.json().catch(() => ({}));
    const existing = (listData.items || []).find((x) => x.type === 'folder' && x.name === part);
    if (existing?.file_id) {
      parentId = existing.file_id;
      continue;
    }
    const mkRes = await fetch(`${API_BASE}/adrive/v1.0/openFile/create`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ drive_id: driveId, parent_file_id: parentId, name: part, type: 'folder', check_name_mode: 'refuse' }),
    });
    const mkData = await mkRes.json().catch(() => ({}));
    if (!mkRes.ok || !mkData.file_id) throw new Error(`阿里云盘创建目录失败 (${mkRes.status}): ${mkData.message || ''}`);
    parentId = mkData.file_id;
  }
  const mvRes = await fetch(`${API_BASE}/adrive/v1.0/openFile/move`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ drive_id: driveId, file_id: storageKey, to_parent_file_id: parentId }),
  });
  const mvData = await mvRes.json().catch(() => ({}));
  if (!mvRes.ok) throw new Error(`阿里云盘移动失败 (${mvRes.status}): ${mvData.message || ''}`);
  return { storageKey, meta: { ...(meta || {}), driveId } };
}

export async function createFolder({ channel, relParts = [] }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !relParts.length) return null;
  const token = await getAccessToken(cfg);
  const driveId = await getDriveId(token, cfg);
  let parentId = String(cfg.rootFolderId || 'root').trim() || 'root';
  for (const part of relParts) {
    if (!part) continue;
    const listRes = await fetch(`${API_BASE}/adrive/v1.0/openFile/list`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ drive_id: driveId, parent_file_id: parentId, limit: 100 }),
    });
    const listData = await listRes.json().catch(() => ({}));
    const existing = (listData.items || []).find((x) => x.type === 'folder' && x.name === part);
    if (existing?.file_id) {
      parentId = existing.file_id;
      continue;
    }
    const mkRes = await fetch(`${API_BASE}/adrive/v1.0/openFile/create`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ drive_id: driveId, parent_file_id: parentId, name: part, type: 'folder', check_name_mode: 'refuse' }),
    });
    const mkData = await mkRes.json().catch(() => ({}));
    if (!mkRes.ok || !mkData.file_id) throw new Error(`阿里云盘创建目录失败 (${mkRes.status}): ${mkData.message || ''}`);
    parentId = mkData.file_id;
  }
  return { ok: true, fileId: parentId };
}

export async function moveFolder({ channel, oldRelParts = [], newRelParts = [] }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !oldRelParts.length || !newRelParts.length) return null;
  const token = await getAccessToken(cfg);
  const driveId = await getDriveId(token, cfg);
  const rootId = String(cfg.rootFolderId || 'root').trim() || 'root';
  let folderId = rootId;
  for (const part of oldRelParts) {
    const listRes = await fetch(`${API_BASE}/adrive/v1.0/openFile/list`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ drive_id: driveId, parent_file_id: folderId, limit: 100 }),
    });
    const listData = await listRes.json().catch(() => ({}));
    const found = (listData.items || []).find((x) => x.type === 'folder' && x.name === part);
    if (!found?.file_id) return null;
    folderId = found.file_id;
  }
  const oldParent = oldRelParts.slice(0, -1).join('/');
  const newParentParts = newRelParts.slice(0, -1);
  if (oldParent !== newParentParts.join('/')) {
    const toParentId = newParentParts.length ? (await createFolder({ channel, relParts: newParentParts }))?.fileId || rootId : rootId;
    const mvRes = await fetch(`${API_BASE}/adrive/v1.0/openFile/move`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ drive_id: driveId, file_id: folderId, to_parent_file_id: toParentId }),
    });
    if (!mvRes.ok) throw new Error(`阿里云盘移动文件夹失败 (${mvRes.status})`);
  }
  const oldName = oldRelParts[oldRelParts.length - 1];
  const newName = newRelParts[newRelParts.length - 1];
  if (oldName !== newName) {
    await fetch(`${API_BASE}/adrive/v1.0/openFile/update`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ drive_id: driveId, file_id: folderId, name: newName }),
    });
  }
  return { ok: true, idBased: true };
}
