# T5 知识库多机协作补缺证据报告

> 变更：`2026-12-28-mm-t5-knowledge-gap`（父包 `2026-12-28-multimachine-reliability-managed` 子包 T5，W-CT / CT-T5）。
> 本报告记录可复跑的补缺证据：共享样本摘要、T02 两机 100+100 合并摘要、T08 空缓存重建摘要、真实 Git 驱动命中与无驱动校验兜底留痕。
> 全部证据由仓库内 `node:test` 可复跑生成；本报告只转录实测数字，不替代测试本身。

## 复现命令

```bash
node --test test/merge-driver.test.mjs test/merge-driver-w3-review.test.mjs
node --test test/merge-driver-e2e.test.mjs
node --test test/knowledge-contract-sample.test.mjs
node --test test/knowledge-gap-shared-samples.test.mjs
node --test test/knowledge-gap-driver-ci.test.mjs
node --test test/knowledge-gap-t02-t08.test.mjs
node test/check-syntax.mjs
```

## 共享样本组 knowledge-dual-read（FR-02 / D-003@v1）

位置：`docs/sillyspec/contracts/samples/knowledge-dual-read/`（独立样本组，不改 `docs/sillyspec/contracts/samples/v1-locked/` 已冻结 7 样本与清单）。

| 文件 | sha256 |
|---|---|
| `same-key-diff-summary.json` | `ef5b36ab226154acfbe6a2f8a713923b455886634e1107465ad286102d3ebdd4` |
| `same-name-diff-source.json` | `40a2bbbb0a031939ac159716ff492d1072580fac6a45296c9c4d5b14e6698486` |
| `unknown-field-roundtrip.json` | `1ab7d091b23d6f9eab7074646e63df95d50dbe14f5dfcf392f823c2fc45e2165` |
| **aggregate**（`SHA256SUMS.json`） | `f191d3c23d95d62323a68c1212e7aa4753ea5062f982b5e0fe9216256a40c0b1` |

- 三个样本由 `sillyspec knowledge contract-sample` 真实输出固化（`--change` 锚定已归档变更），`test/knowledge-contract-sample.test.mjs` 断言 CLI 复跑逐字节一致、清单复算与 v1-locked 未变。
- `unknown-field-roundtrip.json` 已知字段与 `docs/sillyspec/contracts/samples/v1-locked/knowledge-entry.json` 逐字段一致，尾部注入确定性未知字段 `x_contract_ext = v1-deterministic-extension`。
- `same-name-diff-source.json` 为真实同名不同源条目对 `D-unmapped-636@v1` / `D-unmapped-660@v1`（同 title、不同 uid/change）。
- `same-key-diff-summary.json` 的真实侧取自模块 changelog 行；对照侧为确定性派生（同 `(project, module, change)` 键、summary 加前缀 `[same-key-diff-summary-derived] `），构造口径已在样本组 `README.md` 注明。
- **P3 预期 digest**：平台侧消费同组样本时，按 `SHA256SUMS.json` 逐文件比对 sha256 并复算 aggregate，期望 aggregate = `f191d3c23d95d62323a68c1212e7aa4753ea5062f982b5e0fe9216256a40c0b1`；v1-locked aggregate 仍为 `12afbc1980f70ebc2dfe9fc279d96a8a9ef81a5773c311f7620afe756c3584d3`（冻结回执不变）。

## T02 两机 100+100 合并补证（FR-04）

`test/knowledge-gap-t02-t08.test.mjs` 首例：两侧各 100 个不同变更名用 `mintHashId` 生成哈希尾 decision 条目，`mergeKnowledgeSections` 正反双向合并。

- 合并条目数 201（200 + 基底 1）；正反双向 conflicts 均为 0；两侧 200 条身份（`变更名 + id@v1`）逐条可追溯。
- 重复同向合并（已完成合并结果再与同一侧合并）零冲突且输出逐字节一致（幂等、零增量）。
- 双侧变更清单摘要 sha256：`e086269b72cf27dfa9642e2b2aa6ffbcc5b8778951ac15f50ffaf47eb57e0241`。
- 正向合并结果摘要 sha256：`1925e59939200558e36775880d056f7afd374d666a002a356c112a70cb068272`。
- 反向合并结果摘要 sha256：`76548fdb19f42301714bae0cd5d0d4ac3942551fc03343dad2582d091e4d03c6`。

## T08 空缓存重建补证（FR-04）

`test/knowledge-gap-t02-t08.test.mjs` 次例：以冻结夹具 `test/fixtures/a0-baseline/module-index-snapshot.json`（768 条 / 114 条 `ql-` 前缀）为源，在空缓存（无 `.runtime/cache`）、无 `quicklog/`、无 `knowledge/generated/` 退役面的两套独立临时环境中重建模块索引两遍。

- 重建条目数 768，其中 `ql-` 前缀 114 条；两遍归一化输出逐字节一致。
- 逐条差异为空（逐条 `(module, change, summary)` 与快照一致，人工摘要内容不丢）。
- 重建归一化输出摘要 sha256：`9774ca7702890ddb9540f98a8902a669d21520f406fc73958171e56a09640de9`。
- 未改 `test/a0-baseline-fixture.test.mjs` 冻结断言。

## 真实 Git 驱动命中与无驱动校验兜底（FR-03）

`test/knowledge-gap-driver-ci.test.mjs` 三类场景留痕：

1. **驱动命中（check-attr）**：临时 git 仓 `installMergeDriver` 后，`git check-attr merge` 对四类路径命中 `sillyspec-knowledge`（decisions / fr）、`sillyspec-index`（INDEX.md）、`sillyspec-changelog`（`**/modules/*.changelog.md`）。
2. **真实 git merge 调起 driver**：两分支各追加不同条目 → 并集 exit 0 且 decision / fr 并集完整；两分支同全局号不同变更 → exit 1 且条目级冲突标记（`<<<<<<< ours / ======= / >>>>>>> theirs`）在盘、双方原文保留。
3. **无驱动兜底**：不配 `merge.*.driver` 的临时仓经 git 默认文本合并后，产物同时含两侧同号条目；`sillyspec knowledge validate` 非零退出并报 `duplicate_global_id`；doctor 维度 `merge_driver_registered` 报未注册（`attributes_missing` + `config_missing` + `sillyspec setup` 指引）。

## 行类冲突口径与消费者验证（FR-01 / FR-03）

- `test/merge-driver.test.mjs` 反转旧 ours 优先断言为冲突阻断断言（modify / add-add / delete-modify），`test/merge-driver-e2e.test.mjs` 增真实 `git merge` 行类冲突态（index 三侧分歧、changelog 同变更名异摘要）与行类干净并集用例。
- `test/knowledge-gap-shared-samples.test.mjs` 以共享样本驱动工具侧消费者：迁域不换号（decision-redomain / redomain）、FR `superseded_by` 与 resolved 已退役过滤、图谱 supersedes / test-binding / changelog-of 三边、绑定解析与 `frEntryExists` 双形态命中、index rebuild 幂等、search / inspect payload 字段稳定与 numeric 旧条目读回不改写。

## 未覆盖与归属

- 平台仓 `multi-agent-platform` 侧 P3 消费方（Daemon RPC / 导出 / 前端链接 / 旧端往返）由 P3 用同组样本与预期 aggregate 验证；本报告不宣称双侧确认。
- T02 为合成身份集证明，T08 为冻结夹具重建证明；生产数据漂移由父包 P4 联验。
