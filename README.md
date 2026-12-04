# Cloudflare-File 私有云盘系统

基于 **Cloudflare Workers + D1 + 多渠道存储** 构建的轻量级私有云盘系统：
- 参考 [EdgeStash](https://github.com/hhy-2021/EdgeStash)：紫蓝色渐变现代 UI、目录与面包屑管理、在线预览（图片 / 音视频 / PDF / JSON / Markdown / 纯文本）、多用户权限、带密码 / 有效期 / 浏览下载统计的文件分享。
- 参考 [CloudFlare-ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed)：元数据与文件存储解耦，支持 **Cloudflare R2**、**Telegram Bot**、**S3 兼容存储（AWS / MinIO / B2 / 阿里云 OSS 等，纯 Web Crypto SigV4）**、**WebDAV** 多渠道自由切换与管理。
- 完整兼容原 `update-file` 项目的 `/api.php` 上传、列表、下载、删除接口以及 `/file/<saved_name>` 直链访问。

---

## 详细部署步骤（Cloudflare Workers）

提供两种部署方式：**方式一（本地 Wrangler CLI，推荐）** 和 **方式二（GitHub + Cloudflare Dashboard 自动部署）**。

> **Windows PowerShell 提示**：如果执行 `npm` / `npx` 提示「禁止运行脚本」，将下方命令中的 `npm` / `npx` 替换为 `npm.cmd` / `npx.cmd` 即可。

### 方式一：本地 Wrangler CLI 一键部署（推荐）

#### 1. 准备环境与安装依赖
确保本机已安装 Node.js（推荐 18+），进入项目目录安装依赖：
```bash
cd Cloudflare-File
npm install
```

#### 2. 登录 Cloudflare 账号
```bash
npx wrangler login
```
浏览器会自动打开 Cloudflare 授权页面，点击 **Allow** 完成授权。

#### 3. 创建 D1 数据库与 R2 存储桶
```bash
# 创建 D1 数据库（必选，用于存储用户、文件元数据、分享链接、渠道与 API 设置）
npx wrangler d1 create cloudflare-file-db

# 创建 R2 存储桶（可选，作为默认存储渠道）
npx wrangler r2 bucket create cloudflare-file-bucket
```
> **不想开通 R2（免绑卡）？**
> 开通 Cloudflare R2 需要绑定一次支付方式（免费额度每月 10 GB 存储、免流出流量费）。如果不想开通 R2，可跳过创建 R2 的命令，并将 `wrangler.toml` 中的 `[[r2_buckets]]` 段注释掉；部署后登录管理后台添加 **Telegram Bot / S3 / WebDAV** 渠道并设为默认即可正常使用。

#### 4. 填写 `wrangler.toml`
将第 3 步 `d1 create` 输出的 `database_id` 填入 `wrangler.toml`：
```toml
[[d1_databases]]
binding = "DB"
database_name = "cloudflare-file-db"
database_id = "替换为你的真实 database_id"
```

#### 5. 初始化远程数据库表（可选）
首次访问 Worker 时会自动建表并初始化默认管理员和设置；也可以提前手动执行建表脚本：
```bash
npm run db:init:remote
```

#### 6. 设置生产环境密钥（重要）
不要把真实密码明文提交到 Git 仓库，请通过 `wrangler secret` 写入加密环境变量：
```bash
# 设置默认管理员（用户名默认 admin）的登录密码
npx wrangler secret put ADMIN_PASSWORD

# 设置会话签名密钥（建议输入 32 位以上随机字符串）
npx wrangler secret put SESSION_SECRET
```
> 可选：如果想固定初始 `/api.php` 的 API Token，也可以执行 `npx wrangler secret put API_TOKEN`；未设置时首次启动会自动生成随机 Token 存入 D1。

#### 7. 部署上线
```bash
npm run deploy
```
部署成功后，终端会打印访问地址（例如 `https://cloudflare-file.<你的子域>.workers.dev`）。

#### 8. 绑定自定义域名（推荐）
`*.workers.dev` 在部分地区可能访问不稳定，建议绑定自有域名：
1. 打开 **Cloudflare Dashboard → Compute (Workers) → Workers & Pages**，进入 `cloudflare-file`。
2. 切到 **Settings → Domains & Routes → Add → Custom Domain**，填入自定义域名（如 `pan.example.com`）保存即可自动签发 HTTPS 证书。

---

### 方式二：通过 GitHub + Cloudflare Dashboard 自动部署（无需修改 `wrangler.toml`）

`wrangler.toml` 默认不写死 D1/R2 ID，可直接导入 GitHub 仓库部署，再在 Cloudflare 后台添加绑定：

1. **导入仓库并部署**：
   - 进入 **Cloudflare Dashboard → Compute (Workers) → Workers & Pages → Create → Import a repository**，选择你的 GitHub 仓库。
   - Deploy command 保持为 `npx wrangler deploy`，点击 **Save and Deploy**。
2. **创建并绑定 D1 / R2**：
   - 先在 **Storage & Databases → D1 SQL Database** 创建数据库（如 `cloudflare-file-db`）；如使用 R2，在 **R2 Object Storage** 创建存储桶。
   - 进入刚部署好的 Worker → **Settings → Bindings → Add**：
     - 添加 **D1 database**：Variable name 填 **`D1`**（同时也兼容 `d1` / `DB`），选择你刚创建的 D1 数据库。
     - （可选）添加 **R2 bucket**：Variable name 填 **`R2`**（同时也兼容 `R2_BUCKET`），选择你刚创建的 R2 存储桶。
3. **配置加密环境变量**：
   - 进入该 Worker 的 **Settings → Variables and Secrets**，添加以下两项（类型选择 **Secret**）：
     - `ADMIN_PASSWORD`：管理员密码
     - `SESSION_SECRET`：32 位以上随机字符串
   - 保存后自动生效，首次访问会自动完成 D1 建表与初始化。

> **重要（防止自动部署丢失 D1/R2 绑定）**：`wrangler.toml` 已开启 `keep_vars = true`（会保留你在后台设置的环境变量与 Secret），但 Wrangler 部署机制**不会**保留未写入 `wrangler.toml` 的 D1/R2 绑定。如果你使用 GitHub 自动部署，建议取消 `wrangler.toml` 中 `[[d1_databases]]` 和 `[[r2_buckets]]` 的注释并填入真实 `database_id` / `bucket_name`（仓库可设为 Private 私有库），这样每次自动部署都不会重置绑定。

---

## 部署后首次配置

1. 打开你的访问地址，使用默认用户名 `admin` 和你设置的 `ADMIN_PASSWORD` 登录。
2. **配置多渠道存储（共支持 20 种存储渠道）**：进入 **个人中心 → ☁️ 存储渠道 → 新增存储渠道**：
   - **对象存储（OSSshelf 全系）**：
     - **Cloudflare R2**：直接使用绑定的 `R2`，支持 >100 MB 大文件自动分片上传。
     - **阿里云 OSS / 腾讯云 COS / 华为云 OBS**：内置 Virtual-Hosted 风格 S3 SigV4 签名。
     - **Backblaze B2 / MinIO / Amazon S3 及自定义 S3**：支持 Path-Style 与 Virtual-Hosted 自由切换。
   - **主流网盘（OpenList 生态）**：
     - **Microsoft OneDrive**：支持国际版与世纪互联（Graph API v1.0，>4 MB 自动走 Upload Session）。
     - **Google Drive**：Drive API v3，支持指定父目录 ID。
     - **Yandex 云盘**：官方 Yandex.Disk REST API v1（OAuth Token，测试自动返回已用/总空间）。
     - **阿里云盘 Open**：兼容 OpenList Refresh Token 刷新，支持资源库 / 备份盘。
     - **光鸭云盘**：支持 Access Token / Refresh Token + Client ID。
     - **中国联通云盘（沃盘）**：支持 `pan.wo.cn` Access Token 挂载。
     - **电信天翼云盘**：支持 `cloud.189.cn` Cookie 挂载。
     - **中国移动云盘（139）**：支持 `personal_new` Authorization（Basic）挂载。
     - **OpenList / AList 网关**：连接你部署的 OpenList / OpenList-Worker，一键接入百度网盘、夸克网盘、115、123、PikPak 等 40+ 网盘。
   - **社区与协议存储**：
     - **Hugging Face**：默认私有库 + 404 自动创建仓库 + >20 MB 自动走 LFS 分片流式上传（支持 >100 MB 大文件）。
     - **GitHub 仓库存储**：Contents API，适合轻量文件免费托管。
     - **Telegram Bot**：填写 `Bot Token` 与 `Chat ID`。
     - **WebDAV**：支持坚果云、Nextcloud、AList WebDAV 等。
   - 添加后可点击 **测试** 验证连通性、点击 **编辑** 修改参数与容量上限，并点击 **设为默认** 指定默认上传渠道。
3. **管理用户与分享**：可在后台新增普通用户、禁用账号，或在「分享管理」中查看浏览/下载次数与撤销分享链接。

---

## `update-file` 兼容 API (`/api.php`)

登录管理后台 → **API 与系统设置** 可开关接口、查看/重新生成 **API Token**、设置允许后缀与单文件大小上限。

支持 3 种鉴权方式：`Authorization: Bearer <TOKEN>`、`X-API-Token: <TOKEN>` 或 `?token=<TOKEN>`（POST 表单也支持 `token` 字段）。

```bash
# 1. 上传文件（可选 -F "channel_id=1" 指定存储渠道，-F "folder_id=1" 指定目录）
curl -X POST "https://your-domain.com/api.php" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -F "file=@./demo.png"

# 2. 获取文件列表
curl "https://your-domain.com/api.php?action=list&limit=50&offset=0" \
  -H "Authorization: Bearer YOUR_TOKEN"

# 3. 下载文件（按 id 或 saved_name）
curl -OJ "https://your-domain.com/api.php?action=download&id=1" \
  -H "Authorization: Bearer YOUR_TOKEN"

# 4. 直链访问
curl "https://your-domain.com/file/<saved_name>"

# 5. 删除文件（同步删除对应存储渠道中的文件与数据库记录）
curl -X DELETE "https://your-domain.com/api.php?id=1" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

---

## 本地开发与测试

```bash
# 初始化本地 D1 数据库并启动开发服务器
npm run db:init
npm run dev

# 运行自动化集成测试（基于 Node 内置 SQLite，无需连网）
npm test
```

## 注意事项与平台限制
- **Cloudflare Workers 请求体限制**：免费版单次请求最大 100 MB（付费版按套餐提升），大文件上传受此限制。
- **Telegram Bot API 限制**：官方 Bot API 单文件上传上限 50 MB，且超过 48 小时的消息 Telegram 不允许 Bot 远程删除（删除文件时会清理本地元数据并忽略远程删除错误）。
- **默认管理员账号**：仅在数据库 `users` 表没有任何管理员时自动创建；如需修改管理员密码，可直接在管理后台操作或在 D1 中更新。
