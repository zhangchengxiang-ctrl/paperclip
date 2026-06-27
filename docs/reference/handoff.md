# 会话交接（Handoff）

> 当前会话结束时，如何把工作移交给下一个 agent 或下一轮会话

## 何时需要交接

- Agent 完成当前任务包，需要路由到下一个 agent
- 长会话上下文即将耗尽，需要压缩后继续
- 发现问题超出当前 agent 能力边界，需要专家介入
- 任务被阻塞，需要人类决策或其他 agent 先行完成前置工作

## 交接清单

在会话结束前，确保以下信息已记录：

### 1. 工作成果（Work Products）

- [ ] 关键产物文件已写入正确路径（代码 repo 或 `runtime/projects/<slug>/`）
- [ ] 产物已通过 API 登记为 issue documents（`PUT /api/issues/<id>/documents/<key>`）
- [ ] 测试/验证结果已记录

### 2. 上下文沉淀

- [ ] 重要决策已记录到 `runtime/projects/<slug>/decisions/ADR-YYYYMMDD-<slug>.md`
- [ ] 经验教训已沉淀到 `runtime/knowledge-base/lessons/`
- [ ] 技术债/风险已登记到相关台账

### 3. 状态同步

- [ ] Issue 状态已更新（进度、标签、assignee）
- [ ] 控制平面实体已同步（project status, goal progress, milestone...）
- [ ] 运行记录已完整（run logs, cost, session state）

### 4. 交接说明

在 issue 最后一条评论中写明：

```markdown
## 交接 @<下游Agent>

**已完成**：
- 项目 X 上下文包已建立（`runtime/projects/<slug>/`）
- 可验证基线已建立（测试通过，本地可运行）
- 关键决策 3 条已记录（ADR-001/002/003）

**下一步**：
- 拆分首个里程碑任务包（使用 @TaskBrief）
- 关联 goal `<goal-id>`
- 优先处理技术债清单中的第 1、3 项

**待确认决策**：
- 是否采用 Redis 作为缓存层（需 Product 确认预算）
- 数据库迁移策略：零停机 vs 维护窗口（需 Operations 确认）

**受阻项**（如有）：
- 无法访问生产环境（需 IT 开通 VPN 权限）

**证据**：
- 测试报告：`runtime/projects/<slug>/execution/runs/<run-id>/test-report.md`
- 架构图：已登记为 issue document `architecture-diagram`
```

## 路由规则

根据下一步工作性质，选择正确的下游 agent：

| 下一步工作 | 路由到 | 说明 |
|-----------|--------|------|
| 拆分任务包 | @TaskBrief | 把里程碑目标拆成可执行的任务包 |
| 技术决策 | @Architect | 架构设计、技术选型、方案评审 |
| 纯编码实现 | @Engineer | 按已有设计/任务包执行编码 |
| 运行事故 | @Operations | 生产问题排查、紧急修复 |
| 需求澄清/产品决策 | @Orchestrator | 回到流程编排，可能需要人类介入 |

## 交接后验证

下游 agent 接手后，应先验证：

1. 读取交接说明，确认工作范围和前置条件
2. 检查关键产物文件是否存在且完整
3. 尝试运行测试/构建，确认基线可用
4. 如发现交接信息不足或基线不可用，及时回复并 @上游Agent 补充

## 特殊情况

### 紧急交接（上下文即将耗尽）

如果会话即将被压缩：

1. 立即写出当前工作状态快照到 `runtime/projects/<slug>/execution/status.md`
2. 把未完成的工作拆成 subtasks，在 issue 中创建 checklist
3. 在评论中写明"因上下文压缩，工作未完成，下轮继续"

### 跨项目交接

如果工作涉及多个项目（如共享库变更影响下游）：

1. 在每个受影响项目的 `runtime/projects/<slug>/background/dependencies.md` 中记录依赖变更
2. 通知相关项目 lead（通过 issue mention 或 API 创建通知）
3. 交接说明中列出所有受影响项目

## 反模式（不要这样做）

❌ 不写交接说明，假设下游 agent "自己会看代码"
❌ 只写"已完成"，不写"下一步"和"待确认"
❌ 产物文件路径错误（写到代码 repo 而非 runtime/）
❌ 关键决策只存在于聊天记录，没沉淀到文档
❌ 受阻项不说明清楚"谁来解、解什么"

## 交接质量自检

发出交接前，问自己：

- 如果我是下游 agent，看到这条交接能否立即开始工作？
- 关键产物的位置是否明确（绝对路径或 API document key）？
- 待确认决策是否说明了决策主体（谁来拍板）？
- 受阻项是否说明了解阻路径（需要谁做什么）？

如果任一问题答案是"否"，补充信息后再发出。
