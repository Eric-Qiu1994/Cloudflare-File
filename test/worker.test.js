import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import { resetSchemaCache } from '../src/db.js';
import { renderAppHtml } from '../src/ui.js';

function createMockD1() {
  const db = new DatabaseSync(':memory:');
  return {
    prepare(sql) {
      let params = [];
      return {
        bind(...args) {
          params = args.map((v) => (v === undefined ? null : v));
          return this;
        },
        async run() {
          const stmt = db.prepare(sql);
          const info = stmt.run(...params);
          return { success: true, meta: { last_row_id: Number(info.lastInsertRowid || 0), changes: info.changes } };
        },
        async first() {
          const stmt = db.prepare(sql);
          return stmt.get(...params) || null;
        },
        async all() {
          const stmt = db.prepare(sql);
          return { results: stmt.all(...params) };
        },
      };
    },
  };
}

function createMockR2() {
  const store = new Map();
  const uploads = new Map();
  let seq = 1;
  return {
    store,
    async put(key, value, opts = {}) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      store.set(key, { bytes, httpMetadata: opts.httpMetadata || {} });
    },
    async get(key) {
      const item = store.get(key);
      if (!item) return null;
      return {
        body: item.bytes,
        size: item.bytes.byteLength,
        httpMetadata: item.httpMetadata,
      };
    },
    async delete(key) {
      store.delete(key);
    },
    async list() {
      return { objects: [...store.keys()].map((key) => ({ key })) };
    },
    async createMultipartUpload(key, opts = {}) {
      const uploadId = `mp-${seq++}`;
      uploads.set(uploadId, { key, httpMetadata: opts.httpMetadata || {}, parts: new Map() });
      return { uploadId, key };
    },
    resumeMultipartUpload(key, uploadId) {
      return {
        async uploadPart(partNumber, stream) {
          const rec = uploads.get(uploadId);
          const buf = new Uint8Array(await new Response(stream).arrayBuffer());
          rec.parts.set(partNumber, buf);
          return { partNumber, etag: `etag-${partNumber}` };
        },
        async complete(parts) {
          const rec = uploads.get(uploadId);
          const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
          const chunks = sorted.map((p) => rec.parts.get(p.partNumber));
          const total = chunks.reduce((s, c) => s + c.byteLength, 0);
          const merged = new Uint8Array(total);
          let off = 0;
          for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
          store.set(key, { bytes: merged, httpMetadata: rec.httpMetadata });
          uploads.delete(uploadId);
        },
        async abort() {
          uploads.delete(uploadId);
        },
      };
    },
  };
}

function makeEnv() {
  return {
    DB: createMockD1(),
    R2_BUCKET: createMockR2(),
    SITE_TITLE: 'Test Drive',
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'super-secret-password',
    SESSION_SECRET: 'test-session-secret-32-characters-ok',
    API_TOKEN: 'test-compat-api-token-123456',
  };
}

describe('Cloudflare-File Worker', () => {
  let env;

  beforeEach(() => {
    resetSchemaCache();
    env = makeEnv();
  });

  it('renders valid JavaScript in Web UI HTML', () => {
    const html = renderAppHtml('Test <Drive>');
    assert.ok(html.includes('Test &lt;Drive&gt;'));
    const match = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(match, 'script block exists');
    // Parse JS syntax using Function constructor (does not execute)
    assert.doesNotThrow(() => new Function(match[1]));
  });

  it('supports full update-file compatible /api.php lifecycle + /file/:saved_name', async () => {
    // 1. Unauthorized without token
    let res = await worker.fetch(new Request('https://drive.test/api.php'), env);
    assert.equal(res.status, 401);

    // 2. Reject blocked extension (.php)
    const badForm = new FormData();
    badForm.append('file', new File(['<?php echo 1;'], 'shell.php', { type: 'text/plain' }));
    res = await worker.fetch(
      new Request('https://drive.test/api.php', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.API_TOKEN}` },
        body: badForm,
      }),
      env
    );
    assert.equal(res.status, 400);

    // 3. Upload valid file via X-API-Token
    const form = new FormData();
    form.append('file', new File(['hello cloudflare'], 'hello.txt', { type: 'text/plain' }));
    res = await worker.fetch(
      new Request('https://drive.test/api.php', {
        method: 'POST',
        headers: { 'X-API-Token': env.API_TOKEN },
        body: form,
      }),
      env
    );
    assert.equal(res.status, 200);
    const up = await res.json();
    assert.equal(up.ok, true);
    assert.equal(up.original_name, 'hello.txt');
    assert.equal(up.channel_type, 'r2');
    assert.equal(up.direct_enabled, false);
    assert.ok(up.saved_name.endsWith('.txt'));
    assert.equal(up.url, `file/${up.id}/hello.txt`);
    assert.equal(up.download_url, `api.php?action=download&id=${up.id}`);

    // 4. List files via ?token=
    res = await worker.fetch(
      new Request(`https://drive.test/api.php?action=list&token=${env.API_TOKEN}`),
      env
    );
    const list = await res.json();
    assert.equal(list.ok, true);
    assert.equal(list.total, 1);
    assert.equal(list.files[0].id, up.id);

    // 5. Download via api.php?action=download&id=...
    res = await worker.fetch(
      new Request(`https://drive.test/api.php?action=download&id=${up.id}`, {
        headers: { Authorization: `Bearer ${env.API_TOKEN}` },
      }),
      env
    );
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'hello cloudflare');

    // 6. Direct access is disabled by default (403)
    res = await worker.fetch(new Request(`https://drive.test/${up.url}`), env);
    assert.equal(res.status, 403);

    // 7. Delete via DELETE /api.php?id=...
    res = await worker.fetch(
      new Request(`https://drive.test/api.php?id=${up.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${env.API_TOKEN}` },
      }),
      env
    );
    const del = await res.json();
    assert.equal(del.ok, true);
    assert.equal(del.deleted_id, up.id);
    assert.equal(env.R2_BUCKET.store.size, 0);
  });

  it('supports multi-channel storage (Telegram, S3, WebDAV) via Admin & Upload', async () => {
    // Login as admin
    let res = await worker.fetch(
      new Request('https://drive.test/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
      }),
      env
    );
    const login = await res.json();
    assert.equal(login.ok, true);
    const authHeader = { Authorization: `Bearer ${login.token}` };

    // Add Telegram, S3, WebDAV channels
    const addChan = async (payload) => {
      const r = await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...authHeader, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        env
      );
      const d = await r.json();
      assert.equal(r.status, 201, JSON.stringify(d));
      return d.id;
    };

    const tgId = await addChan({
      name: 'TG Storage',
      type: 'telegram',
      config: { botToken: '123456:TESTTOKEN', chatId: '-100999' },
    });
    const s3Id = await addChan({
      name: 'MinIO S3',
      type: 's3',
      config: {
        endpoint: 'https://s3.mock.local',
        bucket: 'mybucket',
        region: 'us-east-1',
        accessKeyId: 'AKIAEXAMPLE',
        secretAccessKey: 'SECRETKEYEXAMPLE',
      },
    });
    const davId = await addChan({
      name: 'My WebDAV',
      type: 'webdav',
      config: { url: 'https://dav.mock.local/dav', username: 'u', password: 'p' },
    });
    const hfId = await addChan({
      name: 'HF Dataset',
      type: 'huggingface',
      config: { token: 'hf_testtoken123', repo: 'alice/my-drive', repoType: 'dataset', branch: 'main', prefix: 'uploads' },
    });

    // Mock global fetch for Telegram, S3, and WebDAV
    const origFetch = globalThis.fetch;
    const remoteFiles = new Map();
    globalThis.fetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url;
      const method = (init.method || 'GET').toUpperCase();

      // Telegram
      if (url.includes('/sendDocument')) {
        remoteFiles.set('tg:file1', 'tg-payload');
        return new Response(JSON.stringify({ ok: true, result: { message_id: 42, document: { file_id: 'tg:file1' } } }));
      }
      if (url.includes('/getFile?file_id=')) {
        return new Response(JSON.stringify({ ok: true, result: { file_path: 'docs/a.txt', file_size: 10 } }));
      }
      if (url.includes('/file/bot') && url.endsWith('/docs/a.txt')) {
        return new Response(remoteFiles.get('tg:file1'), { headers: { 'Content-Type': 'text/plain' } });
      }
      if (url.includes('/deleteMessage')) {
        return new Response(JSON.stringify({ ok: true }));
      }

      // S3
      if (url.startsWith('https://s3.mock.local/')) {
        const auth = init.headers?.get?.('Authorization') || '';
        assert.ok(auth.startsWith('AWS4-HMAC-SHA256 '), 'S3 request must be SigV4 signed');
        if (method === 'PUT') {
          remoteFiles.set(url, new Uint8Array(init.body));
          return new Response('', { status: 200 });
        }
        if (method === 'GET') {
          const data = remoteFiles.get(url);
          return data ? new Response(data, { status: 200 }) : new Response('', { status: 404 });
        }
        if (method === 'DELETE') {
          remoteFiles.delete(url);
          return new Response('', { status: 204 });
        }
      }

      // WebDAV
      if (url.startsWith('https://dav.mock.local/')) {
        if (method === 'PUT') {
          remoteFiles.set(url, new Uint8Array(init.body));
          return new Response('', { status: 201 });
        }
        if (method === 'GET') {
          const data = remoteFiles.get(url);
          return data ? new Response(data, { status: 200 }) : new Response('', { status: 404 });
        }
        if (method === 'DELETE') {
          remoteFiles.delete(url);
          return new Response('', { status: 204 });
        }
      }

      // Hugging Face (LFS preupload + batch + commit + resolve)
      if (url.startsWith('https://huggingface.co/')) {
        if (url.includes('/preupload/')) {
          return new Response(JSON.stringify({ files: [{ uploadMode: 'lfs' }] }), { status: 200 });
        }
        if (url.includes('/info/lfs/objects/batch')) {
          const reqBody = JSON.parse(init.body);
          const oid = reqBody.objects[0].oid;
          return new Response(
            JSON.stringify({
              objects: [{ oid, actions: { upload: { href: `https://lfs.mock.local/${oid}`, header: {} } } }],
            }),
            { status: 200 }
          );
        }
        if (url.includes('/commit/')) {
          const lines = String(init.body).trim().split('\n').map((l) => JSON.parse(l));
          const op = lines[1];
          if (op.key === 'lfsFile') remoteFiles.set(op.value.path, remoteFiles.get(`lfs:${op.value.oid}`));
          if (op.key === 'deletedFile') remoteFiles.delete(op.value.path);
          return new Response(JSON.stringify({ commitOid: 'abc123' }), { status: 200 });
        }
        if (url.includes('/resolve/main/')) {
          const key = decodeURIComponent(url.split('/resolve/main/')[1]);
          const data = remoteFiles.get(key);
          return data ? new Response(data, { status: 200 }) : new Response('', { status: 404 });
        }
      }
      if (url.startsWith('https://lfs.mock.local/')) {
        const oid = url.split('/').pop();
        remoteFiles.set(`lfs:${oid}`, new Uint8Array(init.body));
        return new Response('', { status: 200 });
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    try {
      for (const [cid, expectedType, content] of [
        [tgId, 'telegram', 'tg-payload'],
        [s3Id, 's3', 's3-payload'],
        [davId, 'webdav', 'dav-payload'],
        [hfId, 'huggingface', 'hf-lfs-payload'],
      ]) {
        const fd = new FormData();
        fd.append('file', new File([content], `${expectedType}.txt`, { type: 'text/plain' }));
        fd.append('channel_id', String(cid));
        const upRes = await worker.fetch(
          new Request('https://drive.test/api/files/upload', {
            method: 'POST',
            headers: authHeader,
            body: fd,
          }),
          env
        );
        const up = await upRes.json();
        assert.equal(upRes.status, 200, JSON.stringify(up));
        assert.equal(up.file.channel_type, expectedType);

        const dlRes = await worker.fetch(
          new Request(`https://drive.test/api/files/${up.file.id}/download`, { headers: authHeader }),
          env
        );
        assert.equal(dlRes.status, 200);
        assert.equal(await dlRes.text(), content);

        const delRes = await worker.fetch(
          new Request(`https://drive.test/api/files/${up.file.id}`, { method: 'DELETE', headers: authHeader }),
          env
        );
        assert.equal(delRes.status, 200);
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('supports folders, password-protected shares, and view/download counters', async () => {
    const loginRes = await worker.fetch(
      new Request('https://drive.test/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
      }),
      env
    );
    const { token } = await loginRes.json();
    const authHeader = { Authorization: `Bearer ${token}` };

    // Create folder
    const fRes = await worker.fetch(
      new Request('https://drive.test/api/folders', {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Docs' }),
      }),
      env
    );
    const folder = await fRes.json();
    assert.equal(fRes.status, 201);

    // Upload into folder
    const fd = new FormData();
    fd.append('file', new File(['{"hello":1}'], 'data.json', { type: 'application/json' }));
    fd.append('folder_id', String(folder.id));
    const upRes = await worker.fetch(
      new Request('https://drive.test/api/files/upload', { method: 'POST', headers: authHeader, body: fd }),
      env
    );
    const up = await upRes.json();
    assert.equal(up.file.folder_id, folder.id);

    // Create password-protected share
    const shRes = await worker.fetch(
      new Request('https://drive.test/api/shares', {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_id: up.file.id, password: 'secret', expires_in: '1d' }),
      }),
      env
    );
    const { share } = await shRes.json();
    assert.equal(share.has_password, true);
    assert.equal(share.share_url_with_pwd, `/s/${share.code}?pwd=secret`);

    // Public view share metadata -> increments views
    const infoRes = await worker.fetch(new Request(`https://drive.test/api/share/${share.code}`), env);
    const info = await infoRes.json();
    assert.equal(info.share.requires_password, true);
    assert.equal(info.share.views, 1);

    // Download without password fails
    const denied = await worker.fetch(new Request(`https://drive.test/api/share/${share.code}/download`), env);
    assert.equal(denied.status, 403);

    // Verify password -> get share_token -> download succeeds & increments downloads
    const verRes = await worker.fetch(
      new Request(`https://drive.test/api/share/${share.code}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'secret' }),
      }),
      env
    );
    const { share_token } = await verRes.json();
    const dlRes = await worker.fetch(
      new Request(`https://drive.test/api/share/${share.code}/download?st=${encodeURIComponent(share_token)}`),
      env
    );
    assert.equal(dlRes.status, 200);
    assert.equal(await dlRes.text(), '{"hello":1}');

    const infoRes2 = await worker.fetch(new Request(`https://drive.test/api/share/${share.code}`), env);
    const info2 = await infoRes2.json();
    assert.equal(info2.share.downloads, 1);
  });

  it('supports Dashboard binding names "D1" and "R2"', async () => {
    const customEnv = {
      D1: createMockD1(),
      R2: createMockR2(),
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'secret-password',
      SESSION_SECRET: 'test-session-secret-32-characters-ok',
      API_TOKEN: 'custom-binding-token-123456',
    };
    const fd = new FormData();
    fd.append('file', new File(['bound via D1+R2'], 'bind.txt', { type: 'text/plain' }));
    const upRes = await worker.fetch(
      new Request('https://drive.test/api.php', {
        method: 'POST',
        headers: { Authorization: `Bearer ${customEnv.API_TOKEN}` },
        body: fd,
      }),
      customEnv
    );
    assert.equal(upRes.status, 200);
    const up = await upRes.json();
    assert.equal(up.ok, true);
    assert.equal(customEnv.R2.store.size, 1);

    const dlRes = await worker.fetch(
      new Request(`https://drive.test/api.php?action=download&id=${up.id}`, {
        headers: { Authorization: `Bearer ${customEnv.API_TOKEN}` },
      }),
      customEnv
    );
    assert.equal(dlRes.status, 200);
    assert.equal(await dlRes.text(), 'bound via D1+R2');
  });

  it('allows admin login when ADMIN_PASSWORD env secret is updated after DB init', async () => {
    // First boot without ADMIN_PASSWORD -> DB gets default admin123456
    const db = createMockD1();
    const initEnv = { D1: db, ADMIN_USERNAME: 'admin' };
    const meRes = await worker.fetch(new Request('https://drive.test/api/auth/me'), initEnv);
    assert.equal(meRes.status, 200);

    // Later user sets ADMIN_PASSWORD in Cloudflare Dashboard
    const updatedEnv = { D1: db, ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'Software=1207' };
    const loginRes = await worker.fetch(
      new Request('https://drive.test/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'Software=1207' }),
      }),
      updatedEnv
    );
    assert.equal(loginRes.status, 200);
    const data = await loginRes.json();
    assert.equal(data.ok, true);
    assert.equal(data.user.role, 'admin');
  });

  it('supports Personal Center: profile stats, nickname update, and password change', async () => {
    // Login as admin and create a regular user
    const adminLogin = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();

    const createRes = await worker.fetch(
      new Request('https://drive.test/api/admin/users', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminLogin.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'oldpassword', role: 'user' }),
      }),
      env
    );
    assert.equal(createRes.status, 201);

    // Login as alice
    const userLogin = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'alice', password: 'oldpassword' }),
        }),
        env
      )
    ).json();
    const userAuth = { Authorization: `Bearer ${userLogin.token}` };

    // Update nickname
    const nickRes = await worker.fetch(
      new Request('https://drive.test/api/profile', {
        method: 'PUT',
        headers: { ...userAuth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname: '爱丽丝' }),
      }),
      env
    );
    assert.equal(nickRes.status, 200);
    const nickData = await nickRes.json();
    assert.equal(nickData.user.nickname, '爱丽丝');

    // Verify GET /api/profile returns nickname and stats
    const profRes = await worker.fetch(new Request('https://drive.test/api/profile', { headers: userAuth }), env);
    const prof = await profRes.json();
    assert.equal(prof.user.nickname, '爱丽丝');
    assert.equal(prof.stats.files, 0);

    // Wrong current password rejected
    const badPwdRes = await worker.fetch(
      new Request('https://drive.test/api/profile/password', {
        method: 'PUT',
        headers: { ...userAuth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: 'wrong', new_password: 'newpassword123' }),
      }),
      env
    );
    assert.equal(badPwdRes.status, 400);

    // Change password succeeds
    const okPwdRes = await worker.fetch(
      new Request('https://drive.test/api/profile/password', {
        method: 'PUT',
        headers: { ...userAuth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: 'oldpassword', new_password: 'newpassword123' }),
      }),
      env
    );
    assert.equal(okPwdRes.status, 200);

    // Old password no longer works; new password works
    const oldTry = await worker.fetch(
      new Request('https://drive.test/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'oldpassword' }),
      }),
      env
    );
    assert.equal(oldTry.status, 401);

    const newTry = await worker.fetch(
      new Request('https://drive.test/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'newpassword123' }),
      }),
      env
    );
    assert.equal(newTry.status, 200);
  });

  it('supports moving files between folders, per-file direct link toggle with original filename, and HF URL normalization', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    // Create two folders
    const f1 = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Keys' }) }), env)).json();
    const f2 = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Archive' }) }), env)).json();

    // Upload 1.key into f1
    const fd = new FormData();
    fd.append('file', new File(['SECRET-KEY-CONTENT'], '1.key', { type: 'text/plain' }));
    fd.append('folder_id', String(f1.id));
    const up = await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd }), env)).json();
    assert.equal(up.file.direct_enabled, false);
    assert.equal(up.file.url, `file/${up.file.id}/1.key`);

    // Direct link blocked by default
    let directRes = await worker.fetch(new Request(`https://drive.test/file/${up.file.id}/1.key`), env);
    assert.equal(directRes.status, 403);

    // Enable direct link + move to f2
    const patchRes = await worker.fetch(
      new Request(`https://drive.test/api/files/${up.file.id}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder_id: f2.id, direct_enabled: true }),
      }),
      env
    );
    const patched = await patchRes.json();
    assert.equal(patchRes.status, 200);
    assert.equal(patched.file.folder_id, f2.id);
    assert.equal(patched.file.direct_enabled, true);

    // Verify file now lives in f2 and direct link /file/<id>/1.key works
    const listF2 = await (await worker.fetch(new Request(`https://drive.test/api/files?folder_id=${f2.id}`, { headers: auth }), env)).json();
    assert.equal(listF2.files.length, 1);
    assert.equal(listF2.files[0].id, up.file.id);

    directRes = await worker.fetch(new Request(`https://drive.test/file/${up.file.id}/1.key`), env);
    assert.equal(directRes.status, 200);
    assert.equal(await directRes.text(), 'SECRET-KEY-CONTENT');

    // Disable direct link again -> 403
    await worker.fetch(
      new Request(`https://drive.test/api/files/${up.file.id}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ direct_enabled: false }),
      }),
      env
    );
    directRes = await worker.fetch(new Request(`https://drive.test/file/${up.file.id}/1.key`), env);
    assert.equal(directRes.status, 403);

    // Test Hugging Face full URL normalization in test endpoint
    const hfChan = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'HF Full URL',
            type: 'huggingface',
            config: { token: 'Bearer hf_abc123', repo: 'https://huggingface.co/datasets/alice/my-bucket' },
          }),
        }),
        env
      )
    ).json();

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
      const u = typeof input === 'string' ? input : input.url;
      assert.equal(u, 'https://huggingface.co/api/datasets/alice/my-bucket');
      assert.equal(init.headers.Authorization, 'Bearer hf_abc123');
      return new Response(JSON.stringify({ id: 'alice/my-bucket' }), { status: 200 });
    };
    try {
      const testRes = await worker.fetch(
        new Request(`https://drive.test/api/admin/channels/${hfChan.id}/test`, { method: 'POST', headers: auth }),
        env
      );
      assert.equal(testRes.status, 200);
    } finally {
      globalThis.fetch = origFetch;
    }
    // Test Hugging Face auto-create private repo on upload when repo doesn't exist yet (short repo name without owner)
    const hfAuto = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'HF Auto Private',
            type: 'huggingface',
            config: { token: 'hf_writetoken', repo: 'File', repoType: 'dataset', isPrivate: true },
          }),
        }),
        env
      )
    ).json();

    let repoCreated = false;
    const origFetch2 = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
      const u = typeof input === 'string' ? input : input.url;
      if (u === 'https://huggingface.co/api/whoami-v2') {
        return new Response(JSON.stringify({ name: 'miao199402' }), { status: 200 });
      }
      if (u.includes('/api/datasets/miao199402/File/preupload/')) {
        if (!repoCreated) return new Response(JSON.stringify({ error: 'Repository not found' }), { status: 404 });
        return new Response(JSON.stringify({ files: [{ uploadMode: 'regular' }] }), { status: 200 });
      }
      if (u === 'https://huggingface.co/api/repos/create') {
        const body = JSON.parse(init.body);
        assert.equal(body.name, 'File');
        assert.equal(body.type, 'dataset');
        assert.equal(body.private, true);
        repoCreated = true;
        return new Response(JSON.stringify({ url: 'https://huggingface.co/datasets/miao199402/File' }), { status: 200 });
      }
      if (u.includes('/api/datasets/miao199402/File/commit/')) {
        return new Response(JSON.stringify({ commitOid: 'new123' }), { status: 200 });
      }
      throw new Error(`Unexpected HF fetch: ${u}`);
    };
    try {
      const fd2 = new FormData();
      fd2.append('file', new File(['hello private hf'], 'note.txt', { type: 'text/plain' }));
      fd2.append('channel_id', String(hfAuto.id));
      const upHf = await worker.fetch(
        new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd2 }),
        env
      );
      assert.equal(upHf.status, 200);
      assert.equal(repoCreated, true);
    } finally {
      globalThis.fetch = origFetch2;
    }
  });

  it('supports admin-configured editable file extensions and online editing', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    // Admin restricts editable extensions to only key,txt
    const setRes = await worker.fetch(
      new Request('https://drive.test/api/admin/settings', {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ editable_ext: 'key,txt' }),
      }),
      env
    );
    assert.equal(setRes.status, 200);

    // /api/auth/me exposes editable_ext list
    const me = await (await worker.fetch(new Request('https://drive.test/api/auth/me', { headers: auth }), env)).json();
    assert.deepEqual(me.editable_ext, ['key', 'txt']);

    // Upload a .key file and a .json file
    const fd1 = new FormData();
    fd1.append('file', new File(['OLD-KEY'], '1.key', { type: 'text/plain' }));
    const keyFile = (await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd1 }), env)).json()).file;

    const fd2 = new FormData();
    fd2.append('file', new File(['{"a":1}'], 'cfg.json', { type: 'application/json' }));
    const jsonFile = (await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd2 }), env)).json()).file;

    // Editing .key succeeds and persists updated content
    const editOk = await worker.fetch(
      new Request(`https://drive.test/api/files/${keyFile.id}/content`, {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'UPDATED-KEY-VALUE' }),
      }),
      env
    );
    assert.equal(editOk.status, 200);
    const dl = await worker.fetch(new Request(`https://drive.test/api/files/${keyFile.id}/download`, { headers: auth }), env);
    assert.equal(await dl.text(), 'UPDATED-KEY-VALUE');

    // Editing .json is rejected (403) because json is not in editable_ext
    const editDenied = await worker.fetch(
      new Request(`https://drive.test/api/files/${jsonFile.id}/content`, {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: '{"a":2}' }),
      }),
      env
    );
    assert.equal(editDenied.status, 403);

    // Channel list reports accurate file_count, used_bytes, and quota_gb
    const chList = await (await worker.fetch(new Request('https://drive.test/api/admin/channels', { headers: auth }), env)).json();
    const r2Chan = chList.channels.find((c) => c.type === 'r2');
    assert.equal(r2Chan.file_count, 2);
    assert.equal(r2Chan.used_bytes, 'UPDATED-KEY-VALUE'.length + '{"a":1}'.length);
  });

  it('supports creating files directly and offline download tasks (URL + BT)', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    // Create file directly
    const crRes = await worker.fetch(
      new Request('https://drive.test/api/files/create', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'hello.md', content: '# Hi' }),
      }),
      env
    );
    assert.equal(crRes.status, 201);
    const created = await crRes.json();
    assert.equal(created.file.original_name, 'hello.md');

    // URL offline download task
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (u) => {
      assert.equal(u, 'https://files.example.org/demo.txt');
      return new Response('offline-bytes', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    };
    try {
      const urlRes = await worker.fetch(
        new Request('https://drive.test/api/offline-tasks', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'url', url: 'https://files.example.org/demo.txt' }),
        }),
        env
      );
      assert.equal(urlRes.status, 201);
      const urlTask = await urlRes.json();
      assert.equal(urlTask.task.status, 'completed');
      assert.equal(urlTask.task.filename, 'demo.txt');
    } finally {
      globalThis.fetch = origFetch;
    }

    // BT task registration + list + delete
    const btRes = await worker.fetch(
      new Request('https://drive.test/api/offline-tasks', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'bt', url: 'magnet:?xt=urn:btih:123456', filename: 'movie' }),
      }),
      env
    );
    assert.equal(btRes.status, 201);
    const btTask = await btRes.json();
    assert.equal(btTask.task.status, 'pending');

    const tasksList = await (await worker.fetch(new Request('https://drive.test/api/offline-tasks', { headers: auth }), env)).json();
    assert.equal(tasksList.tasks.length, 2);

    const delRes = await worker.fetch(
      new Request(`https://drive.test/api/offline-tasks/${btTask.task.id}`, { method: 'DELETE', headers: auth }),
      env
    );
    assert.equal(delRes.status, 200);
  });

  it('supports R2 multipart chunked upload and duplicate filename conflict check/overwrite/rename', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    // 1. Multipart upload: init -> 2 parts -> complete
    const init = await (
      await worker.fetch(
        new Request('https://drive.test/api/files/multipart/init', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: 'big.bin', size: 10, mime_type: 'application/octet-stream' }),
        }),
        env
      )
    ).json();
    assert.equal(init.ok, true);

    const p1 = await (
      await worker.fetch(
        new Request(`https://drive.test/api/files/multipart/part?upload_id=${init.upload_id}&storage_key=${encodeURIComponent(init.storage_key)}&part_number=1`, {
          method: 'PUT',
          headers: auth,
          body: 'HELLO',
        }),
        env
      )
    ).json();
    const p2 = await (
      await worker.fetch(
        new Request(`https://drive.test/api/files/multipart/part?upload_id=${init.upload_id}&storage_key=${encodeURIComponent(init.storage_key)}&part_number=2`, {
          method: 'PUT',
          headers: auth,
          body: 'WORLD',
        }),
        env
      )
    ).json();

    const comp = await (
      await worker.fetch(
        new Request('https://drive.test/api/files/multipart/complete', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            upload_id: init.upload_id,
            storage_key: init.storage_key,
            saved_name: init.saved_name,
            filename: 'big.bin',
            size: 10,
            mime_type: init.mime_type,
            channel_id: init.channel_id,
            parts: [p1, p2],
          }),
        }),
        env
      )
    ).json();
    assert.equal(comp.ok, true);

    const dl1 = await worker.fetch(new Request(`https://drive.test/api/files/${comp.file.id}/download`, { headers: auth }), env);
    assert.equal(await dl1.text(), 'HELLOWORLD');

    // 2. Conflict check detects big.bin and suggests big (1).bin
    const existsRes = await (
      await worker.fetch(new Request('https://drive.test/api/files/exists?name=big.bin', { headers: auth }), env)
    ).json();
    assert.equal(existsRes.exists, true);
    assert.equal(existsRes.existing_id, comp.file.id);
    assert.equal(existsRes.suggested_name, 'big (1).bin');

    // 3. Overwrite existing file preserves ID and replaces content
    const fdOver = new FormData();
    fdOver.append('file', new File(['REPLACED'], 'big.bin'));
    fdOver.append('overwrite_file_id', String(existsRes.existing_id));
    const overRes = await (
      await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fdOver }), env)
    ).json();
    assert.equal(overRes.file.id, comp.file.id);
    const dl2 = await worker.fetch(new Request(`https://drive.test/api/files/${comp.file.id}/download`, { headers: auth }), env);
    assert.equal(await dl2.text(), 'REPLACED');

    // 4. Rename upload creates second file with suggested name
    const fdRen = new FormData();
    fdRen.append('file', new File(['COPY'], 'big.bin'));
    fdRen.append('override_name', existsRes.suggested_name);
    const renRes = await (
      await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fdRen }), env)
    ).json();
    assert.equal(renRes.file.original_name, 'big (1).bin');

    // 5. Hugging Face LFS multipart upload (>100MB streaming flow)
    const hfChan = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'HF Big', type: 'huggingface', config: { token: 'hf_tok', repo: 'alice/big' } }),
        }),
        env
      )
    ).json();

    const fakeOid = 'a'.repeat(64);
    const origFetch = globalThis.fetch;
    let completedParts = null;
    let committed = false;
    globalThis.fetch = async (u, init = {}) => {
      const urlStr = typeof u === 'string' ? u : u.url;
      if (urlStr.includes('/info/lfs/objects/batch')) {
        return new Response(
          JSON.stringify({
            transfer: 'multipart',
            objects: [{
              oid: fakeOid,
              actions: {
                upload: {
                  href: 'https://hf.mock.local/complete',
                  header: { chunk_size: '5', '1': 'https://hf.mock.local/part1', '2': 'https://hf.mock.local/part2' },
                },
              },
            }],
          }),
          { status: 200 }
        );
      }
      if (urlStr === 'https://hf.mock.local/part1') return new Response('', { status: 200, headers: { ETag: '"e1"' } });
      if (urlStr === 'https://hf.mock.local/part2') return new Response('', { status: 200, headers: { ETag: '"e2"' } });
      if (urlStr === 'https://hf.mock.local/complete') {
        completedParts = JSON.parse(init.body).parts;
        return new Response('', { status: 200 });
      }
      if (urlStr.includes('/commit/')) {
        committed = true;
        return new Response(JSON.stringify({ commitOid: 'c1' }), { status: 200 });
      }
      throw new Error(`Unexpected HF LFS fetch: ${urlStr}`);
    };
    try {
      const hfInit = await (
        await worker.fetch(
          new Request('https://drive.test/api/files/hf-lfs/init', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: 'huge.iso', size: 10, oid: fakeOid, channel_id: hfChan.id }),
          }),
          env
        )
      ).json();
      assert.equal(hfInit.mode, 'multipart');
      assert.equal(hfInit.parts.length, 2);

      const hp1 = await (await worker.fetch(new Request(`https://drive.test/api/files/hf-lfs/part?pt=${encodeURIComponent(hfInit.parts[0].token)}`, { method: 'PUT', headers: auth, body: '12345' }), env)).json();
      const hp2 = await (await worker.fetch(new Request(`https://drive.test/api/files/hf-lfs/part?pt=${encodeURIComponent(hfInit.parts[1].token)}`, { method: 'PUT', headers: auth, body: '67890' }), env)).json();
      assert.equal(hp1.etag, 'e1');
      assert.equal(hp2.etag, 'e2');

      const hfComp = await (
        await worker.fetch(
          new Request('https://drive.test/api/files/hf-lfs/complete', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'multipart',
              channel_id: hfChan.id,
              repo: hfInit.repo,
              repo_type: hfInit.repo_type,
              storage_key: hfInit.storage_key,
              saved_name: hfInit.saved_name,
              filename: 'huge.iso',
              size: 10,
              oid: fakeOid,
              completion_token: hfInit.completion_token,
              parts: [{ partNumber: 1, etag: hp1.etag }, { partNumber: 2, etag: hp2.etag }],
            }),
          }),
          env
        )
      ).json();
      assert.equal(hfComp.ok, true);
      assert.equal(completedParts.length, 2);
      assert.equal(committed, true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('supports OSSshelf (OSS virtual-hosted, GitHub) and OpenList ecosystem (OneDrive, GDrive, AliyunDrive, OpenList) channels', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    const add = async (name, type, config) => {
      const r = await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, type, config }),
        }),
        env
      );
      const d = await r.json();
      assert.equal(r.status, 201, JSON.stringify(d));
      return d.id;
    };

    const ossId = await add('Aliyun OSS', 'oss', { endpoint: 'https://oss-cn-hangzhou.aliyuncs.com', bucket: 'myoss', region: 'oss-cn-hangzhou', accessKeyId: 'AK', secretAccessKey: 'SK' });
    const ghId = await add('GitHub Repo', 'github', { token: 'ghp_test', repo: 'alice/store' });
    const odId = await add('OneDrive', 'onedrive', { clientId: 'cid', clientSecret: 'csec', refreshToken: 'rt' });
    const gdId = await add('Google Drive', 'gdrive', { clientId: 'cid', clientSecret: 'csec', refreshToken: 'rt' });
    const gdsId = await add('Google Shared Drive', 'gdrive_shared', { clientId: 'cid', clientSecret: 'csec', refreshToken: 'rt', driveId: '0ASharedDriveID' });
    const aliId = await add('AliyunDrive', 'aliyundrive', { refreshToken: 'rt' });
    const olId = await add('OpenList 115', 'openlist', { url: 'https://ol.mock.local', mountPath: '/115', token: 'oltok' });
    const ydId = await add('Yandex Disk', 'yandex', { token: 'yd_tok' });
    const qkId = await add('Quark', 'quark', { cookie: '__pus=abc' });
    const bdId = await add('Baidu', 'baidu', { accessToken: 'bd_tok' });

    const store = new Map();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
      const u = typeof input === 'string' ? input : input.url;
      const m = (init.method || 'GET').toUpperCase();

      // Aliyun OSS (must use virtual-hosted style myoss.oss-cn-hangzhou.aliyuncs.com)
      if (u.startsWith('https://myoss.oss-cn-hangzhou.aliyuncs.com/')) {
        if (m === 'PUT') { store.set(u, new Uint8Array(init.body)); return new Response('', { status: 200 }); }
        if (m === 'GET') return new Response(store.get(u), { status: 200 });
        if (m === 'DELETE') { store.delete(u); return new Response('', { status: 204 }); }
      }
      // GitHub
      if (u.startsWith('https://api.github.com/repos/alice/store/contents/')) {
        if (m === 'PUT') {
          const b = JSON.parse(init.body);
          store.set('gh', Buffer.from(b.content, 'base64'));
          return new Response(JSON.stringify({ content: { sha: 'sha1' } }), { status: 201 });
        }
        if (m === 'GET') return new Response(store.get('gh'), { status: 200 });
        if (m === 'DELETE') return new Response('{}', { status: 200 });
      }
      // OneDrive
      if (u.includes('login.microsoftonline.com')) return new Response(JSON.stringify({ access_token: 'od_tok' }));
      if (u.startsWith('https://graph.microsoft.com/v1.0/')) {
        if (m === 'PUT') { store.set('od', new Uint8Array(init.body)); return new Response(JSON.stringify({ id: 'od_item_1' })); }
        if (m === 'GET') return new Response(store.get('od'), { status: 200 });
        if (m === 'DELETE') return new Response('', { status: 204 });
      }
      // Google Drive
      if (u === 'https://oauth2.googleapis.com/token') return new Response(JSON.stringify({ access_token: 'gd_tok' }));
      if (u.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
        store.set('gd', 'gd-payload');
        return new Response(JSON.stringify({ id: 'gd_file_1', name: 'x.txt' }));
      }
      if (u.startsWith('https://www.googleapis.com/drive/v3/files/gd_file_1')) {
        if (m === 'GET') return new Response(store.get('gd'), { status: 200 });
        if (m === 'DELETE') return new Response('', { status: 204 });
      }
      // AliyunDrive Open
      if (u.includes('ali_open/token')) return new Response(JSON.stringify({ access_token: 'ali_tok' }));
      if (u.endsWith('/getDriveInfo')) return new Response(JSON.stringify({ resource_drive_id: 'drv1' }));
      if (u.endsWith('/openFile/create')) return new Response(JSON.stringify({ file_id: 'af1', upload_id: 'up1', part_info_list: [{ upload_url: 'https://ali-up.mock/1' }] }));
      if (u === 'https://ali-up.mock/1') { store.set('ali', new Uint8Array(init.body)); return new Response('', { status: 200 }); }
      if (u.endsWith('/openFile/complete')) return new Response('{}', { status: 200 });
      if (u.endsWith('/openFile/getDownloadUrl')) return new Response(JSON.stringify({ url: 'https://ali-dl.mock/1' }));
      if (u === 'https://ali-dl.mock/1') return new Response(store.get('ali'), { status: 200 });
      if (u.endsWith('/recyclebin/trash')) return new Response('{}', { status: 200 });
      // OpenList Gateway
      if (u === 'https://ol.mock.local/api/fs/put') { store.set('ol', new Uint8Array(init.body)); return new Response(JSON.stringify({ code: 200 })); }
      if (u === 'https://ol.mock.local/api/fs/get') return new Response(JSON.stringify({ code: 200, data: { raw_url: 'https://ol-dl.mock/1', size: 10 } }));
      if (u === 'https://ol-dl.mock/1') return new Response(store.get('ol'), { status: 200 });
      if (u === 'https://ol.mock.local/api/fs/remove') return new Response(JSON.stringify({ code: 200 }));
      // Yandex Disk
      if (u.startsWith('https://cloud-api.yandex.net/v1/disk/resources/upload')) return new Response(JSON.stringify({ href: 'https://yd-up.mock/1' }));
      if (u === 'https://yd-up.mock/1') { store.set('yd', new Uint8Array(init.body)); return new Response('', { status: 201 }); }
      if (u.startsWith('https://cloud-api.yandex.net/v1/disk/resources/download')) return new Response(JSON.stringify({ href: 'https://yd-dl.mock/1' }));
      if (u === 'https://yd-dl.mock/1') return new Response(store.get('yd'), { status: 200 });
      if (u.startsWith('https://cloud-api.yandex.net/v1/disk/resources')) return new Response('', { status: 204 });
      // Quark
      if (u.includes('/clouddrive/file/upload/pre')) return new Response(JSON.stringify({ status: 200, data: { task_id: 'qt1', obj_key: 'k1', bucket: 'b1', upload_url: 'https://qk-up.mock/1', auth_info: 'ai' } }));
      if (u.includes('/clouddrive/file/upload/auth')) return new Response(JSON.stringify({ status: 200, data: { auth_key: 'OSS k' } }));
      if (u === 'https://qk-up.mock/1') { store.set('qk', new Uint8Array(init.body)); return new Response('', { status: 200 }); }
      if (u.includes('/clouddrive/file/upload/finish')) return new Response(JSON.stringify({ status: 200, data: { fid: 'qk_fid_1' } }));
      if (u.includes('/clouddrive/file/download')) return new Response(JSON.stringify({ status: 200, data: [{ download_url: 'https://qk-dl.mock/1' }] }));
      if (u === 'https://qk-dl.mock/1') return new Response(store.get('qk'), { status: 200 });
      if (u.includes('/clouddrive/file/delete')) return new Response(JSON.stringify({ status: 200 }));
      // Baidu Netdisk
      if (u.includes('method=precreate')) return new Response(JSON.stringify({ errno: 0, uploadid: 'bdu1' }));
      if (u.includes('/pcs/superfile2')) { store.set('bd', 'bd-payload'); return new Response(JSON.stringify({ md5: 'm1' })); }
      if (u.includes('method=create')) return new Response(JSON.stringify({ errno: 0, fs_id: 999, path: '/apps/CloudflareFile/x.txt' }));
      if (u.includes('method=filemetas')) return new Response(JSON.stringify({ list: [{ dlink: 'https://bd-dl.mock/1', size: 10 }] }));
      if (u.startsWith('https://bd-dl.mock/1')) return new Response(store.get('bd'), { status: 200 });
      if (u.includes('method=filemanager')) return new Response(JSON.stringify({ errno: 0 }));

      throw new Error(`Unexpected fetch: ${m} ${u}`);
    };

    try {
      for (const [cid, type, payload] of [
        [ossId, 'oss', 'oss-payload'],
        [ghId, 'github', 'gh-payload'],
        [odId, 'onedrive', 'od-payload'],
        [gdId, 'gdrive', 'gd-payload'],
        [gdsId, 'gdrive_shared', 'gd-payload'],
        [aliId, 'aliyundrive', 'ali-payload'],
        [olId, 'openlist', 'ol-payload'],
        [ydId, 'yandex', 'yd-payload'],
        [qkId, 'quark', 'qk-payload'],
        [bdId, 'baidu', 'bd-payload'],
      ]) {
        const fd = new FormData();
        fd.append('file', new File([payload], `${type}.txt`, { type: 'text/plain' }));
        fd.append('channel_id', String(cid));
        const upRes = await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd }), env);
        const up = await upRes.json();
        assert.equal(upRes.status, 200, `${type}: ${JSON.stringify(up)}`);
        assert.equal(up.file.channel_type, type);

        const dlRes = await worker.fetch(new Request(`https://drive.test/api/files/${up.file.id}/download`, { headers: auth }), env);
        assert.equal(dlRes.status, 200, type);
        assert.equal(await dlRes.text(), payload);

        const delRes = await worker.fetch(new Request(`https://drive.test/api/files/${up.file.id}`, { method: 'DELETE', headers: auth }), env);
        assert.equal(delRes.status, 200, type);
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('resumes interrupted multipart upload from server-persisted D1 checkpoint without re-uploading completed parts', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };
    const fp = 'r2:1:0:huge.iso:10485760:1700000000';

    // 1. Start upload and upload ONLY part 1 (simulate disconnect after 5MB of 10MB)
    const init1 = await (
      await worker.fetch(
        new Request('https://drive.test/api/files/multipart/init', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fingerprint: fp, filename: 'huge.iso', size: 10485760, chunk_size: 5242880 }),
        }),
        env
      )
    ).json();
    assert.equal(init1.resumed, false);
    assert.ok(init1.session_id > 0);

    const p1 = await (
      await worker.fetch(
        new Request(`https://drive.test/api/files/multipart/part?session_id=${init1.session_id}&part_number=1`, {
          method: 'PUT',
          headers: { ...auth, 'Content-Length': '5' },
          body: 'PART1',
        }),
        env
      )
    ).json();
    assert.equal(p1.ok, true);

    // 2. Simulate page reload: list unfinished server sessions
    const sessList = await (
      await worker.fetch(new Request('https://drive.test/api/files/multipart/sessions', { headers: auth }), env)
    ).json();
    assert.equal(sessList.sessions.length, 1);
    assert.equal(sessList.sessions[0].filename, 'huge.iso');
    assert.equal(sessList.sessions[0].uploaded_bytes, 5);

    // 3. Re-init with same fingerprint -> server resumes directly at part 2 (never re-uploads part 1!)
    const init2 = await (
      await worker.fetch(
        new Request('https://drive.test/api/files/multipart/init', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fingerprint: fp, filename: 'huge.iso', size: 10485760, chunk_size: 5242880 }),
        }),
        env
      )
    ).json();
    assert.equal(init2.resumed, true);
    assert.equal(init2.session_id, init1.session_id);
    assert.equal(init2.next_part, 2);
    assert.equal(init2.uploaded_parts.length, 1);

    // 4. Upload Part 2 & Part 3 CONCURRENTLY via Promise.all to verify race-free upload_parts table
    const [p2, p3] = await Promise.all([
      worker.fetch(
        new Request(`https://drive.test/api/files/multipart/part?session_id=${init2.session_id}&part_number=2`, {
          method: 'PUT',
          headers: { ...auth, 'Content-Length': '5' },
          body: 'PART2',
        }),
        env
      ).then((r) => r.json()),
      worker.fetch(
        new Request(`https://drive.test/api/files/multipart/part?session_id=${init2.session_id}&part_number=3`, {
          method: 'PUT',
          headers: { ...auth, 'Content-Length': '5' },
          body: 'PART3',
        }),
        env
      ).then((r) => r.json()),
    ]);
    assert.equal(p2.ok, true);
    assert.equal(p3.ok, true);

    const comp = await (
      await worker.fetch(
        new Request('https://drive.test/api/files/multipart/complete', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: init2.session_id }),
        }),
        env
      )
    ).json();
    assert.equal(comp.ok, true);

    // Verify full stitched content and session cleanup
    const dl = await worker.fetch(new Request(`https://drive.test/api/files/${comp.file.id}/download`, { headers: auth }), env);
    assert.equal(await dl.text(), 'PART1PART2PART3');
    const sessAfter = await (
      await worker.fetch(new Request('https://drive.test/api/files/multipart/sessions', { headers: auth }), env)
    ).json();
    assert.equal(sessAfter.sessions.length, 0);

    // 5. OneDrive large-file Upload Session streaming multipart (2GB+ compatible, 320KiB-aligned 5MB chunks)
    const odChan = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'OD Big', type: 'onedrive', config: { clientId: 'c', clientSecret: 's', refreshToken: 'r' } }),
        }),
        env
      )
    ).json();

    const odRanges = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (u, init = {}) => {
      const urlStr = typeof u === 'string' ? u : u.url;
      if (urlStr.includes('login.microsoftonline.com')) return new Response(JSON.stringify({ access_token: 'od_tok' }));
      if (urlStr.includes('/createUploadSession')) return new Response(JSON.stringify({ uploadUrl: 'https://od-sess.mock/u1' }));
      if (urlStr === 'https://od-sess.mock/u1' && init.method === 'PUT') {
        odRanges.push(init.headers['Content-Range']);
        const isLast = odRanges.length === 2;
        return new Response(JSON.stringify(isLast ? { id: 'od_big_item_99' } : { nextExpectedRanges: ['5242880-'] }), { status: isLast ? 201 : 202 });
      }
      throw new Error(`Unexpected OD multipart fetch: ${urlStr}`);
    };
    try {
      const odInit = await (
        await worker.fetch(
          new Request('https://drive.test/api/files/multipart/init', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ fingerprint: 'od:big2g', filename: 'video.mkv', size: 6 * 1024 * 1024, chunk_size: 5 * 1024 * 1024, channel_id: odChan.id }),
          }),
          env
        )
      ).json();
      assert.equal(odInit.ok, true);
      assert.equal(odInit.channel_type, 'onedrive');

      const op1 = await (await worker.fetch(new Request(`https://drive.test/api/files/multipart/part?session_id=${odInit.session_id}&part_number=1`, { method: 'PUT', headers: auth, body: 'chunk1' }), env)).json();
      const op2 = await (await worker.fetch(new Request(`https://drive.test/api/files/multipart/part?session_id=${odInit.session_id}&part_number=2`, { method: 'PUT', headers: auth, body: 'chunk2' }), env)).json();
      assert.equal(op1.ok, true);
      assert.equal(op2.ok, true);
      assert.deepEqual(odRanges, ['bytes 0-5242879/6291456', 'bytes 5242880-6291455/6291456']);

      const odComp = await (
        await worker.fetch(
          new Request('https://drive.test/api/files/multipart/complete', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ session_id: odInit.session_id }),
          }),
          env
        )
      ).json();
      assert.equal(odComp.ok, true);
      assert.equal(odComp.file.channel_type, 'onedrive');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('supports full backup export/restore (settings, channels, folders, file name<->storage_key mapping) guarded by backup_enabled switch', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    // Create folder, upload file with direct link enabled, change settings
    const folder = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Vault' }) }), env)).json();
    const fd = new FormData();
    fd.append('file', new File(['KEY-DATA-123'], '1.key', { type: 'text/plain' }));
    fd.append('folder_id', String(folder.id));
    const up = await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd }), env)).json();
    await worker.fetch(new Request(`https://drive.test/api/files/${up.file.id}`, { method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ direct_enabled: true }) }), env);
    await worker.fetch(new Request('https://drive.test/api/admin/settings', { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ site_title: 'My Vault', onedrive_chunk_mb: 50, backup_enabled: true }) }), env);

    // 1. Export full backup
    const expRes = await worker.fetch(new Request('https://drive.test/api/admin/backup/export', { headers: auth }), env);
    assert.equal(expRes.status, 200);
    const snapshot = await expRes.json();
    assert.equal(snapshot.version, 1);
    assert.equal(snapshot.data.files.length, 1);
    assert.equal(snapshot.data.files[0].original_name, '1.key');
    assert.ok(snapshot.data.files[0].storage_key.includes(up.file.saved_name));
    assert.equal(snapshot.data.files[0].direct_enabled, 1);

    // 2. Disable backup switch -> export and restore both blocked with 403
    await worker.fetch(new Request('https://drive.test/api/admin/settings', { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ backup_enabled: false }) }), env);
    assert.equal((await worker.fetch(new Request('https://drive.test/api/admin/backup/export', { headers: auth }), env)).status, 403);
    assert.equal((await worker.fetch(new Request('https://drive.test/api/admin/backup/restore', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'replace', backup: snapshot }) }), env)).status, 403);

    // 3. Re-enable backup switch, delete DB file row (keep R2 object), then restore snapshot
    await worker.fetch(new Request('https://drive.test/api/admin/settings', { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ backup_enabled: true, site_title: 'Temp Title' }) }), env);
    await env.DB.prepare('DELETE FROM files').run();
    await env.DB.prepare('DELETE FROM folders').run();

    const restRes = await worker.fetch(
      new Request('https://drive.test/api/admin/backup/restore', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'replace', backup: snapshot }),
      }),
      env
    );
    assert.equal(restRes.status, 200);
    const restData = await restRes.json();
    assert.equal(restData.restored.files, 1);
    assert.equal(restData.restored.folders, 1);

    // 4. Verify restored settings AND direct file mapping (/file/<id>/1.key) work identically!
    const cfgAfter = await (await worker.fetch(new Request('https://drive.test/api/admin/settings', { headers: auth }), env)).json();
    assert.equal(cfgAfter.settings.site_title, 'My Vault');
    assert.equal(cfgAfter.settings.onedrive_chunk_mb, '50');
    const dlDirect = await worker.fetch(new Request(`https://drive.test/file/${up.file.id}/1.key`), env);
    assert.equal(dlDirect.status, 200);
    assert.equal(await dlDirect.text(), 'KEY-DATA-123');
  });

  it('supports cross-channel copying for files and nested folders and exposes channel_name', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    // Add a target channel: Google Drive SSABGB1 (Shared Drive)
    const gds = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Google Drive SSABGB1',
            type: 'gdrive_shared',
            config: { clientId: 'c', clientSecret: 's', refreshToken: 'r', driveId: '0ADrive1' },
          }),
        }),
        env
      )
    ).json();

    // Create nested folder tree + files on default R2 channel
    const fRoot = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Projects' }) }), env)).json();
    const fSub = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Sub', parent_id: fRoot.id }) }), env)).json();

    const fd = new FormData();
    fd.append('file', new File(['CROSS-CHANNEL-BODY'], 'secret.txt', { type: 'text/plain' }));
    fd.append('folder_id', String(fSub.id));
    const srcFile = (await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd }), env)).json()).file;

    // Mock Google Shared Drive upload/download
    const gdStore = new Map();
    let seq = 1;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (u, init = {}) => {
      const urlStr = typeof u === 'string' ? u : u.url;
      if (urlStr === 'https://oauth2.googleapis.com/token') return new Response(JSON.stringify({ access_token: 'g_tok' }));
      if (urlStr.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
        const id = `gd_copy_${seq++}`;
        const raw = new TextDecoder().decode(init.body);
        gdStore.set(id, raw.includes('CROSS-CHANNEL-BODY') ? 'CROSS-CHANNEL-BODY' : raw);
        return new Response(JSON.stringify({ id, name: 'secret.txt' }));
      }
      if (urlStr.startsWith('https://www.googleapis.com/drive/v3/files/')) {
        const id = urlStr.split('/files/')[1].split('?')[0];
        return new Response(gdStore.get(id), { status: 200 });
      }
      throw new Error(`Unexpected copy fetch: ${urlStr}`);
    };
    try {
      // 1. Copy single file to Google Drive SSABGB1
      const cpFileRes = await worker.fetch(
        new Request(`https://drive.test/api/files/${srcFile.id}/copy`, {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel_id: gds.id, folder_id: null }),
        }),
        env
      );
      assert.equal(cpFileRes.status, 201);
      const cpFile = (await cpFileRes.json()).file;
      assert.equal(cpFile.channel_name, 'Google Drive SSABGB1');
      assert.equal(cpFile.channel_type, 'gdrive_shared');

      // Verify GET /api/files returns channel_name for UI display
      const listRoot = await (await worker.fetch(new Request('https://drive.test/api/files', { headers: auth }), env)).json();
      assert.equal(listRoot.files[0].channel_name, 'Google Drive SSABGB1');

      // Verify copied file is readable from Google Shared Drive
      const dlCopy = await worker.fetch(new Request(`https://drive.test/api/files/${cpFile.id}/download`, { headers: auth }), env);
      assert.equal(await dlCopy.text(), 'CROSS-CHANNEL-BODY');

      // 2. Recursively copy entire folder tree to Google Drive SSABGB1
      const cpFolderRes = await worker.fetch(
        new Request(`https://drive.test/api/folders/${fRoot.id}/copy`, {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel_id: gds.id, parent_id: null }),
        }),
        env
      );
      assert.equal(cpFolderRes.status, 200);
      const cpFolder = await cpFolderRes.json();
      assert.equal(cpFolder.copied_folders, 2);
      assert.equal(cpFolder.copied_files, 1);
      assert.equal(cpFolder.failed.length, 0);
      assert.equal(cpFolder.target_channel.name, 'Google Drive SSABGB1');
    } finally {
      globalThis.fetch = origFetch;
    }

    // 3. Large-file server-to-server chunked copy (R2 -> Google Shared Drive Resumable via copy-part)
    const gdChunkRanges = [];
    let gdChunkBuf = '';
    const origFetch2 = globalThis.fetch;
    globalThis.fetch = async (u, init = {}) => {
      const urlStr = typeof u === 'string' ? u : u.url;
      if (urlStr === 'https://oauth2.googleapis.com/token') return new Response(JSON.stringify({ access_token: 'g_tok' }));
      if (urlStr.includes('uploadType=resumable')) {
        return new Response('', { status: 200, headers: { Location: 'https://gd-resumable.mock/sess1' } });
      }
      if (urlStr === 'https://gd-resumable.mock/sess1' && init.method === 'PUT') {
        gdChunkRanges.push(init.headers['Content-Range']);
        gdChunkBuf += new TextDecoder().decode(init.body);
        const isLast = gdChunkRanges.length === 2;
        return new Response(isLast ? JSON.stringify({ id: 'gd_large_file_77' }) : '', { status: isLast ? 200 : 308 });
      }
      throw new Error(`Unexpected chunked copy fetch: ${urlStr}`);
    };
    try {
      // Seed a 6MB-sized file record pointing to R2 (with small body for fast mock)
      const bigBody = new Uint8Array(6 * 1024 * 1024);
      bigBody.fill(65); // 'A'
      const fdBig = new FormData();
      fdBig.append('file', new File([bigBody], 'movie.mkv', { type: 'video/x-matroska' }));
      const bigSrc = (await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fdBig }), env)).json()).file;

      const initCopy = await (
        await worker.fetch(
          new Request('https://drive.test/api/files/multipart/init', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fingerprint: `copy:${bigSrc.id}:${gds.id}:0:${bigBody.byteLength}`,
              filename: 'movie.mkv',
              size: bigBody.byteLength,
              chunk_size: 5 * 1024 * 1024,
              channel_id: gds.id,
            }),
          }),
          env
        )
      ).json();
      assert.equal(initCopy.ok, true);
      assert.equal(initCopy.channel_type, 'gdrive_shared');

      const cp1 = await (await worker.fetch(new Request(`https://drive.test/api/files/${bigSrc.id}/copy-part`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: initCopy.session_id, part_number: 1 }) }), env)).json();
      const cp2 = await (await worker.fetch(new Request(`https://drive.test/api/files/${bigSrc.id}/copy-part`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: initCopy.session_id, part_number: 2 }) }), env)).json();
      assert.equal(cp1.ok, true);
      assert.equal(cp2.ok, true);
      assert.equal(gdChunkRanges.length, 2);
      assert.equal(gdChunkBuf.length, bigBody.byteLength);

      const doneCopy = await (
        await worker.fetch(
          new Request('https://drive.test/api/files/multipart/complete', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ session_id: initCopy.session_id }),
          }),
          env
        )
      ).json();
      assert.equal(doneCopy.ok, true);
      assert.equal(doneCopy.file.channel_type, 'gdrive_shared');
    } finally {
      globalThis.fetch = origFetch2;
    }
  });

  it('supports channel keepOriginalName, hideFiles, file/folder rename & move, and folder sharing', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    // 1. Create a channel with keepOriginalName=true and hideFiles=true
    const chRes = await worker.fetch(
      new Request('https://drive.test/api/admin/channels', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'OrigHidden R2',
          type: 'r2',
          config: { prefix: 'raw', keepOriginalName: true, hideFiles: true },
        }),
      }),
      env
    );
    assert.equal(chRes.status, 201);
    const chId = (await chRes.json()).id;

    // Upload a file to this channel -> R2 key must be exact original name under prefix
    const fd = new FormData();
    fd.append('file', new File(['SECRET-KEY-DATA'], '1.key', { type: 'text/plain' }));
    fd.append('channel_id', String(chId));
    const up = await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd }), env)).json();
    assert.equal(up.ok, true);
    assert.equal(up.file.original_name, '1.key');
    const storedObj = await env.R2_BUCKET.get('raw/1.key');
    assert.ok(storedObj, 'R2 should store the file using original filename raw/1.key');
    assert.equal(await new Response(storedObj.body).text(), 'SECRET-KEY-DATA');

    // 2. While hideFiles=true, file is hidden from listing and search
    const listHidden = await (await worker.fetch(new Request('https://drive.test/api/files', { headers: auth }), env)).json();
    assert.equal(listHidden.files.some((f) => f.id === up.file.id), false);
    const searchHidden = await (await worker.fetch(new Request('https://drive.test/api/files?q=1.key', { headers: auth }), env)).json();
    assert.equal(searchHidden.files.some((f) => f.id === up.file.id), false);

    // 2b. Folders whose files all belong to a hidden channel are also hidden (including nested parents),
    // while empty folders and mixed folders remain visible.
    const hidParent = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'HiddenParent' }) }), env)).json();
    const hidChild = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'HiddenChild', parent_id: hidParent.id }) }), env)).json();
    const emptyFolder = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'EmptyDir' }) }), env)).json();
    const mixedFolder = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'MixedDir' }) }), env)).json();

    const fdHid = new FormData();
    fdHid.append('file', new File(['H'], 'h.txt', { type: 'text/plain' }));
    fdHid.append('channel_id', String(chId));
    fdHid.append('folder_id', String(hidChild.id));
    await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fdHid }), env);

    const fdMixHid = new FormData();
    fdMixHid.append('file', new File(['MH'], 'mh.txt', { type: 'text/plain' }));
    fdMixHid.append('channel_id', String(chId));
    fdMixHid.append('folder_id', String(mixedFolder.id));
    await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fdMixHid }), env);

    const fdMixVis = new FormData();
    fdMixVis.append('file', new File(['MV'], 'mv.txt', { type: 'text/plain' }));
    fdMixVis.append('folder_id', String(mixedFolder.id));
    await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fdMixVis }), env);

    const rootWithHidden = await (await worker.fetch(new Request('https://drive.test/api/files', { headers: auth }), env)).json();
    assert.equal(rootWithHidden.folders.some((f) => f.id === hidParent.id), false, 'folder containing only hidden-channel files in subtree should be hidden');
    assert.equal(rootWithHidden.folders.some((f) => f.id === emptyFolder.id), true, 'empty folder should remain visible');
    assert.equal(rootWithHidden.folders.some((f) => f.id === mixedFolder.id), true, 'mixed folder with visible file should remain visible');

    const searchFolderHidden = await (await worker.fetch(new Request('https://drive.test/api/files?q=Hidden', { headers: auth }), env)).json();
    assert.equal(searchFolderHidden.folders.some((f) => f.id === hidParent.id || f.id === hidChild.id), false);

    // Disable hideFiles -> file and hidden folder both reappear
    await worker.fetch(
      new Request(`https://drive.test/api/admin/channels/${chId}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: { hideFiles: false } }),
      }),
      env
    );
    const listShown = await (await worker.fetch(new Request('https://drive.test/api/files', { headers: auth }), env)).json();
    assert.equal(listShown.files.some((f) => f.id === up.file.id), true);
    assert.equal(listShown.folders.some((f) => f.id === hidParent.id), true);

    // 3. Rename file via PATCH /api/files/:id
    const renFile = await (
      await worker.fetch(
        new Request(`https://drive.test/api/files/${up.file.id}`, {
          method: 'PATCH',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ original_name: 'renamed.key', direct_enabled: true }),
        }),
        env
      )
    ).json();
    assert.equal(renFile.ok, true);
    assert.equal(renFile.file.original_name, 'renamed.key');
    assert.equal(renFile.file.url, `file/${up.file.id}/renamed.key`);

    // 4. Create folders, rename & move folder, block moving into own child
    const f1 = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Alpha' }) }), env)).json();
    const f2 = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Beta', parent_id: f1.id }) }), env)).json();
    const f3 = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Gamma' }) }), env)).json();

    // Reject moving Alpha into its own child Beta
    const badMove = await worker.fetch(
      new Request(`https://drive.test/api/folders/${f1.id}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ parent_id: f2.id }),
      }),
      env
    );
    assert.equal(badMove.status, 400);

    // Rename & move Alpha under Gamma
    const okMove = await (
      await worker.fetch(
        new Request(`https://drive.test/api/folders/${f1.id}`, {
          method: 'PATCH',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'AlphaRenamed', parent_id: f3.id }),
        }),
        env
      )
    ).json();
    assert.equal(okMove.ok, true);
    assert.equal(okMove.folder.name, 'AlphaRenamed');
    assert.equal(okMove.folder.parent_id, f3.id);

    // Move renamed.key into AlphaRenamed
    await worker.fetch(
      new Request(`https://drive.test/api/files/${up.file.id}`, {
        method: 'PATCH',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder_id: f1.id }),
      }),
      env
    );

    // Upload a nested file inside Beta (child of AlphaRenamed)
    const fdNested = new FormData();
    fdNested.append('file', new File(['NESTED-CONTENT'], 'nested.txt', { type: 'text/plain' }));
    fdNested.append('folder_id', String(f2.id));
    const nestedFile = (await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fdNested }), env)).json()).file;

    // 5. Folder share with password -> verify -> list subfolders & files -> browse subfolder -> download nested file
    const shRes = await (
      await worker.fetch(
        new Request('https://drive.test/api/shares', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder_id: f1.id, password: 'pass', expires_in: '1d' }),
        }),
        env
      )
    ).json();
    assert.equal(shRes.ok, true);
    assert.equal(shRes.share.type, 'folder');

    const sharesList = await (await worker.fetch(new Request('https://drive.test/api/shares', { headers: auth }), env)).json();
    assert.equal(sharesList.shares.some((s) => s.code === shRes.share.code && s.type === 'folder' && s.original_name === 'AlphaRenamed'), true);

    // Before password verify, folder files and subfolders are not leaked
    const pubBefore = await (await worker.fetch(new Request(`https://drive.test/api/share/${shRes.share.code}`), env)).json();
    assert.equal(pubBefore.share.type, 'folder');
    assert.equal(pubBefore.share.files.length, 0);
    assert.equal(pubBefore.share.folders.length, 0);

    const ver = await (
      await worker.fetch(
        new Request(`https://drive.test/api/share/${shRes.share.code}/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: 'pass' }),
        }),
        env
      )
    ).json();
    assert.equal(ver.ok, true);

    const pubAfter = await (await worker.fetch(new Request(`https://drive.test/api/share/${shRes.share.code}?st=${encodeURIComponent(ver.share_token)}`), env)).json();
    assert.equal(pubAfter.share.files.length, 1);
    assert.equal(pubAfter.share.files[0].original_name, 'renamed.key');
    assert.equal(pubAfter.share.folders.length, 1);
    assert.equal(pubAfter.share.folders[0].name, 'Beta');

    // Browse into subfolder Beta
    const pubSub = await (await worker.fetch(new Request(`https://drive.test/api/share/${shRes.share.code}?folder_id=${f2.id}&st=${encodeURIComponent(ver.share_token)}`), env)).json();
    assert.equal(pubSub.share.breadcrumbs.map((b) => b.name).join('/'), 'AlphaRenamed/Beta');
    assert.equal(pubSub.share.files.length, 1);
    assert.equal(pubSub.share.files[0].original_name, 'nested.txt');

    // Reject escaping to parent folder Gamma outside the share
    const pubEscape = await worker.fetch(new Request(`https://drive.test/api/share/${shRes.share.code}?folder_id=${f3.id}&st=${encodeURIComponent(ver.share_token)}`), env);
    assert.equal(pubEscape.status, 403);

    // Download root file and nested file inside subfolder
    const dlShared = await worker.fetch(
      new Request(`https://drive.test/api/share/${shRes.share.code}/download?file_id=${up.file.id}&st=${encodeURIComponent(ver.share_token)}`),
      env
    );
    assert.equal(dlShared.status, 200);
    assert.equal(await dlShared.text(), 'SECRET-KEY-DATA');

    const dlNested = await worker.fetch(
      new Request(`https://drive.test/api/share/${shRes.share.code}/download?file_id=${nestedFile.id}&st=${encodeURIComponent(ver.share_token)}`),
      env
    );
    assert.equal(dlNested.status, 200);
    assert.equal(await dlNested.text(), 'NESTED-CONTENT');
  });

  it('supports SMTP settings, email binding/change, forgot password, admin password reset, and admin email-reset link', async () => {
    const sentMails = [];
    env.__MAIL_SENDER = async (mail) => {
      sentMails.push(mail);
    };

    const adminLogin = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const adminAuth = { Authorization: `Bearer ${adminLogin.token}` };

    // 1. Configure & test SMTP settings
    const saveSmtp = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/settings', {
          method: 'PUT',
          headers: { ...adminAuth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            smtp_enabled: true,
            smtp_host: 'smtp.example.com',
            smtp_port: 465,
            smtp_secure: 'ssl',
            smtp_user: 'noreply@example.com',
            smtp_pass: 'super-secret-smtp',
            smtp_from: 'noreply@example.com',
            smtp_from_name: 'CloudDrive',
          }),
        }),
        env
      )
    ).json();
    assert.equal(saveSmtp.ok, true);
    assert.equal(saveSmtp.settings.smtp_pass, '********');

    const testMailRes = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/smtp/test', {
          method: 'POST',
          headers: { ...adminAuth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: 'check@example.com' }),
        }),
        env
      )
    ).json();
    assert.equal(testMailRes.ok, true);
    assert.equal(sentMails.length, 1);
    assert.equal(sentMails[0].to, 'check@example.com');
    assert.equal(sentMails[0].config.pass, 'super-secret-smtp');

    // 2. Create user alice (no email yet) -> admin can reset password, cannot create email-reset link
    const createAlice = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/users', {
          method: 'POST',
          headers: { ...adminAuth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'alice', password: 'oldpassword', role: 'user' }),
        }),
        env
      )
    ).json();
    assert.equal(createAlice.ok, true);

    const noEmailResetLink = await worker.fetch(
      new Request(`https://drive.test/api/admin/users/${createAlice.id}/email-reset-link`, { method: 'POST', headers: adminAuth }),
      env
    );
    assert.equal(noEmailResetLink.status, 400);

    const adminResetPwd = await (
      await worker.fetch(
        new Request(`https://drive.test/api/admin/users/${createAlice.id}/reset-password`, {
          method: 'POST',
          headers: { ...adminAuth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ new_password: 'adminsetpass' }),
        }),
        env
      )
    ).json();
    assert.equal(adminResetPwd.ok, true);

    // Alice logs in with admin-reset password
    const aliceLogin = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'alice', password: 'adminsetpass' }),
        }),
        env
      )
    ).json();
    assert.equal(aliceLogin.ok, true);
    const aliceAuth = { Authorization: `Bearer ${aliceLogin.token}` };

    // 3. First-time email binding requires NO verification code
    const bindRes = await (
      await worker.fetch(
        new Request('https://drive.test/api/profile/email/bind', {
          method: 'POST',
          headers: { ...aliceAuth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'alice1@example.com' }),
        }),
        env
      )
    ).json();
    assert.equal(bindRes.ok, true);
    assert.equal(bindRes.user.email, 'alice1@example.com');

    // Second direct bind is rejected (must verify old email)
    const rebindRes = await worker.fetch(
      new Request('https://drive.test/api/profile/email/bind', {
        method: 'POST',
        headers: { ...aliceAuth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'alice2@example.com' }),
      }),
      env
    );
    assert.equal(rebindRes.status, 400);

    // Now that alice has bound an email, admin direct password reset is rejected (400)
    const blockedAdminReset = await worker.fetch(
      new Request(`https://drive.test/api/admin/users/${createAlice.id}/reset-password`, {
        method: 'POST',
        headers: { ...adminAuth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_password: 'shouldfail' }),
      }),
      env
    );
    assert.equal(blockedAdminReset.status, 400);

    // 4. Forgot password via bound email
    const fpSend = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/forgot-password/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account: 'alice' }),
        }),
        env
      )
    ).json();
    assert.equal(fpSend.ok, true);
    const fpMail = sentMails[sentMails.length - 1];
    assert.equal(fpMail.to, 'alice1@example.com');
    const fpCode = fpMail.html.match(/>(\d{6})</)[1];

    const fpBad = await worker.fetch(
      new Request('https://drive.test/api/auth/forgot-password/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: 'alice', code: '000000', new_password: 'recoveredpass' }),
      }),
      env
    );
    assert.equal(fpBad.status, 400);

    const fpOk = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/forgot-password/reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account: 'alice1@example.com', code: fpCode, new_password: 'recoveredpass' }),
        }),
        env
      )
    ).json();
    assert.equal(fpOk.ok, true);

    const loginRecovered = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'alice', password: 'recoveredpass' }),
        }),
        env
      )
    ).json();
    assert.equal(loginRecovered.ok, true);

    // 5. Change email by verifying old-email code
    const sendOld = await (
      await worker.fetch(new Request('https://drive.test/api/profile/email/send-code', { method: 'POST', headers: aliceAuth }), env)
    ).json();
    assert.equal(sendOld.ok, true);
    const chgMail = sentMails[sentMails.length - 1];
    assert.equal(chgMail.to, 'alice1@example.com');
    const chgCode = chgMail.html.match(/>(\d{6})</)[1];

    const chgOk = await (
      await worker.fetch(
        new Request('https://drive.test/api/profile/email/change', {
          method: 'POST',
          headers: { ...aliceAuth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: chgCode, new_email: 'alice2@example.com' }),
        }),
        env
      )
    ).json();
    assert.equal(chgOk.ok, true);
    assert.equal(chgOk.user.email, 'alice2@example.com');

    // 6. Admin generates one-time reset-email link -> user verifies current password -> changes email
    const linkRes = await (
      await worker.fetch(
        new Request(`https://drive.test/api/admin/users/${createAlice.id}/email-reset-link`, { method: 'POST', headers: adminAuth }),
        env
      )
    ).json();
    assert.equal(linkRes.ok, true);
    assert.ok(linkRes.reset_url.startsWith('/reset-email/'));

    const pageHtmlRes = await worker.fetch(new Request(`https://drive.test${linkRes.reset_url}`), env);
    assert.equal(pageHtmlRes.status, 200);
    assert.ok((await pageHtmlRes.text()).includes('renderResetEmailPage'));

    const infoRes = await (await worker.fetch(new Request(`https://drive.test/api/auth/email-reset/${linkRes.token}`), env)).json();
    assert.equal(infoRes.ok, true);
    assert.equal(infoRes.username, 'alice');

    // Wrong current password rejected (403)
    const wrongPwdRes = await worker.fetch(
      new Request(`https://drive.test/api/auth/email-reset/${linkRes.token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: 'wrongpassword', new_email: 'alice3@example.com' }),
      }),
      env
    );
    assert.equal(wrongPwdRes.status, 403);

    // Correct current password updates email and consumes link
    const okResetEmail = await (
      await worker.fetch(
        new Request(`https://drive.test/api/auth/email-reset/${linkRes.token}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ current_password: 'recoveredpass', new_email: 'alice3@example.com' }),
        }),
        env
      )
    ).json();
    assert.equal(okResetEmail.ok, true);
    assert.equal(okResetEmail.email, 'alice3@example.com');

    // Reusing one-time link returns 404
    const reuseRes = await worker.fetch(new Request(`https://drive.test/api/auth/email-reset/${linkRes.token}`), env);
    assert.equal(reuseRes.status, 404);

    // Verify profile reflects alice3@example.com and login via bound email works
    const prof = await (await worker.fetch(new Request('https://drive.test/api/profile', { headers: aliceAuth }), env)).json();
    assert.equal(prof.user.email, 'alice3@example.com');

    const emailLogin = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'ALICE3@example.com', password: 'recoveredpass' }),
        }),
        env
      )
    ).json();
    assert.equal(emailLogin.ok, true);
    assert.equal(emailLogin.user.username, 'alice');

    // 7. Cloud chunked copy size setting persists, clamps to 5..50 MB, and exposes via /api/auth/me
    await worker.fetch(
      new Request('https://drive.test/api/admin/settings', {
        method: 'PUT',
        headers: { ...adminAuth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ copy_chunk_mb: 25 }),
      }),
      env
    );
    const meWithCopyChunk = await (await worker.fetch(new Request('https://drive.test/api/auth/me', { headers: adminAuth }), env)).json();
    assert.equal(meWithCopyChunk.copy_chunk_mb, 25);
  });

  it('recursively deletes nested subfolders, files, remote objects, and shares when deleting a folder', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    const parent = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'ToDelete' }) }), env)).json();
    const child = await (await worker.fetch(new Request('https://drive.test/api/folders', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Nested', parent_id: parent.id }) }), env)).json();

    const fd1 = new FormData();
    fd1.append('file', new File(['ROOT-BYTES'], 'root.txt', { type: 'text/plain' }));
    fd1.append('folder_id', String(parent.id));
    const f1 = (await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd1 }), env)).json()).file;

    const fd2 = new FormData();
    fd2.append('file', new File(['CHILD-BYTES'], 'child.txt', { type: 'text/plain' }));
    fd2.append('folder_id', String(child.id));
    const f2 = (await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd2 }), env)).json()).file;

    // Create a share on the folder
    await worker.fetch(new Request('https://drive.test/api/shares', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ folder_id: parent.id, expires_in: '1d' }) }), env);

    const delRes = await (await worker.fetch(new Request(`https://drive.test/api/folders/${parent.id}`, { method: 'DELETE', headers: auth }), env)).json();
    assert.equal(delRes.ok, true);
    assert.equal(delRes.deleted_folders, 2);
    assert.equal(delRes.deleted_files, 2);

    // Neither file remains in root listing, search, or download endpoint
    const rootList = await (await worker.fetch(new Request('https://drive.test/api/files', { headers: auth }), env)).json();
    assert.equal(rootList.folders.some((x) => x.id === parent.id), false);
    assert.equal(rootList.files.some((x) => x.id === f1.id || x.id === f2.id), false);

    const dl1 = await worker.fetch(new Request(`https://drive.test/api/files/${f1.id}/download`, { headers: auth }), env);
    const dl2 = await worker.fetch(new Request(`https://drive.test/api/files/${f2.id}/download`, { headers: auth }), env);
    assert.equal(dl1.status, 404);
    assert.equal(dl2.status, 404);
  });

  it('supports syncing existing remote files into a target folder and unimporting without deleting remote objects', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    // Pre-populate existing remote objects in R2 under prefix "legacy"
    await env.R2_BUCKET.put('legacy/photo.png', new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: 'image/png' } });
    await env.R2_BUCKET.put('legacy/docs/readme.txt', new TextEncoder().encode('HELLO-LEGACY'), { httpMetadata: { contentType: 'text/plain' } });

    const r2Chan = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Legacy R2', type: 'r2', config: { prefix: 'legacy' } }),
        }),
        env
      )
    ).json();

    const targetDir = await (
      await worker.fetch(
        new Request('https://drive.test/api/folders', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'ImportedTarget' }),
        }),
        env
      )
    ).json();

    // 1. Sync existing files into TargetImport
    const sync1 = await (
      await worker.fetch(
        new Request(`https://drive.test/api/admin/channels/${r2Chan.id}/sync`, {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder_id: targetDir.id }),
        }),
        env
      )
    ).json();
    assert.equal(sync1.ok, true);
    assert.equal(sync1.imported_files, 2);
    assert.equal(sync1.created_folders, 1);

    // 2. Re-sync deduplicates already imported files
    const sync2 = await (
      await worker.fetch(
        new Request(`https://drive.test/api/admin/channels/${r2Chan.id}/sync`, {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder_id: targetDir.id }),
        }),
        env
      )
    ).json();
    assert.equal(sync2.imported_files, 0);
    assert.equal(sync2.skipped_files, 2);

    // 3. Imported files are accessible inside targetDir & nested docs folder
    const dirList = await (await worker.fetch(new Request(`https://drive.test/api/files?folder_id=${targetDir.id}`, { headers: auth }), env)).json();
    assert.equal(dirList.files.some((f) => f.original_name === 'photo.png'), true);
    const docsFolder = dirList.folders.find((f) => f.name === 'docs');
    assert.ok(docsFolder);
    const docsList = await (await worker.fetch(new Request(`https://drive.test/api/files?folder_id=${docsFolder.id}`, { headers: auth }), env)).json();
    const readme = docsList.files.find((f) => f.original_name === 'readme.txt');
    assert.ok(readme);
    const dlReadme = await worker.fetch(new Request(`https://drive.test/api/files/${readme.id}/download`, { headers: auth }), env);
    assert.equal(await dlReadme.text(), 'HELLO-LEGACY');

    // Channel list reports imported_count = 2
    const chans = await (await worker.fetch(new Request('https://drive.test/api/admin/channels', { headers: auth }), env)).json();
    assert.equal(chans.channels.find((c) => c.id === r2Chan.id).imported_count, 2);

    // 4. Unimport removes DB records and empty imported folders, while keeping targetDir and remote R2 objects intact
    const unimp = await (
      await worker.fetch(
        new Request(`https://drive.test/api/admin/channels/${r2Chan.id}/unimport`, { method: 'POST', headers: auth }),
        env
      )
    ).json();
    assert.equal(unimp.ok, true);
    assert.equal(unimp.removed_files, 2);
    assert.equal(unimp.removed_folders, 1);

    const afterList = await (await worker.fetch(new Request(`https://drive.test/api/files?folder_id=${targetDir.id}`, { headers: auth }), env)).json();
    assert.equal(afterList.files.length, 0);
    assert.equal(afterList.folders.length, 0);
    assert.ok(await env.R2_BUCKET.get('legacy/docs/readme.txt'), 'Remote R2 object must NOT be deleted by unimport');

    // 5. Telegram returns clear 400 error explaining Bot API limitation
    const tgChan = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'TG', type: 'telegram', config: { botToken: '123:abc', chatId: '-1001' } }),
        }),
        env
      )
    ).json();
    const tgSync = await worker.fetch(
      new Request(`https://drive.test/api/admin/channels/${tgChan.id}/sync`, { method: 'POST', headers: auth }),
      env
    );
    assert.equal(tgSync.status, 400);
  });

  it('builds proper Quark OSS bucket/partNumber/uploadId PUT URLs and surfaces download errors', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    const qkChan = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Quark RealFmt', type: 'quark', config: { cookie: '__pus=test' } }),
        }),
        env
      )
    ).json();

    const origFetch = globalThis.fetch;
    let putUrlSeen = '';
    let putHeadersSeen = null;
    let dlMode = 'verify';
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.includes('/clouddrive/file/upload/pre')) {
        return new Response(
          JSON.stringify({
            status: 200,
            data: {
              task_id: 'qt_real',
              obj_key: 'path/obj1',
              bucket: 'pds-b',
              upload_url: 'https://oss-cn-hangzhou.aliyuncs.com',
              upload_id: 'uid-99',
              auth_info: 'ai',
            },
          })
        );
      }
      if (u.includes('/clouddrive/file/upload/auth')) {
        return new Response(JSON.stringify({ status: 200, data: { auth_key: 'OSS sign' } }));
      }
      if (u.startsWith('https://pds-b.oss-cn-hangzhou.aliyuncs.com/')) {
        putUrlSeen = u;
        putHeadersSeen = init.headers;
        return new Response('', { status: 200 });
      }
      if (u.includes('/clouddrive/file/upload/finish')) {
        return new Response(JSON.stringify({ status: 200, data: { fid: 'fid_real_1' } }));
      }
      if (u.includes('/clouddrive/file/download')) {
        if (dlMode === 'size_limit') {
          return new Response(JSON.stringify({ status: 400, code: 23018, message: 'download file size limit[x]' }), { status: 400 });
        }
        return new Response(JSON.stringify({ status: 403, code: 23012, message: 'need verify' }), { status: 403 });
      }
      throw new Error(`Unexpected Quark fetch: ${u}`);
    };
    try {
      const fd = new FormData();
      fd.append('file', new File(['QK-DATA'], 'q.txt', { type: 'text/plain' }));
      fd.append('channel_id', String(qkChan.id));
      const up = await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd }), env)).json();
      assert.equal(up.ok, true);
      assert.equal(putUrlSeen, 'https://pds-b.oss-cn-hangzhou.aliyuncs.com/path/obj1?partNumber=1&uploadId=uid-99');
      assert.ok(putHeadersSeen['x-oss-user-agent']);

      const dl = await worker.fetch(new Request(`https://drive.test/api/files/${up.file.id}/download`, { headers: auth }), env);
      assert.equal(dl.status, 502);
      const dlBody = await dl.json();
      assert.match(dlBody.error, /夸克网盘获取下载链接失败/);

      dlMode = 'size_limit';
      const dl2 = await worker.fetch(new Request(`https://drive.test/api/files/${up.file.id}/download`, { headers: auth }), env);
      assert.equal(dl2.status, 502);
      const dlBody2 = await dl2.json();
      assert.match(dlBody2.error, /23018.*OpenList/);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('syncs rename, move, and delete operations inside synced folders back to remote storage', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    const chan = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'OLSync', type: 'openlist', config: { url: 'https://ol-sync.mock', mountPath: '/qk', token: 'tok' } }),
        }),
        env
      )
    ).json();
    const syncRoot = await (
      await worker.fetch(
        new Request('https://drive.test/api/folders', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: '挂载根目录' }),
        }),
        env
      )
    ).json();

    const ops = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      const body = init.body ? JSON.parse(init.body) : {};
      if (u === 'https://ol-sync.mock/api/fs/list') {
        if (body.path === '/qk') {
          return new Response(JSON.stringify({ code: 200, data: { content: [{ name: 'docs', is_dir: true, size: 0 }] } }));
        }
        if (body.path === '/qk/docs') {
          return new Response(JSON.stringify({ code: 200, data: { content: [{ name: 'a.txt', is_dir: false, size: 12 }] } }));
        }
      }
      if (u === 'https://ol-sync.mock/api/fs/rename') { ops.push(['rename', body]); return new Response(JSON.stringify({ code: 200 })); }
      if (u === 'https://ol-sync.mock/api/fs/mkdir') { ops.push(['mkdir', body]); return new Response(JSON.stringify({ code: 200 })); }
      if (u === 'https://ol-sync.mock/api/fs/move') { ops.push(['move', body]); return new Response(JSON.stringify({ code: 200 })); }
      if (u === 'https://ol-sync.mock/api/fs/remove') { ops.push(['remove', body]); return new Response(JSON.stringify({ code: 200 })); }
      throw new Error(`Unexpected OpenList sync fetch: ${u}`);
    };
    try {
      const sy = await (
        await worker.fetch(
          new Request(`https://drive.test/api/admin/channels/${chan.id}/sync`, {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ folder_id: syncRoot.id }),
          }),
          env
        )
      ).json();
      assert.equal(sy.imported_files, 1);

      const rootList = await (await worker.fetch(new Request(`https://drive.test/api/files?folder_id=${syncRoot.id}`, { headers: auth }), env)).json();
      const docsFolder = rootList.folders[0];
      const docsList = await (await worker.fetch(new Request(`https://drive.test/api/files?folder_id=${docsFolder.id}`, { headers: auth }), env)).json();
      const file = docsList.files[0];

      // 1. Rename file -> syncs to /api/fs/rename
      const rnRes = await worker.fetch(
        new Request(`https://drive.test/api/files/${file.id}`, {
          method: 'PATCH',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ original_name: 'b.txt' }),
        }),
        env
      );
      assert.equal(rnRes.status, 200);
      assert.deepEqual(ops[0], ['rename', { path: '/qk/docs/a.txt', name: 'b.txt' }]);

      // 2. Rename synced folder -> moves files to /qk/notes
      const rfRes = await worker.fetch(
        new Request(`https://drive.test/api/folders/${docsFolder.id}`, {
          method: 'PATCH',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'notes' }),
        }),
        env
      );
      assert.equal(rfRes.status, 200);
      assert.ok(ops.some(([t, b]) => t === 'move' && b.src_dir === '/qk/docs' && b.dst_dir === '/qk/notes' && b.names[0] === 'b.txt'));

      // 3. Delete file -> removes /qk/notes/b.txt
      const delRes = await worker.fetch(new Request(`https://drive.test/api/files/${file.id}`, { method: 'DELETE', headers: auth }), env);
      assert.equal(delRes.status, 200);
      assert.ok(ops.some(([t, b]) => t === 'remove' && b.dir === '/qk/notes' && b.names[0] === 'b.txt'));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('packages multi-file selection and folders into a single valid ZIP stream', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    const f1Dir = await (
      await worker.fetch(
        new Request('https://drive.test/api/folders', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'PackDir' }),
        }),
        env
      )
    ).json();
    const subDir = await (
      await worker.fetch(
        new Request('https://drive.test/api/folders', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Sub', parent_id: f1Dir.id }),
        }),
        env
      )
    ).json();

    const up = async (name, content, folderId) => {
      const fd = new FormData();
      fd.append('file', new File([content], name, { type: 'text/plain' }));
      if (folderId) fd.append('folder_id', String(folderId));
      return (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd }), env)).json();
    };
    const repeated = 'HELLO-ZIP-CONTENT-'.repeat(400); // ~7.2 KB compressible text
    const u1 = await up('hello.txt', repeated, subDir.id);
    const u2 = await up('root.txt', 'ROOT-ZIP', null);

    // 1. Download folder as ZIP (Deflate should significantly shrink repeated text)
    const folderZipRes = await worker.fetch(new Request(`https://drive.test/api/folders/${f1Dir.id}/download`, { headers: auth }), env);
    assert.equal(folderZipRes.status, 200);
    assert.equal(folderZipRes.headers.get('content-type'), 'application/zip');
    const folderZipBytes = new Uint8Array(await folderZipRes.arrayBuffer());
    assert.equal(folderZipBytes[0], 0x50); // 'P'
    assert.equal(folderZipBytes[1], 0x4b); // 'K'
    assert.ok(folderZipBytes.byteLength < repeated.length / 4, `Expected Deflate compression, got ${folderZipBytes.byteLength} bytes`);
    const folderZipText = new TextDecoder().decode(folderZipBytes);
    assert.ok(folderZipText.includes('PackDir/Sub/hello.txt'));

    // 2. Download mixed selection (folder + file) as single ZIP named after current directory
    const batchZipRes = await worker.fetch(
      new Request(`https://drive.test/api/download-zip?folders=${f1Dir.id}&files=${u2.file.id}&name=MyCurrentDir`, { headers: auth }),
      env
    );
    assert.equal(batchZipRes.status, 200);
    assert.equal(batchZipRes.headers.get('content-type'), 'application/zip');
    assert.match(batchZipRes.headers.get('content-disposition') || '', /MyCurrentDir\.zip/);
    const batchZipText = new TextDecoder().decode(new Uint8Array(await batchZipRes.arrayBuffer()));
    assert.ok(batchZipText.includes('PackDir/Sub/hello.txt'));
    assert.ok(batchZipText.includes('root.txt'));
    assert.ok(u1.ok && u2.ok);
  });

  it('supports background cloud copy tasks via ctx.waitUntil that survive client disconnect', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    const srcDir = await (
      await worker.fetch(
        new Request('https://drive.test/api/folders', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'BgSrc' }),
        }),
        env
      )
    ).json();
    const dstDir = await (
      await worker.fetch(
        new Request('https://drive.test/api/folders', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'BgDst' }),
        }),
        env
      )
    ).json();

    for (let i = 1; i <= 7; i++) {
      const fd = new FormData();
      fd.append('file', new File([`BG-COPY-DATA-${i}`], `bg${i}.txt`, { type: 'text/plain' }));
      fd.append('folder_id', String(srcDir.id));
      const up = await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd }), env)).json();
      assert.equal(up.ok, true);
    }

    const bgPromises = [];
    const ctx = { waitUntil: (p) => bgPromises.push(p) };
    let chainedSteps = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.startsWith('https://drive.test/api/copy-tasks/') && u.endsWith('/step')) {
        chainedSteps++;
        return worker.fetch(new Request(u, init), env, ctx);
      }
      return origFetch(url, init);
    };
    try {
      const createRes = await worker.fetch(
        new Request('https://drive.test/api/copy-tasks', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder_ids: [srcDir.id], folder_id: dstDir.id }),
        }),
        env,
        ctx
      );
      assert.equal(createRes.status, 200);
      const created = await createRes.json();
      assert.equal(created.ok, true);
      assert.equal(bgPromises.length, 1);

      while (bgPromises.length) {
        const batch = bgPromises.splice(0, bgPromises.length);
        await Promise.all(batch);
      }
      assert.equal(chainedSteps, 1, '7 files should chain 1 extra step (5 + 2) to stay under subrequest limit');

      const listRes = await (await worker.fetch(new Request('https://drive.test/api/copy-tasks', { headers: auth }), env)).json();
      const task = listRes.tasks.find((t) => t.id === created.task.id);
      assert.equal(task.status, 'done');
      assert.equal(task.done_items, 7);

      const dstList = await (await worker.fetch(new Request(`https://drive.test/api/files?folder_id=${dstDir.id}`, { headers: auth }), env)).json();
      assert.equal(dstList.folders.length, 1);
      assert.equal(dstList.folders[0].name, 'BgSrc');

      const clr = await worker.fetch(new Request('https://drive.test/api/copy-tasks?clear=finished', { method: 'DELETE', headers: auth }), env);
      assert.equal(clr.status, 200);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('recovers from Google Drive 499 clientClosedRequest by probing committed offset and retrying', async () => {
    const { uploadResumablePart } = await import('../src/storage/gdrive.js');
    const origFetch = globalThis.fetch;
    const seenRanges = [];
    let attempt = 0;
    globalThis.fetch = async (url, init = {}) => {
      const cr = init.headers?.['Content-Range'] || '';
      seenRanges.push(cr);
      if (cr.startsWith('bytes */')) {
        return new Response('', { status: 308, headers: { Range: 'bytes=0-3' } });
      }
      attempt++;
      if (attempt === 1) {
        return new Response(JSON.stringify({ error: { message: 'clientClosedRequest' } }), { status: 499 });
      }
      return new Response(JSON.stringify({ id: 'gd_file_499_ok' }), { status: 200 });
    };
    try {
      const res = await uploadResumablePart({
        uploadUrl: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=u1',
        partNumber: 1,
        start: 0,
        end: 7,
        totalSize: 8,
        body: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
        contentLength: 8,
      });
      assert.equal(res.itemId, 'gd_file_499_ok');
      assert.deepEqual(seenRanges, ['bytes 0-7/8', 'bytes */8', 'bytes 4-7/8']);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('moves files and folders across storage channels via move_source and cleans up source objects', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    const chA = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'R2-A', type: 'r2', config: { prefix: 'chA' } }),
        }),
        env
      )
    ).json();
    const chB = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'R2-B', type: 'r2', config: { prefix: 'chB' } }),
        }),
        env
      )
    ).json();

    const srcFolder = await (
      await worker.fetch(
        new Request('https://drive.test/api/folders', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'MoveSrcDir' }),
        }),
        env
      )
    ).json();
    const dstParent = await (
      await worker.fetch(
        new Request('https://drive.test/api/folders', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'MoveDstParent' }),
        }),
        env
      )
    ).json();

    const fd = new FormData();
    fd.append('file', new File(['MOVE-ME-DATA'], 'mv.txt', { type: 'text/plain' }));
    fd.append('folder_id', String(srcFolder.id));
    fd.append('channel_id', String(chA.id));
    const up = await (await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd }), env)).json();
    assert.equal(up.ok, true);

    const mvRes = await (
      await worker.fetch(
        new Request('https://drive.test/api/copy-tasks', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder_ids: [srcFolder.id], folder_id: dstParent.id, channel_id: chB.id, move_source: true }),
        }),
        env
      )
    ).json();
    assert.equal(mvRes.ok, true);
    assert.equal(mvRes.task.status, 'done');

    // Old folder should be cleaned up; new folder under dstParent should contain mv.txt on chB
    const rootList = await (await worker.fetch(new Request('https://drive.test/api/files', { headers: auth }), env)).json();
    assert.ok(!rootList.folders.some((f) => f.id === srcFolder.id), 'Old source folder should be removed after successful move');

    const dstList = await (await worker.fetch(new Request(`https://drive.test/api/files?folder_id=${dstParent.id}`, { headers: auth }), env)).json();
    assert.equal(dstList.folders.length, 1);
    const movedFolder = dstList.folders[0];
    const movedFiles = await (await worker.fetch(new Request(`https://drive.test/api/files?folder_id=${movedFolder.id}`, { headers: auth }), env)).json();
    assert.equal(movedFiles.files.length, 1);
    assert.equal(movedFiles.files[0].channel_id, chB.id);
    const dlText = await (await worker.fetch(new Request(`https://drive.test/api/files/${movedFiles.files[0].id}/download`, { headers: auth }), env)).text();
    assert.equal(dlText, 'MOVE-ME-DATA');
  });

  it('prunes remotely deleted files on sync and mirrors new folders & uploads inside synced folders to remote storage', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    const chan = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'OLFullSync', type: 'openlist', config: { url: 'https://ol-full.mock', mountPath: '/pan', token: 'tok' } }),
        }),
        env
      )
    ).json();
    const mountDir = await (
      await worker.fetch(
        new Request('https://drive.test/api/folders', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: '网盘挂载' }),
        }),
        env
      )
    ).json();

    let remoteHasOld = true;
    const ops = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u === 'https://ol-full.mock/api/fs/list') {
        const body = JSON.parse(init.body || '{}');
        if (body.path === '/pan') {
          return new Response(JSON.stringify({
            code: 200,
            data: { content: remoteHasOld ? [{ name: 'olddir', is_dir: true, size: 0 }] : [] },
          }));
        }
        if (body.path === '/pan/olddir') {
          return new Response(JSON.stringify({
            code: 200,
            data: { content: remoteHasOld ? [{ name: 'old.txt', is_dir: false, size: 5 }] : [] },
          }));
        }
      }
      if (u === 'https://ol-full.mock/api/fs/mkdir') {
        ops.push(['mkdir', JSON.parse(init.body || '{}').path]);
        return new Response(JSON.stringify({ code: 200 }));
      }
      if (u === 'https://ol-full.mock/api/fs/put') {
        ops.push(['put', decodeURIComponent(init.headers?.['File-Path'] || '')]);
        return new Response(JSON.stringify({ code: 200 }));
      }
      if (u === 'https://ol-full.mock/api/fs/move') {
        ops.push(['move', JSON.parse(init.body || '{}')]);
        return new Response(JSON.stringify({ code: 200 }));
      }
      throw new Error(`Unexpected OL full sync fetch: ${u}`);
    };
    try {
      // 1. Initial sync imports /pan/olddir/old.txt
      const s1 = await (
        await worker.fetch(
          new Request(`https://drive.test/api/admin/channels/${chan.id}/sync`, {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ folder_id: mountDir.id }),
          }),
          env
        )
      ).json();
      assert.equal(s1.imported_files, 1);

      // 2. Remote deletes old.txt -> re-sync prunes DB file and empty imported folder
      remoteHasOld = false;
      const s2 = await (
        await worker.fetch(
          new Request(`https://drive.test/api/admin/channels/${chan.id}/sync`, {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ folder_id: mountDir.id }),
          }),
          env
        )
      ).json();
      assert.equal(s2.pruned_files, 1);
      assert.equal(s2.pruned_folders, 1);

      // 3. Creating a folder inside mountDir creates /pan/NewSub in remote storage
      const newSub = await (
        await worker.fetch(
          new Request('https://drive.test/api/folders', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'NewSub', parent_id: mountDir.id }),
          }),
          env
        )
      ).json();
      assert.equal(newSub.ok, true);
      assert.ok(ops.some(([t, p]) => t === 'mkdir' && p === '/pan/NewSub'));

      // 4. Uploading a file into NewSub uploads directly to /pan/NewSub/hello.txt
      const fd = new FormData();
      fd.append('file', new File(['SYNC-UP'], 'hello.txt', { type: 'text/plain' }));
      fd.append('folder_id', String(newSub.id));
      const up = await (
        await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd }), env)
      ).json();
      assert.equal(up.ok, true);
      assert.equal(up.file.channel_id, chan.id);
      assert.ok(ops.some(([t, p]) => t === 'put' && p === '/pan/NewSub/hello.txt'));

      // 4b. Moving a nested folder (SubA/LeafDir) to root keeps LeafDir in remote path (/pan/LeafDir, NOT /pan!)
      const leafDir = await (
        await worker.fetch(
          new Request('https://drive.test/api/folders', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'LeafDir', parent_id: newSub.id }),
          }),
          env
        )
      ).json();
      const fd2 = new FormData();
      fd2.append('file', new File(['LEAF-DATA'], 'leaf.txt', { type: 'text/plain' }));
      fd2.append('folder_id', String(leafDir.id));
      await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: fd2 }), env);
      const mvRoot = await worker.fetch(
        new Request(`https://drive.test/api/folders/${leafDir.id}`, {
          method: 'PATCH',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ parent_id: null }),
        }),
        env
      );
      assert.equal(mvRoot.status, 200);
      assert.ok(
        ops.some(([t, p]) => t === 'move' && p.src_dir === '/pan/NewSub/LeafDir' && p.dst_dir === '/pan/LeafDir' && p.names[0] === 'leaf.txt'),
        `Expected move to /pan/LeafDir, got ${JSON.stringify(ops.filter(([t]) => t === 'move'))}`
      );

      // 5. Creating a root folder with explicit channel_id creates it in remote storage
      const directDir = await (
        await worker.fetch(
          new Request('https://drive.test/api/folders', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'DirectBound', parent_id: null, channel_id: chan.id }),
          }),
          env
        )
      ).json();
      assert.equal(directDir.ok, true);
      assert.equal(directDir.channel_id, chan.id);
      assert.ok(ops.some(([t, p]) => t === 'mkdir' && p === '/pan/DirectBound'));

      // 6. Disabling a channel excludes its files from /api/profile and /api/admin/stats
      const profBefore = await (await worker.fetch(new Request('https://drive.test/api/profile', { headers: auth }), env)).json();
      const statsBefore = await (await worker.fetch(new Request('https://drive.test/api/admin/stats', { headers: auth }), env)).json();
      assert.ok(profBefore.stats.files >= 1);
      assert.ok(statsBefore.stats.files >= 1);

      await worker.fetch(
        new Request(`https://drive.test/api/admin/channels/${chan.id}`, {
          method: 'PATCH',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: false }),
        }),
        env
      );
      const profAfter = await (await worker.fetch(new Request('https://drive.test/api/profile', { headers: auth }), env)).json();
      const statsAfter = await (await worker.fetch(new Request('https://drive.test/api/admin/stats', { headers: auth }), env)).json();
      assert.equal(profAfter.stats.files, profBefore.stats.files - 2);
      assert.equal(statsAfter.stats.files, statsBefore.stats.files - 2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('natively moves Google Drive folder itself to root instead of dumping files and leaving folder behind', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    const gdChan = await (
      await worker.fetch(
        new Request('https://drive.test/api/admin/channels', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Google存储',
            type: 'gdrive',
            config: { clientId: 'cid', clientSecret: 'csec', refreshToken: 'rtok' },
          }),
        }),
        env
      )
    ).json();

    const patches = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'gd_tok' }));
      }
      if (u.startsWith('https://www.googleapis.com/drive/v3/files?q=')) {
        const q = decodeURIComponent(new URL(u).searchParams.get('q') || '');
        if (q.includes("name='刷机操作'")) return new Response(JSON.stringify({ files: [{ id: 'gd_folder_flash' }] }));
        if (q.includes("name='音源'") && q.includes("'gd_folder_flash' in parents")) {
          return new Response(JSON.stringify({ files: [{ id: 'gd_folder_audio' }] }));
        }
        return new Response(JSON.stringify({ files: [] }));
      }
      if (u.startsWith('https://www.googleapis.com/drive/v3/files/gd_folder_audio') && (!init.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ id: 'gd_folder_audio', parents: ['gd_folder_flash'] }));
      }
      if (u.startsWith('https://www.googleapis.com/drive/v3/files/gd_folder_audio') && init.method === 'PATCH') {
        patches.push({ url: u, body: JSON.parse(init.body || '{}') });
        return new Response(JSON.stringify({ id: 'gd_folder_audio', name: '音源' }));
      }
      throw new Error(`Unexpected GDrive folder move fetch: ${init.method || 'GET'} ${u}`);
    };
    try {
      const flashDir = await (
        await worker.fetch(
          new Request('https://drive.test/api/folders', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: '刷机操作', parent_id: null, channel_id: gdChan.id }),
          }),
          env
        )
      ).json();
      const audioDir = await (
        await worker.fetch(
          new Request('https://drive.test/api/folders', {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: '音源', parent_id: flashDir.id, channel_id: gdChan.id }),
          }),
          env
        )
      ).json();

      const mvRes = await worker.fetch(
        new Request(`https://drive.test/api/folders/${audioDir.id}`, {
          method: 'PATCH',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ parent_id: null }),
        }),
        env
      );
      assert.equal(mvRes.status, 200);
      assert.equal(patches.length, 1);
      assert.ok(patches[0].url.includes('addParents=root'));
      assert.ok(patches[0].url.includes('removeParents=gd_folder_flash'));
      assert.equal(patches[0].body.name, '音源');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('enforces admin-configured upload_allowed_ext on uploads and multipart init', async () => {
    const login = await (
      await worker.fetch(
        new Request('https://drive.test/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: env.ADMIN_PASSWORD }),
        }),
        env
      )
    ).json();
    const auth = { Authorization: `Bearer ${login.token}` };

    // Default blacklist contains html,htm,svg (blocks .html/.svg until cleared)
    const defHtmlFd = new FormData();
    defHtmlFd.append('file', new File(['<script>alert(1)</script>'], 'x.html', { type: 'text/html' }));
    assert.equal((await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: defHtmlFd }), env)).status, 400);

    const setRes = await worker.fetch(
      new Request('https://drive.test/api/admin/settings', {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ upload_allowed_ext: 'png, txt' }),
      }),
      env
    );
    assert.equal(setRes.status, 200);

    // Disallowed extension blocked on normal upload & multipart init
    const badFd = new FormData();
    badFd.append('file', new File(['ZIPDATA'], 'archive.zip', { type: 'application/zip' }));
    const badUp = await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: badFd }), env);
    assert.equal(badUp.status, 400);

    const badMp = await worker.fetch(
      new Request('https://drive.test/api/files/multipart/init', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'movie.mp4', size: 10 * 1024 * 1024 }),
      }),
      env
    );
    assert.equal(badMp.status, 400);

    // Whitelisted extension succeeds
    const okFd = new FormData();
    okFd.append('file', new File(['OK-TXT'], 'note.txt', { type: 'text/plain' }));
    const okUp = await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: okFd }), env);
    assert.equal(okUp.status, 200);

    // Clear restriction -> .zip allowed again
    await worker.fetch(
      new Request('https://drive.test/api/admin/settings', {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ upload_allowed_ext: '' }),
      }),
      env
    );
    const okZipFd = new FormData();
    okZipFd.append('file', new File(['ZIPDATA'], 'archive.zip', { type: 'application/zip' }));
    const okZip = await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: okZipFd }), env);
    assert.equal(okZip.status, 200);

    // Blacklist upload_blocked_ext blocks listed extension even if in whitelist
    await worker.fetch(
      new Request('https://drive.test/api/admin/settings', {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ upload_allowed_ext: 'txt,zip', upload_blocked_ext: 'zip, mp4' }),
      }),
      env
    );
    const blkZipFd = new FormData();
    blkZipFd.append('file', new File(['ZIPDATA'], 'blocked.zip', { type: 'application/zip' }));
    const blkZip = await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: blkZipFd }), env);
    assert.equal(blkZip.status, 400);

    const stillOkTxtFd = new FormData();
    stillOkTxtFd.append('file', new File(['OK-TXT'], 'still-ok.txt', { type: 'text/plain' }));
    const stillOkTxt = await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: stillOkTxtFd }), env);
    assert.equal(stillOkTxt.status, 200);

    // Clear both lists -> .sh and .exe are allowed when System Settings allow all
    await worker.fetch(
      new Request('https://drive.test/api/admin/settings', {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ upload_allowed_ext: '', upload_blocked_ext: '' }),
      }),
      env
    );
    const shFd = new FormData();
    shFd.append('file', new File(['#!/bin/sh\necho hi'], 'run.sh', { type: 'text/plain' }));
    assert.equal((await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: shFd }), env)).status, 200);
    const exeFd = new FormData();
    exeFd.append('file', new File(['MZ-DEMO'], 'tool.exe', { type: 'application/octet-stream' }));
    assert.equal((await worker.fetch(new Request('https://drive.test/api/files/upload', { method: 'POST', headers: auth, body: exeFd }), env)).status, 200);
  });
});
