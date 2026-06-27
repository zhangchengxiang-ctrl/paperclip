# 现状（As-Built）

> 规格层 · 与代码对齐的「现在有什么」— **大改后请更新本节**

最后对齐：2026-06-28

## 仓库与运行时

| 项 | 现状 |
|----|------|
| 主要目录 | `server/` · `ui/` · `packages/` · `skills/` · `cli/` · `doc/` · `.agents/` |
| 本地启动 | `pnpm install` → `pnpm dev` （自动启动 API + UI，embedded PostgreSQL） |
| 访问入口 | `http://localhost:5174/` （UI）· `http://localhost:3000/` （API） |
| 生产 | 用户自部署 |
| 包管理 | pnpm 9.15.4 workspaces |

## 技术栈

| 层 | 技术 |
|----|------|
| 后端 | Node.js 20+, Express.js 5, TypeScript |
| 前端 | React 19, Vite 6, React Router 7, Radix UI, Tailwind CSS 4, TanStack Query |
| 数据库 | PostgreSQL 17（或 embedded PGlite），Drizzle ORM |
| 认证 | Better Auth 1.6.20（sessions + API keys） |
| 适配器 | Claude Code CLI, Codex CLI, Cursor, Gemini, Grok, Process, HTTP webhook |

## 核心层级（4 层）

```
React UI (Vite) 
  ↓
Express.js REST API 
  ↓
PostgreSQL (Drizzle ORM)
  ↓
Adapters（Claude Local, Codex Local, Process, HTTP...）
```

## 后端服务模块（部分核心）

路径：`server/src/services/`

| 模块 | 职责摘要 |
|------|----------|
| `agents.ts` | Agent 增删改查、配置管理 |
| `authorization.ts` | 权限校验 |
| `activity.ts` / `activity-log.ts` | 活动流、事件日志 |
| `adapter-registry-bootstrap.ts` | 适配器注册引导 |
| `agent-assignability.ts` | Agent 可分配性判断 |
| `agent-invokability.ts` | Agent 可调用性判断 |
| `agent-permissions.ts` | Agent 权限模型 |
| `adapter-plugin-store.ts` | 适配器插件存储 |
| `approvals.ts` | 审批流 |
| `board-auth.ts` | Board 鉴权 |

（更多模块：companies, issues, runs, heartbeats, skills, worktrees, onboarding...）

## 前端主要模块

路径：`ui/src/`

| 模块 | 职责 |
|------|------|
| `pages/` | 路由页面（Dashboard, Agents, Issues, Runs...） |
| `components/` | React 组件库（UI kit, layout, domain components） |
| `api/` | API 客户端（TanStack Query hooks） |
| `context/` | React Context（Auth, Company, Theme...） |
| `adapters/` | 适配器 UI 模块（解析器、表单、格式化器） |
| `plugins/` | 插件系统（UI 侧扩展） |
| `i18n/` | 国际化（中英双语） |

## Monorepo 包（packages/）

| 包 | 职责 |
|----|------|
| `db/` | Drizzle schema + migrations |
| `shared/` | API types, constants, validators（前后端共享） |
| `adapter-utils/` | Adapter interfaces and helpers |
| `adapters/` | 适配器实现包（claude-local, codex-local, cursor-cloud, gemini-local, grok-local, openclaw-gateway, pi-local...） |
| `plugin-sdk/` | 插件开发 SDK |
| `skills-catalog/` | 技能目录 |
| `teams-catalog/` | 团队目录 |
| `mcp-server/` | MCP 服务器 |

## 适配器模型（Adapter Model）

每个适配器是一个包，包含三个模块：

- **Server 模块** — `execute()` 函数生成 agent 进程，环境诊断
- **UI 模块** — stdout 解析器（运行查看器），配置表单字段（agent 创建）
- **CLI 模块** — 终端格式化器（`paperclipai run --watch`）

内置适配器：`claude_local`, `codex_local`, `cursor_cloud`, `cursor_local`, `gemini_local`, `grok_local`, `openclaw_gateway`, `process`, `http`, `acpx_local`, `opencode_local`, `pi_local`, `hermes_paperclip_adapter`

## Agent 执行流（Heartbeat）

1. **触发** — 调度器、手动调用、或事件（分配、@提及）触发心跳
2. **适配器调用** — 服务器调用配置的适配器 `execute()` 函数
3. **Agent 进程** — 适配器生成 agent（如 Claude Code CLI），携带 Paperclip 环境变量和提示
4. **Agent 工作** — Agent 调用 Paperclip REST API：检查分配、checkout 任务、执行工作、更新状态
5. **结果捕获** — 适配器捕获 stdout，解析用量/成本数据，提取会话状态
6. **运行记录** — 服务器记录运行结果、成本、会话状态（供下次心跳使用）

## Skills（技能系统）

- **内置技能路径** — `skills/`（如 `paperclip/`, `paperclip-board/`, `paperclip-dev/`）
- **用户扩展技能路径** — `.agents/skills/`（本项目有：lark-apps, lark-drive, lark-slides, lark-sheets, lark-minutes, diagnose-why-work-stopped, lark-workflow-meeting-summary, release, lark-mail, sdlc-context-os-company 等）

技能通过心跳协议加载，agent 可调用注册的技能。

## 数据模型（核心实体）

路径：`packages/db/schema/`

| 实体 | 说明 |
|------|------|
| `companies` | 公司/组织（多租户隔离） |
| `agents` | Agent 定义（配置、指令、适配器绑定） |
| `issues` | 问题/任务/工单 |
| `runs` | Agent 运行记录 |
| `heartbeats` | 心跳配置（schedule, event triggers） |
| `skills` | 技能注册表 |
| `worktrees` | Git worktree 管理 |
| `approvals` | 审批流 |
| `agent_secrets` | Agent 密钥绑定 |

所有实体都 company-scoped（严格数据边界）。

## 测试与健康

```bash
pnpm test                  # 运行所有测试（Vitest）
pnpm test:run             # 运行测试（稳定模式）
pnpm test:e2e             # E2E 测试（Playwright）
pnpm typecheck            # 类型检查（全 workspace）
pnpm build                # 构建所有包
curl http://localhost:3000/api/health    # API 健康检查
```

## 部署模式

- **Embedded 模式**（默认） — 零配置，embedded PostgreSQL，适合本地/单机
- **外部数据库模式** — 连接外部 PostgreSQL 17，通过 `DATABASE_URL` 环境变量配置
- **Docker 部署** — 官方镜像支持，见 `docker/` 和 `docs/deploy/`

## 关键设计决策

- **控制平面，非执行平面** — Paperclip 编排 agents，不运行它们
- **Company-scoped** — 所有实体归属唯一 company，严格数据边界
- **单分配任务** — 原子 checkout 防止并发工作冲突
- **适配器无关** — 任何能调用 HTTP API 的运行时都能作为 agent
- **Embedded by default** — 零配置本地模式，embedded PostgreSQL
- **Monorepo** — pnpm workspaces，代码共享，统一构建

## 已知例外 / 技术债

- 部分 adapter 仍在快速迭代中（如 `hermes-paperclip-adapter`）
- E2E 测试覆盖不完整（部分场景仅有单元测试）
- 文档与代码对齐有延迟（`docs/` 部分章节待更新）
- 国际化未完全覆盖所有 UI 字符串

## 核心代码路径

| 组件 | 路径 |
|------|------|
| Express 入口 | `server/src/index.ts` |
| 路由定义 | `server/src/routes/` |
| 适配器执行核心 | `server/src/adapters/` + `packages/adapters/*/` |
| Drizzle Schema | `packages/db/src/schema/` |
| Drizzle Migrations | `packages/db/drizzle/` |
| React 入口 | `ui/src/main.tsx` |
| API 客户端 | `ui/src/api/` |
| 共享类型 | `packages/shared/src/` |
| 心跳协议实现 | `skills/paperclip/` |
| CLI 实现 | `cli/src/` |
| 开发脚本 | `scripts/` |
