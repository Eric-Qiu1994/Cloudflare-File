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
  const targetParent = String(cfg.folderId || cfg.driveId || '').trim();
  if (channel.type === 'gdrive_shared' && !targetParent) {
    throw new Error('Google 共享云端硬盘需要填写共享盘 ID 或子文件夹 ID');
  }
  if (targetParent) {
    metadata.parents = [targetParent];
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

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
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

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(storageKey)}?alt=media&supportsAllDrives=true`,
    {
      method: 'GET',
      headers,
    }
  );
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
    await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(storageKey)}?supportsAllDrives=true`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }
    );
  } catch {}
}

export async function initResumableUpload({ channel, key, size, mimeType }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const metadata = { name: key };
  const targetParent = String(cfg.folderId || cfg.driveId || '').trim();
  if (channel.type === 'gdrive_shared' && !targetParent) {
    throw new Error('Google 共享云端硬盘需要填写共享盘 ID 或子文件夹 ID');
  }
  if (targetParent) metadata.parents = [targetParent];

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType || 'application/octet-stream',
        'X-Upload-Content-Length': String(size),
      },
      body: JSON.stringify(metadata),
    }
  );
  const sessionUrl = res.headers.get('Location') || res.headers.get('location') || '';
  if (!res.ok || !sessionUrl) {
    const err = await res.json().catch(() => ({}));
    throw new Error(`Google Drive initResumable failed (${res.status}): ${err.error?.message || ''}`);
  }
  return { uploadId: sessionUrl, storageKey: key };
}

export async function uploadResumablePart({ uploadUrl, partNumber, start, end, totalSize, body, contentLength }) {
  const rawBytes = body instanceof Uint8Array ? body : body instanceof ArrayBuffer ? new Uint8Array(body) : null;
  let curStart = start;
  let curBody = rawBytes || body;
  const maxAttempts = rawBytes ? 3 : 1;
  let lastErr = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res;
    try {
      res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Length': String(curBody instanceof Uint8Array ? curBody.byteLength : contentLength),
          'Content-Range': `bytes ${curStart}-${end}/${totalSize}`,
        },
        body: curBody,
      });
    } catch (netErr) {
      lastErr = netErr;
      res = null;
    }

    if (res) {
      if (res.status === 404 || res.status === 410) {
        const err = new Error(`Google Drive upload session expired (${res.status})`);
        err.expired = true;
        throw err;
      }
      // 308 Resume Incomplete is Google's success code for intermediate chunks; 200/201 for final chunk
      if (res.status === 308) {
        return { partNumber: Number(partNumber), etag: `gd-part-${partNumber}`, itemId: '' };
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        return {
          partNumber: Number(partNumber),
          etag: data.id || `gd-part-${partNumber}`,
          itemId: data.id || '',
        };
      }
      lastErr = new Error(`Google Drive chunk upload failed (${res.status}): ${data.error?.message || ''}`);
      const retryable = res.status === 499 || res.status === 408 || res.status === 429 || res.status >= 500;
      lastErr.retryable = retryable;
      if (!retryable || attempt >= maxAttempts || !rawBytes) throw lastErr;
    } else if (attempt >= maxAttempts || !rawBytes) {
      const err = lastErr || new Error('Google Drive chunk upload network error');
      err.retryable = true;
      throw err;
    }

    // Backoff & query Google's committed byte offset before retrying
    await new Promise((r) => setTimeout(r, attempt * 600));
    try {
      const probe = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Length': '0',
          'Content-Range': `bytes */${totalSize}`,
        },
      });
      if (probe.ok) {
        const pd = await probe.json().catch(() => ({}));
        return {
          partNumber: Number(partNumber),
          etag: pd.id || `gd-part-${partNumber}`,
          itemId: pd.id || '',
        };
      }
      if (probe.status === 308) {
        const rangeHdr = probe.headers.get('Range') || probe.headers.get('range') || '';
        const m = rangeHdr.match(/bytes=0-(\d+)/i);
        if (m) {
          const ackedEnd = Number(m[1]);
          if (ackedEnd >= end) {
            return { partNumber: Number(partNumber), etag: `gd-part-${partNumber}`, itemId: '' };
          }
          if (ackedEnd >= start) {
            curStart = ackedEnd + 1;
            curBody = rawBytes.subarray(curStart - start);
          }
        }
      }
    } catch {
      // Ignore probe error and retry full chunk
    }
  }
  throw lastErr || new Error('Google Drive chunk upload failed');
}

export async function abortResumableUpload({ uploadUrl }) {
  if (!uploadUrl) return;
  await fetch(uploadUrl, { method: 'DELETE' }).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.clientId || !cfg.clientSecret || !cfg.refreshToken) {
    return { ok: false, message: '请填写 Google Drive Client ID、Client Secret 和 Refresh Token' };
  }
  const token = await getAccessToken(cfg);
  const targetId = String(cfg.folderId || cfg.driveId || '').trim();
  if (channel.type === 'gdrive_shared') {
    if (!targetId) return { ok: false, message: '请填写谷歌共享云端硬盘 ID（或共享盘内的子文件夹 ID）' };
    const fRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetId)}?supportsAllDrives=true&fields=id,name,driveId`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const fData = await fRes.json().catch(() => ({}));
    if (fRes.ok && fData.id) {
      return { ok: true, message: `谷歌共享云端硬盘「${fData.name || targetId}」连接正常` };
    }
    const dRes = await fetch(
      `https://www.googleapis.com/drive/v3/drives/${encodeURIComponent(targetId)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const dData = await dRes.json().catch(() => ({}));
    if (dRes.ok && dData.id) {
      return { ok: true, message: `谷歌共享云端硬盘「${dData.name || targetId}」连接正常` };
    }
    return { ok: false, message: `谷歌共享云端硬盘连接失败 (${fRes.status}): ${fData.error?.message || dData.error?.message || '请检查共享盘 ID 与账号权限'}` };
  }

  const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, message: `Google Drive 连接失败 (${res.status}): ${data.error?.message || ''}` };
  return { ok: true, message: `Google Drive (${data.user?.emailAddress || 'OK'}) 连接正常` };
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  const token = await getAccessToken(cfg);
  const rootId = String(cfg.folderId || cfg.driveId || 'root').trim() || 'root';
  const out = [];
  const queue = [{ parentId: rootId, relPrefix: '' }];

  while (queue.length && out.length < maxItems) {
    const { parentId, relPrefix } = queue.shift();
    let pageToken = '';
    do {
      const q = `'${parentId.replace(/'/g, "\\'")}' in parents and trashed = false`;
      const qs = new URLSearchParams({
        q,
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
        pageSize: '200',
        fields: 'nextPageToken,files(id,name,mimeType,size)',
      });
      if (channel.type === 'gdrive_shared' && cfg.driveId) {
        qs.set('corpora', 'drive');
        qs.set('driveId', String(cfg.driveId).trim());
      }
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(`https://www.googleapis.com/drive/v3/files?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Google Drive 扫描失败 (${res.status}): ${data.error?.message || ''}`);
      for (const f of data.files || []) {
        if (!f.id || !f.name) continue;
        const relPath = relPrefix ? `${relPrefix}/${f.name}` : f.name;
        if (f.mimeType === 'application/vnd.google-apps.folder') {
          queue.push({ parentId: f.id, relPrefix: relPath });
        } else {
          out.push({
            path: relPath,
            name: f.name,
            size: Number(f.size || 0),
            mimeType: f.mimeType || '',
            storageKey: f.id,
            meta: { name: f.name },
          });
          if (out.length >= maxItems) break;
        }
      }
      pageToken = data.nextPageToken || '';
    } while (pageToken && out.length < maxItems);
  }
  return out;
}

export async function renameFile({ channel, storageKey, meta, newName }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !storageKey) return null;
  const token = await getAccessToken(cfg);
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(storageKey)}?supportsAllDrives=true&fields=id,name`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google Drive 重命名失败 (${res.status}): ${data.error?.message || ''}`);
  return { storageKey, meta: { ...(meta || {}), name: newName } };
}

function buildGDriveSearchUrl(channel, cfg, q) {
  const qs = new URLSearchParams({
    q,
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    fields: 'files(id,parents)',
  });
  if (channel.type === 'gdrive_shared' && cfg.driveId) {
    qs.set('corpora', 'drive');
    qs.set('driveId', String(cfg.driveId).trim());
  }
  return `https://www.googleapis.com/drive/v3/files?${qs.toString()}`;
}

async function ensureGDriveFolderPath(channel, cfg, token, relParts = [], createMissing = true) {
  let parentId = String(cfg.folderId || cfg.driveId || 'root').trim() || 'root';
  for (const part of relParts) {
    if (!part) continue;
    const q = `'${parentId.replace(/'/g, "\\'")}' in parents and name='${part.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const listRes = await fetch(buildGDriveSearchUrl(channel, cfg, q), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const listData = await listRes.json().catch(() => ({}));
    if (listData.files?.[0]?.id) {
      parentId = listData.files[0].id;
      continue;
    }
    if (!createMissing) return null;
    const mkRes = await fetch('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: part, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
    });
    const mkData = await mkRes.json().catch(() => ({}));
    if (!mkRes.ok || !mkData.id) throw new Error(`Google Drive 创建目录失败 (${mkRes.status})`);
    parentId = mkData.id;
  }
  return parentId;
}

export async function moveFile({ channel, storageKey, meta, targetRelParts = [] }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !storageKey) return null;
  const token = await getAccessToken(cfg);
  const parentId = await ensureGDriveFolderPath(channel, cfg, token, targetRelParts, true);
  const infoRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(storageKey)}?supportsAllDrives=true&fields=parents`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const info = await infoRes.json().catch(() => ({}));
  const removeParents = (info.parents || []).join(',');
  const mvRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(storageKey)}?supportsAllDrives=true&addParents=${encodeURIComponent(parentId)}${removeParents ? `&removeParents=${encodeURIComponent(removeParents)}` : ''}`,
    { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' }
  );
  if (!mvRes.ok) throw new Error(`Google Drive 移动失败 (${mvRes.status})`);
  return { storageKey, meta };
}

export async function createFolder({ channel, relParts = [] }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !relParts.length) return null;
  const token = await getAccessToken(cfg);
  const id = await ensureGDriveFolderPath(channel, cfg, token, relParts, true);
  return { ok: true, id };
}

export async function moveFolder({ channel, oldRelParts = [], newRelParts = [] }) {
  const cfg = channel.config;
  if (!cfg.refreshToken || !oldRelParts.length || !newRelParts.length) return null;
  const token = await getAccessToken(cfg);
  const folderId = await ensureGDriveFolderPath(channel, cfg, token, oldRelParts, false);
  if (!folderId) return null;
  const newParentId = await ensureGDriveFolderPath(channel, cfg, token, newRelParts.slice(0, -1), true);
  const newName = newRelParts[newRelParts.length - 1];
  const infoRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?supportsAllDrives=true&fields=parents`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const info = await infoRes.json().catch(() => ({}));
  const removeParents = (info.parents || []).filter((p) => p !== newParentId).join(',');
  const addParam = (info.parents || []).includes(newParentId) ? '' : `&addParents=${encodeURIComponent(newParentId)}`;
  const remParam = removeParents ? `&removeParents=${encodeURIComponent(removeParents)}` : '';
  const mvRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?supportsAllDrives=true${addParam}${remParam}`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName }),
    }
  );
  if (!mvRes.ok) throw new Error(`Google Drive 移动文件夹失败 (${mvRes.status})`);
  return { ok: true, idBased: true };
}
