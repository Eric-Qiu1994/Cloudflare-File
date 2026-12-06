import { toHex } from '../utils.js';

const encoder = new TextEncoder();

async function sha256Hex(data) {
  const buf = typeof data === 'string' ? encoder.encode(data) : data;
  return toHex(await crypto.subtle.digest('SHA-256', buf));
}

async function hmacSha256(keyBytes, data) {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data)));
}

function encodeS3Path(path) {
  return path
    .split('/')
    .map((seg) => encodeURIComponent(seg).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()))
    .join('/');
}

const VIRTUAL_HOSTED_TYPES = new Set(['oss', 'cos', 'obs']);

function buildS3Url(config, key, channelType = 's3') {
  const endpoint = String(config.endpoint || '').trim().replace(/\/+$/, '');
  const bucket = String(config.bucket || '').trim();
  const defaultPathStyle = !VIRTUAL_HOSTED_TYPES.has(channelType);
  const pathStyle = typeof config.pathStyle === 'boolean' ? config.pathStyle : defaultPathStyle;
  const cleanKey = key.replace(/^\/+/, '');
  if (pathStyle) {
    return new URL(`${endpoint}/${bucket}${cleanKey ? '/' + encodeS3Path(cleanKey) : ''}`);
  }
  const u = new URL(endpoint);
  if (!u.hostname.startsWith(`${bucket}.`)) {
    u.hostname = `${bucket}.${u.hostname}`;
  }
  u.pathname = cleanKey ? `/${encodeS3Path(cleanKey)}` : '/';
  return u;
}

export async function signS3Request({ method, url, region, accessKeyId, secretAccessKey, payloadHash, extraHeaders = {} }) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 's3';

  const headers = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...extraHeaders,
  };

  const sortedKeys = Object.keys(headers).map((k) => k.toLowerCase()).sort();
  const lowerMap = {};
  for (const [k, v] of Object.entries(headers)) lowerMap[k.toLowerCase()] = String(v).trim();

  const canonicalHeaders = sortedKeys.map((k) => `${k}:${lowerMap[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const queryParams = [...url.searchParams.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  const canonicalRequest = [
    method,
    url.pathname || '/',
    queryParams,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = await hmacSha256(encoder.encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, 'aws4_request');
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outHeaders = new Headers();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== 'host') outHeaders.set(k, v);
  }
  outHeaders.set('Authorization', authorization);
  return outHeaders;
}

export async function upload({ channel, key, bytes, mimeType }) {
  const cfg = channel.config;
  if (!cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) {
    throw new Error('S3 channel requires endpoint, bucket, accessKeyId, and secretAccessKey.');
  }
  const prefix = (cfg.prefix || '').replace(/^\/+|\/+$/g, '');
  const storageKey = prefix ? `${prefix}/${key}` : key;
  const url = buildS3Url(cfg, storageKey, channel.type);
  const payloadHash = await sha256Hex(bytes);
  const headers = await signS3Request({
    method: 'PUT',
    url,
    region: cfg.region || 'auto',
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash,
    extraHeaders: { 'content-type': mimeType || 'application/octet-stream' },
  });

  const res = await fetch(url.toString(), { method: 'PUT', headers, body: bytes });
  if (!res.ok) {
    throw new Error(`S3 upload failed (${res.status}): ${await res.text().catch(() => '')}`);
  }
  return { storageKey, meta: {} };
}

export async function download({ channel, storageKey, request }) {
  const cfg = channel.config;
  const url = buildS3Url(cfg, storageKey, channel.type);
  const emptyHash = await sha256Hex('');
  const extra = {};
  const range = request?.headers?.get('Range');
  if (range) extra.range = range;

  const headers = await signS3Request({
    method: 'GET',
    url,
    region: cfg.region || 'auto',
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash: emptyHash,
    extraHeaders: extra,
  });

  const res = await fetch(url.toString(), { method: 'GET', headers });
  if (res.status === 404) return null;
  if (!res.ok && res.status !== 206) {
    throw new Error(`S3 download failed (${res.status})`);
  }

  const outHeaders = {};
  if (res.headers.get('Content-Range')) outHeaders['Content-Range'] = res.headers.get('Content-Range');
  if (res.headers.get('Accept-Ranges')) outHeaders['Accept-Ranges'] = res.headers.get('Accept-Ranges');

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
  if (!cfg.endpoint || !cfg.bucket) return;
  const url = buildS3Url(cfg, storageKey, channel.type);
  const emptyHash = await sha256Hex('');
  const headers = await signS3Request({
    method: 'DELETE',
    url,
    region: cfg.region || 'auto',
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash: emptyHash,
  });
  await fetch(url.toString(), { method: 'DELETE', headers }).catch(() => {});
}

export async function initMultipart({ channel, key, mimeType }) {
  const cfg = channel.config;
  if (!cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) {
    throw new Error('S3 channel requires endpoint, bucket, accessKeyId, and secretAccessKey.');
  }
  const prefix = (cfg.prefix || '').replace(/^\/+|\/+$/g, '');
  const storageKey = prefix ? `${prefix}/${key}` : key;
  const url = buildS3Url(cfg, storageKey, channel.type);
  url.searchParams.set('uploads', '');
  const emptyHash = await sha256Hex('');
  const headers = await signS3Request({
    method: 'POST',
    url,
    region: cfg.region || 'auto',
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash: emptyHash,
    extraHeaders: { 'content-type': mimeType || 'application/octet-stream' },
  });
  const res = await fetch(url.toString(), { method: 'POST', headers });
  const xml = await res.text().catch(() => '');
  if (!res.ok) throw new Error(`S3 initiate multipart failed (${res.status}): ${xml.slice(0, 200)}`);
  const m = xml.match(/<UploadId>([^<]+)<\/UploadId>/);
  if (!m) throw new Error('S3 initiate multipart response missing UploadId.');
  return { uploadId: m[1], storageKey };
}

export async function uploadMultipartPart({ channel, storageKey, uploadId, partNumber, bytes }) {
  const cfg = channel.config;
  const url = buildS3Url(cfg, storageKey, channel.type);
  url.searchParams.set('partNumber', String(partNumber));
  url.searchParams.set('uploadId', uploadId);
  const payloadHash = await sha256Hex(bytes);
  const headers = await signS3Request({
    method: 'PUT',
    url,
    region: cfg.region || 'auto',
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash,
  });
  const res = await fetch(url.toString(), { method: 'PUT', headers, body: bytes });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const err = new Error(`S3 uploadPart failed (${res.status}): ${txt.slice(0, 160)}`);
    if (res.status === 404 || /NoSuchUpload/i.test(txt)) err.expired = true;
    throw err;
  }
  const etag = (res.headers.get('ETag') || res.headers.get('etag') || '').replace(/^"|"$/g, '');
  return { partNumber: Number(partNumber), etag };
}

export async function completeMultipart({ channel, storageKey, uploadId, parts }) {
  const cfg = channel.config;
  const url = buildS3Url(cfg, storageKey, channel.type);
  url.searchParams.set('uploadId', uploadId);
  const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
  const xml =
    '<CompleteMultipartUpload>' +
    sorted.map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>"${String(p.etag).replace(/"/g, '')}"</ETag></Part>`).join('') +
    '</CompleteMultipartUpload>';
  const payloadHash = await sha256Hex(xml);
  const headers = await signS3Request({
    method: 'POST',
    url,
    region: cfg.region || 'auto',
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash,
    extraHeaders: { 'content-type': 'application/xml' },
  });
  const res = await fetch(url.toString(), { method: 'POST', headers, body: xml });
  if (!res.ok) {
    throw new Error(`S3 complete multipart failed (${res.status}): ${(await res.text().catch(() => '')).slice(0, 200)}`);
  }
}

export async function abortMultipart({ channel, storageKey, uploadId }) {
  const cfg = channel.config;
  if (!cfg.endpoint || !cfg.bucket || !uploadId) return;
  const url = buildS3Url(cfg, storageKey, channel.type);
  url.searchParams.set('uploadId', uploadId);
  const emptyHash = await sha256Hex('');
  const headers = await signS3Request({
    method: 'DELETE',
    url,
    region: cfg.region || 'auto',
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash: emptyHash,
  });
  await fetch(url.toString(), { method: 'DELETE', headers }).catch(() => {});
}

export async function test({ channel }) {
  const cfg = channel.config;
  if (!cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) {
    return { ok: false, message: '请填写完整的 S3 endpoint、bucket、accessKeyId 和 secretAccessKey' };
  }
  const url = buildS3Url(cfg, '', channel.type);
  url.searchParams.set('list-type', '2');
  url.searchParams.set('max-keys', '1');
  const emptyHash = await sha256Hex('');
  const headers = await signS3Request({
    method: 'GET',
    url,
    region: cfg.region || 'auto',
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    payloadHash: emptyHash,
  });
  const res = await fetch(url.toString(), { method: 'GET', headers });
  const label = (channel.type || 's3').toUpperCase();
  if (!res.ok) return { ok: false, message: `${label} 连接失败 (${res.status})` };
  return { ok: true, message: `${label} 存储桶 ${cfg.bucket} 连接正常` };
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export async function listFiles({ channel, maxItems = 1000 }) {
  const cfg = channel.config;
  if (!cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) {
    throw new Error('S3 渠道配置不完整');
  }
  const prefix = (cfg.prefix || '').replace(/^\/+|\/+$/g, '');
  const listPrefix = prefix ? `${prefix}/` : '';
  const out = [];
  let token = '';
  const emptyHash = await sha256Hex('');

  while (out.length < maxItems) {
    const url = buildS3Url(cfg, '', channel.type);
    url.searchParams.set('list-type', '2');
    url.searchParams.set('max-keys', String(Math.min(1000, maxItems - out.length)));
    if (listPrefix) url.searchParams.set('prefix', listPrefix);
    if (token) url.searchParams.set('continuation-token', token);
    const headers = await signS3Request({
      method: 'GET',
      url,
      region: cfg.region || 'auto',
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
      payloadHash: emptyHash,
    });
    const res = await fetch(url.toString(), { method: 'GET', headers });
    if (!res.ok) throw new Error(`S3 列举文件失败 (${res.status})`);
    const xml = await res.text();
    const blocks = xml.match(/<Contents>[\s\S]*?<\/Contents>/g) || [];
    for (const blk of blocks) {
      const kMatch = blk.match(/<Key>([\s\S]*?)<\/Key>/);
      if (!kMatch) continue;
      const key = decodeXmlEntities(kMatch[1]);
      if (!key || key.endsWith('/')) continue;
      const sMatch = blk.match(/<Size>(\d+)<\/Size>/);
      const size = sMatch ? Number(sMatch[1]) : 0;
      const rel = listPrefix && key.startsWith(listPrefix) ? key.slice(listPrefix.length) : key;
      if (!rel) continue;
      const parts = rel.split('/').filter(Boolean);
      out.push({
        path: rel,
        name: parts[parts.length - 1],
        size,
        mimeType: '',
        storageKey: key,
        meta: {},
      });
      if (out.length >= maxItems) break;
    }
    const trunc = /<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(xml);
    const nextMatch = xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/);
    if (!trunc || !nextMatch) break;
    token = decodeXmlEntities(nextMatch[1]);
  }
  return out;
}
