# v1-locked 联合冻结回执

- 契约：spec-sync 数据格式契约（`docs/sillyspec/spec-sync-contract-data-format.md`）
- 契约版本：v1（`v1-locked`）
- 冻结日期：2027-01-01
- 样本清单：`docs/sillyspec/contracts/samples/v1-locked/SHA256SUMS.json`
- 清单 aggregate SHA-256：`12afbc1980f70ebc2dfe9fc279d96a8a9ef81a5773c311f7620afe756c3584d3`
- 样本数：7（knowledge-entry / module-index-event / evidence / diff-delete / diff-rename / diff-retry / diff-unknown-field）

## 双侧核对记录

### T1 侧（工具仓 sillyspec）— 已签署

- 主本：`docs/sillyspec/spec-sync-contract-data-format.md`（status: `v1-locked`）
- 样本组：`docs/sillyspec/contracts/samples/v1-locked/`（7 样本 + SHA256SUMS.json，全部由 `sillyspec knowledge contract-sample` 真实输出固化，MUST NOT 手写）
- 清单 aggregate：`12afbc1980f70ebc2dfe9fc279d96a8a9ef81a5773c311f7620afe756c3584d3`（与 SHA256SUMS.json 一致；Node 校验 `test/knowledge-contract-sample.test.mjs` 逐文件摘要与 aggregate 复算通过）
- 签署日期：2027-01-01

### P1 侧（平台仓 multi-agent-platform 镜像）— 待对端落地（未核对）

- 核对时点（2027-01-01）：平台仓 `docs/contracts/` 不存在（P1 变更 `2026-12-28-mm-p1-baseline-contract` 尚未交付数据格式镜像副本）。
- 对端预期摘要：平台仓镜像样本清单的 aggregate MUST 等于 `12afbc1980f70ebc2dfe9fc279d96a8a9ef81a5773c311f7620afe756c3584d3`（同算法：`sha256`；按 path 码点升序的「path<TAB>sha256<LF>」行拼接；只对 7 个样本，不含 `SHA256SUMS.json`）。
- 核对路径：比对两侧 `SHA256SUMS.json` 的 `aggregate` 与逐文件 `sha256` 列表；不一致即核对失败、不得冻结。
- 本回执**不**宣称双侧确认；待 P1 落地后由双侧补签（追加核对记录并按同一 aggregate 对账）。

## 版本与回退

- 回退路径：删除 `v1-locked` 样本组 / 清单 / 本回执，并将主本头部状态头恢复 `v1-draft`。
