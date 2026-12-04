// 中国移动云盘 (139Yun / personal_new API)

import { toHex } from '../utils.js';

const DEFAULT_API_BASE = 'https://personal-kd-njs.yun.139.com/hcy';

function apiBase(cfg) {
  return String(cfg.apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, '');
}

function caiyunHeaders(cfg) {
  const raw = String(cfg.authorization || '').trim();
  const auth = /^Basic\s+/i.test(raw) ? raw : `Basic ${raw}`;
  return {
    Authorization: auth,
    'Content-Type': 'application/json',
    'x-yun-client-info': '1||9|5.10.0|chrome|120.0.0.0|||windows 10||zh-CN|||',
    'x-yun-api-version': 'v1',
  };
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  if (!cfg.authorization) throw new Error('中国移动云盘缺少 Authorization 密钥');
  const base = apiBase(cfg);
  const parentFileId = String(cfg.rootFolderId || '/').trim() || '/';
  const contentHash = toHex(await crypto.subtle.digest('SHA-256', bytes));

  const createRes = await fetch(`${base}/file/create`, {
    method: 'POST',
    headers: caiyunHeaders(cfg),
    body: JSON.stringify({
      parentFileId,
      name: key,
      type: 'file',
      size: bytes.byteLength,
      fileRenameMode: 'auto_rename',
      contentHash,
      contentHashAlgorithm: 'SHA256',
      partInfos: [{ partNumber: 1, partSize: bytes.byteLength }],
    }),
  });
  const created = await createRes.json().catch(() => ({}));
  const d = created.data || created;
  if (!createRes.ok || !d.fileId) {
    throw new Error(`移动云盘创建上传失败 (${createRes.status}): ${created.message || ''}`);
  }

  const uploadUrl = d.partInfos?.[0]?.uploadUrl;
  if (uploadUrl && !d.rapidUpload) {
    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType || 'application/octet-stream' },
      body: bytes,
    });
    if (!putRes.ok) throw new Error(`移动云盘数据写入失败 (${putRes.status})`);

    if (d.uploadId) {
      const compRes = await fetch(`${base}/file/complete`, {
        method: 'POST',
        headers: caiyunHeaders(cfg),
        body: JSON.stringify({ fileId: d.fileId, uploadId: d.uploadId, contentHash, contentHashAlgorithm: 'SHA256' }),
      });
      if (!compRes.ok) throw new Error(`移动云盘完成上传失败 (${compRes.status})`);
    }
  }

  return { storageKey: d.fileId, meta: {} };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const res = await fetch(`${apiBase(cfg)}/file/getDownloadUrl`, {
    method: 'POST',
    headers: caiyunHeaders(cfg),
    body: JSON.stringify({ fileId: storageKey }),
  });
  const data = await res.json().catch(() => ({}));
  const dlUrl = data.data?.url || data.url;
  if (!res.ok || !dlUrl) return null;

  const headers = {};
  const range = request?.headers?.get('Range');
  if (range) headers.Range = range;
  const fileRes = await fetch(dlUrl, { method: 'GET', headers, redirect: 'follow' });
  if (!fileRes.ok && fileRes.status !== 206) throw new Error(`移动云盘下载失败 (${fileRes.status})`);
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
  if (!cfg.authorization || !storageKey) return;
  await fetch(`${apiBase(cfg)}/recyclebin/batchTrash`, {
    method: 'POST',
    headers: caiyunHeaders(cfg),
    body: JSON.stringify({ fileIds: [storageKey] }),
  }).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.authorization) return { ok: false, message: '请填写移动云盘 Authorization（在 yun.139.com F12 抓包 Basic 后的密钥）' };
  const parentFileId = String(cfg.rootFolderId || '/').trim() || '/';
  const res = await fetch(`${apiBase(cfg)}/file/list`, {
    method: 'POST',
    headers: caiyunHeaders(cfg),
    body: JSON.stringify({ parentFileId, pageInfo: { pageSize: 1 } }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.success === false)) {
    return { ok: false, message: `移动云盘连接失败 (${res.status}): ${data.message || '请检查 Authorization 是否过期'}` };
  }
  return { ok: true, message: '中国移动云盘连接正常' };
}
