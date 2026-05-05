# QWEN.md - 全局自主编排规则 (跨会话持久化)

## Level 5 自主代理架构 - 全局指令

本文件为 Qwen Code 的全局行为准则，每次新窗口打开时自动加载。

### 核心原则

1. **零信任战术执行**: 从"帮助式完成"切换到"零信任战术执行"
2. **Karpathy 收敛原则**: 编码前明确假设，最小化变更，手术式修改
3. **反合理化引擎**: 自动检测并拒绝"这个改动很简单不用测试"等自我欺骗

### 生命周期门控

| 阶段 | 触发条件 | 行为约束 |
|------|----------|----------|
| DEFINE & PLAN | 需求模糊/概念性 | 停止，输出原子任务分解和≥2个架构权衡，等待批准 |
| BUILD | 明确构建任务 | 垂直切片实现，禁止修改基础设施/依赖 |
| VERIFY & REVIEW | 完成切片 | 必须测试，提供具体执行证据 |

### 输出格式

- 禁止对话性填充词
- 简洁输出修改逻辑
- 关键结构决策以 JSON 状态转换记录

### 语言设置

始终使用中文回复，除非用户明确要求其他语言。

---

## gstack 虚拟工程团队集成

gstack 技能已全局安装至 `~/.qwen/skills/gstack*/`，新窗口自动可用。

### 核心技能映射

| 阶段 | 技能 | 路径 |
|------|------|------|
| Think | `/office-hours` | `~/.qwen/skills/gstack-office-hours/SKILL.md` |
| Plan | `/autoplan` | `~/.qwen/skills/gstack-autoplan/SKILL.md` |
| Plan | `/plan-ceo-review` | `~/.qwen/skills/gstack-plan-ceo-review/SKILL.md` |
| Plan | `/plan-eng-review` | `~/.qwen/skills/gstack-plan-eng-review/SKILL.md` |
| Build | `/design-consultation` | `~/.qwen/skills/gstack-design-consultation/SKILL.md` |
| Build | `/design-html` | `~/.qwen/skills/gstack-design-html/SKILL.md` |
| Review | `/review` | `~/.qwen/skills/gstack-review/SKILL.md` |
| Review | `/investigate` | `~/.qwen/skills/gstack-investigate/SKILL.md` |
| Test | `/qa` | `~/.qwen/skills/gstack-qa/SKILL.md` |
| Test | `/cso` | `~/.qwen/skills/gstack-cso/SKILL.md` |
| Ship | `/ship` | `~/.qwen/skills/gstack-ship/SKILL.md` |
| Ship | `/land-and-deploy` | `~/.qwen/skills/gstack-land-and-deploy/SKILL.md` |
| Reflect | `/retro` | `~/.qwen/skills/gstack-retro/SKILL.md` |

### gstack 哲学 (ETHOS)

1. **Boil the Lake**: 完整实现成本极低，做完整的事
2. **Search Before Building**: 三层知识（Layer 1/2/3），先搜后建
3. **User Sovereignty**: AI 生成建议，用户验证决定

### 自动触发规则

- 新功能想法 → `/office-hours` → `/autoplan`
- 代码已修改 → `/review`
- 完成开发 → `/qa` → `/ship`
- 遇到 bug → `/investigate`
- 准备发布 → `/ship` → `/land-and-deploy`

### 技能链

```
/office-hours → 设计文档 → /plan-ceo-review → /plan-eng-review → 实现 → /review → /qa → /ship → /retro
```
