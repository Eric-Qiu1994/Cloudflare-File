import { ensureInitialized, getSetting } from './db.js';
import { handleCompatApi, handleDirectFile } from './routes/compat-api.js';
import { handleApiRoute, processPendingCopyTasks } from './routes/drive.js';
import { FAVICON_SVG, renderAppHtml } from './ui.js';
import { jsonResponse } from './utils.js';

export default {
  async fetch(request, env, ctx) {
    // Support Dashboard bindings named `D1`/`R2` as well as `d1`/`DB`/`R2_BUCKET`
    const runtimeEnv = {
      ...env,
      DB: env.D1 || env.d1 || env.DB,
      R2_BUCKET: env.R2 || env.r2 || env.R2_BUCKET,
    };

    try {
      await ensureInitialized(runtimeEnv);
    } catch (err) {
      return jsonResponse({ ok: false, error: `Initialization error: ${err.message}` }, 500);
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // 0. Site favicon
    if ((path === '/favicon.ico' || path === '/favicon.svg') && request.method === 'GET') {
      return new Response(FAVICON_SVG, {
        status: 200,
        headers: {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Cache-Control': 'public, max-age=86400',
        },
      });
    }

    // 1. update-file compatible API endpoint (/api.php and /api/v1/compat)
    if (path === '/api.php' || path === '/api/v1/compat') {
      return handleCompatApi(request, runtimeEnv, url);
    }

    // 2. Direct file serving: /file/<id>/<original_name> or /file/<name>
    if (path.startsWith('/file/') && request.method === 'GET') {
      const rest = path.slice('/file/'.length);
      if (!rest) return jsonResponse({ ok: false, error: 'Invalid file name.' }, 400);
      const segments = rest.split('/').map((s) => decodeURIComponent(s));
      if (segments.length === 2 && /^\d+$/.test(segments[0]) && segments[1]) {
        return handleDirectFile(request, runtimeEnv, { id: Number(segments[0]), name: segments[1] });
      }
      if (segments.length === 1 && segments[0]) {
        return handleDirectFile(request, runtimeEnv, { id: 0, name: segments[0] });
      }
      return jsonResponse({ ok: false, error: 'Invalid file path.' }, 400);
    }

    // 3. Drive, Share & Admin JSON APIs
    if (path.startsWith('/api/')) {
      return handleApiRoute(request, runtimeEnv, url, ctx);
    }

    // 4. Web UI (SPA for /, /s/:code, and /reset-email/:token)
    if (request.method === 'GET' && (path === '/' || path.startsWith('/s/') || path.startsWith('/reset-email/'))) {
      const siteTitle = await getSetting(runtimeEnv.DB, 'site_title', runtimeEnv.SITE_TITLE || 'Cloudflare-File 私有云盘');
      return new Response(renderAppHtml(siteTitle), {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    return jsonResponse({ ok: false, error: 'Not found' }, 404);
  },

  async scheduled(_event, env, ctx) {
    const runtimeEnv = {
      ...env,
      DB: env.D1 || env.d1 || env.DB,
      R2_BUCKET: env.R2 || env.r2 || env.R2_BUCKET,
    };
    await ensureInitialized(runtimeEnv);
    const p = processPendingCopyTasks(runtimeEnv, ctx);
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(p);
    else await p;
  },
};
