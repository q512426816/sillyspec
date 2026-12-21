# spec-sync 数据格式契约（v1-draft / 未锁定）

- 权威仓：**工具仓（sillyspec）**——本文件为主本；平台仓 `docs/sillyspec/spec-sync-contract-data-format.md` 为镜像副本，同名便于摘要比对。
- status: `v1-draft` / **未锁定**（v1-locked 冻结前允许校准不改形；样本 `docs/sillyspec/contracts/samples/v1-draft/` 同属 draft，MUST NOT 标 v1-locked）
- 范围：本文件只写「知识条目」与「模块索引事件」两章（2026-12-14-sillyspec-c1-c3-knowledge / T5 产出）；证据 / 差异结构章节归 T1(A1)，见文末占位节。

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

## 三、样本（v1-draft，CLI 真实输出固化）

- `docs/sillyspec/contracts/samples/v1-draft/knowledge-entry.json`
- `docs/sillyspec/contracts/samples/v1-draft/module-index-event.json`
- 样本由 `sillyspec knowledge contract-sample <kind> --change <已归档变更名>` 真实输出固化，MUST NOT 手写；样本本身不带 `v1-locked` 标记。

## 四、证据 / 差异结构（占位——归 T1(A1)）

> 本节留白：证据结构、差异结构章节正文归 T1(A1) 变更编写，本文件不写入其内容。
