export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#4f46e5"/>
      <stop offset="100%" stop-color="#7c3aed"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="16" fill="url(#g)"/>
  <path d="M44.5 44H21a9 9 0 0 1-1.3-17.9A12 12 0 0 1 42.6 23a8.5 8.5 0 0 1 1.9 16.8V44z" fill="#fff"/>
  <path d="M32 39v-9m0 0-3.5 3.5M32 30l3.5 3.5" stroke="#4f46e5" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
</svg>`;

export function renderAppHtml(siteTitle = 'Cloudflare-File 私有云盘') {
  const safeTitle = String(siteTitle).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<title>${safeTitle}</title>
<style>
  :root{--bg:#f3f4f8;--card:#fff;--text:#1e293b;--muted:#64748b;--border:#e2e8f0;--primary:#4f46e5;--primary2:#7c3aed;--danger:#dc2626;--ok:#16a34a;--ease:cubic-bezier(.22,1,.36,1)}
  @keyframes popIn{from{opacity:0;transform:translateY(-6px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}
  @keyframes fadeIn{from{opacity:0}to{opacity:1}}
  @keyframes modalIn{from{opacity:0;transform:translateY(10px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
  @keyframes toastIn{from{opacity:0;transform:translateY(10px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}
  @keyframes cardIn{from{opacity:0}to{opacity:1}}
  @keyframes orbFloat{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(18px,-14px) scale(1.06)}}
  @keyframes pulseDot{0%,100%{opacity:1;box-shadow:0 0 0 0 rgba(34,211,238,.6)}50%{opacity:.75;box-shadow:0 0 0 6px rgba(34,211,238,0)}}
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  html,body{overflow-x:hidden}
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text);min-height:100vh}
  button,a,input,select{touch-action:manipulation}
  .grad{background:linear-gradient(135deg,var(--primary),var(--primary2));color:#fff}
  header{padding:14px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;box-shadow:0 4px 18px rgba(79,70,229,.2)}
  .brand{font-size:18px;font-weight:700;display:flex;align-items:center;gap:8px;cursor:pointer;transition:opacity .18s var(--ease),transform .15s var(--ease)}
  .brand:hover{opacity:.92}
  .brand:active{transform:scale(.98)}
  nav{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .nav-btn{background:rgba(255,255,255,.16);color:#fff;border:0;padding:7px 14px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:500;transition:background .18s var(--ease),transform .14s var(--ease),box-shadow .18s var(--ease)}
  .nav-btn.active,.nav-btn:hover{background:rgba(255,255,255,.28)}
  .nav-btn:active{transform:scale(.96)}
  .wrap{max-width:1120px;margin:22px auto;padding:0 16px 40px}
  .card{background:var(--card);border-radius:14px;padding:20px;box-shadow:0 2px 12px rgba(15,23,42,.06);margin-bottom:18px;animation:cardIn .18s ease}
  .toolbar-card{position:relative;z-index:30;overflow:visible}
  .btn{background:linear-gradient(135deg,var(--primary),var(--primary2));color:#fff;border:0;padding:8px 14px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;display:inline-flex;align-items:center;gap:6px;transition:background .18s var(--ease),color .18s var(--ease),transform .14s var(--ease),box-shadow .18s var(--ease),filter .18s var(--ease)}
  .btn:not(:disabled):hover{filter:brightness(1.06);transform:translateY(-1px);box-shadow:0 4px 12px rgba(79,70,229,.22)}
  .btn:not(:disabled):active{transform:scale(.96);box-shadow:none}
  .btn:disabled{opacity:.6;cursor:not-allowed}
  .btn-sm{padding:5px 10px;font-size:12px;border-radius:6px}
  .btn-ghost{background:#f1f5f9;color:var(--text)}
  .btn-ghost:not(:disabled):hover{background:#e2e8f0;filter:none;box-shadow:none}
  .btn-danger{background:var(--danger);color:#fff}
  .btn-danger:not(:disabled):hover{box-shadow:0 4px 12px rgba(220,38,38,.25)}
  input,select,textarea{width:100%;padding:9px 11px;border:1px solid var(--border);border-radius:8px;font-size:14px;background:#fff;color:var(--text);transition:border-color .18s var(--ease),box-shadow .18s var(--ease),background .18s var(--ease)}
  select{cursor:pointer}
  input:focus,select:focus,textarea:focus{outline:none;border-color:var(--primary);box-shadow:0 0 0 3px rgba(79,70,229,.14)}
  label{display:block;font-size:12px;font-weight:600;color:var(--muted);margin:10px 0 4px}
  .row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  .spacer{flex:1}
  .dropzone{border:2px dashed #c7d2fe;border-radius:12px;padding:24px;text-align:center;background:#fafaff;cursor:pointer;transition:border-color .18s var(--ease),background .18s var(--ease),transform .16s var(--ease)}
  .dropzone.over{border-color:var(--primary);background:#eef2ff;transform:scale(1.005)}
  table{width:100%;border-collapse:collapse;font-size:13.5px}
  .table-wrap{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}
  th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--border);vertical-align:middle}
  td{transition:background .15s ease}
  th{color:var(--muted);font-size:12px;font-weight:600;white-space:nowrap}
  tr:hover td{background:#f8fafc}
  .mob-only{display:none}
  .mob-meta{display:none;font-size:11.5px;color:var(--muted);margin-top:3px;gap:6px;flex-wrap:wrap;align-items:center}
  .mob-more{display:none;background:#f1f5f9;color:var(--text);border:0;width:30px;height:30px;border-radius:8px;cursor:pointer;font-size:16px;font-weight:700;align-items:center;justify-content:center;flex-shrink:0}
  .mob-more:active{background:#e2e8f0;transform:scale(.94)}
  .badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;text-transform:uppercase;background:#eef2ff;color:var(--primary)}
  .badge-tg{background:#e0f2fe;color:#0284c7}
  .badge-s3{background:#fef3c7;color:#b45309}
  .badge-webdav{background:#dcfce7;color:#15803d}
  .badge-hf{background:#fef9c3;color:#a16207}
  .badge-drive{background:#ede9fe;color:#6d28d9}
  .badge-gh{background:#e2e8f0;color:#0f172a}
  .badge-on{background:#dcfce7;color:#15803d;margin-left:6px}
  .file-row[draggable="true"],.folder-row[draggable="true"]{cursor:grab;user-select:none}
  .file-row.selected td,.folder-row.selected td{background:#eef2ff !important}
  .file-row.selected td:first-child,.folder-row.selected td:first-child{box-shadow:inset 3px 0 0 var(--primary)}
  .drop-target.drag-over,.drop-target.drag-over td{background:#e0e7ff !important;outline:2px dashed var(--primary)}
  .user-menu{position:relative}
  .user-trigger{background:rgba(255,255,255,.18);color:#fff;border:0;padding:5px 12px 5px 6px;border-radius:999px;cursor:pointer;font-size:13px;font-weight:600;display:inline-flex;align-items:center;gap:8px;transition:background .18s var(--ease),transform .14s var(--ease)}
  .user-trigger:hover{background:rgba(255,255,255,.3)}
  .user-trigger:active{transform:scale(.96)}
  .avatar{width:26px;height:26px;border-radius:50%;background:rgba(255,255,255,.28);display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700}
  .avatar-lg{width:54px;height:54px;border-radius:16px;background:rgba(255,255,255,.22);display:inline-flex;align-items:center;justify-content:center;font-size:22px;font-weight:700;flex-shrink:0}
  .dropdown{position:absolute;right:0;top:calc(100% + 8px);min-width:150px;background:#fff;color:var(--text);border-radius:12px;box-shadow:0 12px 32px rgba(15,23,42,.18);border:1px solid var(--border);padding:6px;display:none;z-index:60;transform-origin:top right}
  .dropdown.open{display:block;animation:popIn .16s var(--ease) both}
  .dd-item{width:100%;text-align:left;background:transparent;border:0;padding:9px 12px;border-radius:8px;font-size:13.5px;color:var(--text);cursor:pointer;display:flex;align-items:center;gap:8px;font-weight:500;transition:background .15s var(--ease),transform .14s var(--ease),color .15s var(--ease)}
  .dd-item:hover{background:#f1f5f9;transform:translateX(2px)}
  .dd-item:active{background:#e2e8f0;transform:scale(.98)}
  .dd-item.danger{color:var(--danger)}
  .dd-item.danger:hover{background:#fef2f2}
  .dd-sep{height:1px;background:var(--border);margin:4px 0}
  .profile-hero{border-radius:16px;padding:22px 24px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:18px;box-shadow:0 8px 24px rgba(79,70,229,.22)}
  .hero-pills{display:flex;gap:10px;flex-wrap:wrap}
  .hero-pill{background:rgba(255,255,255,.16);padding:8px 14px;border-radius:12px;text-align:center;min-width:86px;transition:background .18s var(--ease),transform .18s var(--ease)}
  .hero-pill:hover{background:rgba(255,255,255,.24);transform:translateY(-1px)}
  .hero-pill .pv{font-size:16px;font-weight:700}
  .hero-pill .pk{font-size:11px;opacity:.85;margin-top:2px}
  .tabs{display:flex;gap:8px;flex-wrap:wrap;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:18px}
  .tab-btn{background:#f1f5f9;color:var(--muted);border:0;padding:8px 15px;border-radius:10px;cursor:pointer;font-size:13.5px;font-weight:600;transition:background .18s var(--ease),color .18s var(--ease),transform .14s var(--ease),box-shadow .18s var(--ease)}
  .tab-btn:hover{background:#e2e8f0;color:var(--text)}
  .tab-btn:active{transform:scale(.96)}
  .tab-btn.active{background:linear-gradient(135deg,var(--primary),var(--primary2));color:#fff;box-shadow:0 4px 12px rgba(79,70,229,.25)}
  .settings-layout{display:flex;gap:20px;align-items:flex-start}
  .vtabs{width:196px;flex-shrink:0;display:flex;flex-direction:column;gap:6px;border-right:1px solid var(--border);padding-right:14px}
  .vtab-btn{width:100%;text-align:left;background:#f8fafc;color:var(--muted);border:0;padding:10px 13px;border-radius:10px;cursor:pointer;font-size:13.5px;font-weight:600;display:flex;align-items:center;gap:8px;transition:background .18s var(--ease),color .18s var(--ease),transform .14s var(--ease),box-shadow .18s var(--ease)}
  .vtab-btn:hover{background:#eef2ff;color:var(--text);transform:translateX(2px)}
  .vtab-btn:active{transform:scale(.97)}
  .vtab-btn.active{background:linear-gradient(135deg,var(--primary),var(--primary2));color:#fff;box-shadow:0 4px 12px rgba(79,70,229,.22)}
  .settings-panel{flex:1;min-width:0;animation:cardIn .18s var(--ease) both}
  .bar{height:6px;background:#e2e8f0;border-radius:999px;overflow:hidden;margin-top:5px;max-width:180px}
  .bar > span{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--primary),var(--primary2));transition:width .25s var(--ease)}
  .bar > span.warn{background:#f59e0b}
  .bar > span.full{background:var(--danger)}
  .tool-menu{position:relative;display:inline-block}
  .tool-dd{position:absolute;left:0;top:calc(100% + 6px);min-width:176px;background:#fff;color:var(--text);border-radius:10px;box-shadow:0 12px 32px rgba(15,23,42,.2);border:1px solid var(--border);padding:6px;display:none;z-index:65;transform-origin:top left}
  .tool-dd.open{display:block;animation:popIn .16s var(--ease) both}
  .ctx-menu{position:fixed;min-width:168px;background:#fff;color:var(--text);border-radius:10px;box-shadow:0 12px 32px rgba(15,23,42,.2);border:1px solid var(--border);padding:6px;display:none;z-index:75;transform-origin:top left}
  .ctx-menu.open{display:block;animation:popIn .15s var(--ease) both}
  .crumbs{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:13px;margin-bottom:12px}
  .crumbs a{color:var(--primary);text-decoration:none;cursor:pointer;font-weight:600;transition:background .16s var(--ease),color .16s var(--ease)}
  .crumbs a:hover{background:#eef2ff}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px}
  .stat{background:#f8fafc;border:1px solid var(--border);border-radius:12px;padding:14px}
  .stat .v{font-size:22px;font-weight:700;color:var(--primary);margin-top:4px}
  .stat .k{font-size:12px;color:var(--muted)}
  .modal-bg{position:fixed;inset:0;background:rgba(15,23,42,.55);display:none;align-items:center;justify-content:center;padding:16px;z-index:50;backdrop-filter:blur(2px)}
  .modal-bg.open{display:flex;animation:fadeIn .16s ease both}
  .modal{background:#fff;border-radius:14px;max-width:720px;width:100%;max-height:88vh;overflow:auto;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,.25)}
  .modal-bg.open .modal{animation:modalIn .2s var(--ease) both}
  .toast{position:fixed;right:18px;bottom:18px;background:#0f172a;color:#fff;padding:10px 16px;border-radius:10px;font-size:13px;display:none;z-index:80;box-shadow:0 10px 26px rgba(15,23,42,.28)}
  .toast.open{display:block;animation:toastIn .2s var(--ease) both}
  .login-box{max-width:420px;margin:80px auto}
  .auth-stage{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px 16px;background:#f8fafc;color:var(--text)}
  .auth-card{width:100%;max-width:392px;padding:32px 28px 26px;border-radius:16px;background:#fff;border:1px solid var(--border);box-shadow:0 8px 28px rgba(15,23,42,.06);animation:modalIn .24s var(--ease) both}
  .auth-brand{display:flex;align-items:center;gap:10px;margin-bottom:20px}
  .auth-mark{width:36px;height:36px;border-radius:10px;background:linear-gradient(135deg,var(--primary),var(--primary2));color:#fff;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0}
  .auth-brand-title{font-size:17px;font-weight:700;color:#0f172a;line-height:1.2}
  .auth-card h2{margin:0 0 4px;font-size:20px;color:#0f172a;font-weight:700}
  .auth-sub{margin:0 0 18px;font-size:13px;color:var(--muted);line-height:1.5}
  .auth-field{position:relative}
  .auth-card input{background:#fff;border:1px solid #cbd5e1;color:#0f172a;padding:10px 12px;border-radius:9px}
  .auth-card input:focus{border-color:var(--primary);box-shadow:0 0 0 3px rgba(79,70,229,.12)}
  .auth-eye{position:absolute;right:8px;top:50%;transform:translateY(-50%);background:transparent;border:0;color:#64748b;cursor:pointer;padding:4px 6px;border-radius:6px;font-size:14px;transition:color .15s ease,background .15s ease}
  .auth-eye:hover{color:#0f172a;background:#f1f5f9}
  .auth-btn{width:100%;justify-content:center;padding:10px 16px;font-size:14px;border-radius:9px}
  .auth-link{background:transparent;border:0;color:var(--muted);cursor:pointer;font-size:12.5px;font-weight:500;padding:6px 10px;border-radius:8px;transition:color .16s ease,background .16s ease}
  .auth-link:hover{color:var(--primary);background:#f1f5f9}
  pre{background:#0f172a;color:#e2e8f0;padding:12px;border-radius:8px;overflow:auto;font-size:12px;line-height:1.5;max-width:100%}
  .preview-box img,.preview-box video{max-width:100%;max-height:62vh;border-radius:8px;display:block;margin:0 auto}
  .preview-box iframe{width:100%;height:62vh;border:1px solid var(--border);border-radius:8px}
  .muted{color:var(--muted);font-size:12.5px}
  .chan-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(350px,1fr));gap:14px}
  .chan-card{background:#fff;border:1px solid var(--border);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;transition:border-color .18s var(--ease),box-shadow .18s var(--ease)}
  .chan-card:hover{border-color:#c7d2fe;box-shadow:0 4px 14px rgba(15,23,42,.05)}
  .chan-card.is-def{border-color:#a5b4fc;background:linear-gradient(180deg,#fafbff 0%,#fff 100%)}
  .chan-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
  .chan-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
  .chan-title strong{font-size:15px;word-break:break-word}
  .chan-status{font-size:12px;font-weight:600;white-space:nowrap;flex-shrink:0}
  .chan-stats{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;align-items:center;background:#f8fafc;border-radius:9px;padding:10px 12px;font-size:12.5px}
  .chan-actions{display:flex;flex-wrap:wrap;gap:6px;padding-top:10px;border-top:1px solid var(--border)}
  .chan-form-row{display:flex;gap:10px}
  .chan-opts-box{background:#f8fafc;border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-top:12px;display:flex;flex-direction:column;gap:8px}
  .chan-opts-box label{margin:0;display:flex;align-items:center;gap:8px;font-weight:500;cursor:pointer}
  .chan-opts-box input[type="checkbox"]{width:auto;margin:0;flex-shrink:0}
  @media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms !important;transition-duration:.01ms !important}}
  @media(max-width:768px){
    .mob-more{display:inline-flex}
  }
  @media(max-width:720px){
    .settings-layout{flex-direction:column;gap:14px}
    .vtabs{width:100%;flex-direction:row;flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;border-right:0;border-bottom:1px solid var(--border);padding-right:0;padding-bottom:10px;gap:6px}
    .vtab-btn{width:auto;white-space:nowrap;flex-shrink:0;padding:8px 12px;font-size:13px}
  }
  @media(max-width:680px){
    .hide-sm{display:none}
    .mob-only{display:inline-flex}
    .mob-meta{display:flex}
    header{padding:11px 12px;gap:8px}
    .brand{font-size:16px}
    nav{width:100%;justify-content:space-between;gap:6px}
    .nav-btn{padding:6px 10px;font-size:12px;flex:1;text-align:center;justify-content:center}
    .user-trigger{padding:4px 10px 4px 5px;font-size:12px}
    .wrap{margin:12px auto;padding:0 10px 28px}
    .card{padding:14px 12px;border-radius:12px;margin-bottom:12px}
    .btn{padding:7px 11px;font-size:12.5px}
    .btn-sm{padding:5px 8px;font-size:11.5px}
    input,select,textarea{font-size:16px;padding:9px 10px}
    th,td{padding:8px 6px;font-size:12.5px}
    .profile-hero{padding:16px 14px;gap:12px}
    .hero-pills{width:100%;display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
    .hero-pill{min-width:0;padding:8px 6px}
    .tabs{flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;padding-bottom:10px;margin-bottom:14px}
    .tab-btn{white-space:nowrap;flex-shrink:0;padding:7px 12px;font-size:12.5px}
    .modal-bg{padding:10px}
    .modal{padding:16px 14px;max-height:92vh}
    .toast{left:12px;right:12px;bottom:12px;text-align:center}
    .auth-card{padding:26px 20px 22px;border-radius:14px}
    .drive-toolbar{gap:6px !important}
    .drive-toolbar #chanSel{width:100% !important;max-width:none !important;flex:1 1 140px}
    .drive-toolbar #searchBox{max-width:none !important;flex:1 1 130px}
    .chan-grid{grid-template-columns:1fr;gap:10px}
    .chan-card{padding:12px}
    .chan-stats{grid-template-columns:1fr;gap:6px;padding:8px 10px}
    .chan-actions .btn{flex:1 1 calc(33.33% - 6px);justify-content:center;text-align:center}
    .chan-form-row{flex-direction:column;gap:0}
    .crumbs-hint{display:none}
  }
</style>
</head>
<body>
<div id="app"></div>
<div id="modalBg" class="modal-bg"><div id="modalBox" class="modal"></div></div>
<div id="ctxMenu" class="ctx-menu"></div>
<div id="toast" class="toast"></div>

<script>
const S = {
  user: null,
  siteTitle: ${JSON.stringify(siteTitle)},
  channels: [],
  editableExt: [],
  onedriveChunkMb: 30,
  copyChunkMb: 10,
  transfers: [],
  serverSessions: [],
  bgCopyTasks: [],
  _bgPollTimer: null,
  txSeq: 1,
  txRunning: false,
  view: 'drive', // drive | shares | transfers | profile
  profileTab: 'info', // info | password | channels | users | settings
  settingsTab: 'api', // api | basic | smtp | backup | about
  showChangeEmail: false,
  selectedFileIds: [],
  selectedFolderIds: [],
  lastSelectedItemKey: null,
  _dragItems: { folderIds: [], fileIds: [] },
  profileStats: { files: 0, total_size: 0, shares: 0 },
  folderId: null,
  breadcrumbs: [],
  folders: [],
  files: [],
  pageSize: (typeof localStorage !== 'undefined' && ['25', '50', '100', '200', 'all'].includes(localStorage.getItem('cf_page_size'))) ? localStorage.getItem('cf_page_size') : '25',
  page: 1,
  sortBy: 'created_at',
  sortDir: 'desc',
  search: '',
  selectedChannelId: '',
  shares: [],
  adminStats: null,
  adminUsers: [],
  adminChannels: [],
  adminSettings: null,
};

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const fmtSize = (n) => {
  n = Number(n || 0);
  const u = ['B','KB','MB','GB','TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i ? n.toFixed(2) : n) + ' ' + u[i];
};
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('open');
  void el.offsetWidth;
  el.classList.add('open');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.classList.remove('open'); }, 2800);
}
function openModal(html) {
  $('#modalBox').innerHTML = html;
  $('#modalBg').classList.add('open');
}
function closeModal() { $('#modalBg').classList.remove('open'); }
$('#modalBg').addEventListener('click', (e) => { if (e.target.id === 'modalBg') closeModal(); });

async function api(url, opts = {}) {
  const res = await fetch(url, { credentials: 'same-origin', ...opts });
  const data = await res.json().catch(() => ({ ok: false, error: 'HTTP ' + res.status }));
  if (!res.ok || data.ok === false) throw new Error(data.error || data.message || ('请求失败 ' + res.status));
  return data;
}

function badgeClass(type) {
  if (type === 'telegram') return 'badge badge-tg';
  if (['s3', 'oss', 'cos', 'obs', 'b2', 'minio'].includes(type)) return 'badge badge-s3';
  if (type === 'webdav') return 'badge badge-webdav';
  if (type === 'huggingface') return 'badge badge-hf';
  if (type === 'github') return 'badge badge-gh';
  if (['onedrive', 'gdrive', 'gdrive_shared', 'yandex', 'aliyundrive', 'quark', 'baidu', 'openlist'].includes(type)) return 'badge badge-drive';
  return 'badge';
}
function isEditableFile(name) {
  const idx = String(name || '').lastIndexOf('.');
  if (idx <= 0) return false;
  const ext = name.slice(idx + 1).toLowerCase();
  return Array.isArray(S.editableExt) && S.editableExt.includes(ext);
}

// --- Public Share Page (/s/:code) ---
async function renderPublicShare(code) {
  $('#app').innerHTML = '<header class="grad"><div class="brand">☁️ ' + esc(S.siteTitle) + '</div></header><div class="wrap"><div class="card">加载分享信息中...</div></div>';
  try {
    const data = await api('/api/share/' + encodeURIComponent(code));
    let sh = data.share;
    let shareToken = '';
    const urlPwd = new URLSearchParams(location.search).get('pwd') || '';
    const loadSubfolder = async (fid) => {
      try {
        const qs = new URLSearchParams();
        if (fid) qs.set('folder_id', String(fid));
        if (shareToken) qs.set('st', shareToken);
        const refreshed = await api('/api/share/' + encodeURIComponent(code) + (qs.toString() ? '?' + qs.toString() : ''));
        sh = refreshed.share;
        draw();
      } catch (e) { toast(e.message); }
    };
    window._openShareFolder = loadSubfolder;
    const verifySharePwd = async (pwd, isAuto = false) => {
      try {
        const r = await api('/api/share/' + encodeURIComponent(code) + '/verify', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: pwd })
        });
        shareToken = r.share_token;
        if (sh.type === 'folder') {
          await loadSubfolder(sh.folder.id);
          if (!isAuto) toast('验证成功');
          return true;
        }
        if (!isAuto) toast('验证成功');
        draw();
        return true;
      } catch (e) {
        toast(isAuto ? '链接中的提取密码无效，请手动输入' : e.message);
        return false;
      }
    };
    const draw = () => {
      const unlocked = !sh.requires_password || Boolean(shareToken);
      const isFolder = sh.type === 'folder';
      const baseDl = '/api/share/' + encodeURIComponent(code) + '/download';
      const qsTok = shareToken ? 'st=' + encodeURIComponent(shareToken) : '';
      let contentHtml = '';
      if (!unlocked) {
        contentHtml = \`
          <label>此分享受密码保护，请输入提取码</label>
          <div class="row">
            <input id="sharePwd" type="password" placeholder="输入提取密码" style="flex:1">
            <button class="btn" id="verifyBtn">验证提取</button>
          </div>\`;
      } else if (isFolder) {
        const crumbsHtml = (sh.breadcrumbs || []).map((b, i) =>
          (i > 0 ? ' / ' : '') + \`<a style="padding:2px 6px;border-radius:6px" onclick="_openShareFolder(\${b.id})">\${i === 0 ? '📁 ' : ''}\${esc(b.name)}</a>\`
        ).join('');
        const folderRows = (sh.folders || []).map((fo) => \`<tr>
          <td><a style="cursor:pointer;font-weight:600;color:var(--primary)" onclick="_openShareFolder(\${fo.id})">📁 \${esc(fo.name)}</a></td>
          <td class="hide-sm muted">文件夹</td>
          <td><button class="btn btn-sm btn-ghost" onclick="_openShareFolder(\${fo.id})">打开</button></td>
        </tr>\`);
        const fileRows = (sh.files || []).map((f) => {
          const fDl = baseDl + '?file_id=' + f.id + (qsTok ? '&' + qsTok : '');
          const fPre = fDl + '&inline=1';
          return \`<tr>
            <td><strong>📄 \${esc(f.original_name)}</strong></td>
            <td class="hide-sm">\${fmtSize(f.size)}</td>
            <td>
              <div class="row" style="gap:6px">
                <button class="btn btn-sm btn-ghost" onclick="previewRemote('\${esc(f.original_name)}','\${esc(f.mime_type)}','\${fPre}')">预览</button>
                <a class="btn btn-sm" href="\${fDl}" style="text-decoration:none">下载</a>
              </div>
            </td>
          </tr>\`;
        });
        const allRows = [...folderRows, ...fileRows].join('') || '<tr><td colspan="3" class="muted" style="text-align:center;padding:18px">当前文件夹暂无内容</td></tr>';
        contentHtml = \`
          \${crumbsHtml ? \`<div class="crumbs">\${crumbsHtml}</div>\` : ''}
          <div class="table-wrap"><table><thead><tr><th>名称</th><th class="hide-sm">大小</th><th>操作</th></tr></thead><tbody>\${allRows}</tbody></table></div>\`;
      } else {
        const dlUrl = baseDl + (qsTok ? '?' + qsTok : '');
        const previewUrl = dlUrl + (dlUrl.includes('?') ? '&inline=1' : '?inline=1');
        contentHtml = \`
          <div class="row">
            <a class="btn" href="\${dlUrl}" style="text-decoration:none">⬇️ 下载文件</a>
            <button class="btn btn-ghost" onclick="previewRemote('\${esc(sh.file.original_name)}','\${esc(sh.file.mime_type)}','\${previewUrl}')">👁️ 在线预览</button>
          </div>\`;
      }
      const title = isFolder ? ('📁 ' + esc(sh.folder.name)) : ('📄 ' + esc(sh.file.original_name));
      const metaLine = isFolder
        ? \`\${(sh.folders || []).length} 个文件夹 · \${(sh.files || []).length} 个文件 · 浏览：\${sh.views} · 下载：\${sh.downloads} · 过期：\${sh.expires_at ? esc(sh.expires_at) : '永久有效'}\`
        : \`大小：\${fmtSize(sh.file.size)} · 浏览：\${sh.views} · 下载：\${sh.downloads} · 过期：\${sh.expires_at ? esc(sh.expires_at) : '永久有效'}\`;
      $('#app').innerHTML = \`
        <header class="grad"><div class="brand" onclick="location.href='/'">☁️ \${esc(S.siteTitle)}</div><a class="nav-btn" href="/" style="text-decoration:none">进入云盘</a></header>
        <div class="wrap" style="max-width:\${isFolder ? '760px' : '620px'}">
          <div class="card">
            <h2 style="margin:0 0 8px">\${title}</h2>
            <div class="muted" style="margin-bottom:16px">\${metaLine}</div>
            \${contentHtml}
          </div>
        </div>\`;
      if (!unlocked) {
        const pwdInp = $('#sharePwd');
        if (pwdInp) {
          pwdInp.onkeydown = (e) => { if (e.key === 'Enter') $('#verifyBtn')?.click(); };
        }
        $('#verifyBtn').onclick = () => verifySharePwd($('#sharePwd').value, false);
      }
    };
    if (sh.requires_password && urlPwd) {
      const ok = await verifySharePwd(urlPwd, true);
      if (ok) return;
    }
    draw();
  } catch (e) {
    $('#app').innerHTML = \`<header class="grad"><div class="brand" onclick="location.href='/'">☁️ \${esc(S.siteTitle)}</div></header><div class="wrap" style="max-width:520px"><div class="card"><h3>无法访问分享</h3><p class="muted">\${esc(e.message)}</p></div></div>\`;
  }
}

window.previewRemote = async function(name, mime, url) {
  let body = '';
  if (/^image\\//.test(mime)) {
    body = \`<img src="\${url}" alt="\${esc(name)}">\`;
  } else if (/^video\\//.test(mime)) {
    body = \`<video src="\${url}" controls autoplay></video>\`;
  } else if (/^audio\\//.test(mime)) {
    body = \`<audio src="\${url}" controls style="width:100%"></audio>\`;
  } else if (mime === 'application/pdf') {
    body = \`<iframe src="\${url}"></iframe>\`;
  } else if (/^(text\\/|application\\/json)/.test(mime) || /\\.(md|txt|json|csv|yml|yaml|log|xml)$/i.test(name)) {
    openModal(\`<div class="row" style="margin-bottom:10px"><strong>\${esc(name)}</strong><span class="spacer"></span><button class="btn btn-sm btn-ghost" onclick="closeModal()">关闭</button></div><div class="muted">加载预览中...</div>\`);
    const res = await fetch(url);
    let txt = await res.text();
    if (/json/i.test(mime) || /\\.json$/i.test(name)) {
      try { txt = JSON.stringify(JSON.parse(txt), null, 2); } catch {}
    }
    openModal(\`<div class="row" style="margin-bottom:10px"><strong>\${esc(name)}</strong><span class="spacer"></span><a class="btn btn-sm" href="\${url.replace('&inline=1','').replace('?inline=1','')}" style="text-decoration:none">下载</a><button class="btn btn-sm btn-ghost" onclick="closeModal()">关闭</button></div><pre style="max-height:65vh">\${esc(txt.slice(0, 120000))}</pre>\`);
    return;
  } else {
    body = \`<p class="muted">该格式 (\${esc(mime)}) 暂不支持直接在线预览，请下载后查看。</p>\`;
  }
  openModal(\`<div class="row" style="margin-bottom:12px"><strong>\${esc(name)}</strong><span class="spacer"></span><a class="btn btn-sm" href="\${url.replace('&inline=1','').replace('?inline=1','')}" style="text-decoration:none">下载</a><button class="btn btn-sm btn-ghost" onclick="closeModal()">关闭</button></div><div class="preview-box">\${body}</div>\`);
};

function renderLogin() {
  $('#app').innerHTML = \`
    <div class="auth-stage">
      <div class="auth-card">
        <div class="auth-brand">
          <div class="auth-mark">☁️</div>
          <div class="auth-brand-title">\${esc(S.siteTitle)}</div>
        </div>
        <h2>登录</h2>
        <p class="auth-sub">请输入用户名或已绑定的邮箱</p>
        <form id="loginForm">
          <div id="loginErr" style="display:none;background:#fee2e2;color:#b91c1c;padding:9px 12px;border-radius:9px;font-size:13px;margin-bottom:10px"></div>
          <label>用户名 / 邮箱</label>
          <input id="lu" required autocomplete="username" placeholder="用户名或邮箱">
          <label>密码</label>
          <div class="auth-field">
            <input id="lp" type="password" required autocomplete="current-password" placeholder="密码" style="padding-right:40px">
            <button type="button" class="auth-eye" id="lpToggle" title="显示/隐藏密码">👁️</button>
          </div>
          <div style="margin-top:18px"><button id="loginBtn" class="btn auth-btn" type="submit">登录</button></div>
        </form>
        <div style="text-align:center;margin-top:12px">
          <button type="button" class="auth-link" onclick="renderForgotPassword()">忘记密码？</button>
        </div>
      </div>
    </div>\`;
  $('#lpToggle').onclick = () => {
    const inp = $('#lp');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  };
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#loginBtn'), errEl = $('#loginErr');
    errEl.style.display = 'none';
    btn.disabled = true;
    btn.textContent = '登录中...';
    try {
      await api('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: $('#lu').value.trim(), password: $('#lp').value })
      });
      await boot();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
      toast(err.message);
      btn.disabled = false;
      btn.textContent = '登录';
    }
  };
}

function startCountdown(btn, seconds = 60, idleText = '发送验证码') {
  let left = seconds;
  btn.disabled = true;
  btn.textContent = left + 's 后重发';
  const timer = setInterval(() => {
    left--;
    if (left <= 0 || !document.body.contains(btn)) {
      clearInterval(timer);
      if (document.body.contains(btn)) {
        btn.disabled = false;
        btn.textContent = idleText;
      }
    } else {
      btn.textContent = left + 's 后重发';
    }
  }, 1000);
}

window.renderForgotPassword = function() {
  $('#app').innerHTML = \`
    <div class="auth-stage">
      <div class="auth-card" style="max-width:410px">
        <div class="auth-brand">
          <div class="auth-mark">☁️</div>
          <div class="auth-brand-title">\${esc(S.siteTitle)}</div>
        </div>
        <h2>找回密码</h2>
        <p class="auth-sub">通过已绑定邮箱接收验证码重置密码</p>
        <form id="fpForm">
          <div id="fpMsg" style="display:none;padding:9px 12px;border-radius:9px;font-size:13px;margin-bottom:10px"></div>
          <label>用户名 / 绑定邮箱</label>
          <div class="row" style="gap:8px">
            <input id="fpAcc" required placeholder="输入用户名或邮箱" style="flex:1;min-width:140px">
            <button type="button" class="btn btn-ghost" id="fpSendBtn" style="flex-shrink:0">发送验证码</button>
          </div>
          <label>验证码</label>
          <input id="fpCode" required maxlength="6" placeholder="6 位数字验证码">
          <label>新密码</label>
          <input id="fpPwd" type="password" required minlength="6" autocomplete="new-password" placeholder="至少 6 位">
          <label>确认新密码</label>
          <input id="fpPwd2" type="password" required minlength="6" autocomplete="new-password" placeholder="再次输入新密码">
          <div style="margin-top:18px"><button id="fpSubmit" class="btn auth-btn" type="submit">重置密码</button></div>
        </form>
        <div style="text-align:center;margin-top:12px">
          <button type="button" class="auth-link" onclick="renderLogin()">← 返回登录</button>
        </div>
      </div>
    </div>\`;
  const showMsg = (text, ok) => {
    const el = $('#fpMsg');
    el.style.cssText = ok
      ? 'display:block;background:#dcfce7;border:1px solid #bbf7d0;color:#15803d;padding:9px 12px;border-radius:10px;font-size:13px;margin-bottom:10px'
      : 'display:block;background:#fee2e2;border:1px solid #fecaca;color:#b91c1c;padding:9px 12px;border-radius:10px;font-size:13px;margin-bottom:10px';
    el.textContent = text;
  };
  $('#fpSendBtn').onclick = async () => {
    const acc = $('#fpAcc').value.trim();
    if (!acc) return showMsg('请先输入用户名或已绑定的邮箱', false);
    const btn = $('#fpSendBtn');
    btn.disabled = true; btn.textContent = '发送中...';
    try {
      const r = await api('/api/auth/forgot-password/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: acc })
      });
      showMsg('验证码已发送至 ' + r.masked_email + '，15 分钟内有效', true);
      toast('验证码已发送');
      startCountdown(btn, 60, '发送验证码');
    } catch (err) {
      showMsg(err.message, false);
      btn.disabled = false; btn.textContent = '发送验证码';
    }
  };
  $('#fpForm').onsubmit = async (e) => {
    e.preventDefault();
    const p1 = $('#fpPwd').value, p2 = $('#fpPwd2').value;
    if (p1 !== p2) return showMsg('两次输入的新密码不一致', false);
    const btn = $('#fpSubmit');
    btn.disabled = true; btn.textContent = '提交中...';
    try {
      await api('/api/auth/forgot-password/reset', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: $('#fpAcc').value.trim(), code: $('#fpCode').value.trim(), new_password: p1 })
      });
      toast('密码已重置，请使用新密码登录');
      renderLogin();
    } catch (err) {
      showMsg(err.message, false);
      btn.disabled = false; btn.textContent = '验证并重置密码';
    }
  };
};

async function renderResetEmailPage(token) {
  $('#app').innerHTML = '<div class="auth-stage"><div class="auth-card">正在验证重置邮箱链接...</div></div>';
  try {
    const info = await api('/api/auth/email-reset/' + encodeURIComponent(token));
    $('#app').innerHTML = \`
      <div class="auth-stage">
        <div class="auth-card" style="max-width:410px" id="reCard">
          <div class="auth-brand">
            <div class="auth-mark">☁️</div>
            <div class="auth-brand-title">\${esc(S.siteTitle)}</div>
          </div>
          <h2>重置绑定邮箱</h2>
          <p class="auth-sub">账号：<strong>\${esc(info.username)}</strong> · 原邮箱：\${esc(info.masked_email)}<br>有效期至：\${esc(info.expires_at)} (UTC)</p>
          <form id="reForm">
            <div id="reMsg" style="display:none;padding:9px 12px;border-radius:9px;font-size:13px;margin-bottom:10px"></div>
            <label>当前登录密码</label>
            <input id="rePwd" type="password" required autocomplete="current-password" placeholder="验证当前密码">
            <label>新邮箱地址</label>
            <input id="reEmail" type="email" required placeholder="new@example.com">
            <div style="margin-top:18px"><button id="reSubmit" class="btn auth-btn" type="submit">确认更换邮箱</button></div>
          </form>
          <div style="text-align:center;margin-top:12px">
            <a class="auth-link" href="/" style="text-decoration:none;display:inline-block">← 返回首页</a>
          </div>
        </div>
      </div>\`;
    $('#reForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('#reSubmit'), msg = $('#reMsg');
      msg.style.display = 'none';
      btn.disabled = true; btn.textContent = '验证并保存中...';
      try {
        const r = await api('/api/auth/email-reset/' + encodeURIComponent(token), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ current_password: $('#rePwd').value, new_email: $('#reEmail').value.trim() })
        });
        $('#reCard').innerHTML = \`
          <h2 style="margin:0 0 8px;color:var(--ok)">✅ 邮箱已更换成功</h2>
          <p class="muted" style="margin:0 0 16px">账号 <strong>\${esc(info.username)}</strong> 的绑定邮箱已更新为：<strong>\${esc(r.email)}</strong></p>
          <a class="btn" href="/" style="text-decoration:none">前往云盘登录</a>\`;
        toast('邮箱更换成功');
      } catch (err) {
        msg.style.cssText = 'display:block;background:#fee2e2;color:#b91c1c;padding:9px 12px;border-radius:8px;font-size:13px;margin-bottom:10px';
        msg.textContent = err.message;
        btn.disabled = false; btn.textContent = '验证密码并更换邮箱';
      }
    };
  } catch (err) {
    $('#app').innerHTML = \`
      <div class="auth-stage"><div class="auth-card">
        <h3 style="margin:0 0 8px">无法使用重置链接</h3><p class="muted">\${esc(err.message)}</p>
        <a class="btn auth-btn" href="/" style="text-decoration:none;margin-top:10px">返回登录</a>
      </div></div>\`;
  }
}

function renderShell(innerHtml) {
  const displayName = S.user.nickname || S.user.username;
  const initial = (displayName || 'U').slice(0, 1).toUpperCase();
  const activeTx = (S.transfers || []).filter((t) => t.status === 'uploading' || t.status === 'queued').length;
  $('#app').innerHTML = \`
    <header class="grad">
      <div class="brand" onclick="switchView('drive')">☁️ \${esc(S.siteTitle)}</div>
      <nav>
        <button class="nav-btn \${S.view==='drive'?'active':''}" onclick="switchView('drive')">我的文件</button>
        <button class="nav-btn \${S.view==='transfers'?'active':''}" onclick="switchView('transfers')">传输列表\${activeTx ? ' (' + activeTx + ')' : ''}</button>
        <button class="nav-btn \${S.view==='shares'?'active':''}" onclick="switchView('shares')">分享管理</button>
        <div class="user-menu">
          <button class="user-trigger" id="userMenuBtn" onclick="toggleUserMenu(event)">
            <span class="avatar">\${esc(initial)}</span>
            <span>\${esc(displayName)}</span>
            <span style="font-size:10px;opacity:.8">▼</span>
          </button>
          <div class="dropdown" id="userDropdown">
            <button class="dd-item" onclick="openProfileCenter('info')">👤 个人中心</button>
            <div class="dd-sep"></div>
            <button class="dd-item danger" onclick="doLogout()">🚪 退出登录</button>
          </div>
        </div>
      </nav>
    </header>
    <div class="wrap">\${innerHtml}</div>\`;
}
window.toggleUserMenu = (e) => {
  e.stopPropagation();
  $('#userDropdown')?.classList.toggle('open');
};
window.openProfileCenter = (tab = 'info') => {
  $('#userDropdown')?.classList.remove('open');
  S.profileTab = tab;
  switchView('profile');
};
document.addEventListener('click', () => {
  $('#userDropdown')?.classList.remove('open');
  document.querySelectorAll('.tool-dd.open').forEach((el) => el.classList.remove('open'));
});
window.toggleToolMenu = (e, id) => {
  e.stopPropagation();
  const target = document.getElementById(id);
  const wasOpen = target?.classList.contains('open');
  document.querySelectorAll('.tool-dd.open').forEach((el) => el.classList.remove('open'));
  if (target && !wasOpen) target.classList.add('open');
};

async function loadDrive() {
  const qs = new URLSearchParams();
  if (S.folderId) qs.set('folder_id', S.folderId);
  if (S.search) qs.set('q', S.search);
  const data = await api('/api/files?' + qs.toString());
  S.breadcrumbs = data.breadcrumbs || [];
  S.currentFolderChannelId = data.current_channel_id || null;
  S.folders = data.folders || [];
  S.files = data.files || [];
  const validIds = new Set(S.files.map((f) => f.id));
  const validFolderIds = new Set(S.folders.map((f) => f.id));
  S.selectedFileIds = (S.selectedFileIds || []).filter((id) => validIds.has(id));
  S.selectedFolderIds = (S.selectedFolderIds || []).filter((id) => validFolderIds.has(id));
  renderDrive();
}

function renderDrive() {
  const chanOptions = S.channels.map((c) => \`<option value="\${c.id}" \${String(S.selectedChannelId)===String(c.id)?'selected':''}>\${esc(c.name)} [\${c.type.toUpperCase()}]\${c.is_default?' (默认)':''}</option>\`).join('');
  const crumbs = [\`<a class="drop-target" style="padding:2px 6px;border-radius:6px" onclick="goFolder(null)" ondragover="dragOverTarget(event)" ondragleave="dragLeaveTarget(event)" ondrop="dropToFolder(event, null)">根目录</a>\`].concat(
    S.breadcrumbs.map((b) => \` / <a class="drop-target" style="padding:2px 6px;border-radius:6px" onclick="goFolder(\${b.id})" ondragover="dragOverTarget(event)" ondragleave="dragLeaveTarget(event)" ondrop="dropToFolder(event, \${b.id})">\${esc(b.name)}</a>\`)
  ).join('');
  const selSet = new Set(S.selectedFileIds || []);
  const selFolderSet = new Set(S.selectedFolderIds || []);
  const dirMul = S.sortDir === 'asc' ? 1 : -1;
  const cmpStr = (a, b) => String(a || '').localeCompare(String(b || ''), 'zh-CN', { numeric: true, sensitivity: 'base' }) * dirMul;
  const sortedFolders = [...S.folders].sort((a, b) => {
    if (S.sortBy === 'name') return cmpStr(a.name, b.name);
    if (S.sortBy === 'channel') return cmpStr(a.channel_name || a.channel_type, b.channel_name || b.channel_type);
    if (S.sortBy === 'created_at') return cmpStr(a.created_at, b.created_at);
    return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN', { numeric: true });
  });
  const sortedFiles = [...S.files].sort((a, b) => {
    if (S.sortBy === 'name') return cmpStr(a.original_name, b.original_name);
    if (S.sortBy === 'channel') return cmpStr(a.channel_name || a.channel_type, b.channel_name || b.channel_type);
    if (S.sortBy === 'size') return (Number(a.size || 0) - Number(b.size || 0)) * dirMul;
    return cmpStr(a.created_at, b.created_at);
  });
  const allItems = [
    ...sortedFolders.map((f) => ({ kind: 'folder', item: f })),
    ...sortedFiles.map((f) => ({ kind: 'file', item: f })),
  ];
  const sortArrow = (col) => S.sortBy === col
    ? (S.sortDir === 'asc' ? ' <span style="color:var(--primary)">↑</span>' : ' <span style="color:var(--primary)">↓</span>')
    : ' <span style="opacity:.35">⇅</span>';
  const totalItems = allItems.length;
  const isAll = S.pageSize === 'all';
  const pageSizeNum = isAll ? Math.max(1, totalItems) : (Number(S.pageSize) || 25);
  const totalPages = isAll ? 1 : Math.max(1, Math.ceil(totalItems / pageSizeNum));
  if (S.page > totalPages) S.page = totalPages;
  if (S.page < 1) S.page = 1;
  const startIdx = isAll ? 0 : (S.page - 1) * pageSizeNum;
  const pageItems = isAll ? allItems : allItems.slice(startIdx, startIdx + pageSizeNum);

  const rows = pageItems.map(({ kind, item: f }) => {
    if (kind === 'folder') {
      const fChanBadge = f.channel_type
        ? \`<span class="\${badgeClass(f.channel_type)}" title="\${esc(f.channel_type)}" style="text-transform:none">\${esc(f.channel_name || f.channel_type)}</span>\`
        : '-';
      return \`<tr class="drop-target folder-row \${selFolderSet.has(f.id) ? 'selected' : ''}" data-did="\${f.id}" draggable="true" onclick="onItemRowClick(event, 'folder', \${f.id})" ondblclick="goFolder(\${f.id})" oncontextmenu="openCtxMenu(event, 'folder', \${f.id})" ondragstart="dragItemStart(event, 'folder', \${f.id})" ondragover="dragOverTarget(event)" ondragleave="dragLeaveTarget(event)" ondrop="dropToFolder(event, \${f.id})">
      <td>
        <div class="row" style="gap:6px;flex-wrap:nowrap;align-items:flex-start">
          <div style="flex:1;min-width:0">
            <div style="font-weight:600;color:var(--primary);word-break:break-all">📁 \${esc(f.name)}</div>
            \${f.channel_type ? \`<div class="mob-meta">\${fChanBadge}</div>\` : ''}
          </div>
          <button type="button" class="mob-more" onclick="openBtnCtxMenu(event, 'folder', \${f.id})" title="操作菜单">⋮</button>
        </div>
      </td>
      <td class="hide-sm">\${fChanBadge}</td>
      <td class="hide-sm">-</td>
      <td class="hide-sm muted">\${esc(f.created_at)}</td>
      <td class="muted">-</td>
    </tr>\`;
    }
    return \`<tr class="file-row \${selSet.has(f.id) ? 'selected' : ''}" data-fid="\${f.id}" draggable="true" onclick="onItemRowClick(event, 'file', \${f.id})" oncontextmenu="openCtxMenu(event, 'file', \${f.id})" ondragstart="dragItemStart(event, 'file', \${f.id})">
      <td>
        <div class="row" style="gap:6px;flex-wrap:nowrap;align-items:flex-start">
          <div style="flex:1;min-width:0">
            <div style="word-break:break-all"><span class="muted hide-sm" style="margin-right:6px" title="拖动可移动到其他文件夹（支持多选拖动）">⋮⋮</span><strong>\${esc(f.original_name)}</strong></div>
            <div class="mob-meta"><span class="\${badgeClass(f.channel_type)}" style="text-transform:none">\${esc(f.channel_name || f.channel_type)}</span><span>\${fmtSize(f.size)}</span></div>
          </div>
          <button type="button" class="mob-more" onclick="openBtnCtxMenu(event, 'file', \${f.id})" title="操作菜单">⋮</button>
        </div>
      </td>
      <td class="hide-sm"><span class="\${badgeClass(f.channel_type)}" title="\${esc(f.channel_type)}" style="text-transform:none">\${esc(f.channel_name || f.channel_type)}</span></td>
      <td class="hide-sm">\${fmtSize(f.size)}</td>
      <td class="hide-sm muted">\${esc(f.created_at)}</td>
      <td>
        \${f.direct_enabled
          ? \`<button class="btn btn-sm" style="background:#dcfce7;color:#15803d;font-weight:600;white-space:nowrap" onclick="copyText(location.origin + '/' + '\${esc(f.url)}')" title="点击复制直链">🔗 <span class="hide-sm">已开启 · </span>复制直链</button>\`
          : \`<span class="muted">未开启</span>\`
        }
      </td>
    </tr>\`;
  }).join('') || '<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">当前目录暂无文件</td></tr>';

  const pageSizeOpts = [['25', '25'], ['50', '50'], ['100', '100'], ['200', '200'], ['all', 'all']]
    .map(([v, l]) => \`<option value="\${v}" \${String(S.pageSize)===v?'selected':''}>\${l}</option>\`)
    .join('');
  const pagerHtml = !isAll && totalPages > 1
    ? \`<div class="row" style="margin-top:12px;justify-content:space-between;padding-top:10px;border-top:1px solid var(--border)">
        <span class="muted">共 \${totalItems} 项 · 第 \${S.page} / \${totalPages} 页</span>
        <div class="row" style="gap:6px">
          <button type="button" class="btn btn-sm btn-ghost" \${S.page<=1?'disabled':''} onclick="setDrivePage(\${S.page - 1})">上一页</button>
          <button type="button" class="btn btn-sm btn-ghost" \${S.page>=totalPages?'disabled':''} onclick="setDrivePage(\${S.page + 1})">下一页</button>
        </div>
      </div>\`
    : '';

  renderShell(\`
    <div class="card toolbar-card" style="padding:14px 16px">
      <div class="row drive-toolbar" style="gap:8px">
        <div class="tool-menu">
          <button class="btn" onclick="toggleToolMenu(event, 'ddUpload')">⬆️ 上传 <span style="font-size:10px;opacity:.85">▼</span></button>
          <div class="tool-dd" id="ddUpload">
            <button class="dd-item" onclick="triggerUploadFile()">📄 上传文件</button>
            <button class="dd-item" onclick="triggerUploadFolder()">📁 上传文件夹</button>
          </div>
        </div>
        <button class="btn btn-ghost" onclick="createFolderPrompt()">📁 新建文件夹</button>
        <button class="btn btn-ghost" onclick="openCreateFileModal()">📄 新建文件</button>
        <div class="tool-menu">
          <button class="btn btn-ghost" onclick="toggleToolMenu(event, 'ddOffline')">🌐 离线下载 <span style="font-size:10px;opacity:.8">▼</span></button>
          <div class="tool-dd" id="ddOffline">
            <button class="dd-item" onclick="openOfflineUrlModal()">🔗 新建链接下载任务</button>
            <button class="dd-item" onclick="openOfflineBtModal()">🧲 新建BT任务</button>
            <div class="dd-sep"></div>
            <button class="dd-item" onclick="openOfflineTasksModal()">📋 查看离线下载任务</button>
          </div>
        </div>
        <select id="chanSel" style="width:155px;max-width:165px;font-size:12px;padding:7px 8px;height:34px;flex-shrink:0" onchange="S.selectedChannelId=this.value">
          <option value="">自动使用默认渠道</option>\${chanOptions}
        </select>
        <input id="searchBox" placeholder="搜索文件名..." value="\${esc(S.search)}" style="flex:1;min-width:120px;max-width:220px;font-size:13px;padding:7px 10px;height:34px">
        <button class="btn btn-ghost" style="flex-shrink:0" onclick="doSearch()">搜索</button>
      </div>
      <div id="upStatus" class="muted" style="margin-top:8px;display:none"></div>
      <input id="fileInput" type="file" multiple style="display:none">
      <input id="folderInput" type="file" webkitdirectory directory multiple style="display:none">
    </div>
    <div class="card">
      <div class="crumbs">\${crumbs}<span class="spacer"></span><label style="display:inline-flex;align-items:center;gap:6px;margin:0;font-size:12px;color:var(--muted);font-weight:500;flex-shrink:0">每页<select id="pageSizeSel" onchange="setPageSize(this.value)" style="width:auto;padding:3px 8px;font-size:12px;border-radius:6px;height:28px">\${pageSizeOpts}</select></label></div>
      <div class="table-wrap">
      <table>
        <thead><tr>
          <th style="cursor:pointer;user-select:none" onclick="toggleDriveSort('name')">名称\${sortArrow('name')}</th>
          <th class="hide-sm" style="cursor:pointer;user-select:none" onclick="toggleDriveSort('channel')">存储渠道\${sortArrow('channel')}</th>
          <th class="hide-sm" style="cursor:pointer;user-select:none" onclick="toggleDriveSort('size')">大小\${sortArrow('size')}</th>
          <th class="hide-sm" style="cursor:pointer;user-select:none" onclick="toggleDriveSort('created_at')">上传时间\${sortArrow('created_at')}</th>
          <th>直链</th>
        </tr></thead>
        <tbody>\${rows}</tbody>
      </table>
      </div>
      \${pagerHtml}
    </div>
  \`);

  $('#fileInput').onchange = (e) => uploadFiles(e.target.files);
  $('#folderInput').onchange = (e) => uploadFolderFiles(e.target.files);
  $('#searchBox').onkeydown = (e) => { if (e.key === 'Enter') doSearch(); };
}

window.triggerUploadFile = () => {
  document.querySelectorAll('.tool-dd.open').forEach((el) => el.classList.remove('open'));
  $('#fileInput').click();
};
window.triggerUploadFolder = () => {
  document.querySelectorAll('.tool-dd.open').forEach((el) => el.classList.remove('open'));
  $('#folderInput').click();
};

function getActiveChannelType() {
  if (S.selectedChannelId) {
    const c = S.channels.find((x) => String(x.id) === String(S.selectedChannelId));
    return c?.type || '';
  }
  const def = S.channels.find((x) => x.is_default) || S.channels[0];
  return def?.type || '';
}

function setUploadProgress(text, pct = null) {
  const st = $('#upStatus');
  if (!st) return;
  st.style.display = 'block';
  st.innerHTML = pct === null
    ? esc(text)
    : \`<div>\${esc(text)}</div><div class="bar" style="max-width:100%;margin-top:6px"><span style="width:\${Math.max(2, Math.min(100, pct))}%"></span></div>\`;
}

function askConflictModal(filename, suggestedName) {
  return new Promise((resolve) => {
    openModal(\`
      <h3 style="margin:0 0 10px">⚠️ 文件名冲突</h3>
      <p class="muted" style="margin:0 0 12px">当前文件夹中已存在同名文件：<strong>\${esc(filename)}</strong></p>
      <label>重命名后的文件名（选择「重命名上传」时使用）</label>
      <input id="cfRenameInput" value="\${esc(suggestedName)}">
      <label style="display:flex;align-items:center;gap:8px;margin-top:12px"><input id="cfApplyAll" type="checkbox" style="width:auto"> 对本次批量上传的其余同名文件应用相同操作</label>
      <div class="row" style="margin-top:16px;justify-content:flex-end;gap:8px">
        <button class="btn btn-ghost" id="cfSkip">跳过</button>
        <button class="btn btn-ghost" id="cfRename">重命名上传</button>
        <button class="btn" id="cfOverwrite">覆盖原文件</button>
      </div>
    \`);
    const finish = (action) => {
      const applyAll = Boolean($('#cfApplyAll')?.checked);
      const newName = ($('#cfRenameInput')?.value || '').trim() || suggestedName;
      closeModal();
      resolve({ action, newName, applyAll });
    };
    $('#cfSkip').onclick = () => finish('skip');
    $('#cfRename').onclick = () => finish('rename');
    $('#cfOverwrite').onclick = () => finish('overwrite');
  });
}

async function resolveConflict(filename, folderId, batchPolicy) {
  const qs = new URLSearchParams({ name: filename });
  if (folderId) qs.set('folder_id', String(folderId));
  const check = await api('/api/files/exists?' + qs.toString());
  if (!check.exists) return { action: 'upload', filename, overwriteId: 0 };

  let choice;
  if (batchPolicy.mode) {
    choice = { action: batchPolicy.mode, newName: check.suggested_name, applyAll: true };
  } else {
    choice = await askConflictModal(filename, check.suggested_name);
    if (choice.applyAll) batchPolicy.mode = choice.action;
  }
  if (choice.action === 'skip') return { action: 'skip' };
  if (choice.action === 'overwrite') return { action: 'upload', filename, overwriteId: check.existing_id };
  return { action: 'upload', filename: choice.newName, overwriteId: 0 };
}

function xhrUpload(url, { method = 'POST', body, headers, withCredentials = true, timeoutMs = 120000, onProgress, onRegisterAbort }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.withCredentials = withCredentials;
    if (timeoutMs > 0) xhr.timeout = timeoutMs;
    if (headers) {
      for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    }
    if (onRegisterAbort) onRegisterAbort(() => xhr.abort());
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total);
    };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch { data = { ok: false, error: 'HTTP ' + xhr.status }; }
      if (xhr.status >= 200 && xhr.status < 300 && data.ok !== false) resolve(data);
      else reject(Object.assign(new Error(data.error || data.message || ('请求失败 ' + xhr.status)), { status: xhr.status, expired: Boolean(data.expired) }));
    };
    xhr.onerror = () => reject(Object.assign(new Error('网络错误'), { status: 0, network: true }));
    xhr.ontimeout = () => reject(Object.assign(new Error('请求超时'), { status: 0, network: true }));
    xhr.onabort = () => reject(Object.assign(new Error('ABORTED'), { aborted: true }));
    xhr.send(body);
  });
}

function isRetryableErr(err) {
  if (!err || err.aborted) return false;
  if (err.network || err.status === 0 || err.status === 408 || err.status === 429) return true;
  if (err.status >= 500 && err.status < 600) return true;
  return false;
}

function sleepAbortable(ms, tx) {
  return new Promise((resolve, reject) => {
    let abortFn;
    const t = setTimeout(() => { unregisterTxAbort(tx, abortFn); resolve(); }, ms);
    abortFn = () => { clearTimeout(t); reject(Object.assign(new Error('ABORTED'), { aborted: true })); };
    registerTxAbort(tx, abortFn);
  });
}

function registerTxAbort(tx, fn) {
  if (!tx._aborts) tx._aborts = new Set();
  tx._aborts.add(fn);
}
function unregisterTxAbort(tx, fn) {
  tx._aborts?.delete(fn);
}
function abortAllTxRequests(tx) {
  if (tx._abort) { const fn = tx._abort; tx._abort = null; fn(); }
  if (tx._aborts) {
    const fns = [...tx._aborts];
    tx._aborts.clear();
    fns.forEach((fn) => { try { fn(); } catch {} });
  }
}

async function xhrUploadWithRetry(tx, url, opts, maxRetries = 6) {
  let attempt = 0;
  while (true) {
    if (tx.status !== 'uploading') throw Object.assign(new Error('ABORTED'), { aborted: true });
    let myAbort = null;
    try {
      const res = await xhrUpload(url, {
        ...opts,
        onRegisterAbort: (fn) => { myAbort = fn; registerTxAbort(tx, fn); },
      });
      if (myAbort) unregisterTxAbort(tx, myAbort);
      return res;
    } catch (err) {
      if (myAbort) unregisterTxAbort(tx, myAbort);
      if (!isRetryableErr(err) || attempt >= maxRetries) throw err;
      attempt++;
      const delaySec = [1, 2, 3, 5, 8, 10][attempt - 1] || 10;
      const reason = err?.message ? ('（' + err.message.slice(0, 48) + '）') : '';
      tx.statusText = \`网络波动\${reason}，\${delaySec}s 后自动重试 (\${attempt}/\${maxRetries})...\`;
      updateTransferDom(tx);
      await sleepAbortable(delaySec * 1000, tx);
    }
  }
}

async function runConcurrentPool(items, concurrency, workerFn) {
  let cursor = 0;
  let firstErr = null;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (!firstErr) {
      const idx = cursor++;
      if (idx >= items.length) return;
      try {
        await workerFn(items[idx]);
      } catch (err) {
        if (!firstErr) firstErr = err;
        return;
      }
    }
  });
  await Promise.all(runners);
  if (firstErr) throw firstErr;
}

function resumeStorageKey(prefix, tx, targetFolderId) {
  const f = tx.file;
  return \`cf_resume_\${prefix}:\${tx.channelId || 0}:\${targetFolderId || 0}:\${f.name}:\${f.size}:\${f.lastModified || 0}\`;
}
function saveCheckpoint(key, data, ttlMs) {
  try { localStorage.setItem(key, JSON.stringify({ ...data, exp: Date.now() + ttlMs })); } catch {}
}
function loadCheckpoint(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || (obj.exp && obj.exp < Date.now())) { localStorage.removeItem(key); return null; }
    return obj;
  } catch { return null; }
}
function clearCheckpoint(key) {
  try { if (key) localStorage.removeItem(key); } catch {}
}

window.addEventListener('online', () => {
  const toResume = (S.transfers || []).filter((t) => t.status === 'error' && t.autoRetryOnOnline);
  if (!toResume.length) return;
  toResume.forEach((t) => { t.status = 'queued'; t.statusText = '网络已恢复，续传中...'; t.autoRetryOnOnline = false; });
  toast('网络已恢复，自动继续断点续传');
  if (S.view === 'transfers') renderTransfers();
  processTransferQueue();
});

function updateTransferDom(tx) {
  const row = document.getElementById('tx-row-' + tx.id);
  if (!row) return;
  const pct = tx.size > 0 ? Math.min(100, Math.round((tx.loaded / tx.size) * 100)) : (tx.status === 'done' ? 100 : 0);
  const bar = row.querySelector('.tx-bar-fill');
  const txt = row.querySelector('.tx-status');
  const pctEl = row.querySelector('.tx-pct');
  if (bar) bar.style.width = (tx.status === 'done' ? 100 : Math.max(pct > 0 ? 2 : 0, pct)) + '%';
  if (pctEl) pctEl.textContent = pct + '% · ' + fmtSize(tx.loaded) + ' / ' + fmtSize(tx.size);
  if (txt) txt.innerHTML = transferStatusHtml(tx);
}

function transferStatusHtml(tx) {
  if (tx.status === 'done') return '<span class="badge badge-on">已完成</span>';
  if (tx.status === 'uploading') return \`<span class="badge">上传中</span> <span class="muted">\${esc(tx.statusText || '')}</span>\`;
  if (tx.status === 'queued') return '<span class="badge badge-tg">等待中</span>';
  if (tx.status === 'paused') return '<span class="badge badge-s3">已暂停</span>';
  if (tx.status === 'skipped') return '<span class="badge" style="background:#e2e8f0;color:#475569">已跳过</span>';
  return \`<span class="badge" style="background:#fee2e2;color:#b91c1c">失败</span> <span class="muted">\${esc(tx.statusText || '')}</span>\`;
}

async function loadTransfers() {
  try {
    const [r1, r2] = await Promise.all([
      api('/api/files/multipart/sessions').catch(() => ({ sessions: [] })),
      api('/api/copy-tasks').catch(() => ({ tasks: [] })),
    ]);
    S.serverSessions = r1.sessions || [];
    S.bgCopyTasks = r2.tasks || [];
  } catch {
    S.serverSessions = [];
    S.bgCopyTasks = [];
  }
  renderTransfers();
  clearTimeout(S._bgPollTimer);
  const runningTasks = (S.bgCopyTasks || []).filter((t) => t.status === 'running');
  if (S.view === 'transfers' && runningTasks.length) {
    // If previous step already released its lock (step_ready=true) and self-chain didn't re-lock it, trigger next step immediately (0s dead wait)
    const readyTask = runningTasks.find((rt) => rt.step_ready);
    if (readyTask) {
      api('/api/copy-tasks/' + readyTask.id + '/step', { method: 'POST' }).catch(() => {});
    }
    S._bgPollTimer = setTimeout(() => { if (S.view === 'transfers') loadTransfers(); }, 2000);
  }
}

window.pauseBgCopyTask = async (id) => {
  try {
    await api('/api/copy-tasks/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'pause' }) });
    toast('已暂停后台复制任务');
    loadTransfers();
  } catch (e) { toast(e.message); }
};
window.resumeBgCopyTask = async (id) => {
  try {
    await api('/api/copy-tasks/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'resume' }) });
    toast('已继续后台复制任务');
    loadTransfers();
  } catch (e) { toast(e.message); }
};

window.deleteBgCopyTask = async (id) => {
  if (!confirm('确认删除此后台复制任务？')) return;
  try { await api('/api/copy-tasks/' + id, { method: 'DELETE' }); toast('已删除任务'); loadTransfers(); } catch (e) { toast(e.message); }
};
window.clearFinishedBgCopyTasks = async () => {
  try { await api('/api/copy-tasks?clear=finished', { method: 'DELETE' }); toast('已清理已结束的后台复制任务'); loadTransfers(); } catch (e) { toast(e.message); }
};

window.discardServerSession = async (id) => {
  try {
    await api('/api/files/multipart/sessions/' + id, { method: 'DELETE' });
    toast('已清理断点');
    loadTransfers();
  } catch (e) { toast(e.message); }
};

window.resumeServerSession = (sid) => {
  const sess = (S.serverSessions || []).find((s) => s.id === sid);
  if (!sess) return;
  const fp = String(sess.fingerprint || '');
  if (fp.startsWith('copy:')) {
    const parts = fp.split(':');
    const srcFileId = Number(parts[1] || 0);
    if (!srcFileId) return toast('无法识别源云端文件 ID');
    const targetChan = (S.channels || []).find((c) => Number(c.id) === Number(sess.channel_id))
      || { id: sess.channel_id || null, name: sess.channel_type || '目标渠道', type: sess.channel_type || 'r2' };
    enqueueCopyTasks([{
      id: srcFileId,
      original_name: sess.filename,
      size: Number(sess.size || 0),
      mime_type: sess.mime_type || '',
      target_folder_id: sess.folder_id ? Number(sess.folder_id) : null,
    }], targetChan);
    toast('已从断点继续云端复制');
    return;
  }
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.onchange = () => {
    const f = picker.files?.[0];
    if (!f) return;
    if (f.name !== sess.filename || f.size !== sess.size) {
      toast(\`请选择原文件「\${sess.filename}」（\${fmtSize(sess.size)}）才能从断点续传\`);
      return;
    }
    S.transfers.unshift({
      id: S.txSeq++,
      file: f,
      displayName: f.name,
      filename: f.name,
      size: f.size,
      loaded: sess.uploaded_bytes || 0,
      dirParts: [],
      baseFolderId: sess.folder_id || null,
      channelId: sess.channel_id ? String(sess.channel_id) : '',
      channelType: sess.channel_type,
      status: 'queued',
      statusText: \`准备从 \${fmtSize(sess.uploaded_bytes || 0)} 处续传...\`,
      selected: false,
      resolved: { action: 'upload', filename: sess.filename, overwriteId: 0 },
      mpState: null,
      hfState: null,
      _abort: null,
    });
    renderTransfers();
    processTransferQueue();
  };
  picker.click();
};

function renderTransfers() {
  S.transfers = (S.transfers || []).filter((t) => t.status !== 'done' && t.status !== 'skipped');
  const list = S.transfers;
  const activeUploadIds = new Set(list.map((t) => t.mpState?.session_id).filter(Boolean));
  const pendingSessions = (S.serverSessions || []).filter((s) => !activeUploadIds.has(s.id));
  const selectedCount = list.filter((t) => t.selected).length;
  const selectedPausedCount = list.filter((t) => t.selected && t.status === 'paused').length;
  const allChecked = list.length > 0 && selectedCount === list.length;

  const pendingHtml = pendingSessions.length
    ? \`<div class="card" style="border:1px solid #c7d2fe;background:#fafaff">
        <div class="row" style="margin-bottom:10px">
          <strong style="color:var(--primary)">⚡ 服务端未完成断点（刷新/断网可从已传位置继续）</strong>
          <span class="spacer"></span>
          <button class="btn btn-sm btn-ghost" onclick="loadTransfers()">刷新</button>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>文件 / 已传进度</th><th class="hide-sm">渠道</th><th>操作</th></tr></thead>
          <tbody>\${pendingSessions.map((s) => {
            const pct = s.size > 0 ? Math.min(99, Math.round((s.uploaded_bytes / s.size) * 100)) : 0;
            return \`<tr>
              <td>
                <strong>\${esc(s.filename)}</strong>\${String(s.fingerprint || '').startsWith('copy:') ? ' <span class="badge" style="background:#e0f2fe;color:#0369a1">云端复制</span>' : ''}
                <div class="bar" style="max-width:280px;margin-top:5px"><span style="width:\${Math.max(pct>0?2:0,pct)}%"></span></div>
                <div class="muted" style="font-size:11.5px;margin-top:2px">已传 \${fmtSize(s.uploaded_bytes)} / \${fmtSize(s.size)} (\${pct}%)</div>
              </td>
              <td class="hide-sm"><span class="\${badgeClass(s.channel_type)}">\${esc(s.channel_type)}</span></td>
              <td>
                <div class="row" style="gap:6px">
                  <button class="btn btn-sm" onclick="resumeServerSession(\${s.id})">继续续传</button>
                  <button class="btn btn-sm btn-danger" onclick="discardServerSession(\${s.id})">放弃</button>
                </div>
              </td>
            </tr>\`;
          }).join('')}</tbody>
        </table></div>
      </div>\`
    : '';

  const rows = list.map((tx) => {
    const pct = tx.size > 0 ? Math.min(100, Math.round((tx.loaded / tx.size) * 100)) : (tx.status === 'done' ? 100 : 0);
    return \`<tr id="tx-row-\${tx.id}">
      <td style="width:36px"><input type="checkbox" style="width:auto" \${tx.selected?'checked':''} onchange="toggleTxSelect(\${tx.id}, this.checked)"></td>
      <td>
        <strong>\${esc(tx.displayName)}</strong>
        <div class="bar" style="max-width:320px;margin-top:6px"><span class="tx-bar-fill" style="width:\${tx.status==='done'?100:Math.max(pct>0?2:0,pct)}%"></span></div>
        <div class="muted tx-pct" style="font-size:11.5px;margin-top:3px">\${pct}% · \${fmtSize(tx.loaded)} / \${fmtSize(tx.size)}</div>
      </td>
      <td class="tx-status">\${transferStatusHtml(tx)}</td>
    </tr>\`;
  }).join('') || '<tr><td colspan="3" class="muted" style="text-align:center;padding:28px">暂无传输任务，可在「我的文件」中选择文件或文件夹上传</td></tr>';

  const bgTasks = S.bgCopyTasks || [];
  const bgCopyHtml = bgTasks.length
    ? \`<div class="card" style="border:1px solid #bae6fd;background:#f8fcff">
        <div class="row" style="margin-bottom:10px;gap:8px">
          <strong style="color:#0369a1">☁️ 后台云端复制任务（关闭浏览器窗口也不影响）</strong>
          <span class="spacer"></span>
          <button class="btn btn-sm btn-ghost" onclick="loadTransfers()">刷新</button>
          <button class="btn btn-sm btn-ghost" onclick="clearFinishedBgCopyTasks()">清理已完成</button>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>任务 / 进度</th><th class="hide-sm">目标渠道</th><th>状态</th></tr></thead>
          <tbody>\${bgTasks.map((t) => {
            const total = Math.max(1, Number(t.total_items || 1));
            const done = Number(t.done_items || 0);
            const failed = Number(t.failed_items || 0);
            const pct = t.status === 'done' ? 100 : Math.min(99, Math.round(((done + failed) / total) * 100));
            const badge = t.status === 'done'
              ? '<span class="badge badge-on">已完成</span>'
              : t.status === 'running'
                ? '<span class="badge">后台复制中</span>'
                : t.status === 'paused'
                  ? '<span class="badge badge-s3">已暂停</span>'
                  : t.status === 'partial'
                    ? '<span class="badge badge-s3">部分失败</span>'
                    : '<span class="badge" style="background:#fee2e2;color:#b91c1c">失败</span>';
            return \`<tr>
              <td>
                <strong>\${esc(t.title)}</strong>
                <div class="bar" style="max-width:300px;margin-top:5px"><span style="width:\${Math.max(pct>0?2:0,pct)}%"></span></div>
                <div class="muted" style="font-size:11.5px;margin-top:2px">完成 \${done} / \${total}\${failed ? (' · 失败 ' + failed) : ''}\${t.current_item ? (' · 正在复制：' + esc(t.current_item)) : ''}\${t.error_msg ? (' · ' + esc(t.error_msg)) : ''}</div>
              </td>
              <td class="hide-sm"><span class="badge">\${esc(t.target_channel_name || '-')}</span></td>
              <td>
                <div class="row" style="gap:6px">
                  \${badge}
                  \${t.status === 'running' ? \`<button class="btn btn-sm btn-ghost" onclick="pauseBgCopyTask(\${t.id})">⏸ 暂停</button>\` : ''}
                  \${t.status === 'paused' ? \`<button class="btn btn-sm" onclick="resumeBgCopyTask(\${t.id})">▶️ 继续</button>\` : ''}
                  <button class="btn btn-sm btn-danger" onclick="deleteBgCopyTask(\${t.id})">删除</button>
                </div>
              </td>
            </tr>\`;
          }).join('')}</tbody>
        </table></div>
      </div>\`
    : '';

  renderShell(\`
    \${bgCopyHtml}
    \${pendingHtml}
    <div class="card">
      <div class="row" style="gap:8px;margin-bottom:14px">
        <h2 style="margin:0;font-size:17px">传输列表</h2>
        <span class="muted">（共 \${list.length} 项）</span>
        <span class="spacer"></span>
        \${selectedPausedCount > 0 ? '<button class="btn btn-sm" onclick="resumeSelectedTransfers()">▶️ 继续</button>' : ''}
        <button class="btn btn-sm btn-ghost" onclick="pauseAllTransfers()">⏸ 全部暂停</button>
        <button class="btn btn-sm" onclick="resumeAllTransfers()">▶️ 全部开始</button>
        <button class="btn btn-sm btn-ghost" onclick="retryErrorTransfers()">🔄 重试异常</button>
        <button class="btn btn-sm btn-ghost" onclick="clearErrorTransfers()">🧹 清除异常</button>
        <button class="btn btn-sm btn-danger" onclick="removeAllTransfers()">🗑️ 全部删除</button>
      </div>
      \${selectedCount > 0 ? \`
        <div class="row" style="gap:8px;padding:10px 12px;background:#eef2ff;border-radius:10px;margin-bottom:14px">
          <strong style="font-size:13px;color:var(--primary)">已选中 \${selectedCount} 项</strong>
          <span class="spacer"></span>
          <button class="btn btn-sm btn-ghost" onclick="pauseSelectedTransfers()">⏸ 暂停</button>
          <button class="btn btn-sm" onclick="resumeSelectedTransfers()">\${selectedPausedCount > 0 ? '▶️ 继续' : '▶️ 开始'}</button>
          <button class="btn btn-sm btn-danger" onclick="removeSelectedTransfers()">🗑️ 删除</button>
        </div>
      \` : ''}
      <div class="table-wrap"><table>
        <thead>
          <tr>
            <th style="width:36px"><input type="checkbox" style="width:auto" \${allChecked?'checked':''} onchange="toggleAllTxSelect(this.checked)"></th>
            <th>文件名 / 上传进度</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>\${rows}</tbody>
      </table></div>
    </div>
  \`);
}

window.toggleTxSelect = (id, checked) => {
  const tx = S.transfers.find((t) => t.id === id);
  if (tx) tx.selected = Boolean(checked);
  if (S.view === 'transfers') renderTransfers();
};
window.toggleAllTxSelect = (checked) => {
  S.transfers.forEach((t) => { t.selected = Boolean(checked); });
  if (S.view === 'transfers') renderTransfers();
};

function pauseTx(tx) {
  if (tx.status === 'uploading' || tx.status === 'queued') {
    tx.status = 'paused';
    tx.statusText = '已暂停';
    abortAllTxRequests(tx);
  }
}
function resumeTx(tx) {
  if (tx.status === 'paused' || tx.status === 'error') {
    tx.status = 'queued';
    tx.statusText = '';
  }
}
function removeTxList(predicate) {
  const toRemove = S.transfers.filter(predicate);
  for (const tx of toRemove) {
    tx.status = 'removed';
    abortAllTxRequests(tx);
    clearCheckpoint(tx.resumeKey);
    if (tx.mpState?.upload_id || tx.mpState?.session_id) {
      fetch('/api/files/multipart/abort', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: tx.mpState.session_id || 0, upload_id: tx.mpState.upload_id, storage_key: tx.mpState.storage_key, channel_type: tx.mpState.channel_type, channel_id: tx.mpState.channel_id })
      }).catch(() => {});
    }
  }
  S.transfers = S.transfers.filter((t) => !predicate(t));
  if (S.view === 'transfers') renderTransfers();
}

window.pauseAllTransfers = () => { S.transfers.forEach(pauseTx); if (S.view === 'transfers') renderTransfers(); };
window.resumeAllTransfers = () => { S.transfers.forEach(resumeTx); if (S.view === 'transfers') renderTransfers(); processTransferQueue(); };
window.removeAllTransfers = () => { removeTxList(() => true); };
window.pauseSelectedTransfers = () => { S.transfers.filter((t) => t.selected).forEach(pauseTx); if (S.view === 'transfers') renderTransfers(); };
window.resumeSelectedTransfers = () => { S.transfers.filter((t) => t.selected).forEach(resumeTx); if (S.view === 'transfers') renderTransfers(); processTransferQueue(); };
window.removeSelectedTransfers = () => { removeTxList((t) => t.selected); };
window.retryErrorTransfers = () => {
  const errs = S.transfers.filter((t) => t.status === 'error');
  if (!errs.length) return toast('当前没有异常任务');
  errs.forEach(resumeTx);
  if (S.view === 'transfers') renderTransfers();
  processTransferQueue();
};
window.clearErrorTransfers = () => {
  const count = S.transfers.filter((t) => t.status === 'error').length;
  if (!count) return toast('当前没有异常任务');
  removeTxList((t) => t.status === 'error');
  toast('已清除 ' + count + ' 个异常任务');
};

async function runChunkedCopyTransfer(tx) {
  const copyMb = Math.max(5, Math.min(50, Number(S.copyChunkMb || 10) || 10));
  let CHUNK_SIZE = copyMb * 1024 * 1024;
  if (tx.channelType === 'onedrive') {
    const u = 327680;
    CHUNK_SIZE = Math.min(60 * 1024 * 1024, Math.max(u, Math.round(CHUNK_SIZE / u) * u));
  } else if (tx.channelType === 'gdrive' || tx.channelType === 'gdrive_shared') {
    const u = 262144;
    CHUNK_SIZE = Math.min(64 * 1024 * 1024, Math.max(u, Math.round(CHUNK_SIZE / u) * u));
  }
  const seqOnly = ['onedrive', 'gdrive', 'gdrive_shared'].includes(tx.channelType);
  // Keep copy concurrency conservative (max 2 for <=15MB, 1 for >15MB) to avoid Worker 128MB OOM & upstream 429/502
  const concurrency = seqOnly ? 1 : (copyMb > 15 ? 1 : 2);
  const fp = \`copy:\${tx.srcFileId}:\${tx.channelId || 0}:\${tx.baseFolderId || 0}:\${tx.size}\`;

  for (let restartTry = 0; restartTry < 2; restartTry++) {
    if (!tx.mpState) {
      tx.statusText = '初始化跨渠道分片复制...';
      updateTransferDom(tx);
      const init = await api('/api/files/multipart/init', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fingerprint: fp,
          filename: tx.filename,
          size: tx.size,
          chunk_size: CHUNK_SIZE,
          mime_type: tx.mimeType || '',
          folder_id: tx.baseFolderId || null,
          channel_id: tx.channelId ? Number(tx.channelId) : null,
          force_new: restartTry > 0,
        })
      });
      const doneMap = new Map((init.uploaded_parts || []).map((p) => [Number(p.partNumber), p]));
      tx.mpState = { ...init, partsMap: doneMap, chunkSize: Number(init.chunk_size || CHUNK_SIZE) };
      if (init.resumed && init.uploaded_bytes > 0) {
        tx.loaded = Math.min(tx.size, Number(init.uploaded_bytes));
        updateTransferDom(tx);
      }
    }

    const mp = tx.mpState;
    const partSize = mp.chunkSize || CHUNK_SIZE;
    const totalParts = Math.ceil(tx.size / partSize);
    if (!mp.partsMap) mp.partsMap = new Map();
    const pending = [];
    let completedBytes = 0;
    for (let partNum = 1; partNum <= totalParts; partNum++) {
      const start = (partNum - 1) * partSize;
      const end = Math.min(tx.size, start + partSize);
      if (mp.partsMap.has(partNum)) completedBytes += end - start;
      else pending.push({ partNum, start, end });
    }
    const refreshCopy = () => {
      tx.loaded = Math.min(tx.size, completedBytes);
      tx.statusText = \`云端分片复制\${concurrency > 1 ? ' (' + concurrency + '并发)' : ''} · \${mp.partsMap.size}/\${totalParts} 片\`;
      updateTransferDom(tx);
    };

    let expired = false;
    try {
      await runConcurrentPool(pending, concurrency, async ({ partNum, start, end }) => {
        if (tx.status !== 'uploading') throw Object.assign(new Error('ABORTED'), { aborted: true });
        refreshCopy();
        const pRes = await xhrUploadWithRetry(tx, '/api/files/' + tx.srcFileId + '/copy-part', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: mp.session_id, part_number: partNum }),
        });
        mp.partsMap.set(Number(pRes.partNumber), { partNumber: Number(pRes.partNumber), etag: pRes.etag, itemId: pRes.itemId || '' });
        completedBytes += end - start;
        refreshCopy();
      });
    } catch (err) {
      abortAllTxRequests(tx);
      if ((err?.expired || err?.status === 404 || err?.status === 410) && restartTry === 0) {
        tx.mpState = null;
        tx.loaded = 0;
        expired = true;
      } else {
        throw err;
      }
    }
    if (expired) continue;
    if (tx.status !== 'uploading') return;

    tx.statusText = '完成合并中...';
    updateTransferDom(tx);
    const partsArr = [...mp.partsMap.values()].sort((a, b) => a.partNumber - b.partNumber);
    await api('/api/files/multipart/complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_id: mp.session_id || 0,
        upload_id: mp.upload_id,
        storage_key: mp.storage_key,
        saved_name: mp.saved_name,
        filename: tx.filename,
        size: tx.size,
        mime_type: mp.mime_type,
        folder_id: tx.baseFolderId || null,
        channel_id: mp.channel_id,
        channel_type: mp.channel_type,
        parts: partsArr,
      })
    });
    tx.mpState = null;
    tx.loaded = tx.size;
    tx.status = 'done';
    tx.statusText = '';
    return;
  }
}

async function runSingleTransfer(tx, batchPolicy, folderCtx) {
  if (tx.taskKind === 'copy') return runChunkedCopyTransfer(tx);

  const CHUNK_THRESHOLD = 10 * 1024 * 1024;
  // R2 keeps 5MB (4 threads); all other multipart channels share the configured chunk size (OneDrive/GDrive aligned to spec)
  const chunkMb = Math.max(5, Math.min(60, Number(S.onedriveChunkMb || 30) || 30));
  const odUnit = 327680;
  const gdUnit = 262144;
  let DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024;
  if (tx.channelType === 'onedrive') {
    DEFAULT_CHUNK_SIZE = Math.min(60 * 1024 * 1024, Math.max(odUnit, Math.round((chunkMb * 1024 * 1024) / odUnit) * odUnit));
  } else if (tx.channelType === 'gdrive' || tx.channelType === 'gdrive_shared') {
    DEFAULT_CHUNK_SIZE = Math.min(64 * 1024 * 1024, Math.max(gdUnit, Math.round((chunkMb * 1024 * 1024) / gdUnit) * gdUnit));
  } else if (tx.channelType !== 'r2') {
    DEFAULT_CHUNK_SIZE = chunkMb * 1024 * 1024;
  }
  const CHUNK_CONCURRENCY = ['onedrive', 'gdrive', 'gdrive_shared'].includes(tx.channelType)
    ? 1
    : (tx.channelType === 'r2' ? 4 : (chunkMb > 30 ? 1 : (chunkMb > 15 ? 2 : 4)));

  let targetFolderId = tx.baseFolderId;
  if (tx.dirParts && tx.dirParts.length) {
    targetFolderId = await folderCtx.ensureDir(tx.baseFolderId, tx.dirParts);
  }
  if (tx.status !== 'uploading') return;

  const file = tx.file;
  const MULTIPART_TYPES = new Set(['r2', 's3', 'oss', 'cos', 'obs', 'b2', 'minio', 'onedrive', 'gdrive', 'gdrive_shared']);

  // R2 & S3-family Server-Persisted Resumable Multipart Upload (true byte-offset resume!)
  if (file.size > CHUNK_THRESHOLD && MULTIPART_TYPES.has(tx.channelType)) {
    const fp = \`\${tx.channelType}:\${tx.channelId || 0}:\${targetFolderId || 0}:\${file.name}:\${file.size}:\${file.lastModified || 0}\`;
    const ckKey = 'cf_resume_mp:' + fp;
    tx.resumeKey = ckKey;

    if (!tx.resolved) {
      tx.resolved = await resolveConflict(tx.filename, targetFolderId, batchPolicy);
      if (tx.resolved.action === 'skip') { tx.status = 'skipped'; tx.statusText = '已跳过'; return; }
    }
    if (tx.status !== 'uploading') return;
    const resolved = tx.resolved;

    for (let restartTry = 0; restartTry < 2; restartTry++) {
      if (!tx.mpState) {
        tx.statusText = '查询服务端断点...';
        updateTransferDom(tx);
        const init = await api('/api/files/multipart/init', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fingerprint: fp,
            filename: resolved.filename,
            size: file.size,
            chunk_size: DEFAULT_CHUNK_SIZE,
            mime_type: file.type || '',
            folder_id: targetFolderId,
            channel_id: tx.channelId ? Number(tx.channelId) : null,
            overwrite_file_id: resolved.overwriteId || 0,
            force_new: restartTry > 0,
          })
        });
        const doneMap = new Map((init.uploaded_parts || []).map((p) => [Number(p.partNumber), p]));
        tx.mpState = {
          ...init,
          partsMap: doneMap,
          nextPart: Number(init.next_part || 1),
          chunkSize: Number(init.chunk_size || DEFAULT_CHUNK_SIZE),
          resolved,
        };
        if (init.resumed && init.uploaded_bytes > 0) {
          tx.loaded = Math.min(file.size, Number(init.uploaded_bytes));
          tx.statusText = \`已定位断点：\${fmtSize(tx.loaded)}，继续上传...\`;
          updateTransferDom(tx);
        }
      }

      const mp = tx.mpState;
      const partSize = mp.chunkSize || DEFAULT_CHUNK_SIZE;
      const totalParts = Math.ceil(file.size / partSize);
      if (!mp.partsMap) mp.partsMap = new Map();
      const pendingParts = [];
      let completedBytes = 0;
      for (let partNum = 1; partNum <= totalParts; partNum++) {
        const start = (partNum - 1) * partSize;
        const end = Math.min(file.size, start + partSize);
        if (mp.partsMap.has(partNum)) completedBytes += end - start;
        else pendingParts.push({ partNum, start, end });
      }
      const inFlightBytes = new Map();
      const refreshProgress = () => {
        let active = 0;
        inFlightBytes.forEach((v) => { active += v; });
        tx.loaded = Math.min(file.size, completedBytes + active);
        tx.statusText = \`\${CHUNK_CONCURRENCY > 1 ? CHUNK_CONCURRENCY + ' 线程并发 · ' : ''}已完成 \${mp.partsMap.size}/\${totalParts} 片\`;
        updateTransferDom(tx);
      };

      let sessionExpired = false;
      let odForceProxy = false;
      try {
        await runConcurrentPool(pendingParts, CHUNK_CONCURRENCY, async ({ partNum, start, end }) => {
          if (tx.status !== 'uploading') throw Object.assign(new Error('ABORTED'), { aborted: true });
          const chunk = file.slice(start, end);
          refreshProgress();

          // OneDrive fast path: PUT directly from browser -> OneDrive uploadUrl (single hop, zero Worker relay wait!)
          if (tx.channelType === 'onedrive' && !odForceProxy && /^https:\\/\\//i.test(mp.upload_id || '')) {
            try {
              const directRes = await xhrUploadWithRetry(tx, mp.upload_id, {
                method: 'PUT',
                withCredentials: false,
                headers: { 'Content-Range': \`bytes \${start}-\${end - 1}/\${file.size}\` },
                body: chunk,
                onProgress: (loaded) => {
                  inFlightBytes.set(partNum, loaded);
                  refreshProgress();
                },
              }, 2);
              inFlightBytes.delete(partNum);
              const itemId = directRes?.id || '';
              const etag = itemId || \`od-part-\${partNum}\`;
              mp.partsMap.set(partNum, { partNumber: partNum, etag, itemId });
              completedBytes += end - start;
              refreshProgress();
              // Fire-and-forget D1 checkpoint so next chunk starts IMMEDIATELY with 0ms pause
              if (mp.session_id) {
                fetch('/api/files/multipart/mark', {
                  method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ session_id: mp.session_id, part_number: partNum, etag, size: end - start, item_id: itemId })
                }).catch(() => {});
              }
              return;
            } catch (directErr) {
              if (directErr?.aborted || directErr?.status === 404 || directErr?.status === 410) throw directErr;
              // Fallback to Worker proxy if browser CORS blocks direct PUT
              odForceProxy = true;
            }
          }

          const pQs = new URLSearchParams({
            session_id: String(mp.session_id || 0),
            upload_id: mp.upload_id,
            storage_key: mp.storage_key,
            part_number: String(partNum),
          });
          const pRes = await xhrUploadWithRetry(tx, '/api/files/multipart/part?' + pQs.toString(), {
            method: 'PUT',
            body: chunk,
            onProgress: (loaded) => {
              inFlightBytes.set(partNum, loaded);
              refreshProgress();
            },
          });
          inFlightBytes.delete(partNum);
          mp.partsMap.set(Number(pRes.partNumber), { partNumber: Number(pRes.partNumber), etag: pRes.etag, itemId: pRes.itemId || '' });
          completedBytes += end - start;
          refreshProgress();
        });
      } catch (err) {
        abortAllTxRequests(tx);
        if ((err?.expired || err?.status === 404 || err?.status === 410) && restartTry === 0) {
          tx.mpState = null;
          tx.loaded = 0;
          sessionExpired = true;
        } else {
          throw err;
        }
      }
      if (sessionExpired) continue;
      if (tx.status !== 'uploading') return;
      tx.statusText = '合并分片中...';
      updateTransferDom(tx);
      const partsArr = [...(mp.partsMap ? mp.partsMap.values() : [])].sort((a, b) => a.partNumber - b.partNumber);
      await api('/api/files/multipart/complete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: mp.session_id || 0,
          upload_id: mp.upload_id,
          storage_key: mp.storage_key,
          saved_name: mp.saved_name,
          filename: resolved.filename,
          size: file.size,
          mime_type: mp.mime_type,
          folder_id: targetFolderId,
          channel_id: mp.channel_id,
          channel_type: mp.channel_type,
          parts: partsArr,
          overwrite_file_id: resolved.overwriteId || 0,
        })
      });
      clearCheckpoint(ckKey);
      tx.mpState = null;
      tx.loaded = file.size;
      tx.status = 'done';
      tx.statusText = '';
      S.serverSessions = (S.serverSessions || []).filter((s) => s.id !== mp.session_id);
      return;
    }
  }

  // Hugging Face Resumable LFS Multipart Upload (with persistent checkpoint + auto-retry)
  if (file.size > CHUNK_THRESHOLD && tx.channelType === 'huggingface') {
    const ckKey = resumeStorageKey('hf', tx, targetFolderId);
    tx.resumeKey = ckKey;
    if (!tx.hfState) {
      const saved = loadCheckpoint(ckKey);
      if (saved?.oid && saved?.storage_key) {
        tx.hfState = saved;
        if (!tx.resolved && saved.resolved) tx.resolved = saved.resolved;
        if (saved.mode === 'multipart' && saved.chunk_size) {
          tx.loaded = Math.min(file.size, (saved.nextIdx || 0) * saved.chunk_size);
        }
        tx.statusText = \`检测到 HF 断点，从分片 \${(saved.nextIdx || 0) + 1} 续传...\`;
        updateTransferDom(tx);
      }
    }
    if (!tx.resolved) {
      tx.resolved = await resolveConflict(tx.filename, targetFolderId, batchPolicy);
      if (tx.resolved.action === 'skip') { tx.status = 'skipped'; tx.statusText = '已跳过'; return; }
    }
    if (tx.status !== 'uploading') return;
    const resolved = tx.resolved;

    for (let restartTry = 0; restartTry < 2; restartTry++) {
      if (!tx.hfState) {
        tx.statusText = '计算 SHA-256...';
        updateTransferDom(tx);
        const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        const oid = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
        if (tx.status !== 'uploading') return;
        tx.statusText = '初始化 HF LFS 分片...';
        updateTransferDom(tx);
        const init = await api('/api/files/hf-lfs/init', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: resolved.filename,
            size: file.size,
            oid,
            mime_type: file.type || '',
            folder_id: targetFolderId,
            channel_id: tx.channelId ? Number(tx.channelId) : null,
          })
        });
        tx.hfState = { ...init, oid, uploadedParts: [], nextIdx: 0, resolved };
        saveCheckpoint(ckKey, tx.hfState, 11 * 3600 * 1000);
      }
      const hf = tx.hfState;
      let tokenExpired = false;
      if (hf.mode === 'multipart') {
        const totalParts = hf.parts.length;
        const chunkSize = hf.chunk_size;
        const doneMap = new Map((hf.uploadedParts || []).map((p) => [Number(p.partNumber), p]));
        const pendingHf = [];
        let completedBytes = 0;
        for (const p of hf.parts) {
          const start = (p.partNumber - 1) * chunkSize;
          const end = Math.min(file.size, start + chunkSize);
          if (doneMap.has(p.partNumber)) completedBytes += end - start;
          else pendingHf.push({ p, start, end });
        }
        const inFlightHf = new Map();
        const refreshHf = () => {
          let active = 0;
          inFlightHf.forEach((v) => { active += v; });
          tx.loaded = Math.min(file.size, completedBytes + active);
          tx.statusText = \`HF 4 线程并发 · 已完成 \${doneMap.size}/\${totalParts} 片\`;
          updateTransferDom(tx);
        };
        try {
          await runConcurrentPool(pendingHf, 4, async ({ p, start, end }) => {
            if (tx.status !== 'uploading') throw Object.assign(new Error('ABORTED'), { aborted: true });
            const chunk = file.slice(start, end);
            refreshHf();
            const pRes = await xhrUploadWithRetry(tx, '/api/files/hf-lfs/part?pt=' + encodeURIComponent(p.token), {
              method: 'PUT',
              body: chunk,
              onProgress: (loaded) => {
                inFlightHf.set(p.partNumber, loaded);
                refreshHf();
              },
            });
            inFlightHf.delete(p.partNumber);
            doneMap.set(p.partNumber, { partNumber: p.partNumber, etag: pRes.etag });
            hf.uploadedParts = [...doneMap.values()].sort((a, b) => a.partNumber - b.partNumber);
            hf.nextIdx = doneMap.size;
            completedBytes += end - start;
            saveCheckpoint(ckKey, hf, 11 * 3600 * 1000);
            refreshHf();
          });
        } catch (err) {
          abortAllTxRequests(tx);
          if (err?.status === 403 && restartTry === 0) {
            clearCheckpoint(ckKey);
            tx.hfState = null;
            tx.loaded = 0;
            tokenExpired = true;
          } else {
            throw err;
          }
        }
      } else if (hf.mode === 'basic') {
        tx.statusText = 'HF LFS 上传中...';
        updateTransferDom(tx);
        await xhrUploadWithRetry(tx, '/api/files/hf-lfs/part?pt=' + encodeURIComponent(hf.upload_token), {
          method: 'PUT',
          body: file,
          onRegisterAbort: (fn) => { tx._abort = fn; },
          onProgress: (loaded) => {
            tx.loaded = Math.min(file.size, loaded);
            updateTransferDom(tx);
          },
        });
        tx._abort = null;
      }
      if (tokenExpired) continue;
      if (tx.status !== 'uploading') return;
      tx.statusText = '提交到 Hugging Face...';
      updateTransferDom(tx);
      await api('/api/files/hf-lfs/complete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: hf.mode,
          channel_id: hf.channel_id,
          repo: hf.repo,
          repo_type: hf.repo_type,
          storage_key: hf.storage_key,
          saved_name: hf.saved_name,
          filename: resolved.filename,
          size: file.size,
          oid: hf.oid,
          mime_type: hf.mime_type,
          folder_id: targetFolderId,
          overwrite_file_id: resolved.overwriteId || 0,
          completion_token: hf.completion_token || '',
          parts: hf.uploadedParts || [],
          verify_token: hf.verify_token || '',
        })
      });
      clearCheckpoint(ckKey);
      tx.hfState = null;
      tx.loaded = file.size;
      tx.status = 'done';
      tx.statusText = '';
      return;
    }
  }

  if (!tx.resolved) {
    tx.resolved = await resolveConflict(tx.filename, targetFolderId, batchPolicy);
    if (tx.resolved.action === 'skip') {
      tx.status = 'skipped';
      tx.statusText = '已跳过';
      return;
    }
  }
  if (tx.status !== 'uploading') return;
  const resolved = tx.resolved;

  const fd = new FormData();
  fd.append('file', file);
  if (resolved.filename !== file.name) fd.append('override_name', resolved.filename);
  if (resolved.overwriteId) fd.append('overwrite_file_id', String(resolved.overwriteId));
  if (targetFolderId) fd.append('folder_id', String(targetFolderId));
  if (tx.channelId) fd.append('channel_id', String(tx.channelId));
  await xhrUploadWithRetry(tx, '/api/files/upload', {
    method: 'POST',
    body: fd,
    onRegisterAbort: (fn) => { tx._abort = fn; },
    onProgress: (loaded, total) => {
      tx.loaded = Math.min(file.size, Math.round((loaded / (total || 1)) * file.size));
      updateTransferDom(tx);
    },
  });
  tx._abort = null;
  tx.loaded = file.size;
  tx.status = 'done';
  tx.statusText = '';
}

async function processTransferQueue() {
  if (S.txRunning) return;
  S.txRunning = true;
  const batchPolicy = { mode: null };
  let existingFolders = null;
  const folderCache = new Map();
  const folderCtx = {
    async ensureDir(baseFolderId, relParts) {
      if (!existingFolders) {
        const res = await api('/api/folders/all').catch(() => ({ folders: [] }));
        existingFolders = res.folders || [];
      }
      let parentId = baseFolderId || null;
      let key = String(parentId || 0);
      for (const part of relParts) {
        key += '/' + part;
        if (folderCache.has(key)) { parentId = folderCache.get(key); continue; }
        const hit = existingFolders.find((x) => (x.parent_id || null) === (parentId || null) && x.name === part);
        if (hit) {
          parentId = hit.id;
        } else {
          const created = await api('/api/folders', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: part, parent_id: parentId })
          });
          existingFolders.push({ id: created.id, name: part, parent_id: parentId });
          parentId = created.id;
        }
        folderCache.set(key, parentId);
      }
      return parentId;
    },
  };

  try {
    while (true) {
      const next = S.transfers.find((t) => t.status === 'queued');
      if (!next) break;
      next.status = 'uploading';
      next.statusText = '';
      if (S.view === 'transfers') renderTransfers();
      try {
        await runSingleTransfer(next, batchPolicy, folderCtx);
        if (next.status === 'done' || next.status === 'skipped') {
          S.transfers = S.transfers.filter((t) => t.id !== next.id);
        }
      } catch (err) {
        next._abort = null;
        if (err?.aborted || next.status === 'paused' || next.status === 'removed') {
          if (next.status === 'uploading') next.status = 'paused';
        } else {
          next.status = 'error';
          next.autoRetryOnOnline = isRetryableErr(err);
          next.statusText = (err.message || '上传失败') + (next.autoRetryOnOnline ? '（网络恢复后自动续传）' : '');
          toast(next.filename + ': ' + next.statusText);
        }
      }
      if (S.view === 'transfers') renderTransfers();
    }
  } finally {
    S.txRunning = false;
    if (S.view === 'transfers') renderTransfers();
    else if (S.view === 'drive') loadDrive();
  }
}

function enqueueTransfers(fileList, isFolder = false) {
  if (!fileList || !fileList.length) return;
  const chanType = getActiveChannelType();
  for (let i = 0; i < fileList.length; i++) {
    const f = fileList[i];
    const rel = isFolder ? (f.webkitRelativePath || f.name).split('/').filter(Boolean) : [f.name];
    const dirParts = isFolder && rel.length > 1 ? rel.slice(0, -1) : [];
    S.transfers.unshift({
      id: S.txSeq++,
      file: f,
      displayName: isFolder ? (f.webkitRelativePath || f.name) : f.name,
      filename: f.name,
      size: f.size,
      loaded: 0,
      dirParts,
      baseFolderId: S.folderId,
      channelId: S.selectedChannelId,
      channelType: chanType,
      status: 'queued',
      statusText: '',
      selected: false,
      resolved: null,
      mpState: null,
      _abort: null,
    });
  }
  S.view = 'transfers';
  renderTransfers();
  processTransferQueue();
}

function uploadFiles(fileList) { enqueueTransfers(fileList, false); }
function uploadFolderFiles(fileList) { enqueueTransfers(fileList, true); }

window.openCreateFileModal = () => {
  openModal(\`
    <h3 style="margin:0 0 10px">📄 新建文件</h3>
    <label>文件名（含后缀，如 note.txt、1.key、config.json）</label>
    <input id="nfName" placeholder="例如：note.txt">
    <label>文件内容（可选）</label>
    <textarea id="nfBody" style="height:220px;font-family:ui-monospace,Consolas,monospace;font-size:13px"></textarea>
    <div class="row" style="margin-top:14px;justify-content:flex-end">
      <button class="btn btn-ghost" onclick="closeModal()">取消</button>
      <button class="btn" id="nfSave">创建</button>
    </div>
  \`);
  $('#nfSave').onclick = async () => {
    const filename = $('#nfName').value.trim();
    if (!filename) return toast('请输入文件名');
    const btn = $('#nfSave');
    btn.disabled = true; btn.textContent = '创建中...';
    try {
      await api('/api/files/create', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename,
          content: $('#nfBody').value,
          folder_id: S.folderId,
          channel_id: S.selectedChannelId ? Number(S.selectedChannelId) : null
        })
      });
      closeModal();
      toast('文件已创建');
      loadDrive();
    } catch (e) {
      toast(e.message);
      btn.disabled = false; btn.textContent = '创建';
    }
  };
};

window.openOfflineUrlModal = () => {
  document.querySelectorAll('.tool-dd.open').forEach((el) => el.classList.remove('open'));
  const chanOpts = (S.channels || []).map((c) => \`<option value="\${c.id}" \${String(S.selectedChannelId)===String(c.id)?'selected':''}>\${esc(c.name)} [\${c.type.toUpperCase()}]\${c.is_default?' (默认)':''}</option>\`).join('');
  openModal(\`
    <h3 style="margin:0 0 10px">🔗 新建链接下载任务</h3>
    <label>文件直链（http:// 或 https://）</label>
    <input id="olUrl" placeholder="https://example.com/file.zip">
    <label>自定义保存文件名（留空则自动识别）</label>
    <input id="olName" placeholder="可选，如 demo.zip">
    <label>存储渠道</label>
    <select id="olChan"><option value="">自动使用默认渠道</option>\${chanOpts}</select>
    <div class="muted" style="margin-top:8px">文件将直接拉取到当前目录与所选存储渠道（受 Workers 单次请求体上限约束）。</div>
    <div class="row" style="margin-top:14px;justify-content:flex-end">
      <button class="btn btn-ghost" onclick="closeModal()">取消</button>
      <button class="btn" id="olRun">开始下载</button>
    </div>
  \`);
  $('#olRun').onclick = async () => {
    const url = $('#olUrl').value.trim();
    if (!url) return toast('请输入下载链接');
    const chVal = $('#olChan').value;
    const btn = $('#olRun');
    btn.disabled = true; btn.textContent = '下载中...';
    try {
      await api('/api/offline-tasks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'url',
          url,
          filename: $('#olName').value.trim(),
          folder_id: S.folderId,
          channel_id: chVal ? Number(chVal) : null
        })
      });
      closeModal();
      toast('离线下载完成');
      loadDrive();
    } catch (e) {
      toast(e.message);
      btn.disabled = false; btn.textContent = '开始下载';
    }
  };
};

window.openOfflineBtModal = () => {
  document.querySelectorAll('.tool-dd.open').forEach((el) => el.classList.remove('open'));
  const chanOpts = (S.channels || []).map((c) => \`<option value="\${c.id}" \${String(S.selectedChannelId)===String(c.id)?'selected':''}>\${esc(c.name)} [\${c.type.toUpperCase()}]\${c.is_default?' (默认)':''}</option>\`).join('');
  openModal(\`
    <h3 style="margin:0 0 10px">🧲 新建 BT 任务</h3>
    <label>磁力链接（magnet:?xt=...）或种子地址</label>
    <textarea id="btUrl" style="height:100px" placeholder="magnet:?xt=urn:btih:..."></textarea>
    <label>任务备注名（可选）</label>
    <input id="btName" placeholder="可选">
    <label>存储渠道</label>
    <select id="btChan"><option value="">自动使用默认渠道</option>\${chanOpts}</select>
    <div class="muted" style="margin-top:8px">提示：Cloudflare Workers 仅支持 HTTP/HTTPS，不支持原生 BT/P2P 协议，提交后将登记到离线任务列表以便记录管理。</div>
    <div class="row" style="margin-top:14px;justify-content:flex-end">
      <button class="btn btn-ghost" onclick="closeModal()">取消</button>
      <button class="btn" id="btSave">提交任务</button>
    </div>
  \`);
  $('#btSave').onclick = async () => {
    const url = $('#btUrl').value.trim();
    if (!url) return toast('请输入磁力链接');
    const chVal = $('#btChan').value;
    try {
      await api('/api/offline-tasks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'bt',
          url,
          filename: $('#btName').value.trim(),
          folder_id: S.folderId,
          channel_id: chVal ? Number(chVal) : null
        })
      });
      closeModal();
      toast('BT 任务已登记');
      openOfflineTasksModal();
    } catch (e) { toast(e.message); }
  };
};

window.openOfflineTasksModal = async () => {
  document.querySelectorAll('.tool-dd.open').forEach((el) => el.classList.remove('open'));
  openModal(\`<div class="row" style="margin-bottom:10px"><strong>📋 离线下载任务</strong><span class="spacer"></span><button class="btn btn-sm btn-ghost" onclick="closeModal()">关闭</button></div><div class="muted">加载中...</div>\`);
  try {
    const data = await api('/api/offline-tasks');
    const list = data.tasks || [];
    const statusLabel = (s) => s === 'completed' ? '<span class="badge badge-on">已完成</span>' : (s === 'failed' ? '<span class="badge" style="background:#fee2e2;color:#b91c1c">失败</span>' : '<span class="badge badge-s3">待处理</span>');
    const rows = list.map((t) => \`<tr>
      <td><span class="badge">\${esc(t.type)}</span></td>
      <td><strong>\${esc(t.filename || '-')}</strong><div class="muted" style="font-size:11px;word-break:break-all">\${esc(t.source.slice(0, 90))}</div>\${t.error ? \`<div style="color:#b91c1c;font-size:11.5px;margin-top:2px">\${esc(t.error)}</div>\` : ''}</td>
      <td>\${statusLabel(t.status)}<div class="muted" style="font-size:11px">\${t.size ? fmtSize(t.size) : ''}</div></td>
      <td><button class="btn btn-sm btn-danger" onclick="delOfflineTask(\${t.id})">删除</button></td>
    </tr>\`).join('') || '<tr><td colspan="4" class="muted" style="text-align:center;padding:20px">暂无离线下载任务</td></tr>';
    openModal(\`
      <div class="row" style="margin-bottom:12px">
        <strong>📋 离线下载任务</strong>
        <span class="spacer"></span>
        <button class="btn btn-sm btn-ghost" onclick="openOfflineTasksModal()">刷新</button>
        <button class="btn btn-sm btn-ghost" onclick="closeModal()">关闭</button>
      </div>
      <table><thead><tr><th>类型</th><th>任务 / 链接</th><th>状态</th><th>操作</th></tr></thead><tbody>\${rows}</tbody></table>
    \`);
  } catch (e) { toast(e.message); }
};

window.delOfflineTask = async (id) => {
  try { await api('/api/offline-tasks/' + id, { method: 'DELETE' }); toast('任务已删除'); openOfflineTasksModal(); } catch (e) { toast(e.message); }
};

window.goFolder = (id) => { S.folderId = id; S.search = ''; S.page = 1; S.selectedFileIds = []; S.selectedFolderIds = []; S.lastSelectedItemKey = null; loadDrive(); };
window.doSearch = () => { S.search = $('#searchBox').value.trim(); S.page = 1; S.selectedFileIds = []; S.selectedFolderIds = []; S.lastSelectedItemKey = null; loadDrive(); };
window.setPageSize = (v) => { S.pageSize = ['25', '50', '100', '200', 'all'].includes(String(v)) ? String(v) : '25'; S.page = 1; try { localStorage.setItem('cf_page_size', S.pageSize); } catch {} renderDrive(); };
window.setDrivePage = (p) => { S.page = Math.max(1, Number(p) || 1); renderDrive(); };
window.toggleDriveSort = (col) => {
  if (S.sortBy === col) S.sortDir = S.sortDir === 'asc' ? 'desc' : 'asc';
  else { S.sortBy = col; S.sortDir = (col === 'created_at' || col === 'size') ? 'desc' : 'asc'; }
  S.page = 1;
  renderDrive();
};
window.copyText = (t) => { navigator.clipboard?.writeText(t); toast('已复制到剪贴板'); };
window.createFolderPrompt = () => {
  const defaultChId = S.currentFolderChannelId || S.selectedChannelId || '';
  const chanOpts = ['<option value="">仅在云盘内新建（不绑定存储渠道）</option>'].concat(
    (S.channels || []).map((c) => \`<option value="\${c.id}" \${String(defaultChId)===String(c.id)?'selected':''}>\${esc(c.name)} [\${c.type.toUpperCase()}]\${c.is_default?' (默认)':''}</option>\`)
  ).join('');
  const curPath = ['根目录', ...(S.breadcrumbs || []).map((b) => b.name)].join(' / ');
  openModal(\`
    <h3 style="margin:0 0 10px">📁 新建文件夹</h3>
    <div class="muted" style="margin-bottom:10px">当前位置：\${esc(curPath)}</div>
    <label>文件夹名称</label>
    <input id="newFolderName" placeholder="请输入文件夹名称">
    <label>选择目标存储目录（绑定后将同步在对应网盘/存储中新建目录，且上传至此目录的文件自动同步）</label>
    <select id="newFolderChannel">\${chanOpts}</select>
    <div class="row" style="margin-top:16px;justify-content:flex-end">
      <button class="btn btn-ghost" onclick="closeModal()">取消</button>
      <button class="btn" id="newFolderSaveBtn">确认新建</button>
    </div>
  \`);
  const inp = $('#newFolderName');
  if (inp) {
    inp.focus();
    inp.onkeydown = (e) => { if (e.key === 'Enter') $('#newFolderSaveBtn')?.click(); };
  }
  $('#newFolderSaveBtn').onclick = async () => {
    const name = ($('#newFolderName')?.value || '').trim();
    if (!name) return toast('请输入文件夹名称');
    const chVal = $('#newFolderChannel')?.value || '';
    const btn = $('#newFolderSaveBtn');
    btn.disabled = true; btn.textContent = '创建中...';
    try {
      await api('/api/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          parent_id: S.folderId,
          channel_id: chVal ? Number(chVal) : null
        })
      });
      closeModal();
      toast(chVal ? '文件夹已创建并同步到存储渠道' : '文件夹已创建');
      loadDrive();
    } catch (e) {
      toast(e.message);
      btn.disabled = false; btn.textContent = '确认新建';
    }
  };
};
window.delFolder = async (id) => {
  if (!confirm('确认永久删除该文件夹及其内部所有子文件夹和文件？此操作不可恢复！')) return;
  try { await api('/api/folders/' + id, { method: 'DELETE' }); toast('文件夹及内部文件已删除'); loadDrive(); } catch (e) { toast(e.message); }
};
window.delFile = async (id) => {
  if (!confirm('确认永久删除该文件？')) return;
  try { await api('/api/files/' + id, { method: 'DELETE' }); toast('文件已删除'); loadDrive(); } catch (e) { toast(e.message); }
};

window.openEditFileModal = async (id, name) => {
  openModal(\`<div class="row" style="margin-bottom:10px"><strong>✏️ 编辑文件：\${esc(name)}</strong><span class="spacer"></span><button class="btn btn-sm btn-ghost" onclick="closeModal()">关闭</button></div><div class="muted">加载文件内容中...</div>\`);
  try {
    const res = await fetch('/api/files/' + id + '/download?inline=1', { credentials: 'same-origin' });
    if (!res.ok) throw new Error('读取文件失败 (' + res.status + ')');
    const content = await res.text();
    openModal(\`
      <div class="row" style="margin-bottom:10px">
        <strong>✏️ 编辑文件：\${esc(name)}</strong>
        <span class="spacer"></span>
        <span id="editStat" class="muted"></span>
      </div>
      <textarea id="editArea" style="width:100%;height:56vh;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;line-height:1.5;resize:vertical"></textarea>
      <div class="row" style="margin-top:12px;justify-content:flex-end">
        <span class="muted" style="margin-right:auto">快捷键：Ctrl + S 保存</span>
        <button class="btn btn-ghost" onclick="closeModal()">取消</button>
        <button class="btn" id="editSaveBtn">保存修改</button>
      </div>
    \`);
    const ta = $('#editArea');
    ta.value = content;
    const updateStat = () => { $('#editStat').textContent = ta.value.length + ' 字符'; };
    updateStat();
    ta.oninput = updateStat;
    const doSave = async () => {
      const btn = $('#editSaveBtn');
      btn.disabled = true; btn.textContent = '保存中...';
      try {
        await api('/api/files/' + id + '/content', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: ta.value })
        });
        closeModal();
        toast('文件已保存');
        loadDrive();
      } catch (err) {
        toast(err.message);
        btn.disabled = false; btn.textContent = '保存修改';
      }
    };
    $('#editSaveBtn').onclick = doSave;
    ta.onkeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); doSave(); }
    };
  } catch (err) {
    openModal(\`<h3 style="margin:0 0 10px">无法编辑文件</h3><p class="muted">\${esc(err.message)}</p><div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" onclick="closeModal()">关闭</button></div>\`);
  }
};

window.toggleDirect = async (id, enabled) => {
  try {
    const r = await api('/api/files/' + id, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ direct_enabled: enabled })
    });
    if (enabled && r.file?.url) {
      navigator.clipboard?.writeText(location.origin + '/' + r.file.url);
      toast('已开启直链并复制到剪贴板');
    } else {
      toast('已关闭直链');
    }
    loadDrive();
  } catch (e) { toast(e.message); }
};

function syncSelectionUi() {
  const selFileSet = new Set(S.selectedFileIds || []);
  const selFolderSet = new Set(S.selectedFolderIds || []);
  document.querySelectorAll('tr.file-row[data-fid]').forEach((tr) => {
    const id = Number(tr.getAttribute('data-fid'));
    tr.classList.toggle('selected', selFileSet.has(id));
  });
  document.querySelectorAll('tr.folder-row[data-did]').forEach((tr) => {
    const id = Number(tr.getAttribute('data-did'));
    tr.classList.toggle('selected', selFolderSet.has(id));
  });
}

function getOrderedItemKeys() {
  return [
    ...(S.folders || []).map((f) => 'd:' + f.id),
    ...(S.files || []).map((f) => 'f:' + f.id),
  ];
}

function getSelectedKeySet() {
  return new Set([
    ...(S.selectedFolderIds || []).map((id) => 'd:' + id),
    ...(S.selectedFileIds || []).map((id) => 'f:' + id),
  ]);
}

function setSelectedFromKeys(keys) {
  const folderIds = [], fileIds = [];
  for (const k of keys) {
    if (k.startsWith('d:')) folderIds.push(Number(k.slice(2)));
    else if (k.startsWith('f:')) fileIds.push(Number(k.slice(2)));
  }
  S.selectedFolderIds = folderIds;
  S.selectedFileIds = fileIds;
}

window.clearFileSelection = () => {
  S.selectedFileIds = [];
  S.selectedFolderIds = [];
  S.lastSelectedItemKey = null;
  syncSelectionUi();
};

window.selectAllFiles = () => {
  S.selectedFolderIds = (S.folders || []).map((f) => f.id);
  S.selectedFileIds = (S.files || []).map((f) => f.id);
  const all = getOrderedItemKeys();
  S.lastSelectedItemKey = all[all.length - 1] || null;
  syncSelectionUi();
};

window.onItemRowClick = (e, kind, id) => {
  if (e.target.closest('button,a,input,select')) return;
  const key = (kind === 'folder' ? 'd:' : 'f:') + id;
  const allKeys = getOrderedItemKeys();
  const selKeys = getSelectedKeySet();
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    if (selKeys.has(key)) selKeys.delete(key);
    else selKeys.add(key);
    setSelectedFromKeys(selKeys);
    S.lastSelectedItemKey = key;
  } else if (e.shiftKey && S.lastSelectedItemKey) {
    e.preventDefault();
    const a = allKeys.indexOf(S.lastSelectedItemKey);
    const b = allKeys.indexOf(key);
    if (a >= 0 && b >= 0) {
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      for (const k of allKeys.slice(lo, hi + 1)) selKeys.add(k);
      setSelectedFromKeys(selKeys);
    } else {
      setSelectedFromKeys([key]);
    }
  } else {
    if (selKeys.size === 1 && selKeys.has(key)) {
      setSelectedFromKeys([]);
      S.lastSelectedItemKey = null;
    } else {
      setSelectedFromKeys([key]);
      S.lastSelectedItemKey = key;
    }
  }
  syncSelectionUi();
};
window.onFileRowClick = (e, fileId) => window.onItemRowClick(e, 'file', fileId);

window.batchDownloadSelected = () => {
  const folderIds = [...(S.selectedFolderIds || [])];
  const fileIds = [...(S.selectedFileIds || [])];
  const total = folderIds.length + fileIds.length;
  if (!total) return toast('请先选择文件或文件夹');
  if (!folderIds.length && fileIds.length === 1) {
    location.href = '/api/files/' + fileIds[0] + '/download';
    return;
  }
  if (folderIds.length === 1 && !fileIds.length) {
    toast('正在打包下载文件夹...');
    location.href = '/api/folders/' + folderIds[0] + '/download';
    return;
  }
  const curDirName = (S.breadcrumbs || []).length ? S.breadcrumbs[S.breadcrumbs.length - 1].name : '根目录';
  toast('正在打包下载 ' + total + ' 项为 ' + curDirName + '.zip...');
  const qs = new URLSearchParams();
  if (folderIds.length) qs.set('folders', folderIds.join(','));
  if (fileIds.length) qs.set('files', fileIds.join(','));
  qs.set('name', curDirName);
  location.href = '/api/download-zip?' + qs.toString();
};

window.batchDeleteSelected = async () => {
  const folderIds = [...(S.selectedFolderIds || [])];
  const fileIds = [...(S.selectedFileIds || [])];
  const total = folderIds.length + fileIds.length;
  if (!total) return toast('请先选择文件或文件夹');
  const tip = folderIds.length && fileIds.length
    ? (folderIds.length + ' 个文件夹和 ' + fileIds.length + ' 个文件')
    : (folderIds.length ? (folderIds.length + ' 个文件夹及其内容') : (fileIds.length + ' 个文件'));
  if (!confirm('确认永久删除已选中的 ' + tip + '？')) return;
  let ok = 0, fail = 0;
  for (const id of folderIds) {
    try { await api('/api/folders/' + id, { method: 'DELETE' }); ok++; } catch { fail++; }
  }
  for (const id of fileIds) {
    try { await api('/api/files/' + id, { method: 'DELETE' }); ok++; } catch { fail++; }
  }
  S.selectedFolderIds = [];
  S.selectedFileIds = [];
  S.lastSelectedItemKey = null;
  toast(fail ? ('已删除 ' + ok + ' 项，失败 ' + fail + ' 项') : ('已删除 ' + ok + ' 项'));
  loadDrive();
};

window.moveItemsTo = async (folderIds, fileIds, targetFolderId) => {
  const dIds = (folderIds || []).map(Number).filter((n) => n > 0 && n !== targetFolderId);
  const fIds = (fileIds || []).map(Number).filter((n) => n > 0);
  const total = dIds.length + fIds.length;
  if (!total) return;
  let ok = 0, fail = 0;
  for (const did of dIds) {
    try {
      await api('/api/folders/' + did, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parent_id: targetFolderId })
      });
      ok++;
    } catch { fail++; }
  }
  for (const fid of fIds) {
    try {
      await api('/api/files/' + fid, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder_id: targetFolderId })
      });
      ok++;
    } catch { fail++; }
  }
  S.selectedFolderIds = [];
  S.selectedFileIds = [];
  S.lastSelectedItemKey = null;
  if (total === 1 && ok === 1) toast('已移动');
  else toast(fail ? ('已移动 ' + ok + ' 项，失败 ' + fail + ' 项') : ('已移动 ' + ok + ' 项'));
  loadDrive();
};

window.moveFilesTo = async (fileIds, targetFolderId) => moveItemsTo([], fileIds, targetFolderId);

window.moveFileTo = async (fileId, targetFolderId) => moveItemsTo([], [fileId], targetFolderId);

window.openBatchMoveModal = async () => {
  const folderIds = [...(S.selectedFolderIds || [])];
  const fileIds = [...(S.selectedFileIds || [])];
  const total = folderIds.length + fileIds.length;
  if (!total) return toast('请先选择文件或文件夹');
  try {
    const data = await api('/api/folders/all');
    const all = data.folders || [];
    const byId = new Map(all.map((f) => [f.id, f]));
    const fullPath = (f) => {
      const parts = [f.name];
      let p = f.parent_id, g = 0;
      while (p && byId.has(p) && g++ < 20) {
        const pf = byId.get(p);
        parts.unshift(pf.name);
        p = pf.parent_id;
      }
      return parts.join(' / ');
    };
    const skipSet = new Set(folderIds);
    const opts = ['<option value="">/ 根目录</option>'].concat(
      all.filter((f) => !skipSet.has(f.id)).map((f) => \`<option value="\${f.id}" \${S.folderId===f.id?'selected':''}>📁 \${esc(fullPath(f))}</option>\`)
    ).join('');
    const chanOpts = ['<option value="">保持原存储渠道（仅移动目录位置）</option>'].concat(
      (S.channels || []).map((c) => \`<option value="\${c.id}">\${esc(c.name)} [\${c.type.toUpperCase()}]\${c.is_default?' (默认)':''}</option>\`)
    ).join('');
    openModal(\`
      <h3 style="margin:0 0 10px">📦 批量移动 \${total} 项</h3>
      <label>选择目标文件夹（也可直接按住任意已选项拖到文件夹或面包屑上）</label>
      <select id="bMoveTarget">\${opts}</select>
      <label>选择目标存储渠道（可选，选择后将迁移到新存储渠道并删除原存储副本）</label>
      <select id="bMoveChannel">\${chanOpts}</select>
      <div class="row" style="margin-top:16px;justify-content:flex-end">
        <button class="btn btn-ghost" onclick="closeModal()">取消</button>
        <button class="btn" id="bMoveSaveBtn">确认移动</button>
      </div>
    \`);
    $('#bMoveSaveBtn').onclick = async () => {
      const v = $('#bMoveTarget').value;
      const chVal = $('#bMoveChannel').value;
      closeModal();
      if (chVal) {
        try {
          await api('/api/copy-tasks', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              folder_ids: folderIds,
              file_ids: fileIds,
              folder_id: v ? Number(v) : null,
              channel_id: Number(chVal),
              move_source: true,
              title: '批量移动 (' + total + ' 项)'
            })
          });
          S.selectedFolderIds = [];
          S.selectedFileIds = [];
          S.lastSelectedItemKey = null;
          toast('已提交后台迁移移动任务（完成后自动清理原存储副本，可在「传输列表」查看）');
          loadDrive();
        } catch (err) { toast(err.message); }
      } else {
        await moveItemsTo(folderIds, fileIds, v ? Number(v) : null);
      }
    };
  } catch (e) { toast(e.message); }
};

window.openBatchCopyModal = async () => {
  const selectedFolders = (S.folders || []).filter((f) => (S.selectedFolderIds || []).includes(f.id));
  const selected = (S.files || []).filter((f) => (S.selectedFileIds || []).includes(f.id));
  const total = selectedFolders.length + selected.length;
  if (!total) return toast('请先选择文件或文件夹');
  try {
    const data = await api('/api/folders/all');
    const all = data.folders || [];
    const byId = new Map(all.map((f) => [f.id, f]));
    const fullPath = (f) => {
      const parts = [f.name];
      let p = f.parent_id, g = 0;
      while (p && byId.has(p) && g++ < 20) {
        const pf = byId.get(p);
        parts.unshift(pf.name);
        p = pf.parent_id;
      }
      return parts.join(' / ');
    };
    const folderOpts = ['<option value="">/ 根目录</option>'].concat(
      all.map((f) => \`<option value="\${f.id}" \${S.folderId===f.id?'selected':''}>📁 \${esc(fullPath(f))}</option>\`)
    ).join('');
    const chanOpts = (S.channels || []).map((c) => \`<option value="\${c.id}" \${c.is_default?'selected':''}>\${esc(c.name)} [\${c.type.toUpperCase()}]\${c.is_default?' (默认)':''}</option>\`).join('');
    openModal(\`
      <h3 style="margin:0 0 10px">📋 批量复制 \${total} 项</h3>
      <label>选择目标存储渠道（可跨网盘/对象存储复制）</label>
      <select id="bCopyChannel">\${chanOpts || '<option value="">默认存储渠道</option>'}</select>
      <label>选择目标目录</label>
      <select id="bCopyFolder">\${folderOpts}</select>
      <label style="display:flex;align-items:center;gap:8px;margin-top:12px;cursor:pointer"><input id="bCopyBgMode" type="checkbox" style="width:auto" checked> 后台云端复制（关闭浏览器窗口也不影响，可在「传输列表」查看进度）</label>
      <div class="row" style="margin-top:16px;justify-content:flex-end">
        <button class="btn btn-ghost" onclick="closeModal()">取消</button>
        <button class="btn" id="bCopyRunBtn">开始批量复制</button>
      </div>
    \`);
    $('#bCopyRunBtn').onclick = async () => {
      const btn = $('#bCopyRunBtn');
      const chVal = $('#bCopyChannel').value;
      const fdVal = $('#bCopyFolder').value;
      const targetFolderId = fdVal ? Number(fdVal) : null;
      const targetChan = (S.channels || []).find((c) => String(c.id) === String(chVal)) || (S.channels || []).find((c) => c.is_default) || { id: null, name: '默认渠道', type: 'r2' };
      if ($('#bCopyBgMode')?.checked) {
        btn.disabled = true; btn.textContent = '提交中...';
        try {
          await api('/api/copy-tasks', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              folder_ids: selectedFolders.map((d) => d.id),
              file_ids: selected.map((f) => f.id),
              channel_id: chVal ? Number(chVal) : null,
              folder_id: targetFolderId
            })
          });
          closeModal();
          S.selectedFolderIds = [];
          S.selectedFileIds = [];
          S.lastSelectedItemKey = null;
          toast('已提交后台云端复制任务，关闭窗口也不影响（可在「传输列表」查看）');
          loadDrive();
        } catch (err) {
          toast(err.message);
          btn.disabled = false; btn.textContent = '开始批量复制';
        }
        return;
      }
      const CHUNKED_COPY_TARGETS = new Set(['r2', 's3', 'oss', 'cos', 'obs', 'b2', 'minio', 'onedrive', 'gdrive', 'gdrive_shared']);

      const largeItems = [];
      const smallItems = [];
      for (const f of selected) {
        if (Number(f.size || 0) > 20 * 1024 * 1024 && CHUNKED_COPY_TARGETS.has(targetChan.type)) {
          largeItems.push({ id: f.id, original_name: f.original_name, size: Number(f.size), mime_type: f.mime_type || '', target_folder_id: targetFolderId });
        } else {
          smallItems.push(f);
        }
      }

      btn.disabled = true; btn.textContent = '复制中...';
      let ok = 0, fail = 0;
      for (const d of selectedFolders) {
        try {
          await api('/api/folders/' + d.id + '/copy', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channel_id: chVal ? Number(chVal) : null, folder_id: targetFolderId })
          });
          ok++;
        } catch { fail++; }
      }
      for (const f of smallItems) {
        try {
          await api('/api/files/' + f.id + '/copy', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channel_id: chVal ? Number(chVal) : null, folder_id: targetFolderId })
          });
          ok++;
        } catch { fail++; }
      }
      closeModal();
      S.selectedFolderIds = [];
      S.selectedFileIds = [];
      S.lastSelectedItemKey = null;
      if (largeItems.length) {
        toast((ok ? ('已复制 ' + ok + ' 项，') : '') + largeItems.length + ' 个大文件已加入传输列表分片复制');
        enqueueCopyTasks(largeItems, targetChan);
      } else {
        toast(fail ? ('已复制 ' + ok + ' 项，失败 ' + fail + ' 项') : ('已复制 ' + ok + ' 项到「' + targetChan.name + '」'));
        loadDrive();
      }
    };
  } catch (e) { toast(e.message); }
};

window.dragItemStart = (e, kind, id) => {
  const isFolder = kind === 'folder';
  const curSelected = isFolder ? (S.selectedFolderIds || []).includes(id) : (S.selectedFileIds || []).includes(id);
  const totalSel = (S.selectedFolderIds || []).length + (S.selectedFileIds || []).length;
  const items = curSelected && totalSel > 1
    ? { folderIds: [...(S.selectedFolderIds || [])], fileIds: [...(S.selectedFileIds || [])] }
    : { folderIds: isFolder ? [id] : [], fileIds: isFolder ? [] : [id] };
  S._dragItems = items;
  e.dataTransfer.setData('text/plain', JSON.stringify(items));
  e.dataTransfer.effectAllowed = 'move';
  const count = items.folderIds.length + items.fileIds.length;
  if (count > 1 && e.dataTransfer.setDragImage) {
    const badge = document.createElement('div');
    badge.textContent = '📦 移动 ' + count + ' 项';
    badge.style.cssText = 'position:fixed;top:-999px;left:-999px;background:#4f46e5;color:#fff;padding:6px 12px;border-radius:8px;font-size:13px;font-weight:600;box-shadow:0 6px 18px rgba(79,70,229,.35)';
    document.body.appendChild(badge);
    e.dataTransfer.setDragImage(badge, 12, 12);
    setTimeout(() => badge.remove(), 0);
  }
};
window.dragFileStart = (e, fileId) => window.dragItemStart(e, 'file', fileId);
window.dragOverTarget = (e) => {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  e.currentTarget.classList.add('drag-over');
};
window.dragLeaveTarget = (e) => {
  e.currentTarget.classList.remove('drag-over');
};
window.dropToFolder = (e, folderId) => {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  let items = S._dragItems && ((S._dragItems.folderIds || []).length || (S._dragItems.fileIds || []).length)
    ? { folderIds: [...(S._dragItems.folderIds || [])], fileIds: [...(S._dragItems.fileIds || [])] }
    : { folderIds: [], fileIds: [] };
  S._dragItems = { folderIds: [], fileIds: [] };
  if (!items.folderIds.length && !items.fileIds.length) {
    const raw = e.dataTransfer.getData('text/plain') || '';
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        items.folderIds = (parsed.folderIds || []).map(Number).filter((n) => n > 0);
        items.fileIds = (parsed.fileIds || []).map(Number).filter((n) => n > 0);
      } else {
        items.fileIds = Array.isArray(parsed) ? parsed.map(Number).filter((n) => n > 0) : (Number(parsed) > 0 ? [Number(parsed)] : []);
      }
    } catch {
      const n = Number(raw);
      if (n > 0) items.fileIds = [n];
    }
  }
  if (items.folderIds.length || items.fileIds.length) moveItemsTo(items.folderIds, items.fileIds, folderId);
};

window.openMoveModal = async (fileId, name, currentFolderId) => {
  try {
    const data = await api('/api/folders/all');
    const all = data.folders || [];
    const byId = new Map(all.map((f) => [f.id, f]));
    const fullPath = (f) => {
      const parts = [f.name];
      let p = f.parent_id, g = 0;
      while (p && byId.has(p) && g++ < 20) {
        const pf = byId.get(p);
        parts.unshift(pf.name);
        p = pf.parent_id;
      }
      return parts.join(' / ');
    };
    const opts = ['<option value="">/ 根目录</option>'].concat(
      all.map((f) => \`<option value="\${f.id}" \${currentFolderId===f.id?'selected':''}>📁 \${esc(fullPath(f))}</option>\`)
    ).join('');
    const chanOpts = ['<option value="">保持原存储渠道（仅移动目录位置）</option>'].concat(
      (S.channels || []).map((c) => \`<option value="\${c.id}">\${esc(c.name)} [\${c.type.toUpperCase()}]\${c.is_default?' (默认)':''}</option>\`)
    ).join('');
    openModal(\`
      <h3 style="margin:0 0 10px">移动文件：\${esc(name)}</h3>
      <label>选择目标文件夹（也可以在列表直接把文件拖到文件夹或面包屑上）</label>
      <select id="moveTarget">\${opts}</select>
      <label>选择目标存储渠道（可选，选择后将迁移到新存储渠道并删除原存储副本）</label>
      <select id="moveChannel">\${chanOpts}</select>
      <div class="row" style="margin-top:16px;justify-content:flex-end">
        <button class="btn btn-ghost" onclick="closeModal()">取消</button>
        <button class="btn" id="moveSaveBtn">确认移动</button>
      </div>
    \`);
    $('#moveSaveBtn').onclick = async () => {
      const v = $('#moveTarget').value;
      const chVal = $('#moveChannel').value;
      closeModal();
      if (chVal) {
        try {
          await api('/api/copy-tasks', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              file_ids: [fileId],
              folder_id: v ? Number(v) : null,
              channel_id: Number(chVal),
              move_source: true,
              title: '移动文件：' + name
            })
          });
          toast('已提交后台迁移移动任务（完成后自动清理原存储副本，可在「传输列表」查看）');
          loadDrive();
        } catch (err) { toast(err.message); }
      } else {
        await moveFileTo(fileId, v ? Number(v) : null);
      }
    };
  } catch (e) { toast(e.message); }
};

window.renameFilePrompt = async (fileId, currentName) => {
  const next = prompt('请输入新的文件名：', currentName || '');
  if (next === null) return;
  const trimmed = next.trim();
  if (!trimmed || trimmed === currentName) return;
  try {
    await api('/api/files/' + fileId, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ original_name: trimmed })
    });
    toast('文件名已更新');
    loadDrive();
  } catch (e) { toast(e.message); }
};

window.renameFolderPrompt = async (folderId, currentName) => {
  const next = prompt('请输入新的文件夹名称：', currentName || '');
  if (next === null) return;
  const trimmed = next.trim();
  if (!trimmed || trimmed === currentName) return;
  try {
    await api('/api/folders/' + folderId, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: trimmed })
    });
    toast('文件夹已重命名');
    loadDrive();
  } catch (e) { toast(e.message); }
};

window.openMoveFolderModal = async (folderId, name, currentParentId) => {
  try {
    const data = await api('/api/folders/all');
    const all = data.folders || [];
    const byId = new Map(all.map((f) => [f.id, f]));
    const isDescendant = (candId) => {
      let cur = candId, g = 0;
      while (cur && g++ < 30) {
        if (cur === folderId) return true;
        cur = byId.get(cur)?.parent_id || null;
      }
      return false;
    };
    const fullPath = (f) => {
      const parts = [f.name];
      let p = f.parent_id, g = 0;
      while (p && byId.has(p) && g++ < 20) {
        const pf = byId.get(p);
        parts.unshift(pf.name);
        p = pf.parent_id;
      }
      return parts.join(' / ');
    };
    const opts = ['<option value="">/ 根目录</option>'].concat(
      all
        .filter((f) => !isDescendant(f.id))
        .map((f) => \`<option value="\${f.id}" \${currentParentId===f.id?'selected':''}>📁 \${esc(fullPath(f))}</option>\`)
    ).join('');
    const chanOpts = ['<option value="">保持原存储渠道（仅移动目录位置）</option>'].concat(
      (S.channels || []).map((c) => \`<option value="\${c.id}">\${esc(c.name)} [\${c.type.toUpperCase()}]\${c.is_default?' (默认)':''}</option>\`)
    ).join('');
    openModal(\`
      <h3 style="margin:0 0 10px">移动文件夹：\${esc(name)}</h3>
      <label>选择目标上级目录</label>
      <select id="moveFolderTarget">\${opts}</select>
      <label>选择目标存储渠道（可选，选择后将迁移目录内所有文件到新渠道并清理原副本）</label>
      <select id="moveFolderChannel">\${chanOpts}</select>
      <div class="row" style="margin-top:16px;justify-content:flex-end">
        <button class="btn btn-ghost" onclick="closeModal()">取消</button>
        <button class="btn" id="moveFolderSaveBtn">确认移动</button>
      </div>
    \`);
    $('#moveFolderSaveBtn').onclick = async () => {
      const v = $('#moveFolderTarget').value;
      const chVal = $('#moveFolderChannel').value;
      closeModal();
      if (chVal) {
        try {
          await api('/api/copy-tasks', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              folder_ids: [folderId],
              folder_id: v ? Number(v) : null,
              channel_id: Number(chVal),
              move_source: true,
              title: '移动文件夹：' + name
            })
          });
          toast('已提交后台迁移移动任务（完成后自动清理原存储副本，可在「传输列表」查看）');
          loadDrive();
        } catch (err) { toast(err.message); }
      } else {
        try {
          await api('/api/folders/' + folderId, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ parent_id: v ? Number(v) : null })
          });
          toast('文件夹已移动');
          loadDrive();
        } catch (e) { toast(e.message); }
      }
    };
  } catch (e) { toast(e.message); }
};

function closeCtxMenu() {
  const m = $('#ctxMenu');
  if (m) m.classList.remove('open');
}
document.addEventListener('click', closeCtxMenu);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeCtxMenu();
    if (S.view === 'drive' && ((S.selectedFileIds || []).length || (S.selectedFolderIds || []).length)) clearFileSelection();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && S.view === 'drive' && !$('#modalBg')?.classList.contains('open')) {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag !== 'input' && tag !== 'textarea' && tag !== 'select' && ((S.files || []).length || (S.folders || []).length)) {
      e.preventDefault();
      selectAllFiles();
    }
  }
});
window.addEventListener('scroll', closeCtxMenu, true);
window.addEventListener('resize', closeCtxMenu);

window.openBtnCtxMenu = (e, kind, id) => {
  e.preventDefault();
  e.stopPropagation();
  const rect = e.currentTarget.getBoundingClientRect();
  window.openCtxMenu({
    preventDefault: () => {},
    stopPropagation: () => {},
    clientX: rect.left,
    clientY: rect.bottom + 4,
  }, kind, id);
};

window.openCtxMenu = (e, kind, id) => {
  e.preventDefault();
  e.stopPropagation();
  const menu = $('#ctxMenu');
  if (!menu) return;
  let items = [];
  const totalSel = (S.selectedFolderIds || []).length + (S.selectedFileIds || []).length;
  const isSel = kind === 'folder' ? (S.selectedFolderIds || []).includes(id) : (S.selectedFileIds || []).includes(id);
  if (totalSel > 1 && isSel) {
    items.push(
      { label: '📦 打包下载 (' + totalSel + ')', run: () => batchDownloadSelected() },
      { label: '📋 批量复制 (' + totalSel + ')', run: () => openBatchCopyModal() },
      { label: '📦 批量移动 (' + totalSel + ')', run: () => openBatchMoveModal() },
      { sep: true },
      { label: '🗑️ 批量删除 (' + totalSel + ')', danger: true, run: () => batchDeleteSelected() },
      { label: '✖️ 取消选择', run: () => clearFileSelection() }
    );
  } else if (kind === 'folder') {
    const f = (S.folders || []).find((x) => x.id === id);
    if (!f) return;
    items = [
      { label: '📂 打开', run: () => goFolder(f.id) },
      { label: '📦 打包下载 (ZIP)', run: () => { toast('正在打包下载「' + f.name + '」...'); location.href = '/api/folders/' + f.id + '/download'; } },
      { label: '📋 复制', run: () => openCopyModal('folder', f.id, f.name, f.parent_id || null, null) },
      { label: '📦 移动', run: () => openMoveFolderModal(f.id, f.name, f.parent_id || null) },
      { label: '🔗 分享', run: () => openShareModal(f.id, f.name, 'folder') },
      { label: '✏️ 重命名', run: () => renameFolderPrompt(f.id, f.name) },
      { sep: true },
      { label: '🗑️ 删除', danger: true, run: () => delFolder(f.id) },
    ];
  } else {
    const f = (S.files || []).find((x) => x.id === id);
    if (!f) return;
    {
      items.push({ label: '👁️ 预览', run: () => previewRemote(f.original_name, f.mime_type, '/api/files/' + f.id + '/download?inline=1') });
      if (isEditableFile(f.original_name)) {
        items.push({ label: '✏️ 编辑', run: () => openEditFileModal(f.id, f.original_name) });
      }
      items.push({ label: '⬇️ 下载', run: () => { location.href = '/api/files/' + f.id + '/download'; } });
      items.push({ sep: true });
      if (f.direct_enabled) {
        items.push({ label: '📋 复制直链', run: () => copyText(location.origin + '/' + f.url) });
        items.push({ label: '🚫 关闭直链', run: () => toggleDirect(f.id, false) });
      } else {
        items.push({ label: '🌐 开启直链', run: () => toggleDirect(f.id, true) });
      }
      items.push({ label: '🔗 分享', run: () => openShareModal(f.id, f.original_name, 'file') });
      items.push({ label: '📋 复制', run: () => openCopyModal('file', f.id, f.original_name, f.folder_id || null, f.channel_id || null, f.size || 0, f.mime_type || '') });
      items.push({ label: '📦 移动', run: () => openMoveModal(f.id, f.original_name, f.folder_id || null) });
      items.push({ label: '🏷️ 重命名', run: () => renameFilePrompt(f.id, f.original_name) });
      items.push({ sep: true });
      items.push({ label: '🗑️ 删除', danger: true, run: () => delFile(f.id) });
    }
  }
  menu.innerHTML = '';
  for (const it of items) {
    if (it.sep) {
      const d = document.createElement('div');
      d.className = 'dd-sep';
      menu.appendChild(d);
    } else {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dd-item' + (it.danger ? ' danger' : '');
      btn.textContent = it.label;
      btn.onclick = () => { closeCtxMenu(); it.run(); };
      menu.appendChild(btn);
    }
  }
  menu.style.left = e.clientX + 'px';
  menu.style.top = e.clientY + 'px';
  menu.classList.add('open');
  const rect = menu.getBoundingClientRect();
  let x = e.clientX;
  let y = e.clientY;
  if (x + rect.width > window.innerWidth - 8) x = Math.max(8, window.innerWidth - rect.width - 8);
  if (y + rect.height > window.innerHeight - 8) y = Math.max(8, window.innerHeight - rect.height - 8);
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
};

function enqueueCopyTasks(items, targetChannel) {
  if (!items || !items.length) return;
  for (const it of items) {
    S.transfers.unshift({
      id: S.txSeq++,
      taskKind: 'copy',
      srcFileId: it.id,
      displayName: \`[云端复制 → \${targetChannel.name}] \${it.original_name}\`,
      filename: it.original_name,
      mimeType: it.mime_type || '',
      size: Number(it.size || 0),
      loaded: 0,
      baseFolderId: it.target_folder_id || null,
      channelId: String(targetChannel.id || ''),
      channelType: targetChannel.type,
      status: 'queued',
      statusText: '',
      selected: false,
      mpState: null,
      _abort: null,
    });
  }
  S.view = 'transfers';
  renderTransfers();
  processTransferQueue();
}

window.openCopyModal = async (kind, id, name, currentParentId, currentChannelId, fileSize = 0, fileMime = '') => {
  try {
    const data = await api('/api/folders/all');
    const all = data.folders || [];
    const byId = new Map(all.map((f) => [f.id, f]));
    const fullPath = (f) => {
      const parts = [f.name];
      let p = f.parent_id, g = 0;
      while (p && byId.has(p) && g++ < 20) {
        const pf = byId.get(p);
        parts.unshift(pf.name);
        p = pf.parent_id;
      }
      return parts.join(' / ');
    };
    const folderOpts = ['<option value="">/ 根目录</option>'].concat(
      all
        .filter((f) => !(kind === 'folder' && f.id === id))
        .map((f) => \`<option value="\${f.id}" \${currentParentId===f.id?'selected':''}>📁 \${esc(fullPath(f))}</option>\`)
    ).join('');
    const chanOpts = (S.channels || []).map((c) => {
      const isSame = currentChannelId && Number(currentChannelId) === c.id;
      return \`<option value="\${c.id}" \${!isSame && c.is_default ? 'selected' : ''}>\${esc(c.name)} [\${c.type.toUpperCase()}]\${isSame ? ' (当前渠道)' : ''}</option>\`;
    }).join('');
    openModal(\`
      <h3 style="margin:0 0 10px">📋 复制\${kind === 'folder' ? '文件夹' : '文件'}：\${esc(name)}</h3>
      <label>选择目标存储渠道（可跨网盘/对象存储复制）</label>
      <select id="copyChannel">\${chanOpts || '<option value="">默认存储渠道</option>'}</select>
      <label>选择目标目录</label>
      <select id="copyFolder">\${folderOpts}</select>
      <label style="display:flex;align-items:center;gap:8px;margin-top:12px;cursor:pointer"><input id="copyBgMode" type="checkbox" style="width:auto" checked> 后台云端复制（关闭浏览器窗口也不影响，可在「传输列表」查看进度）</label>
      <div class="row" style="margin-top:16px;justify-content:flex-end">
        <button class="btn btn-ghost" onclick="closeModal()">取消</button>
        <button class="btn" id="copyRunBtn">开始复制</button>
      </div>
    \`);
    $('#copyRunBtn').onclick = async () => {
      const btn = $('#copyRunBtn');
      const chVal = $('#copyChannel').value;
      const fdVal = $('#copyFolder').value;
      const targetChan = (S.channels || []).find((c) => String(c.id) === String(chVal)) || (S.channels || []).find((c) => c.is_default) || { id: null, name: '默认渠道', type: 'r2' };
      if ($('#copyBgMode')?.checked) {
        btn.disabled = true; btn.textContent = '提交中...';
        try {
          await api('/api/copy-tasks', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              folder_ids: kind === 'folder' ? [id] : [],
              file_ids: kind === 'file' ? [id] : [],
              channel_id: chVal ? Number(chVal) : null,
              folder_id: fdVal ? Number(fdVal) : null,
              title: (kind === 'folder' ? '文件夹：' : '') + name
            })
          });
          closeModal();
          toast('已提交后台云端复制任务，关闭窗口也不影响（可在「传输列表」查看）');
          loadDrive();
        } catch (err) {
          toast(err.message);
          btn.disabled = false; btn.textContent = '开始复制';
        }
        return;
      }
      const CHUNKED_COPY_TARGETS = new Set(['r2', 's3', 'oss', 'cos', 'obs', 'b2', 'minio', 'onedrive', 'gdrive', 'gdrive_shared']);

      // Large single file (>20MB) -> cloud chunked copy right inside Transfers page (zero 80MB cap!)
      if (kind === 'file' && Number(fileSize || 0) > 20 * 1024 * 1024 && CHUNKED_COPY_TARGETS.has(targetChan.type)) {
        closeModal();
        enqueueCopyTasks([{ id, original_name: name, size: Number(fileSize), mime_type: fileMime, target_folder_id: fdVal ? Number(fdVal) : null }], targetChan);
        toast('已加入云端分片复制队列');
        return;
      }

      btn.disabled = true; btn.textContent = '复制中...';
      try {
        if (kind === 'file') {
          await api('/api/files/' + id + '/copy', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channel_id: chVal ? Number(chVal) : null, folder_id: fdVal ? Number(fdVal) : null })
          });
          closeModal();
          toast('文件已复制到目标渠道');
          loadDrive();
        } else {
          const r = await api('/api/folders/' + id + '/copy', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channel_id: chVal ? Number(chVal) : null, parent_id: fdVal ? Number(fdVal) : null })
          });
          closeModal();
          if (r.large_files && r.large_files.length) {
            toast(\`目录与 \${r.copied_files} 个小文件已复制，\${r.large_files.length} 个大文件已转入传输列表分片复制\`);
            enqueueCopyTasks(r.large_files, r.target_channel || targetChan);
          } else {
            const failNote = r.failed?.length ? \`，失败 \${r.failed.length} 个\` : '';
            toast(\`已复制 \${r.copied_folders} 个文件夹、\${r.copied_files} 个文件到「\${r.target_channel?.name || '目标渠道'}」\${failNote}\`);
            loadDrive();
          }
        }
      } catch (err) {
        toast(err.message);
        btn.disabled = false; btn.textContent = '开始复制';
      }
    };
  } catch (e) { toast(e.message); }
};

window.openShareModal = (targetId, name, kind = 'file') => {
  const isFolder = kind === 'folder';
  openModal(\`
    <h3 style="margin:0 0 10px">分享\${isFolder ? '文件夹' : '文件'}：\${esc(name)}</h3>
    <label>提取密码（留空为公开分享）</label>
    <input id="shPwd" placeholder="可选">
    <label>有效期</label>
    <select id="shExp">
      <option value="1h">1 小时</option>
      <option value="1d" selected>1 天</option>
      <option value="7d">7 天</option>
      <option value="30d">30 天</option>
      <option value="never">永久有效</option>
    </select>
    <div id="shRes" style="margin-top:12px"></div>
    <div class="row" style="margin-top:16px;justify-content:flex-end">
      <button class="btn btn-ghost" onclick="closeModal()">关闭</button>
      <button class="btn" id="shCreateBtn">生成分享链接</button>
    </div>
  \`);
  $('#shCreateBtn').onclick = async () => {
    try {
      const body = isFolder
        ? { folder_id: targetId, password: $('#shPwd').value, expires_in: $('#shExp').value }
        : { file_id: targetId, password: $('#shPwd').value, expires_in: $('#shExp').value };
      const r = await api('/api/shares', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const plainUrl = location.origin + r.share.share_url;
      const pwdUrl = location.origin + (r.share.share_url_with_pwd || r.share.share_url);
      const hasPwd = Boolean(r.share.has_password);
      $('#shRes').innerHTML = hasPwd
        ? \`<div class="stat">
            <div class="k">直达分享链接（已带密码，打开自动提取）</div>
            <div style="margin-top:6px;word-break:break-all"><a href="\${esc(pwdUrl)}" target="_blank">\${esc(pwdUrl)}</a></div>
            <div class="row" style="margin-top:8px;gap:8px">
              <button class="btn btn-sm" onclick="copyText('\${esc(pwdUrl)}')">复制含密码链接</button>
              <button class="btn btn-sm btn-ghost" onclick="copyText('\${esc(plainUrl)}')">仅复制普通链接</button>
            </div>
          </div>\`
        : \`<div class="stat"><div class="k">分享链接已生成</div><div style="margin-top:6px;word-break:break-all"><a href="\${esc(plainUrl)}" target="_blank">\${esc(plainUrl)}</a></div><button class="btn btn-sm" style="margin-top:8px" onclick="copyText('\${esc(plainUrl)}')">复制链接</button></div>\`;
      toast('分享创建成功');
    } catch (e) { toast(e.message); }
  };
};

// --- Shares View ---
async function loadShares() {
  const data = await api('/api/shares');
  S.shares = data.shares || [];
  const rows = S.shares.map((s) => \`<tr>
    <td><strong>\${s.type === 'folder' ? '📁 ' : ''}\${esc(s.original_name)}</strong><div class="muted">\${s.type === 'folder' ? '文件夹' : fmtSize(s.size)}</div></td>
    <td><a href="/s/\${esc(s.code)}" target="_blank">/s/\${esc(s.code)}</a> \${s.has_password?'🔒':''}</td>
    <td>\${s.views} / \${s.downloads}</td>
    <td class="hide-sm muted">\${s.expires_at ? esc(s.expires_at) : '永久'}</td>
    <td>
      <button class="btn btn-sm btn-ghost" onclick="copyText(location.origin + '/s/' + '\${esc(s.code)}')">复制</button>
      <button class="btn btn-sm btn-danger" onclick="delShare(\${s.id})">撤销</button>
    </td>
  </tr>\`).join('') || '<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">暂无分享记录</td></tr>';
  renderShell(\`<div class="card"><h2 style="margin:0 0 12px">分享链接管理</h2>
    <div class="table-wrap"><table><thead><tr><th>文件 / 文件夹</th><th>链接</th><th>浏览 / 下载</th><th class="hide-sm">过期时间</th><th>操作</th></tr></thead><tbody>\${rows}</tbody></table></div></div>\`);
}
window.delShare = async (id) => {
  if (!confirm('确认撤销此分享？')) return;
  try { await api('/api/shares/' + id, { method: 'DELETE' }); toast('已撤销'); loadShares(); } catch (e) { toast(e.message); }
};

// --- Profile (Personal Center + Integrated Admin Tabs) ---
async function loadProfile() {
  const reqs = [api('/api/profile')];
  if (S.user.role === 'admin') {
    reqs.push(
      api('/api/admin/stats'),
      api('/api/admin/users'),
      api('/api/admin/channels'),
      api('/api/admin/settings')
    );
  }
  const results = await Promise.all(reqs);
  S.user = results[0].user;
  S.profileStats = results[0].stats || { files: 0, total_size: 0, shares: 0 };
  if (S.user.role === 'admin') {
    S.adminStats = results[1].stats;
    S.adminUsers = results[2].users;
    S.adminChannels = results[3].channels;
    S.adminSettings = results[4].settings;
  }
  renderProfile();
}

window.setProfileTab = (tab) => {
  S.profileTab = tab;
  S.showChangeEmail = false;
  if ($('#profileTabContent')) renderProfileContent();
  else renderProfile();
};
window.setSettingsTab = (tab) => {
  S.settingsTab = tab;
  if ($('#profileTabContent')) renderProfileContent();
  else renderProfile();
};
window.toggleChangeEmail = (show) => {
  S.showChangeEmail = Boolean(show);
  if ($('#profileTabContent')) renderProfileContent();
  else renderProfile();
};

function renderProfile() {
  const isAdmin = S.user.role === 'admin';
  const displayName = S.user.nickname || S.user.username;
  const initial = (displayName || 'U').slice(0, 1).toUpperCase();
  const ps = S.profileStats;

  const tabs = [
    ['info', '👤 基本资料'],
    ['password', '🔐 修改密码'],
  ];
  if (isAdmin) {
    tabs.push(
      ['channels', '☁️ 存储渠道'],
      ['users', '👥 用户管理'],
      ['settings', '⚙️ 系统设置']
    );
    if (S.profileTab === 'api') {
      S.profileTab = 'settings';
      S.settingsTab = 'api';
    } else if (S.profileTab === 'overview') {
      S.profileTab = 'info';
    }
  } else if (!['info', 'password'].includes(S.profileTab)) {
    S.profileTab = 'info';
  }

  const tabBar = tabs
    .map(([id, label]) => \`<button type="button" class="tab-btn \${S.profileTab===id?'active':''}" data-ptab="\${id}" onclick="setProfileTab('\${id}')">\${label}</button>\`)
    .join('');

  renderShell(\`
    <div class="profile-hero grad">
      <div class="row" style="gap:14px">
        <div class="avatar-lg">\${esc(initial)}</div>
        <div>
          <div style="font-size:20px;font-weight:700">\${esc(displayName)}</div>
          <div style="font-size:12.5px;opacity:.88;margin-top:3px">\${isAdmin ? '管理员账号' : '普通用户'} · 注册于 \${esc((S.user.created_at || '').slice(0, 10))}</div>
        </div>
      </div>
      <div class="hero-pills">
        <div class="hero-pill"><div class="pv">\${ps.files}</div><div class="pk">我的文件</div></div>
        <div class="hero-pill"><div class="pv">\${fmtSize(ps.total_size)}</div><div class="pk">我的占用</div></div>
        <div class="hero-pill"><div class="pv">\${ps.shares}</div><div class="pk">我的分享</div></div>
      </div>
    </div>
    <div class="card">
      <div class="tabs" id="profileTabs">\${tabBar}</div>
      <div id="profileTabContent"></div>
    </div>
  \`);
  renderProfileContent();
}

function renderProfileContent() {
  const isAdmin = S.user.role === 'admin';
  const box = $('#profileTabContent');
  if (!box) return renderProfile();
  if (!isAdmin && !['info', 'password'].includes(S.profileTab)) S.profileTab = 'info';
  document.querySelectorAll('#profileTabs .tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-ptab') === S.profileTab);
  });

  let tabContent = '';
  if (S.profileTab === 'info') {
    const hasEmail = Boolean(S.user.email);
    tabContent = \`
      <div style="max-width:540px">
        <h3 style="margin:0 0 12px">基本资料</h3>
        <form id="nickForm">
          <label>登录用户名（不可修改）</label>
          <input value="\${esc(S.user.username)}" disabled style="background:#f8fafc;color:var(--muted)">
          <label>注册时间</label>
          <input value="\${esc(S.user.created_at || '')}" disabled style="background:#f8fafc;color:var(--muted)">
          <label>显示昵称（最多 40 字，留空时右上角显示用户名）</label>
          <input id="pNick" maxlength="40" value="\${esc(S.user.nickname || '')}" placeholder="输入你的显示昵称">
          <div style="margin-top:16px"><button class="btn" type="submit">保存资料</button></div>
        </form>

        <div style="border-top:1px solid var(--border);margin:22px 0 14px;padding-top:18px">
          <h3 style="margin:0 0 8px">📧 邮箱绑定</h3>
          \${hasEmail ? \`
            <div class="row" style="gap:10px;margin-bottom:10px">
              <span>当前已绑定邮箱：<strong>\${esc(S.user.email)}</strong> <span class="badge badge-on">已绑定</span></span>
              \${S.showChangeEmail
                ? '<button type="button" class="btn btn-sm btn-ghost" onclick="toggleChangeEmail(false)">收起</button>'
                : '<button type="button" class="btn btn-sm btn-ghost" onclick="toggleChangeEmail(true)">更换邮箱</button>'
              }
            </div>
            \${S.showChangeEmail ? \`
              <div style="background:#f8fafc;border:1px solid var(--border);border-radius:12px;padding:14px;margin-top:8px;animation:cardIn .18s var(--ease) both">
                <p class="muted" style="margin:0 0 10px">更换邮箱需先验证旧邮箱验证码；若旧邮箱已无法使用，请联系管理员在用户管理中为您生成重置邮箱链接。</p>
                <form id="changeEmailForm">
                  <div id="emailMsg" style="display:none;padding:9px 12px;border-radius:8px;font-size:13px;margin-bottom:10px"></div>
                  <label>旧邮箱验证码</label>
                  <div class="row" style="gap:8px">
                    <input id="chgEmailCode" required maxlength="6" placeholder="输入旧邮箱收到的 6 位验证码" style="flex:1">
                    <button type="button" class="btn btn-ghost" id="sendOldCodeBtn" style="flex-shrink:0">发送旧邮箱验证码</button>
                  </div>
                  <label>新邮箱地址</label>
                  <input id="chgEmailNew" type="email" required placeholder="输入新的邮箱地址">
                  <div class="row" style="margin-top:14px;gap:8px">
                    <button class="btn" type="submit">验证并更改邮箱</button>
                    <button type="button" class="btn btn-ghost" onclick="toggleChangeEmail(false)">取消</button>
                  </div>
                </form>
              </div>
            \` : '<div class="muted">绑定邮箱可用于登录页自助找回密码。</div>'}
          \` : \`
            <div style="margin-bottom:10px">当前状态：<span class="muted">未绑定邮箱</span></div>
            <p class="muted" style="margin:0 0 12px">首次绑定邮箱无需验证码，绑定后可用于登录页自助找回密码。</p>
            <form id="bindEmailForm">
              <div id="emailMsg" style="display:none;padding:9px 12px;border-radius:8px;font-size:13px;margin-bottom:10px"></div>
              <label>绑定邮箱地址</label>
              <input id="bindEmailInput" type="email" required placeholder="例如：you@example.com">
              <div style="margin-top:14px"><button class="btn" type="submit">立即绑定邮箱</button></div>
            </form>
          \`}
        </div>
      </div>\`;
  } else if (S.profileTab === 'password') {
    tabContent = \`
      <div style="max-width:520px">
        <h3 style="margin:0 0 12px">修改登录密码</h3>
        <form id="pwdForm">
          <div id="pwdMsg" style="display:none;padding:9px 12px;border-radius:8px;font-size:13px;margin-bottom:10px"></div>
          <label>当前密码</label>
          <input id="pOld" type="password" required autocomplete="current-password">
          <label>新密码（至少 6 位）</label>
          <input id="pNew" type="password" required minlength="6" autocomplete="new-password">
          <label>确认新密码</label>
          <input id="pNew2" type="password" required minlength="6" autocomplete="new-password">
          \${isAdmin ? '<div class="muted" style="margin-top:8px">提示：若在 Cloudflare 后台配置了 ADMIN_PASSWORD 环境变量，建议同步更新该 Secret。</div>' : ''}
          <div style="margin-top:16px"><button class="btn" type="submit">更新密码</button></div>
        </form>
      </div>\`;
  } else if (S.profileTab === 'channels' && isAdmin) {
    const chList = S.adminChannels || [];
    const defChan = chList.find((c) => c.is_default);
    const cards = chList.map((c) => {
      const used = Number(c.used_bytes || 0);
      const filesCnt = Number(c.file_count || 0);
      const impCnt = Number(c.imported_count || 0);
      const quotaGb = Number(c.quota_gb || 0);
      let capHtml = \`<div><span class="muted">容量</span> <strong>\${fmtSize(used)}</strong> <span class="muted">/ 不限</span></div>\`;
      if (quotaGb > 0) {
        const pct = Math.min(100, (used / (quotaGb * 1024 * 1024 * 1024)) * 100);
        const cls = pct >= 95 ? 'full' : (pct >= 80 ? 'warn' : '');
        capHtml = \`<div><span class="muted">容量</span> <strong>\${fmtSize(used)}</strong> <span class="muted">/ \${quotaGb} GB (\${pct.toFixed(1)}%)</span></div><div class="bar"><span class="\${cls}" style="width:\${Math.max(pct > 0 ? 2 : 0, pct)}%"></span></div>\`;
      }
      return \`<div class="chan-card \${c.is_default ? 'is-def' : ''}">
        <div class="chan-head">
          <div class="chan-title">
            <strong>\${esc(c.name)}</strong>
            <span class="\${badgeClass(c.type)}">\${esc(c.type)}</span>
            \${c.is_default ? '<span class="badge">默认</span>' : ''}
            \${c.config?.keepOriginalName ? '<span class="badge" style="background:#e0f2fe;color:#0369a1">存原名</span>' : ''}
            \${c.config?.hideFiles ? '<span class="badge" style="background:#fee2e2;color:#b91c1c">已隐藏</span>' : ''}
          </div>
          <span class="chan-status">\${c.enabled ? '✅ 启用' : '⛔ 禁用'}</span>
        </div>
        <div class="chan-stats">
          <div><span class="muted">文件</span> <strong>\${filesCnt}</strong>\${impCnt > 0 ? \` <span class="muted">(导入 \${impCnt})</span>\` : ''}</div>
          <div>\${capHtml}</div>
        </div>
        <div class="chan-actions">
          <button class="btn btn-sm btn-ghost" onclick="testChan(\${c.id})">测试</button>
          <button class="btn btn-sm btn-ghost" onclick="openEditChannelModal(\${c.id})">编辑</button>
          <button class="btn btn-sm btn-ghost" onclick="openSyncChannelModal(\${c.id}, '\${esc(c.name)}', '\${esc(c.type)}')">🔄 同步导入</button>
          \${impCnt > 0 ? \`<button class="btn btn-sm btn-ghost" style="color:#b45309" onclick="unimportChan(\${c.id}, '\${esc(c.name)}', \${impCnt})">↩️ 取消导入</button>\` : ''}
          \${!c.is_default ? \`<button class="btn btn-sm btn-ghost" onclick="setDefaultChan(\${c.id})">设为默认</button>\` : ''}
          <button class="btn btn-sm btn-ghost" onclick="toggleChan(\${c.id}, \${!c.enabled})">\${c.enabled ? '禁用' : '启用'}</button>
          <button class="btn btn-sm btn-danger" onclick="delChan(\${c.id})">删除</button>
        </div>
      </div>\`;
    }).join('') || '<div class="muted" style="padding:18px;text-align:center;background:#f8fafc;border-radius:10px">暂无存储渠道，点击右上角添加</div>';
    tabContent = \`<div class="row" style="margin-bottom:14px">
        <div>
          <h3 style="margin:0">多渠道存储配置</h3>
          <div class="muted" style="margin-top:2px">共 \${chList.length} 个渠道\${defChan ? ' · 默认：' + esc(defChan.name) : ''}</div>
        </div>
        <span class="spacer"></span>
        <button class="btn" onclick="openAddChannelModal()">+ 新增存储渠道</button>
      </div>
      <div class="chan-grid">\${cards}</div>\`;
  } else if (S.profileTab === 'users' && isAdmin) {
    const rows = (S.adminUsers || []).map((u) => \`<tr>
      <td><strong>\${esc(u.username)}</strong>\${u.nickname ? ' <span class="muted">(' + esc(u.nickname) + ')</span>' : ''}</td>
      <td class="hide-sm">\${u.email ? \`<span>\${esc(u.email)}</span>\` : '<span class="muted">未绑定</span>'}</td>
      <td><span class="badge">\${esc(u.role)}</span></td>
      <td>\${u.enabled ? '正常' : '已禁用'}</td>
      <td class="hide-sm muted">\${esc(u.created_at)}</td>
      <td>
        <div class="row" style="gap:6px">
          \${!u.email && u.id !== S.user.id ? \`<button class="btn btn-sm btn-ghost" onclick="openAdminResetPwdModal(\${u.id}, '\${esc(u.username)}')">重置密码</button>\` : ''}
          \${u.email ? \`<button class="btn btn-sm btn-ghost" onclick="genUserEmailResetLink(\${u.id}, '\${esc(u.username)}', '\${esc(u.email)}')">重置邮箱链接</button>\` : ''}
          <button class="btn btn-sm btn-ghost" onclick="toggleUser(\${u.id}, \${!u.enabled})">\${u.enabled?'禁用':'启用'}</button>
          \${u.id !== S.user.id ? \`<button class="btn btn-sm btn-danger" onclick="delUser(\${u.id})">删除</button>\` : ''}
        </div>
      </td>
    </tr>\`).join('');
    tabContent = \`<div class="row" style="margin-bottom:12px"><h3 style="margin:0">用户管理</h3><span class="spacer"></span><button class="btn" onclick="openAddUserModal()">+ 新增用户</button></div>
      <p class="muted" style="margin:0 0 12px">未绑定邮箱的用户可由管理员直接重置密码；已绑定邮箱但旧邮箱失效的用户，可生成「重置邮箱链接」交由用户验证当前密码后自行更换邮箱。</p>
      <div class="table-wrap"><table><thead><tr><th>用户名 / 昵称</th><th class="hide-sm">绑定邮箱</th><th>角色</th><th>状态</th><th class="hide-sm">创建时间</th><th>操作</th></tr></thead><tbody>\${rows}</tbody></table></div>\`;
  } else if (S.profileTab === 'settings' && isAdmin) {
    const cfg = S.adminSettings || {};
    const backupOn = cfg.backup_enabled !== '0';
    const smtpOn = cfg.smtp_enabled === '1';
    const smtpSec = cfg.smtp_secure || 'ssl';
    const apiUrl = location.origin + '/api.php';
    const subTabs = [
      ['api', '🔑 API 设置'],
      ['basic', '🛠️ 系统基础设置'],
      ['smtp', '📧 SMTP 邮件设置'],
      ['backup', '💾 数据备份与恢复'],
      ['about', 'ℹ️ 关于'],
    ];
    if (!subTabs.some(([id]) => id === S.settingsTab)) S.settingsTab = 'api';
    const vNav = subTabs
      .map(([id, label]) => \`<button type="button" class="vtab-btn \${S.settingsTab===id?'active':''}" onclick="setSettingsTab('\${id}')">\${label}</button>\`)
      .join('');

    let panelHtml = '';
    if (S.settingsTab === 'api') {
      panelHtml = \`<h3 style="margin:0 0 12px">update-file 兼容 API 设置</h3>
        <form id="apiCfgForm">
          <label style="display:flex;align-items:center;gap:8px;margin-top:4px"><input id="cEnabled" type="checkbox" style="width:auto" \${cfg.api_enabled==='1'?'checked':''}> 启用 /api.php 兼容接口</label>
          <label>API Token（支持 Bearer / X-API-Token / ?token=）</label>
          <div class="row"><input id="cToken" value="\${esc(cfg.api_token||'')}" style="flex:1"><button type="button" class="btn btn-ghost" onclick="regenToken()">重新生成</button></div>
          <div class="row">
            <div style="flex:1"><label>允许的后缀（逗号分隔，留空不限）</label><input id="cExt" value="\${esc(cfg.api_allowed_ext||'')}"></div>
            <div style="width:210px"><label>单文件上限 (MB，0 为不限)</label><input id="cMax" type="number" min="0" value="\${esc(cfg.api_max_mb ?? '100')}"></div>
          </div>
          <div style="margin-top:14px"><button class="btn" type="submit">保存 API 设置</button></div>
        </form>
        <h4 style="margin:20px 0 8px">update-file API 调用示例</h4>
        <pre># 上传文件（可选 -F "channel_id=1" 指定存储渠道）
curl -X POST "\${apiUrl}" -H "Authorization: Bearer \${esc(cfg.api_token||'')}" -F "file=@./demo.png"

# 获取文件列表
curl "\${apiUrl}?action=list&limit=50" -H "Authorization: Bearer \${esc(cfg.api_token||'')}"

# 下载文件（按 id 或 saved_name）
curl -OJ "\${apiUrl}?action=download&id=1" -H "Authorization: Bearer \${esc(cfg.api_token||'')}"

# 删除文件
curl -X DELETE "\${apiUrl}?id=1" -H "Authorization: Bearer \${esc(cfg.api_token||'')}"</pre>\`;
    } else if (S.settingsTab === 'basic') {
      panelHtml = \`<h3 style="margin:0 0 12px">系统基础设置</h3>
        <form id="sysCfgForm" style="max-width:600px">
          <label>站点名称</label><input id="cTitle" value="\${esc(cfg.site_title||'')}">
          <label>允许上传的文件格式（英文逗号分隔，如 jpg,png,pdf,zip,mp4；留空表示允许全部格式）</label>
          <input id="cUploadExt" value="\${esc(cfg.upload_allowed_ext||'')}" placeholder="留空表示允许全部格式，例如：jpg,png,pdf,zip,mp4">
          <label>不允许上传的文件格式（英文逗号分隔，如 html,htm,svg；可删除或增补，优先级高于允许列表）</label>
          <input id="cBlockedExt" value="\${esc(cfg.upload_blocked_ext ?? 'html,htm,svg')}" placeholder="留空表示无禁止项，例如：html,htm,svg,exe,bat">
          <label>允许在线编辑的文件后缀（英文逗号分隔，如 txt,md,json,key,conf；留空则关闭在线编辑）</label>
          <input id="cEditExt" value="\${esc(cfg.editable_ext||'')}" placeholder="txt,md,json,yml,yaml,key,conf,log">
          <label>单分片上传大小（除 R2 外，MB，5–60，默认 30；R2 固定 5 MB，OneDrive/GDrive 自动对齐基数）</label>
          <input id="cOdChunk" type="number" min="5" max="60" value="\${esc(cfg.onedrive_chunk_mb ?? '30')}" style="max-width:220px">
          <label>云端分片复制大小 (MB，5–50，默认 10；OneDrive/GDrive 自动对齐分片基数)</label>
          <input id="cCopyChunk" type="number" min="5" max="50" value="\${esc(cfg.copy_chunk_mb ?? '10')}" style="max-width:220px">
          <div style="margin-top:16px"><button class="btn" type="submit">保存基础设置</button></div>
        </form>\`;
    } else if (S.settingsTab === 'smtp') {
      panelHtml = \`<h3 style="margin:0 0 8px">📧 SMTP 邮件设置</h3>
        <p class="muted" style="margin:0 0 12px">用于找回密码和更改绑定邮箱验证码发送。Cloudflare Workers 默认禁用 25 端口，请使用 465 (SSL/TLS) 或 587 (STARTTLS) 及邮箱授权码。</p>
        <form id="smtpCfgForm" style="max-width:620px">
          <label style="display:flex;align-items:center;gap:8px;margin-top:4px"><input id="cSmtpEnabled" type="checkbox" style="width:auto" \${smtpOn?'checked':''}> 启用 SMTP 邮件服务</label>
          <div class="row">
            <div style="flex:2"><label>SMTP 服务器地址</label><input id="cSmtpHost" value="\${esc(cfg.smtp_host||'')}" placeholder="例如：smtp.qq.com / smtp.163.com / smtp.gmail.com"></div>
            <div style="width:110px"><label>端口</label><input id="cSmtpPort" type="number" min="1" max="65535" value="\${esc(cfg.smtp_port==='25' ? '465' : (cfg.smtp_port||'465'))}"></div>
            <div style="width:170px"><label>加密方式</label>
              <select id="cSmtpSecure">
                <option value="ssl" \${smtpSec==='ssl'?'selected':''}>SSL/TLS (465，推荐)</option>
                <option value="starttls" \${smtpSec==='starttls'?'selected':''}>STARTTLS (587)</option>
              </select>
            </div>
          </div>
          <div class="row">
            <div style="flex:1"><label>SMTP 用户名（通常为发件邮箱）</label><input id="cSmtpUser" value="\${esc(cfg.smtp_user||'')}" placeholder="you@qq.com"></div>
            <div style="flex:1"><label>SMTP 密码 / 授权码</label><input id="cSmtpPass" type="password" placeholder="\${cfg.smtp_pass ? '已配置，留空保持不变' : '请输入邮箱授权码或密码'}"></div>
          </div>
          <div class="row">
            <div style="flex:1"><label>发件人邮箱（留空同用户名）</label><input id="cSmtpFrom" value="\${esc(cfg.smtp_from||'')}" placeholder="可选"></div>
            <div style="flex:1"><label>发件人名称（留空同站点名称）</label><input id="cSmtpFromName" value="\${esc(cfg.smtp_from_name||'')}" placeholder="可选"></div>
          </div>
          <div class="row" style="margin-top:14px;gap:10px">
            <button class="btn" type="submit">保存 SMTP 设置</button>
            <input id="cSmtpTestTo" type="email" placeholder="输入测试收件邮箱..." style="flex:1;min-width:180px">
            <button type="button" class="btn btn-ghost" id="smtpTestBtn">发送测试邮件</button>
          </div>
          <div id="smtpTestMsg" style="display:none;margin-top:10px;padding:9px 12px;border-radius:8px;font-size:13px"></div>
        </form>\`;
    } else if (S.settingsTab === 'backup') {
      panelHtml = \`<h3 style="margin:0 0 8px">💾 数据备份与恢复</h3>
        <p class="muted" style="margin:0 0 14px">备份内容包含：全部系统与 API/SMTP 设置、用户账号及绑定邮箱、多渠道完整配置、目录结构、所有文件原名与存储渠道文件 Key 的对应关系、直链开关与分享记录（含敏感密钥，请妥善保管备份文件）。</p>
        <label style="display:flex;align-items:center;gap:8px;margin:0 0 16px"><input id="cBackupEnabled" type="checkbox" style="width:auto" \${backupOn?'checked':''}> 开启数据备份与恢复功能</label>
        \${backupOn ? \`
          <div class="row" style="gap:10px;margin-bottom:12px">
            <a class="btn" href="/api/admin/backup/export" style="text-decoration:none">⬇️ 导出数据备份 (.json)</a>
            <select id="restoreMode" style="width:auto;min-width:150px">
              <option value="replace">完全覆盖恢复（推荐）</option>
              <option value="merge">合并增量恢复</option>
            </select>
            <button type="button" class="btn btn-ghost" onclick="triggerRestoreBackup()">⬆️ 导入备份并恢复</button>
            <input id="restoreFileInput" type="file" accept=".json,application/json" style="display:none">
          </div>
          <div id="restoreStatus" class="muted"></div>
        \` : '<div class="muted" style="padding:10px 12px;background:#f8fafc;border-radius:8px">当前已关闭备份与恢复功能，勾选上方开关即可启用。</div>'}\`;
    } else if (S.settingsTab === 'about') {
      const st = S.adminStats || { files: 0, total_size: 0, users: 0, shares: 0 };
      panelHtml = \`<h3 style="margin:0 0 10px">ℹ️ 关于 Cloudflare-File</h3>
        <p class="muted" style="margin:0 0 14px">基于 Cloudflare Workers + D1 的多渠道私有云盘系统，完整兼容 <code>update-file</code>（<code>/api.php</code>）文件管理接口。</p>
        <div class="grid" style="max-width:620px">
          <div class="stat"><div class="k">运行架构</div><div class="v" style="font-size:16px">CF Workers + D1</div></div>
          <div class="stat"><div class="k">支持存储渠道</div><div class="v" style="font-size:16px">19 种多云存储</div></div>
          <div class="stat"><div class="k">已配置渠道</div><div class="v" style="font-size:16px">\${(S.adminChannels || []).length} 个</div></div>
          <div class="stat"><div class="k">托管文件 / 用户</div><div class="v" style="font-size:16px">\${st.files} / \${st.users}</div></div>
        </div>
        <div style="background:#f8fafc;border:1px solid var(--border);border-radius:12px;padding:14px 16px;max-width:620px;font-size:13.5px;line-height:1.8">
          <div><strong>核心特性：</strong></div>
          <div>• 对象存储（R2 / 阿里云 OSS / 腾讯云 COS / 华为云 OBS / B2 / MinIO / S3）与主流网盘（OneDrive / Google Drive 含共享盘 / 阿里云盘 / 夸克 / 百度 / Yandex / OpenList / Hugging Face / GitHub / Telegram / WebDAV）</div>
          <div>• 大文件分片多线程断点续传、云端跨渠道分片复制、文件夹嵌套加密分享、在线文本编辑与右键菜单</div>
          <div>• SMTP 邮件找回密码、首次免验证码绑定邮箱、管理员一次性重置邮箱链接、全量 JSON 备份与恢复</div>
          <div style="margin-top:10px"><strong>项目仓库：</strong> <a href="https://github.com/Eric-Qiu1994/Cloudflare-File" target="_blank" style="color:var(--primary)">https://github.com/Eric-Qiu1994/Cloudflare-File</a></div>
        </div>\`;
    }

    tabContent = \`<div class="settings-layout"><div class="vtabs">\${vNav}</div><div class="settings-panel">\${panelHtml}</div></div>\`;
  }

  box.innerHTML = tabContent;

  if (S.profileTab === 'info') {
    $('#nickForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api('/api/profile', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nickname: $('#pNick').value })
        });
        S.user = r.user;
        toast('资料已保存');
        renderProfile();
      } catch (err) { toast(err.message); }
    };
    const showEmailMsg = (text, ok) => {
      const el = $('#emailMsg');
      if (!el) return;
      el.style.cssText = ok
        ? 'display:block;background:#dcfce7;color:#15803d;padding:9px 12px;border-radius:8px;font-size:13px;margin-bottom:10px'
        : 'display:block;background:#fee2e2;color:#b91c1c;padding:9px 12px;border-radius:8px;font-size:13px;margin-bottom:10px';
      el.textContent = text;
    };
    const bindForm = $('#bindEmailForm');
    if (bindForm) {
      bindForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const r = await api('/api/profile/email/bind', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: $('#bindEmailInput').value.trim() })
          });
          S.user = r.user;
          toast('邮箱绑定成功');
          renderProfile();
        } catch (err) { showEmailMsg(err.message, false); }
      };
    }
    const sendOldBtn = $('#sendOldCodeBtn');
    if (sendOldBtn) {
      sendOldBtn.onclick = async () => {
        sendOldBtn.disabled = true; sendOldBtn.textContent = '发送中...';
        try {
          const r = await api('/api/profile/email/send-code', { method: 'POST' });
          showEmailMsg('验证码已发送至旧邮箱 ' + r.masked_email + '，15 分钟内有效', true);
          toast('旧邮箱验证码已发送');
          startCountdown(sendOldBtn, 60, '发送旧邮箱验证码');
        } catch (err) {
          showEmailMsg(err.message, false);
          sendOldBtn.disabled = false; sendOldBtn.textContent = '发送旧邮箱验证码';
        }
      };
    }
    const chgForm = $('#changeEmailForm');
    if (chgForm) {
      chgForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const r = await api('/api/profile/email/change', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: $('#chgEmailCode').value.trim(), new_email: $('#chgEmailNew').value.trim() })
          });
          S.user = r.user;
          S.showChangeEmail = false;
          toast('邮箱已成功更改');
          renderProfile();
        } catch (err) { showEmailMsg(err.message, false); }
      };
    }
  } else if (S.profileTab === 'password') {
    $('#pwdForm').onsubmit = async (e) => {
      e.preventDefault();
      const msg = $('#pwdMsg');
      msg.style.display = 'none';
      const p1 = $('#pNew').value, p2 = $('#pNew2').value;
      if (p1 !== p2) {
        msg.style.cssText = 'display:block;background:#fee2e2;color:#b91c1c;padding:9px 12px;border-radius:8px;font-size:13px;margin-bottom:10px';
        msg.textContent = '两次输入的新密码不一致';
        return;
      }
      try {
        await api('/api/profile/password', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ current_password: $('#pOld').value, new_password: p1 })
        });
        $('#pOld').value = ''; $('#pNew').value = ''; $('#pNew2').value = '';
        msg.style.cssText = 'display:block;background:#dcfce7;color:#15803d;padding:9px 12px;border-radius:8px;font-size:13px;margin-bottom:10px';
        msg.textContent = '密码修改成功';
        toast('密码已更新');
      } catch (err) {
        msg.style.cssText = 'display:block;background:#fee2e2;color:#b91c1c;padding:9px 12px;border-radius:8px;font-size:13px;margin-bottom:10px';
        msg.textContent = err.message;
      }
    };
  } else if (S.profileTab === 'settings' && isAdmin) {
    const apiForm = $('#apiCfgForm');
    if (apiForm) {
      apiForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api('/api/admin/settings', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              api_enabled: $('#cEnabled').checked,
              api_token: $('#cToken').value,
              api_allowed_ext: $('#cExt').value,
              api_max_mb: Number($('#cMax').value)
            })
          });
          toast('API 设置已保存');
          loadProfile();
        } catch (err) { toast(err.message); }
      };
    }
    const sysForm = $('#sysCfgForm');
    if (sysForm) {
      sysForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api('/api/admin/settings', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              site_title: $('#cTitle').value,
              upload_allowed_ext: $('#cUploadExt').value,
              upload_blocked_ext: $('#cBlockedExt').value,
              editable_ext: $('#cEditExt').value,
              onedrive_chunk_mb: Number($('#cOdChunk').value),
              copy_chunk_mb: Number($('#cCopyChunk').value)
            })
          });
          S.editableExt = $('#cEditExt').value.toLowerCase().replace(/[^a-z0-9,]/g, '').split(',').filter(Boolean);
          S.onedriveChunkMb = Math.max(5, Math.min(60, Math.floor(Number($('#cOdChunk').value) || 30)));
          S.copyChunkMb = Math.max(5, Math.min(50, Math.floor(Number($('#cCopyChunk').value) || 10)));
          toast('基础设置已保存');
          loadProfile();
        } catch (err) { toast(err.message); }
      };
    }
    const backupToggle = $('#cBackupEnabled');
    if (backupToggle) {
      backupToggle.onchange = async () => {
        try {
          await api('/api/admin/settings', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ backup_enabled: backupToggle.checked })
          });
          toast(backupToggle.checked ? '已开启备份与恢复功能' : '已关闭备份与恢复功能');
          loadProfile();
        } catch (err) { toast(err.message); }
      };
    }
    const smtpForm = $('#smtpCfgForm');
    if (smtpForm) {
      smtpForm.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api('/api/admin/settings', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              smtp_enabled: $('#cSmtpEnabled').checked,
              smtp_host: $('#cSmtpHost').value.trim(),
              smtp_port: Number($('#cSmtpPort').value),
              smtp_secure: $('#cSmtpSecure').value,
              smtp_user: $('#cSmtpUser').value.trim(),
              smtp_pass: $('#cSmtpPass').value,
              smtp_from: $('#cSmtpFrom').value.trim(),
              smtp_from_name: $('#cSmtpFromName').value.trim()
            })
          });
          toast('SMTP 设置已保存');
          loadProfile();
        } catch (err) { toast(err.message); }
      };
    }
    const smtpSecSel = $('#cSmtpSecure');
    if (smtpSecSel) {
      smtpSecSel.onchange = () => {
        const p = $('#cSmtpPort');
        if (!p) return;
        if (smtpSecSel.value === 'ssl' && (p.value === '587' || p.value === '25' || !p.value)) p.value = '465';
        else if (smtpSecSel.value === 'starttls' && (p.value === '465' || p.value === '25' || !p.value)) p.value = '587';
      };
    }
    const smtpTestBtn = $('#smtpTestBtn');
    if (smtpTestBtn) {
      smtpTestBtn.onclick = async () => {
        const to = $('#cSmtpTestTo').value.trim();
        if (!to) return toast('请先输入测试收件邮箱');
        const msgEl = $('#smtpTestMsg');
        if (msgEl) msgEl.style.display = 'none';
        smtpTestBtn.disabled = true; smtpTestBtn.textContent = '发送中...';
        try {
          const r = await api('/api/admin/smtp/test', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to,
              smtp_host: $('#cSmtpHost').value.trim(),
              smtp_port: Number($('#cSmtpPort').value),
              smtp_secure: $('#cSmtpSecure').value,
              smtp_user: $('#cSmtpUser').value.trim(),
              smtp_pass: $('#cSmtpPass').value,
              smtp_from: $('#cSmtpFrom').value.trim(),
              smtp_from_name: $('#cSmtpFromName').value.trim()
            })
          });
          if (msgEl) {
            msgEl.style.cssText = 'display:block;margin-top:10px;padding:9px 12px;border-radius:8px;font-size:13px;background:#dcfce7;color:#15803d';
            msgEl.textContent = '✅ ' + (r.message || '测试邮件已发送');
          }
          toast(r.message || '测试邮件已发送');
        } catch (err) {
          if (msgEl) {
            msgEl.style.cssText = 'display:block;margin-top:10px;padding:9px 12px;border-radius:8px;font-size:13px;background:#fee2e2;color:#b91c1c';
            msgEl.textContent = '❌ ' + err.message;
          }
          toast(err.message);
        }
        smtpTestBtn.disabled = false; smtpTestBtn.textContent = '发送测试邮件';
      };
    }
    const ri = $('#restoreFileInput');
    if (ri) {
      ri.onchange = async () => {
        const f = ri.files?.[0];
        ri.value = '';
        if (!f) return;
        const mode = $('#restoreMode')?.value || 'replace';
        const warn = mode === 'replace' ? '确认执行【完全覆盖恢复】？当前数据库中的设置、目录、渠道与文件映射将被备份内容替换！' : '确认执行【合并增量恢复】？';
        if (!confirm(warn)) return;
        const st = $('#restoreStatus');
        st.textContent = '正在解析并恢复备份...';
        try {
          const parsed = JSON.parse(await f.text());
          const res = await api('/api/admin/backup/restore', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode, backup: parsed })
          });
          const r = res.restored || {};
          st.textContent = \`恢复成功：设置 \${r.settings} 条 · 渠道 \${r.channels} 个 · 目录 \${r.folders} 个 · 文件 \${r.files} 个 · 分享 \${r.shares} 条\`;
          toast('备份已成功恢复');
          await boot(false);
          loadProfile();
        } catch (err) {
          st.textContent = '恢复失败：' + err.message;
          toast(err.message);
        }
      };
    }
  }
}
window.triggerRestoreBackup = () => { $('#restoreFileInput')?.click(); };

async function loadAdmin() {
  return loadProfile();
}

window.openAddChannelModal = () => openChannelModal(null);
window.openEditChannelModal = (id) => {
  const ch = (S.adminChannels || []).find((c) => c.id === id);
  if (!ch) return toast('渠道不存在');
  openChannelModal(ch);
};

function openChannelModal(existing) {
  const isEdit = Boolean(existing);
  const cfg = existing?.config || {};
  const secretHint = isEdit ? '留空则保持原密钥不变' : '';
  const S3_PRESETS = {
    oss: { ep: 'https://oss-cn-hangzhou.aliyuncs.com', reg: 'oss-cn-hangzhou', pathStyle: false, quota: '0' },
    cos: { ep: 'https://cos.ap-guangzhou.myqcloud.com', reg: 'ap-guangzhou', pathStyle: false, quota: '50' },
    obs: { ep: 'https://obs.cn-north-4.myhuaweicloud.com', reg: 'cn-north-4', pathStyle: false, quota: '0' },
    b2: { ep: 'https://s3.us-west-004.backblazeb2.com', reg: 'us-west-004', pathStyle: true, quota: '10' },
    minio: { ep: 'https://minio.example.com', reg: 'us-east-1', pathStyle: true, quota: '0' },
    s3: { ep: 'https://s3.amazonaws.com', reg: 'auto', pathStyle: true, quota: '0' },
  };
  const buildFields = (type) => {
    if (type === 'r2') {
      return \`<label>对象键前缀（可选）</label><input id="cfPrefix" value="\${esc(cfg.prefix ?? (isEdit ? '' : 'uploads'))}">\`;
    }
    if (S3_PRESETS[type]) {
      const p = S3_PRESETS[type];
      const usePathStyle = typeof cfg.pathStyle === 'boolean' ? cfg.pathStyle : p.pathStyle;
      return \`<label>Endpoint</label><input id="cfEndpoint" value="\${esc(cfg.endpoint || '')}" placeholder="\${p.ep}">
        <label>Bucket 名称</label><input id="cfBucket" value="\${esc(cfg.bucket || '')}" placeholder="my-bucket">
        <label>Region</label><input id="cfRegion" value="\${esc(cfg.region || p.reg)}" placeholder="\${p.reg}">
        <label>Access Key ID</label><input id="cfAk" value="\${esc(cfg.accessKeyId || '')}">
        <label>Secret Access Key</label><input id="cfSk" type="password" placeholder="\${secretHint}">
        <label>对象前缀（可选）</label><input id="cfPrefix" value="\${esc(cfg.prefix ?? (isEdit ? '' : 'uploads'))}">
        <label style="display:flex;align-items:center;gap:8px;margin-top:8px"><input id="cfPathStyle" type="checkbox" style="width:auto" \${usePathStyle?'checked':''}> 使用 Path-Style 路径风格（OSS/COS/OBS 通常不勾选，MinIO/自建 S3 建议勾选）</label>\`;
    }
    if (type === 'onedrive') {
      return \`<label>区域</label><select id="cfOdRegion"><option value="global" \${cfg.region!=='cn'?'selected':''}>国际版 (Global)</option><option value="cn" \${cfg.region==='cn'?'selected':''}>世纪互联 (China 21Vianet)</option></select>
        <label>Client ID</label><input id="cfClientId" value="\${esc(cfg.clientId || '')}">
        <label>Client Secret</label><input id="cfClientSecret" type="password" placeholder="\${secretHint}">
        <label>Refresh Token</label><input id="cfRefreshToken" type="password" placeholder="\${secretHint}">
        <label>根目录路径（可选）</label><input id="cfRootPath" value="\${esc(cfg.rootPath ?? 'CloudflareFile')}" placeholder="CloudflareFile">\`;
    }
    if (type === 'gdrive') {
      return \`<label>Client ID</label><input id="cfClientId" value="\${esc(cfg.clientId || '')}">
        <label>Client Secret</label><input id="cfClientSecret" type="password" placeholder="\${secretHint}">
        <label>Refresh Token</label><input id="cfRefreshToken" type="password" placeholder="\${secretHint}">
        <label>父文件夹 ID（可选，留空存根目录）</label><input id="cfFolderId" value="\${esc(cfg.folderId || '')}" placeholder="Google Drive Folder ID">\`;
    }
    if (type === 'gdrive_shared') {
      return \`<label>Client ID</label><input id="cfClientId" value="\${esc(cfg.clientId || '')}">
        <label>Client Secret</label><input id="cfClientSecret" type="password" placeholder="\${secretHint}">
        <label>Refresh Token</label><input id="cfRefreshToken" type="password" placeholder="\${secretHint}">
        <label>共享云端硬盘 ID（Shared Drive ID，URL 中 /drive/folders/ 后的 ID）</label><input id="cfDriveId" value="\${esc(cfg.driveId || '')}" placeholder="0Axxxxxxxxxxxxxx">
        <label>共享盘内子文件夹 ID（可选，留空存共享盘根目录）</label><input id="cfFolderId" value="\${esc(cfg.folderId || '')}" placeholder="可选，覆盖上方共享盘根目录">\`;
    }
    if (type === 'aliyundrive') {
      return \`<label>Refresh Token（可用 OpenList 授权工具获取）</label><input id="cfRefreshToken" type="password" placeholder="\${secretHint || '从 api.oplist.org 获取'}">
        <label>网盘类型</label><select id="cfAliDrive"><option value="resource" \${cfg.driveType!=='backup'?'selected':''}>资源库 (resource，推荐)</option><option value="backup" \${cfg.driveType==='backup'?'selected':''}>备份盘 (backup)</option></select>
        <label>根目录 File ID（默认 root）</label><input id="cfAliRoot" value="\${esc(cfg.rootFolderId || 'root')}">
        <label>OAuth 令牌接口（默认 OpenList 公共接口）</label><input id="cfOauthUrl" value="\${esc(cfg.oauthTokenUrl || 'https://api.oplist.org/alist/ali_open/token')}">
        <label>自定义 Client ID / Secret（使用自建应用时可选填）</label>
        <div class="chan-form-row"><input id="cfClientId" value="\${esc(cfg.clientId || '')}" placeholder="Client ID (可选)" style="flex:1"><input id="cfClientSecret" type="password" placeholder="\${secretHint || 'Client Secret (可选)'}" style="flex:1"></div>\`;
    }
    if (type === 'yandex') {
      return \`<label>Yandex OAuth Token</label><input id="cfYandexTok" type="password" placeholder="\${secretHint || 'y0_...'}">
        <label>存储目录路径（默认 disk:/CloudflareFile）</label><input id="cfRootPath" value="\${esc(cfg.rootPath || 'disk:/CloudflareFile')}" placeholder="disk:/CloudflareFile">\`;
    }
    if (type === 'quark') {
      return \`<label>夸克网盘 Cookie（在 pan.quark.cn F12 复制）</label><input id="cfCookie" type="password" placeholder="\${secretHint || '__pus=...'}">
        <label>根目录 ID（默认 0 为根目录）</label><input id="cfRootId" value="\${esc(cfg.rootFolderId || '0')}">\`;
    }
    if (type === 'baidu') {
      return \`<label>Refresh Token（推荐，可用 OpenList 授权工具获取）</label><input id="cfRefreshToken" type="password" placeholder="\${secretHint}">
        <label>Access Token（无 Refresh Token 时可直接填）</label><input id="cfAccessTok" type="password" placeholder="\${secretHint || '可选'}">
        <label>存储目录路径（默认 /apps/CloudflareFile）</label><input id="cfRootPath" value="\${esc(cfg.rootPath || '/apps/CloudflareFile')}" placeholder="/apps/CloudflareFile">
        <label>OAuth 刷新接口（默认 OpenList 公共接口）</label><input id="cfOauthUrl" value="\${esc(cfg.oauthTokenUrl || 'https://api.oplist.org/alist/baidu/token')}">
        <label>自定义 AppKey / SecretKey（自建百度开放平台应用时选填）</label>
        <div class="chan-form-row"><input id="cfClientId" value="\${esc(cfg.clientId || '')}" placeholder="Client ID (可选)" style="flex:1"><input id="cfClientSecret" type="password" placeholder="\${secretHint || 'Client Secret (可选)'}" style="flex:1"></div>\`;
    }
    if (type === 'openlist') {
      return \`<div class="muted" style="margin-bottom:6px">连接你部署的 OpenList / OpenList-Worker / AList，一键接入百度网盘、夸克、115、123、天翼、PikPak 等 40+ 网盘。</div>
        <label>OpenList / AList 服务地址</label><input id="cfOlUrl" value="\${esc(cfg.url || '')}" placeholder="https://your-openlist.workers.dev">
        <label>挂载路径（对应 OpenList 中的网盘目录）</label><input id="cfOlMount" value="\${esc(cfg.mountPath || '/')}" placeholder="/夸克 或 /百度网盘">
        <label>永久令牌 Token（优先使用，或填下方账密）</label><input id="cfOlToken" type="password" placeholder="\${secretHint || 'OpenList 后台设置中的令牌'}">
        <div class="chan-form-row"><div style="flex:1"><label>用户名（无 Token 时填）</label><input id="cfUser" value="\${esc(cfg.username || '')}"></div><div style="flex:1"><label>密码</label><input id="cfPass" type="password" placeholder="\${secretHint}"></div></div>
        <label>目录访问密码（可选）</label><input id="cfDirPass" type="password" placeholder="\${secretHint}">\`;
    }
    if (type === 'github') {
      return \`<label>GitHub Token（Contents 读写权限）</label><input id="cfGhToken" type="password" placeholder="\${secretHint || 'github_pat_...'}">
        <label>仓库名（owner/repo）</label><input id="cfGhRepo" value="\${esc(cfg.repo || '')}" placeholder="username/my-storage">
        <label>分支</label><input id="cfGhBranch" value="\${esc(cfg.branch || 'main')}">
        <label>目录前缀（可选）</label><input id="cfPrefix" value="\${esc(cfg.prefix ?? (isEdit ? '' : 'uploads'))}">\`;
    }
    if (type === 'telegram') {
      return \`<label>Bot Token</label><input id="cfBotToken" type="password" placeholder="\${secretHint || '123456:ABC...'}"><label>Chat ID / 频道 ID</label><input id="cfChatId" value="\${esc(cfg.chatId || '')}" placeholder="-1001234567890"><label>自定义 API 反代（可选）</label><input id="cfApiBase" value="\${esc(cfg.apiBase || '')}" placeholder="https://api.telegram.org">\`;
    }
    if (type === 'webdav') {
      return \`<label>WebDAV URL</label><input id="cfUrl" value="\${esc(cfg.url || '')}" placeholder="https://dav.example.com/dav"><label>用户名</label><input id="cfUser" value="\${esc(cfg.username || '')}"><label>密码</label><input id="cfPass" type="password" placeholder="\${secretHint}"><label>基础目录（可选）</label><input id="cfBasePath" value="\${esc(cfg.basePath ?? (isEdit ? '' : 'uploads'))}">\`;
    }
    return \`<label>Access Token（需 Write 权限）</label><input id="cfHfToken" type="password" placeholder="\${secretHint || 'hf_...'}"><label>仓库名（填 仓库名 或 用户名/仓库名，不存在将自动创建）</label><input id="cfHfRepo" value="\${esc(cfg.repo || '')}" placeholder="File 或 username/File"><label>仓库类型</label><select id="cfHfType"><option value="dataset" \${(cfg.repoType||'dataset')==='dataset'?'selected':''}>Dataset（数据集，推荐）</option><option value="model" \${cfg.repoType==='model'?'selected':''}>Model（模型）</option><option value="space" \${cfg.repoType==='space'?'selected':''}>Space</option></select><label style="display:flex;align-items:center;gap:8px;margin-top:10px"><input id="cfHfPrivate" type="checkbox" style="width:auto" \${cfg.isPrivate!==false?'checked':''}> 私有仓库（推荐，不存在时自动创建私有库）</label><label>分支</label><input id="cfHfBranch" value="\${esc(cfg.branch || 'main')}"><label>目录前缀（可选）</label><input id="cfPrefix" value="\${esc(cfg.prefix ?? (isEdit ? '' : 'uploads'))}"><label>自定义反代地址（可选）</label><input id="cfApiBase" value="\${esc(cfg.apiBase || '')}" placeholder="https://huggingface.co">\`;
  };
  const initType = existing?.type || 'r2';
  const initQuota = isEdit ? String(existing.quota_gb || 0) : '10';
  openModal(\`
    <h3 style="margin:0 0 10px">\${isEdit ? '编辑存储渠道' : '新增存储渠道'}</h3>
    <label>渠道名称</label><input id="chName" value="\${esc(existing?.name || '')}" placeholder="例如：阿里云 OSS / OneDrive / 夸克(OpenList)">
    <label>渠道类型</label>
    <select id="chType" \${isEdit ? 'disabled style="background:#f8fafc;color:var(--muted)"' : ''}>
      <optgroup label="对象存储（OSSshelf 全系）">
        <option value="r2" \${initType==='r2'?'selected':''}>Cloudflare R2</option>
        <option value="oss" \${initType==='oss'?'selected':''}>阿里云 OSS</option>
        <option value="cos" \${initType==='cos'?'selected':''}>腾讯云 COS</option>
        <option value="obs" \${initType==='obs'?'selected':''}>华为云 OBS</option>
        <option value="b2" \${initType==='b2'?'selected':''}>Backblaze B2</option>
        <option value="minio" \${initType==='minio'?'selected':''}>MinIO 自建存储</option>
        <option value="s3" \${initType==='s3'?'selected':''}>Amazon S3 / 自定义 S3</option>
      </optgroup>
      <optgroup label="主流网盘（OpenList 生态）">
        <option value="onedrive" \${initType==='onedrive'?'selected':''}>Microsoft OneDrive</option>
        <option value="gdrive" \${initType==='gdrive'?'selected':''}>Google Drive</option>
        <option value="gdrive_shared" \${initType==='gdrive_shared'?'selected':''}>Google 共享云端硬盘 (Shared Drive)</option>
        <option value="yandex" \${initType==='yandex'?'selected':''}>Yandex 云盘</option>
        <option value="aliyundrive" \${initType==='aliyundrive'?'selected':''}>阿里云盘 Open</option>
        <option value="quark" \${initType==='quark'?'selected':''}>夸克网盘</option>
        <option value="baidu" \${initType==='baidu'?'selected':''}>百度网盘</option>
        <option value="openlist" \${initType==='openlist'?'selected':''}>OpenList / AList（115/123 等）</option>
      </optgroup>
      <optgroup label="社区与协议存储">
        <option value="huggingface" \${initType==='huggingface'?'selected':''}>Hugging Face（私有库自动建库）</option>
        <option value="github" \${initType==='github'?'selected':''}>GitHub 仓库存储</option>
        <option value="telegram" \${initType==='telegram'?'selected':''}>Telegram Bot</option>
        <option value="webdav" \${initType==='webdav'?'selected':''}>WebDAV（坚果云/Nextcloud 等）</option>
      </optgroup>
    </select>
    <div id="chFields">\${buildFields(initType)}</div>
    <label>容量上限（GB，留空或填 0 表示不限）</label><input id="chQuota" type="number" min="0" step="0.1" value="\${esc(initQuota)}" placeholder="例如 R2 免费版 10，HF 100，0 为不限">
    <div class="chan-opts-box">
      <label><input id="chKeepOrigName" type="checkbox" \${cfg.keepOriginalName?'checked':''}> 存储文件原名（远端存储直接使用原文件名，而非时间戳随机名）</label>
      <label><input id="chHideFiles" type="checkbox" \${cfg.hideFiles?'checked':''}> 隐藏所有文件（勾选后该存储渠道的文件不在「我的文件」列表中显示）</label>
      <label><input id="chDef" type="checkbox" \${existing?.is_default?'checked':''}> 设为默认上传渠道</label>
    </div>
    <div class="row" style="margin-top:16px;justify-content:flex-end">
      <button class="btn btn-ghost" onclick="closeModal()">取消</button>
      <button class="btn" id="chSave">保存</button>
    </div>
  \`);
  const defaultQuotas = { r2: '10', oss: '0', cos: '50', obs: '0', b2: '10', minio: '0', s3: '0', onedrive: '1024', gdrive: '15', gdrive_shared: '0', yandex: '10', aliyundrive: '0', quark: '0', baidu: '0', openlist: '0', huggingface: '100', github: '1', telegram: '0', webdav: '0' };
  if (!isEdit) {
    $('#chType').onchange = (e) => {
      $('#chFields').innerHTML = buildFields(e.target.value);
      $('#chQuota').value = defaultQuotas[e.target.value] ?? '0';
    };
  }
  $('#chSave').onclick = async () => {
    const type = $('#chType').value;
    let config = {};
    if (type === 'r2') config = { prefix: $('#cfPrefix').value.trim() };
    else if (S3_PRESETS[type]) config = { endpoint: $('#cfEndpoint').value.trim(), bucket: $('#cfBucket').value.trim(), region: $('#cfRegion').value.trim() || S3_PRESETS[type].reg, accessKeyId: $('#cfAk').value.trim(), secretAccessKey: $('#cfSk').value.trim(), prefix: $('#cfPrefix').value.trim(), pathStyle: $('#cfPathStyle').checked };
    else if (type === 'onedrive') config = { region: $('#cfOdRegion').value, clientId: $('#cfClientId').value.trim(), clientSecret: $('#cfClientSecret').value.trim(), refreshToken: $('#cfRefreshToken').value.trim(), rootPath: $('#cfRootPath').value.trim() };
    else if (type === 'gdrive') config = { clientId: $('#cfClientId').value.trim(), clientSecret: $('#cfClientSecret').value.trim(), refreshToken: $('#cfRefreshToken').value.trim(), folderId: $('#cfFolderId').value.trim() };
    else if (type === 'gdrive_shared') config = { clientId: $('#cfClientId').value.trim(), clientSecret: $('#cfClientSecret').value.trim(), refreshToken: $('#cfRefreshToken').value.trim(), driveId: $('#cfDriveId').value.trim(), folderId: $('#cfFolderId').value.trim() };
    else if (type === 'aliyundrive') config = { refreshToken: $('#cfRefreshToken').value.trim(), driveType: $('#cfAliDrive').value, rootFolderId: $('#cfAliRoot').value.trim() || 'root', oauthTokenUrl: $('#cfOauthUrl').value.trim(), clientId: $('#cfClientId').value.trim(), clientSecret: $('#cfClientSecret').value.trim() };
    else if (type === 'yandex') config = { token: $('#cfYandexTok').value.trim(), rootPath: $('#cfRootPath').value.trim() || 'disk:/CloudflareFile' };
    else if (type === 'quark') config = { cookie: $('#cfCookie').value.trim(), rootFolderId: $('#cfRootId').value.trim() || '0' };
    else if (type === 'baidu') config = { refreshToken: $('#cfRefreshToken').value.trim(), accessToken: $('#cfAccessTok').value.trim(), rootPath: $('#cfRootPath').value.trim() || '/apps/CloudflareFile', oauthTokenUrl: $('#cfOauthUrl').value.trim(), clientId: $('#cfClientId').value.trim(), clientSecret: $('#cfClientSecret').value.trim() };
    else if (type === 'openlist') config = { url: $('#cfOlUrl').value.trim(), mountPath: $('#cfOlMount').value.trim() || '/', token: $('#cfOlToken').value.trim(), username: $('#cfUser').value.trim(), password: $('#cfPass').value, dirPassword: $('#cfDirPass').value };
    else if (type === 'github') config = { token: $('#cfGhToken').value.trim(), repo: $('#cfGhRepo').value.trim(), branch: $('#cfGhBranch').value.trim() || 'main', prefix: $('#cfPrefix').value.trim() };
    else if (type === 'telegram') config = { botToken: $('#cfBotToken').value.trim(), chatId: $('#cfChatId').value.trim(), apiBase: $('#cfApiBase').value.trim() };
    else if (type === 'webdav') config = { url: $('#cfUrl').value.trim(), username: $('#cfUser').value.trim(), password: $('#cfPass').value, basePath: $('#cfBasePath').value.trim() };
    else if (type === 'huggingface') config = { token: $('#cfHfToken').value.trim(), repo: $('#cfHfRepo').value.trim(), repoType: $('#cfHfType').value, isPrivate: $('#cfHfPrivate').checked, branch: $('#cfHfBranch').value.trim() || 'main', prefix: $('#cfPrefix').value.trim(), apiBase: $('#cfApiBase').value.trim() };
    config.quotaGb = Math.max(0, Number($('#chQuota').value) || 0);
    config.keepOriginalName = $('#chKeepOrigName').checked;
    config.hideFiles = $('#chHideFiles').checked;
    try {
      const payload = { name: $('#chName').value.trim(), config, is_default: $('#chDef').checked };
      if (isEdit) {
        await api('/api/admin/channels/' + existing.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        toast('渠道已更新');
      } else {
        await api('/api/admin/channels', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, type }) });
        toast('渠道已添加');
      }
      closeModal(); await boot(false); loadProfile();
    } catch (e) { toast(e.message); }
  };
}

window.testChan = async (id) => {
  try { const r = await api('/api/admin/channels/' + id + '/test', { method: 'POST' }); toast(r.message || '连接正常'); } catch (e) { toast(e.message); }
};
window.editChanQuota = async (id, currentGb) => {
  const input = prompt('设置该渠道容量上限（单位：GB，填 0 表示不限）：', String(currentGb || 0));
  if (input === null) return;
  const quotaGb = Math.max(0, Number(input) || 0);
  try {
    await api('/api/admin/channels/' + id, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: { quotaGb } })
    });
    toast('容量设置已更新');
    loadProfile();
  } catch (e) { toast(e.message); }
};
window.setDefaultChan = async (id) => {
  try { await api('/api/admin/channels/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_default: true }) }); toast('已设为默认'); await boot(false); loadAdmin(); } catch (e) { toast(e.message); }
};
window.toggleChan = async (id, enabled) => {
  try { await api('/api/admin/channels/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) }); toast('状态已更新'); await boot(false); loadAdmin(); } catch (e) { toast(e.message); }
};
window.delChan = async (id) => {
  if (!confirm('确认删除此存储渠道？')) return;
  try { await api('/api/admin/channels/' + id, { method: 'DELETE' }); toast('已删除'); await boot(false); loadAdmin(); } catch (e) { toast(e.message); }
};
window.openSyncChannelModal = async (id, name, type) => {
  try {
    const data = await api('/api/folders/all');
    const all = data.folders || [];
    const byId = new Map(all.map((f) => [f.id, f]));
    const fullPath = (f) => {
      const parts = [f.name];
      let p = f.parent_id, g = 0;
      while (p && byId.has(p) && g++ < 20) {
        const pf = byId.get(p);
        parts.unshift(pf.name);
        p = pf.parent_id;
      }
      return parts.join(' / ');
    };
    const opts = ['<option value="">/ 根目录</option>'].concat(
      all.map((f) => \`<option value="\${f.id}">📁 \${esc(fullPath(f))}</option>\`)
    ).join('');
    openModal(\`
      <h3 style="margin:0 0 10px">🔄 同步导入原有文件：\${esc(name)}</h3>
      <p class="muted" style="margin:0 0 12px">扫描「\${esc(name)}」[\${esc(type.toUpperCase())}] 中已有的文件并导入本云盘（保留原目录结构，已导入的文件会自动跳过，不改动远端文件）。</p>
      <label>导入到目标文件夹</label>
      <select id="syncTargetFolder">\${opts}</select>
      <div id="syncMsg" class="muted" style="margin-top:10px"></div>
      <div class="row" style="margin-top:16px;justify-content:flex-end">
        <button class="btn btn-ghost" onclick="closeModal()">取消</button>
        <button class="btn" id="syncRunBtn">开始同步导入</button>
      </div>
    \`);
    $('#syncRunBtn').onclick = async () => {
      const btn = $('#syncRunBtn');
      const msgEl = $('#syncMsg');
      const fv = $('#syncTargetFolder').value;
      btn.disabled = true; btn.textContent = '扫描导入中...';
      if (msgEl) msgEl.textContent = '正在扫描远端目录，请稍候...';
      try {
        const r = await api('/api/admin/channels/' + id + '/sync', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder_id: fv ? Number(fv) : null })
        });
        closeModal();
        toast(\`同步完成：新增 \${r.imported_files} 个文件、\${r.created_folders} 个目录，跳过 \${r.skipped_files} 个\${r.pruned_files ? \`，清理远端已删 \${r.pruned_files} 个\` : ''}\`);
        loadProfile();
      } catch (e) {
        if (msgEl) msgEl.textContent = '同步失败：' + e.message;
        toast(e.message);
        btn.disabled = false; btn.textContent = '开始同步导入';
      }
    };
  } catch (e) { toast(e.message); }
};
window.unimportChan = async (id, name, count) => {
  if (!confirm(\`确认取消导入「\${name}」的 \${count} 个原有文件？\\n（仅移除本云盘中的文件记录及空导入目录，不会删除网盘/存储中的原文件！）\`)) return;
  try {
    const r = await api('/api/admin/channels/' + id + '/unimport', { method: 'POST' });
    toast(\`已取消导入 \${r.removed_files} 个文件、清理 \${r.removed_folders} 个空目录\`);
    loadProfile();
  } catch (e) { toast(e.message); }
};

window.openAddUserModal = () => {
  openModal(\`
    <h3 style="margin:0 0 10px">新增用户</h3>
    <label>用户名</label><input id="nuName">
    <label>密码（至少 6 位）</label><input id="nuPass" type="password">
    <label>角色</label><select id="nuRole"><option value="user">普通用户</option><option value="admin">管理员</option></select>
    <div class="row" style="margin-top:16px;justify-content:flex-end">
      <button class="btn btn-ghost" onclick="closeModal()">取消</button>
      <button class="btn" id="nuSave">创建</button>
    </div>
  \`);
  $('#nuSave').onclick = async () => {
    try {
      await api('/api/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: $('#nuName').value.trim(), password: $('#nuPass').value, role: $('#nuRole').value }) });
      closeModal(); toast('用户已创建'); loadAdmin();
    } catch (e) { toast(e.message); }
  };
};
window.openAdminResetPwdModal = (id, username) => {
  openModal(\`
    <h3 style="margin:0 0 10px">🔑 重置用户密码：\${esc(username)}</h3>
    <p class="muted" style="margin:0 0 10px">该用户未绑定邮箱，管理员可直接为其设置新密码。</p>
    <label>新密码（至少 6 位）</label>
    <input id="arpNew" type="password" minlength="6" placeholder="请输入新密码">
    <label>确认新密码</label>
    <input id="arpNew2" type="password" minlength="6" placeholder="请再次输入新密码">
    <div class="row" style="margin-top:16px;justify-content:flex-end">
      <button class="btn btn-ghost" onclick="closeModal()">取消</button>
      <button class="btn" id="arpSave">确认重置</button>
    </div>
  \`);
  $('#arpSave').onclick = async () => {
    const p1 = $('#arpNew').value, p2 = $('#arpNew2').value;
    if (p1.length < 6) return toast('新密码长度至少 6 位');
    if (p1 !== p2) return toast('两次输入的密码不一致');
    try {
      await api('/api/admin/users/' + id + '/reset-password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_password: p1 })
      });
      closeModal();
      toast('密码已重置');
    } catch (e) { toast(e.message); }
  };
};

window.genUserEmailResetLink = async (id, username, email) => {
  try {
    const r = await api('/api/admin/users/' + id + '/email-reset-link', { method: 'POST' });
    const fullUrl = location.origin + r.reset_url;
    openModal(\`
      <h3 style="margin:0 0 10px">🔗 已生成重置邮箱链接</h3>
      <p class="muted" style="margin:0 0 12px">用户：<strong>\${esc(username)}</strong>（原邮箱：\${esc(email)}）<br>请将下方一次性链接发送给该用户，用户打开链接并验证<strong>当前登录密码</strong>后即可更换新邮箱。有效期至：\${esc(r.expires_at)} (UTC)</p>
      <div class="stat" style="word-break:break-all;font-size:13px"><a href="\${fullUrl}" target="_blank">\${esc(fullUrl)}</a></div>
      <div class="row" style="margin-top:16px;justify-content:flex-end">
        <button class="btn btn-ghost" onclick="closeModal()">关闭</button>
        <button class="btn" onclick="copyText('\${esc(fullUrl)}')">复制链接</button>
      </div>
    \`);
    toast('重置邮箱链接已生成');
  } catch (e) { toast(e.message); }
};

window.toggleUser = async (id, enabled) => {
  try { await api('/api/admin/users/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) }); toast('已更新'); loadAdmin(); } catch (e) { toast(e.message); }
};
window.delUser = async (id) => {
  if (!confirm('确认删除此用户？')) return;
  try { await api('/api/admin/users/' + id, { method: 'DELETE' }); toast('已删除'); loadAdmin(); } catch (e) { toast(e.message); }
};
window.regenToken = async () => {
  if (!confirm('重新生成后旧 Token 将失效，确认继续？')) return;
  try { await api('/api/admin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ regen_token: true }) }); toast('已生成新 Token'); loadAdmin(); } catch (e) { toast(e.message); }
};

window.switchView = (v) => {
  S.view = v;
  if (v === 'drive') loadDrive();
  else if (v === 'transfers') loadTransfers();
  else if (v === 'shares') loadShares();
  else if (v === 'profile') loadProfile();
};
window.doLogout = async () => {
  await api('/api/auth/logout', { method: 'POST' });
  S.user = null;
  renderLogin();
};

async function boot(render = true) {
  const shareMatch = location.pathname.match(/^\\/s\\/([A-Za-z0-9_-]+)$/);
  if (shareMatch) return renderPublicShare(shareMatch[1]);
  const resetEmailMatch = location.pathname.match(/^\\/reset-email\\/([a-fA-F0-9]{16,64})$/);
  if (resetEmailMatch) return renderResetEmailPage(resetEmailMatch[1]);
  const me = await api('/api/auth/me');
  S.siteTitle = me.site_title || S.siteTitle;
  document.title = S.siteTitle;
  if (!me.authenticated) return renderLogin();
  S.user = me.user;
  S.channels = me.channels || [];
  S.editableExt = me.editable_ext || [];
  S.onedriveChunkMb = me.onedrive_chunk_mb || 30;
  S.copyChunkMb = me.copy_chunk_mb || 10;
  if (render) switchView(S.view);
}
boot();
</script>
</body>
</html>`;
}
