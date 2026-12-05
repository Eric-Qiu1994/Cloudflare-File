import { getAllSettings } from './db.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Utf8(str) {
  const bytes = encoder.encode(String(str || ''));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function wrap76(b64) {
  const lines = [];
  for (let i = 0; i < b64.length; i += 76) lines.push(b64.slice(i, i + 76));
  return lines.join('\r\n');
}

function encodeHeaderUtf8(str) {
  const s = String(str || '').replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  return `=?UTF-8?B?${toBase64Utf8(s)}?=`;
}

export function isValidEmail(email) {
  const s = String(email || '').trim();
  return s.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export function maskEmail(email) {
  const s = String(email || '').trim();
  const at = s.indexOf('@');
  if (at <= 0) return s;
  const local = s.slice(0, at);
  const domain = s.slice(at);
  if (local.length <= 2) return local[0] + '*' + domain;
  return local.slice(0, 2) + '***' + local.slice(-1) + domain;
}

class SmtpClient {
  constructor(socket) {
    this.socket = socket;
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
    this.buf = '';
  }

  async readLine() {
    while (true) {
      const idx = this.buf.indexOf('\n');
      if (idx !== -1) {
        const line = this.buf.slice(0, idx).replace(/\r$/, '');
        this.buf = this.buf.slice(idx + 1);
        return line;
      }
      const { value, done } = await this.reader.read();
      if (done) throw new Error('SMTP 连接被远端提前关闭');
      this.buf += decoder.decode(value, { stream: true });
    }
  }

  async readResponse() {
    const lines = [];
    while (true) {
      const line = await this.readLine();
      lines.push(line);
      if (/^\d{3} /.test(line) || line.length === 3) {
        const code = Number(line.slice(0, 3)) || 0;
        return { code, message: lines.join('\n') };
      }
    }
  }

  async send(cmd) {
    await this.writer.write(encoder.encode(cmd + '\r\n'));
  }

  async command(cmd, expectCodes) {
    await this.send(cmd);
    const res = await this.readResponse();
    if (expectCodes && !expectCodes.includes(res.code)) {
      throw new Error(`SMTP 错误 (${res.code}): ${res.message}`);
    }
    return res;
  }

  async upgradeStartTls() {
    try { this.reader.releaseLock(); } catch {}
    try { this.writer.releaseLock(); } catch {}
    this.socket = this.socket.startTls();
    this.reader = this.socket.readable.getReader();
    this.writer = this.socket.writable.getWriter();
    this.buf = '';
  }

  async close() {
    try { this.reader.releaseLock(); } catch {}
    try { this.writer.releaseLock(); } catch {}
    try { await this.socket.close(); } catch {}
  }
}

function normalizeSmtpHost(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/^smtps?:\/\//i, '').replace(/\/.*$/, '');
  const colonIdx = s.lastIndexOf(':');
  if (colonIdx > 0 && /^\d+$/.test(s.slice(colonIdx + 1))) {
    s = s.slice(0, colonIdx);
  }
  return s.trim();
}

export async function getSmtpConfig(db, override = null) {
  const s = await getAllSettings(db);
  const o = override && typeof override === 'object' ? override : {};
  const rawPass = o.smtp_pass !== undefined ? String(o.smtp_pass) : '';
  const pass = rawPass && !rawPass.includes('****') ? rawPass : String(s.smtp_pass || '');
  const host = normalizeSmtpHost(o.smtp_host !== undefined ? o.smtp_host : s.smtp_host);
  const port = Math.max(1, Math.min(65535, Number(o.smtp_port !== undefined ? o.smtp_port : s.smtp_port) || 465));
  const rawSec = o.smtp_secure !== undefined ? o.smtp_secure : s.smtp_secure;
  const secure = ['ssl', 'starttls', 'none'].includes(rawSec) ? rawSec : 'ssl';
  const user = String(o.smtp_user !== undefined ? o.smtp_user : (s.smtp_user || '')).trim();
  const from = String((o.smtp_from !== undefined ? o.smtp_from : s.smtp_from) || user).trim();
  const fromName = String((o.smtp_from_name !== undefined ? o.smtp_from_name : s.smtp_from_name) || s.site_title || 'Cloudflare-File').trim();
  return {
    enabled: o.forceEnabled ? true : s.smtp_enabled === '1',
    host,
    port,
    secure,
    user,
    pass,
    from,
    fromName,
    siteTitle: String(s.site_title || 'Cloudflare-File 私有云盘').trim(),
  };
}

export async function sendMail({ db, env, to, subject, html, overrideConfig = null }) {
  const cfg = await getSmtpConfig(db, overrideConfig);
  if (!cfg.enabled) {
    throw new Error('管理员尚未开启 SMTP 邮件服务，请在系统设置中配置并启用 SMTP');
  }
  if (!cfg.host || !cfg.from) {
    throw new Error('SMTP 配置不完整（请填写服务器地址、用户名与发件人邮箱）');
  }
  if (cfg.port === 25) {
    throw new Error('Cloudflare Workers 禁止外连 25 端口，请将 SMTP 端口改为 465（SSL/TLS，推荐）或 587（STARTTLS）');
  }
  if (!isValidEmail(to)) {
    throw new Error('收件人邮箱格式不正确');
  }

  // Allow deterministic unit testing outside Cloudflare Workers runtime
  if (typeof env?.__MAIL_SENDER === 'function') {
    await env.__MAIL_SENDER({ config: cfg, to, subject, html });
    return { ok: true };
  }

  let connectFn;
  try {
    const mod = await import('cloudflare:sockets');
    connectFn = mod.connect;
  } catch {
    throw new Error('当前运行环境不支持 cloudflare:sockets，请部署到 Cloudflare Workers 后使用 SMTP 发信');
  }

  const secureTransport = cfg.secure === 'ssl' ? 'on' : (cfg.secure === 'starttls' ? 'starttls' : 'off');
  const socket = connectFn({ hostname: cfg.host, port: cfg.port }, { secureTransport });
  const client = new SmtpClient(socket);

  try {
    const banner = await client.readResponse();
    if (banner.code !== 220) {
      throw new Error(`SMTP 服务器拒绝连接 (${banner.code}): ${banner.message}`);
    }

    await client.command('EHLO cloudflare-file.local', [250]);

    if (cfg.secure === 'starttls') {
      await client.command('STARTTLS', [220]);
      await client.upgradeStartTls();
      await client.command('EHLO cloudflare-file.local', [250]);
    }

    if (cfg.user && cfg.pass) {
      const authRes = await client.command('AUTH LOGIN');
      if (authRes.code === 334) {
        await client.command(toBase64Utf8(cfg.user), [334]);
        await client.command(toBase64Utf8(cfg.pass), [235]);
      } else {
        const plain = toBase64Utf8(`\0${cfg.user}\0${cfg.pass}`);
        await client.command(`AUTH PLAIN ${plain}`, [235]);
      }
    }

    await client.command(`MAIL FROM:<${cfg.from}>`, [250]);
    await client.command(`RCPT TO:<${to}>`, [250, 251]);
    await client.command('DATA', [354]);

    const fromHeader = cfg.fromName ? `${encodeHeaderUtf8(cfg.fromName)} <${cfg.from}>` : `<${cfg.from}>`;
    const bodyB64 = wrap76(toBase64Utf8(html));
    const rawMsg = [
      `From: ${fromHeader}`,
      `To: <${to}>`,
      `Subject: ${encodeHeaderUtf8(subject)}`,
      `Date: ${new Date().toUTCString()}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      bodyB64,
      '.',
    ].join('\r\n');

    await client.send(rawMsg);
    const dataRes = await client.readResponse();
    if (dataRes.code !== 250) {
      throw new Error(`SMTP 投递失败 (${dataRes.code}): ${dataRes.message}`);
    }

    try { await client.command('QUIT'); } catch {}
    return { ok: true };
  } finally {
    await client.close();
  }
}
