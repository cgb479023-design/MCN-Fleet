# Claude Code + Ollama 配置说明

## 问题
在 VS Code 中使用 Claude Code 扩展时，总是提示需要认证，但命令行直接运行 `ollama launch claude --model gemma4:31b-cloud` 可以正常工作。

## 解决方案

### 方式一：使用启动脚本（推荐）

双击运行 `launch-vscode-with-ollama.bat`，该脚本会：
1. 设置必要的环境变量
2. 检查 Ollama 服务是否运行
3. 启动 VS Code

### 方式二：手动配置环境变量

在 VS Code 终端中运行以下命令：
```cmd
set ANTHROPIC_BASE_URL=http://localhost:11434/v1
set ANTHROPIC_API_KEY=ollama
```

### 方式三：修改系统环境变量（永久生效）

1. 按 `Win + R`，输入 `sysdm.cpl`
2. 点击"高级"选项卡 -> "环境变量"
3. 添加以下系统变量：
   - `ANTHROPIC_BASE_URL` = `http://localhost:11434/v1`
   - `ANTHROPIC_API_KEY` = `ollama`
4. 重启 VS Code

## 配置文件说明

### `.env` 文件
包含 Claude Code 连接 Ollama 所需的环境变量。

### `.vscode/settings.json`
VS Code 工作区设置，配置 Claude Code 扩展使用 Ollama。

## 常见问题

### Q: Ollama 服务未运行
A: 运行 `ollama serve` 启动 Ollama 服务

### Q: 仍然提示认证错误
A: 确保环境变量已正确设置，重启 VS Code

### Q: 模型连接失败
A: 检查 Ollama 配置是否正确指向云端服务

## 验证配置

在 VS Code 终端运行：
```cmd
echo %ANTHROPIC_BASE_URL%
echo %ANTHROPIC_API_KEY%
```

应显示：
```
http://localhost:11434/v1
ollama
```
