# MatrixUploader 真实环境自动验证 - 环境准备清单

## 📋 需要你配合完成的环境配置

### 1️⃣ YouTube 账号登录状态 ⚠️ **必需**

MatrixUploader 需要已登录的 YouTube Studio 会话才能执行上传。

**需要你做**：
- [ ] 提供已登录 YouTube 的浏览器 Profile 路径，或者
- [ ] 允许我启动浏览器后手动登录一次（我会保存 cookies 供后续使用）

**验证命令**：
```powershell
# 检查是否已有登录态的 profile
Test-Path ".playwright-fleet"
```

---

### 2️⃣ 测试视频文件 ✅ **已就绪**

项目已包含 3 个测试视频：
```
✅ assets/dummy_vids_export.mp4
✅ assets/real_video.mp4  
✅ workspace/apex_asset.mp4
```

**我会使用**: `assets/real_video.mp4`（最接近真实场景）

---

### 3️⃣ 环境变量配置 ⚠️ **需要你确认**

创建 `.env` 文件（基于 `.env.example`），用于验证模式：

```env
# 验证模式配置
HEADLESS=false                    # 显示浏览器窗口，方便观察
E2E_REAL_MODE=false               # 关闭严格真实模式（允许降级）
E2E_REAL_MODE_DEGRADED=true       # 启用降级模式（Ghost URL 容错）
E2E_SKIP_PHYSICAL_UPLOAD=false    # 不跳过物理上传（真实测试）
E2E_ALLOW_GHOST_UPLOAD=true       # 允许 Ghost URL 作为后备

# Playwright 配置
PLAYWRIGHT_MAX_RETRIES=3
PLAYWRIGHT_TIMEOUT=30000
PLAYWRIGHT_NAV_TIMEOUT=60000

# 日志
LOG_FILE=system.log
```

**需要你做**：
- [ ] 确认是否已有 `.env` 文件
- [ ] 如果没有，我可以直接创建上述配置

---

### 4️⃣ Playwright 浏览器安装 ⚠️ **需要检查**

**验证命令**：
```powershell
# 检查 Playwright 浏览器是否已安装
npx playwright install --dry-run
```

**如果未安装，需要执行**：
```powershell
npx playwright install chromium
```

---

### 5️⃣ 项目依赖安装 ⚠️ **需要检查**

**验证命令**：
```powershell
# 检查 node_modules 是否存在
Test-Path "node_modules"
```

**如果不存在，需要执行**：
```powershell
npm install
```

---

### 6️⃣ 代理服务状态 ℹ️ **可选**

MatrixUploader 支持 TUN 模式（无需代理）和代理池模式。

**需要你做**：
- [ ] 确认是否使用系统 TUN 模式（推荐，无需配置）
- [ ] 或提供代理服务器地址（如果使用代理池）

---

### 7️⃣ 测试频道 ID ⚠️ **必需**

MatrixUploader 需要有效的 YouTube 频道 ID 来创建 Profile。

**需要你做**：
- [ ] 提供一个 YouTube 频道 ID（格式：`UCxxxxxxxxxxxxxxxxxxxxxx`）
- [ ] 或使用默认测试 ID（我会创建一个新的 profile）

**获取方式**：
1. 打开 YouTube Studio: https://studio.youtube.com/
2. 查看 URL 中的 channel ID：`https://studio.youtube.com/channel/UCxxxxxx`

---

## 🤖 自动化验证脚本

我将创建以下自动化验证流程：

### 阶段 1：环境检查
```typescript
// scripts/verify_matrix_env.ts
✅ 检查 .env 配置
✅ 检查 Playwright 浏览器
✅ 检查测试视频文件
✅ 检查 node_modules
✅ 检查 profile 目录
```

### 阶段 2：浏览器启动验证
```typescript
// scripts/verify_browser_launch.ts
✅ 启动 Edge/Chrome 浏览器
✅ 加载 StealthProfile
✅ 验证反检测注入
✅ 截图保存初始状态
```

### 阶段 3：YouTube Studio 访问验证
```typescript
// scripts/verify_youtube_access.ts
✅ 导航到 studio.youtube.com
✅ 检查登录状态
✅ 提取频道信息
✅ 截图保存
```

### 阶段 4：上传流程验证（可选完整测试）
```typescript
// scripts/verify_upload_flow.ts
⚠️ 需要已登录的 YouTube 账号
✅ 触发上传对话框
✅ 注入测试视频
✅ 验证表单填充
✅ 截图保存各阶段状态
```

---

## 🚀 快速启动命令

**一键验证命令**（环境检查）：
```powershell
npx tsx scripts/verify_matrix_env.ts
```

**完整验证命令**（需要登录态）：
```powershell
# 显示浏览器窗口，手动确认登录状态后自动执行
$env:HEADLESS="false"
$env:E2E_REAL_MODE_DEGRADED="true"
npx tsx scripts/verify_upload_flow.ts
```

---

## 📊 验证输出

验证完成后会生成：
1. ✅ 验证报告：`graphify-out/MATRIX_UPLOAD_E2E_RESULT.md`
2. 📸 截图证据：`matrix_verify_*.png`
3. 📝 系统日志：`system.log`

---

## ⏱️ 预计时间

| 阶段 | 时间 | 需要你操作 |
|------|------|------------|
| 环境检查 | 30 秒 | ❌ 自动 |
| 浏览器启动 | 10 秒 | ❌ 自动 |
| YouTube 访问 | 15 秒 | ⚠️ 如需登录 |
| 上传测试 | 2-5 分钟 | ❌ 自动 |

---

## ❓ 我需要你立即确认的事项

1. **YouTube 登录状态**：是否已有登录态？还是需要我启动浏览器让你手动登录一次？
2. **频道 ID**：提供你的 YouTube 频道 ID，或使用测试 ID？
3. **代理模式**：使用 TUN 模式（无需代理）还是需要配置代理服务器？
4. **验证深度**：
   - [ ] 仅环境检查（安全，无需登录）
   - [ ] 完整上传测试（需要登录态）

**请告诉我以上 4 项的状态，我会立即开始自动化验证！**
