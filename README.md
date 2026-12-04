# Cloudflare-File 私有云盘系统

基于 **Cloudflare Workers + D1 + 多渠道存储** 构建的轻量级私有云盘系统：
- 参考 [EdgeStash](https://github.com/hhy-2021/EdgeStash)：紫蓝色渐变现代 UI、目录管理、在线预览（图片/音视频/PDF/JSON/Markdown/文本）、多用户权限、带密码/有效期/统计的文件分享。
- 参考 [CloudFlare-ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed)：元数据与文件存储解耦，支持 **Cloudflare R2**、**Telegram Bot**、**S3 兼容存储（AWS/MinIO/B2/OSS 等，纯 Web Crypto SigV4）**、**WebDAV** 多渠道自由切换与管理。
- 完整兼容原 `update-file` 项目的 `/api.php` 上传、列表、下载、删除接口以及 `/file/<saved_name>` 直链访问。

## 快速部署

### 1. 安装依赖
```bash
npm install
```

### 2. 创建 Cloudflare D1 数据库与 R2 存储桶
```bash
npx wrangler d1 create cloudflare-file-db
npx wrangler r2 bucket create cloudflare-file-bucket
```
将输出中的 `database_id` 填入 [wrangler.toml](wrangler.toml)。

### 3. 初始化数据库表（可选，首次请求也会自动初始化）
```bash
npm run db:init:remote
```

### 4. 配置生产密钥并部署
```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
npm run deploy
```

本地开发调试：
```bash
npm run dev
```

## 多渠道存储配置

登录管理员后台 → **管理后台 → 存储渠道 → 新增存储渠道**：
- **Cloudflare R2**：直接使用 `wrangler.toml` 中绑定的 `R2_BUCKET`，可配置对象键前缀（如 `uploads`）。
- **Telegram Bot**：填写 `Bot Token`、`Chat ID`（频道或群组 ID，如 `-100...`），可选自定义 API 反代地址。
- **S3 兼容存储**：填写 `Endpoint`、`Bucket`、`Region`、`Access Key ID`、`Secret Access Key`。
- **WebDAV**：填写 `WebDAV URL`、`用户名`、`密码` 与基础目录。

上传时可自由选择存储渠道，下载和删除会自动根据文件元数据路由到对应的存储渠道。

## `update-file` 兼容 API (`/api.php`)

支持 3 种鉴权方式：`Authorization: Bearer <TOKEN>`、`X-API-Token: <TOKEN>` 或 `?token=<TOKEN>`（也可在 POST 表单中传 `token`）。Token 可在管理后台的 **API 与系统设置** 中查看或重新生成。

```bash
# 上传文件（可选 -F "channel_id=1" 指定渠道，-F "folder_id=1" 指定目录）
curl -X POST "https://your-worker.workers.dev/api.php" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -F "file=@./demo.png"

# 文件列表
curl "https://your-worker.workers.dev/api.php?action=list&limit=50&offset=0" \
  -H "Authorization: Bearer YOUR_TOKEN"

# 下载文件（按 id 或 name）
curl -OJ "https://your-worker.workers.dev/api.php?action=download&id=1" \
  -H "Authorization: Bearer YOUR_TOKEN"

# 直链访问
curl "https://your-worker.workers.dev/file/<saved_name>"

# 删除文件
curl -X DELETE "https://your-worker.workers.dev/api.php?id=1" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

## 运行测试
```bash
npm test
```
