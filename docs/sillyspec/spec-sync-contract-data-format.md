# spec-sync 数据格式契约（v1-locked / 已锁定）

- 权威仓：**工具仓（sillyspec）**——本文件为主本；平台仓镜像副本为同名文件（镜像路径以 P1 在 A0 的裁定为准，两仓统一，见 §七）。
- status: `v1-locked` / **已锁定**（v1-locked 冻结后消费方以此层为唯一可消费基线；样本 `docs/sillyspec/contracts/samples/v1-locked/` 同属 locked；历史层 `docs/sillyspec/contracts/samples/v1-draft/` 原样保留）
- 范围：知识条目 / 模块索引事件 / 证据 / 差异结构四类结构 + 通用约定 + 版本语义与兼容规则 + 样本与清单 + 联合冻结回执指引。

## 一、知识条目（knowledge-entry）

### 1.1 UID 文法

- 决策号：`D-<域>-<尾>(@v<N>)`；需求号：`FR-<域>-<尾>`。
- `<尾>`：存量数字尾 `\d+`（无长度上限）或新发号哈希尾 `[a-z0-9]{6,8}`（8 位小写 base36，取 sha256(changeName `\0` kind `\0` localNumber) 前 8 位）。
- 编号结束边界：`(?![a-z0-9])`（编号后不得紧跟字母数字——防数字开头哈希尾被截断成数字号）。
- `<域>`：决策 `[A-Za-z0-9_\-一-鿿]+`；FR `[a-z0-9_-]+`（按 kind 各保现状）。
- 版本：决策 `@v<N>` 必需；FR 版本可选。
- legacy 局部号（无域前缀 `D-\d+@v<N>`）跨域文件合法共存，不是全局号。

### 1.2 字段（v1-draft）

| 字段 | 类型 | 说明 |
|---|---|---|
| `uid` | string | 全局号（含 `@vN`，FR 无版本时不含）；如 `D-unmapped-537@v1` |
| `kind` | string | `decision` \| `fr` |
| `domain` | string | 聚合文件域（文件名去 `.md`） |
| `version` | number \| null | 决策版本号（FR 可空） |
| `status` | string | 条目状态（`implemented` / `active` / `superseded` / …） |
| `title` | string | 条目标题（节头行 id 之后文本） |
| `summary` | string | 条目摘要 / 理由（单字段文本，不承载结构化正文） |
| `change` | string \| null | 来源变更名 |
| `origin_id` | string \| null | 来源变更内局部号（原编号，如 `D-001@v1`） |
| `supersedes` | string[] | 被取代号列表（可空数组） |
| `anchor` | string \| null | 锚点路径（`未记录` 归一为 null） |
| `body_ref` | string | 聚合文件路径 + `#uid`，如 `.sillyspec/knowledge/decisions/unmapped.md#D-unmapped-537@v1` |

### 1.3 版本语义与排序

- `@vN` 同全局号版本递增（`@v2` 承接 `@v1`）；旧版本条目保留 `superseded` 状态与溯源字段。
- 列表消费侧按 `(change, uid)` 稳定序；序列化 JSON 键序保持上表字段顺序。
- 转义：JSON 字符串标准转义；聚合文件内文本为 UTF-8 / LF。

## 二、模块索引事件（module-index-event）

### 2.1 字段（v1-draft）

| 字段 | 类型 | 说明 |
|---|---|---|
| `project` | string | 项目名（模块卡所属 `docs/<project>/modules/` 的 `<project>`） |
| `module` | string | 模块名（`<module>.changelog.md` 的 `<module>`） |
| `change` | string | 变更名（`YYYY-MM-DD-<slug>`） |
| `date` | string | 日期 `YYYY-MM-DD` |
| `summary` | string | 变更摘要（changelog 行摘要文本） |
| `target_uid` | string \| null | 目标知识条目 uid（可空；摘要无则 null） |

### 2.2 排序与转义

- 变更索引行按 `(date, change)` 排序；与 changelog 读侧排序一致。
- 摘要为单行文本；表格行各单元格以 `|` 分隔，换行不进入摘要。

## 三、通用约定

- 编码与换行：全部 JSON 文本 UTF-8、LF；字符串为标准 JSON 转义，MUST NOT 使用非标准转义。
- 字段序：各结构字段表中的字段序即序列化序；消费方 MUST NOT 依赖未声明字段的序。
- 未知字段：消费方 MUST 忽略未知字段，MUST NOT 因未知字段拒绝整批或影响语义判定。
- 排序：各章声明的列表序优先；未声明的列表按 `(path)` 码点升序（跨 Node / Python / TS 一致）。
- 摘要：十六进制 SHA-256 一律 64 位小写 hex。
- 本机字段：本机路径 / 耗时（`cwd` / `logPath` / `durationMs` 等）MUST NOT 进入契约记录（不可跨机复核）。

## 四、证据 / 差异结构

### 4.1 证据结构（evidence record，snake_case，字段序即序列化序）

| 字段 | 类型 | 说明 |
|---|---|---|
| `kind` | string | 证据类型：`verification`（本期唯一取值） |
| `change` | string | 归属变更名（`YYYY-MM-DD-slug`） |
| `repo` | string | 仓标识（`main` 或注册仓键） |
| `name` | string | 证据项名（如 `test` / `lint`） |
| `command` | string | 验证命令原文 |
| `exit_code` | number \| null | 退出码（未执行 `null`） |
| `status` | string | `executed` \| `skipped` \| `failed` |
| `output_sha256` | string \| null | 命令输出 SHA-256 hex（64 位小写；未执行 `null`） |
| `sources` | string[] | 证据来源集合（`inferred` / `named` / `ad-hoc`） |
| `required` | boolean | 是否必过项 |
| `dedup_key` | string | 命令六维去重键 sha256 hex |
| `anchors` | object | git 锚 `{ baseline, head, patch_sha256 }`（commit SHA / 补丁摘要，可空 `null`） |
| `meta` | object | 证据四元组 `{ plan_hash, anchor_hash, checks_config_hash, deps_hash }`（可空 `null`） |

规则：

- `cwd` / `logPath` / `durationMs` 等本机字段 MUST NOT 进入契约证据记录。
- 通过证据三要件：`status=executed ∧ exit_code=0 ∧ output_sha256` 在场——三要件缺一不可。
- 锚点 MUST 为真实 git 对象 / 真实摘要；`anchors.baseline` 取归档变更 `change-patch.json` 的 `baseline`；`anchors.head` / `anchors.patch_sha256` 取证据四元组对应头锚（可空 `null`）。
- `meta` 四元组取自 `verify_plan.meta`（`planHash` / `anchorHash` / `checksConfigHash` / `depsHash` → snake_case）；`dedup_key` 取证据项去重键。
- 列表序 `(change, name)`；UTF-8 / LF、标准 JSON 转义；未知字段忽略。

### 4.2 差异结构（diff op，snake_case，与 computeSpecOps 真实输出同形）

| 字段 | 类型 | 说明 |
|---|---|---|
| `op` | string | `add` \| `update` \| `delete` \| `rename` |
| `path` | string | spec_root 相对 POSIX 路径（rename 为旧路径） |
| `new_path` | string \| null | rename 新路径（非 rename 缺席或 `null`） |
| `hash` | string \| null | 新内容 SHA-256 hex（add / update；rename 可选） |
| `content` | string \| null | 新内容 base64（add / update / rename；delete 不带） |
| `base_version` | number | 乐观锁基线版本（add 为 0） |
| `mtime` | number \| null | 可选 Unix 秒 |

- 规范排序：`(path, op 枚举序 rename<update<delete<add)`；ops 集合语义无序，序仅用于序列化与摘要。
- 兼容语义四条：
  - **删除**：delete 只带 `path` + `base_version`，MUST NOT 带 `content` / `hash` / `new_path`，不得复活。
  - **改名**：rename 必带 `path` + `new_path` 且两者不等，可省 `content` / `hash`，MUST NOT 拆成 delete + add。
  - **重试**：同输入重算字节一致，op 自含身份可幂等重放。
  - **未知字段**：消费方 MUST 忽略且不得影响判定。

## 五、版本语义与兼容规则

- 记录级版本：`@vN` 与取代沿用 §1.3（`@v2` 承接 `@v1`，旧版本保留 `superseded` 状态与溯源字段）。
- 契约分层：
  - `v0-baseline`：现状基线（含缺陷如实记录）；
  - `v1-draft`：草案层（未锁定，允许校准不改形）；
  - `v1-locked`：冻结层（联合冻结后消费方唯一可消费基线）；
  - 后续：`v1.1`（次版本，向后兼容增量）与 `v2`（破坏性主版本，须重新冻结）。
- 提升规则：破坏性变更（删字段 / 改形 / 改义）MUST 升主版本；向后兼容新增 SHOULD 升次版本；未锁定层内允许校准不改形。
- 四条兼容规则总述：删除 / 改名 / 重试 / 未知字段（语义见 §4.2）。
- 样本层状态头约定：样本 MUST 与所属层一致、MUST NOT 标错层（`v1-draft` 样本 MUST NOT 标 `v1-locked`；`v1-locked` 样本 MUST 位于 `samples/v1-locked/`）。

## 六、样本

- `v1-draft`（历史保留，不改写）：`docs/sillyspec/contracts/samples/v1-draft/knowledge-entry.json`、`docs/sillyspec/contracts/samples/v1-draft/module-index-event.json`。
- `v1-locked`（新样本组）：`docs/sillyspec/contracts/samples/v1-locked/` 下 7 个样本：
  - `knowledge-entry.json`
  - `module-index-event.json`
  - `evidence.json`
  - `diff-delete.json`
  - `diff-rename.json`
  - `diff-retry.json`
  - `diff-unknown-field.json`
- `SHA256SUMS.json` 清单口径：`{ "version": "v1", "algorithm": "sha256", "files": [{ "path": "<相对 samples/v1-locked/ 文件名>", "sha256": "<64 位小写 hex>" }…按 path 码点升序], "aggregate": "<sha256(按 path 排序的「path<TAB>sha256<LF>」行拼接)>" }`；每行以 LF 结尾、拼接不另加分隔符；`SHA256SUMS.json` 自身不入 `files` / `aggregate`。
- 样本由 `sillyspec knowledge contract-sample <kind> --change <已归档变更名>` 真实输出固化，MUST NOT 手写；样本 MUST NOT 标错层。

## 七、联合冻结回执指引

- 回执路径：工具仓 `docs/sillyspec/contracts/v1-locked-receipt.md`。
- 双侧核对口径：工具仓主本 + 平台仓镜像副本 + 同一 `SHA256SUMS.json` 清单摘要（`aggregate`）三方一致。
- 回执 MUST 记录：契约版本 `v1`、冻结日期、清单 `aggregate` SHA-256、双侧核对记录（工具仓侧签署 / 平台仓 P1 侧核对）。
- 对端未落地时回执 MUST 显式记单侧签署 + 对端预期摘要与核对路径，MUST NOT 伪称双侧确认。
