const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const BLOCKED_EXTENSIONS = new Set([
  'php', 'phtml', 'php3', 'php4', 'php5', 'php7', 'php8', 'phar',
  'htaccess', 'htpasswd', 'cgi', 'pl', 'py', 'sh', 'exe', 'bat',
  'cmd', 'vbs', 'jsp', 'asp', 'aspx', 'html', 'htm', 'svg',
]);

const MIME_MAP = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', ico: 'image/x-icon', bmp: 'image/bmp', avif: 'image/avif',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4',
  pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8',
  json: 'application/json; charset=utf-8', csv: 'text/csv; charset=utf-8',
  xml: 'application/xml', yaml: 'text/yaml', yml: 'text/yaml',
  zip: 'application/zip', gz: 'application/gzip', tar: 'application/x-tar',
  '7z': 'application/x-7z-compressed', rar: 'application/vnd.rar',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function nowIso() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export function toHex(buffer) {
  return [...new Uint8Array(buffer)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function fromHex(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function randomHex(byteLen = 16) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export function randomCode(len = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length];
  return out;
}

export function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

export async function hashPassword(password) {
  const salt = randomHex(16);
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: fromHex(salt), iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return `pbkdf2$${salt}$${toHex(bits)}`;
}

export async function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('pbkdf2$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: fromHex(salt), iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return timingSafeEqual(toHex(bits), expectedHex);
}

function base64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmacSign(secret, data) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return base64UrlEncode(new Uint8Array(sig));
}

export async function signToken(payload, secret, ttlSeconds = 86400 * 7) {
  const body = { ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const encoded = base64UrlEncode(encoder.encode(JSON.stringify(body)));
  const sig = await hmacSign(secret, encoded);
  return `${encoded}.${sig}`;
}

export async function verifyToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const idx = token.indexOf('.');
  if (idx <= 0) return null;
  const encoded = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = await hmacSign(secret, encoded);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(decoder.decode(base64UrlDecode(encoded)));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function getCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return '';
}

export function safeBaseName(filename) {
  const clean = String(filename || 'file').replace(/\\/g, '/').split('/').pop() || 'file';
  return clean.replace(/[\x00-\x1f]/g, '').trim() || 'file';
}

export function getExtension(filename) {
  const base = safeBaseName(filename);
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(idx + 1).toLowerCase() : '';
}

export function guessMimeType(filename, providedType = '') {
  if (providedType && providedType !== 'application/octet-stream') return providedType;
  const ext = getExtension(filename);
  return MIME_MAP[ext] || 'application/octet-stream';
}

export function generateSavedName(origName) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}_${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  const ext = getExtension(origName);
  return `${stamp}_${randomHex(4)}${ext ? '.' + ext : ''}`;
}

export function chooseObjectName(channel, origName, savedName) {
  return channel?.config?.keepOriginalName ? safeBaseName(origName) : savedName;
}

export function buildContentDisposition(origName, savedName, inline = false) {
  const mode = inline ? 'inline' : 'attachment';
  const ascii = origName.replace(/["\\]/g, '_').replace(/[^\x20-\x7E]/g, '_') || savedName;
  return `${mode}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(origName)}`;
}

export function parseMaxMb(raw, fallback = 100) {
  if (raw === '' || raw === null || raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n); // 0 = unlimited
}

export function validateUploadFile(origName, size, { maxMb = 100, allowedExt = '', blockedExt = null } = {}) {
  if (size <= 0) {
    return { status: 413, error: 'File size must be at least 1 byte.' };
  }
  if (maxMb > 0 && size > maxMb * 1024 * 1024) {
    return { status: 413, error: `File size must be between 1 byte and ${maxMb} MB.` };
  }
  const ext = getExtension(origName);
  if (blockedExt === null) {
    if (ext && BLOCKED_EXTENSIONS.has(ext)) {
      return { status: 400, error: 'File extension is not allowed.' };
    }
  } else if (String(blockedExt).trim() && ext) {
    const blocked = new Set(String(blockedExt).toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));
    if (blocked.has(ext)) {
      return { status: 400, error: `不允许上传 .${ext} 格式的文件` };
    }
  }
  const trimmed = String(allowedExt || '').trim();
  if (trimmed) {
    const allowed = new Set(trimmed.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));
    if (!ext || !allowed.has(ext)) {
      return { status: 400, error: 'File extension not in allowed list.' };
    }
  }
  return null;
}

export function maskChannelConfig(type, config) {
  const clone = { ...(config || {}) };
  for (const key of ['botToken', 'secretAccessKey', 'password', 'token', 'clientSecret', 'refreshToken', 'dirPassword', 'cookie', 'authorization', 'accessToken']) {
    if (clone[key]) {
      const val = String(clone[key]);
      clone[key] = val.length > 8 ? `${val.slice(0, 4)}****${val.slice(-4)}` : '********';
    }
  }
  return clone;
}
