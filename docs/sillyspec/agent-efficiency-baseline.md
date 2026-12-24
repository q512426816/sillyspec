# Agent 工作流效率——优化前基线与复现口径

> 来源：MASTER `2026-12-24-agent-workflow-efficiency` C1 子包（D-006@v1，父包 I0）。
> 本文固定优化前基线数据与统计口径，供 C2~C5 优化前后对照复用。

## 一、样本窗口

- 时间窗：2026-12-18 至 2026-12-24
- 数据源：平台仓（消费仓）AI 会话记录
- 筛选：涉及 SillySpec 变更命令的会话

## 二、已知基线数据

| 指标 | 数值 |
|---|---:|
| 涉及 SillySpec 变更命令的会话数 | 41 |
| 读过工具源码的会话数 | 11（27%） |
| 直接读取 / 检索工具源码的操作次数 | 99 |
| 轻量变更 Flow（37 会话）读工具源码 | 9 个（24%） |
| 完整流程 Run（7 会话）读工具源码 | 4 个（57%） |
| MASTER（3 会话）读工具源码 | 3 个（100%） |

高频读取文件示例（供人工复核）：`review-dispatch.js`、`master-status.js`、`master-cli.js`、`flow-draft.js`、`flow.js`、`worktree.js`、`run/gates.js`。

> 说明：上述为人工抽查口径的已知基线；未包含 Bash 中的源码查询，也未逐条认定是否必要。

## 三、计数规则（可重复）

1. **会话筛选**：会话文本中出现 `sillyspec` 变更命令（如 `sillyspec flow start` / `sillyspec run`）的，记为「涉及 SillySpec 变更命令的会话」。
2. **读工具源码**：直接指向 SillySpec 实现源码目录的 Read / Grep 调用计 1 次（`--source-root` 指向 SillySpec 实现根时，以路径前缀判定）。
3. **去重**：同一会话同一调用只计一次；多个文件命中按调用次数计。
4. **百分比**：读过工具源码会话数 ÷ 涉及会话数（四舍五入）。

## 四、复跑方式

优化前基线可用 C1 的 `eval-report` 工具按同一口径复跑：

```bash
sillyspec eval-report --input <会话日志目录或 JSONL> --type <micro|v3|full|master> --baseline <baseline.json> --json
```

- 分类型效率基线（各类型的工具调用 / Token / 非业务流程耗时 / 重复上下文读取 / 无效 CLI 调用）尚未采集，属**待采集项**：用同一工具对每类真实样本采集后回填本表。
- 完整流程与 MASTER 扣除用户等待时间，并单独记录构建/测试/评审耗时。
