# A0 工具仓侧基准冻结夹具（a1527344）

> 父包 `2026-12-28-multimachine-reliability-managed` / T0（W-A0T / A0T-T0）产出。
> **只读冻结快照**：由 `a1527344e407b664aba5b17ed99cbae25b9b1ef8` 时点的 git 对象一次性导出，
> 重放不依赖 git 深历史与工作区实时状态。**勿手改本目录快照**——改则 `test/a0-baseline-fixture.test.mjs` 红。

## 来源与数字（a1527344 时点）

- 基准 commit：`a1527344e407b664aba5b17ed99cbae25b9b1ef8`
- 导出时间：2026-12-28
- FR 条目 2403 条（`.sillyspec/knowledge/fr/*.md`，24 个域文件）→ 唯一「变更名+本地编号」组合 **2400**（三组真实重号只读保留）
- 22 个模块索引（`.sillyspec/docs/sillyspec/modules/*.changelog.md` sidecar，`src/module-changelog.js` 的 `parseChangelogEntries` 解析）→ **768** 条，其中 **114** 条带历史 `ql-` 前缀
- 「数字只用于固定样本，其他仓库动态盘点」（12-14 派工讨论稿 §3.3）

## 文件

| 文件 | 内容 |
|---|---|
| `fr-snapshot.json` | FR 条目冻结快照：`{ sourceCommit, frozenAt, note, total, entries[] }`，entry 字段 `domain/id/title/change/localId/status/summary/fullRef/order` |
| `module-index-snapshot.json` | 模块索引冻结快照：`{ sourceCommit, frozenAt, note, moduleCount, total, qlPrefixCount, modules[] }`，每模块 `{ module, entries: [{ name, qlPrefix, order, summary }] }` |
| `synthetic-cases.json` | 7 类合成样本：无来源、同名变更、同标题不同内容、迁域、改名、撤销、重放 |

## 重放方式

`node --test test/a0-baseline-fixture.test.mjs`：读本目录快照复算并断言上述数字、三组重号与 7 类样本语义。
导出源可用 `git show a1527344:<path>` 复核（`a1527344` 之外的时点不复现本口径）。
