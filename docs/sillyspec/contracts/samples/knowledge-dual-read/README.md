# knowledge-dual-read 共享样本组

> 2026-12-28-mm-t5-knowledge-gap 补缺样本组（W-CT / CT-T5）：契约 `knowledge-uid-dual-read-samples` v1 的补缺样本，
> 全部由 `sillyspec knowledge contract-sample` 真实输出固化，MUST NOT 手写。

## 与 v1-locked 的关系

- 本目录**独立于** `docs/sillyspec/contracts/samples/v1-locked/`：不修改已冻结的 7 样本与 `SHA256SUMS.json`（`v1-locked-receipt.md` 冻结 aggregate 不变）。
- `v1-locked/` 记双读基础契约样本；本目录补三类双读兼容样本（未知字段往返 / 同名不同源 / 同键异摘要），供 P3 消费方（Daemon RPC / 导出 / 前端链接 / 旧端往返）与工具侧消费者对账。
- 两份清单算法同源：`path` 码点升序（UTF-8 字节序）、`path<TAB>sha256<LF>` 行拼接取 sha256 为 `aggregate`；`SHA256SUMS.json` 自身不入 `files` / `aggregate`。

## 样本清单（3 样本 + 清单）

| 文件 | 形态 | 来源 / 构造口径 |
|---|---|---|
| `unknown-field-roundtrip.json` | 单条 knowledge-entry（已知字段序 + 尾部 `x_contract_ext`） | 与 `v1-locked/knowledge-entry.json` 同源（锚定已归档变更 `2026-12-15-autotick-token-right-boundary`），尾部注入确定性未知字段 `x_contract_ext = v1-deterministic-extension`；消费方 MUST 忽略未知字段并按已知字段投影还原 |
| `same-name-diff-source.json` | 两条同名不同源 knowledge-entry | 锚定已归档变更 `2026-12-24-agent-eval-harness`：`D-unmapped-636@v1` 与 `D-unmapped-660@v1` 真实条目对（同 title「工具源码不可见验收环境为核心验收红线」、不同 uid/change） |
| `same-key-diff-summary.json` | 两条同键异摘要 module-index-event | 真实 changelog 行锚定已归档变更 `2026-12-15-autotick-token-right-boundary`（project=sillyspec / module=core-engine / 同 change）；**对照侧为确定性派生**（同 (project, module, change) 键、summary 加前缀 `[same-key-diff-summary-derived] `，仓内无现成同键异摘要 changelog 数据，仅供双读消费方验证「同键异摘要」裁决形态，非真实 changelog 记录） |
| `SHA256SUMS.json` | 清单 | `{ version: 'v1', algorithm: 'sha256', files: [{path, sha256}...按 path 码点升序], aggregate }` |

## 消费比对方式（P3）

1. 逐文件核对 `sha256`（与 `SHA256SUMS.json` 的 `files[].sha256` 一致）即可确认样本未被改写；
2. 按 `path` 码点升序拼 `path<TAB>sha256<LF>` 重算 `aggregate`，与 `SHA256SUMS.json` 的 `aggregate` 比对；
3. 消费方解析样本时断言：未知字段被忽略且已知字段投影与 `v1-locked/knowledge-entry.json` 全等；同名不同源两条 uid/change 不同、title 相同；同键异摘要两条 `(project, module, change)` 相同、summary 不同。

## 复现命令

```bash
sillyspec knowledge contract-sample unknown-field-roundtrip --change 2026-12-15-autotick-token-right-boundary --out docs/sillyspec/contracts/samples/knowledge-dual-read/unknown-field-roundtrip.json
sillyspec knowledge contract-sample same-name-diff-source --change 2026-12-24-agent-eval-harness --out docs/sillyspec/contracts/samples/knowledge-dual-read/same-name-diff-source.json
sillyspec knowledge contract-sample same-key-diff-summary --change 2026-12-15-autotick-token-right-boundary --out docs/sillyspec/contracts/samples/knowledge-dual-read/same-key-diff-summary.json
```

新 kinds 的 `--change` 必须为已归档变更（找不到蒸馏条目 / 同名对照侧 / changelog 行时明确报错非零退出，不输出半成品样本）。
