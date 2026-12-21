/**
 * knowledge-id.js — 知识库全局号（D-/FR-）UID 单一真源（2026-12-14-sillyspec-c1-c3-knowledge task-01）
 *
 * 定位：零 fs / 零网络 的纯函数叶子模块（只 import node:crypto）。本仓 25 处限定纯数字尾的
 * 全局号正则（调研清单 2026-12-20）与两套发号器一律改引本模块构造，MUST NOT 复制正则字面量。
 *
 * 文法（D-002 / D-009 / D-014）：
 *   D-<域>-<尾>(@v<N>) / FR-<域>-<尾>；<尾> ::= \d+ | [a-z0-9]{6,8}（存量数字尾 ∪ 新哈希尾）。
 *   域字符集按 kind 各保现状、不统一放宽（decision 沿用 src/decision-distill.js:404，
 *   fr 沿用 src/fr-index.js:211）。
 *   编号结束边界 `(?![a-z0-9])` 是硬约束（D-014）：数字分支优先且 FR 侧版本可选、后接自由
 *   标题——不加边界时数字开头的哈希尾被截成数字号（实测 `FR-docs-consistency-3f9c2a12` →
 *   `FR-docs-consistency-3`，尾随字符被吞进标题）。决策侧因 `@v` 锚定本就安全，前瞻作防御。
 *
 * mintHashId（D-009 / D-013@v2）：base36(sha256(changeName '\0' kind '\0' localNumber)) 前 8 位
 *   小写；localNumber 为变更内局部号数字部分 parseInt 后十进制字符串（接受 'D-011' / '011' / 11），
 *   同输入跨平台同输出——多机离线各发各号不撞号的根。非法局部号抛错（fail-closed）。
 *
 * extractFrLocalId（D-013@v2）：FR 条目变更内局部号的唯一提取规则——两仓 FR 条目均无「原编号」
 *   字段（实测 0/2489、0/6606），局部号只能从「全文：…/requirements.md#FR-NN」锚提取
 *   （src/fr-index.js:454 写入）。顺序：原编号字段 → 全文锚 → null；消费方（identity_drift 判定 /
 *   检出 / renumber 发号）MUST 一律经此函数、MUST NOT 内联解析。
 */
import { createHash } from 'node:crypto'

/** 尾段文法：数字尾（存量，无长度上限）或 6-8 位小写 base36 哈希尾（新发号） */
export const ID_TAIL = '(?:\\d+|[a-z0-9]{6,8})'
/** 编号结束边界：编号后不得紧跟字母数字（防数字开头哈希尾被截成数字号）——消费方经各 build* 构造器间接引用 */
const END_BOUNDARY = '(?![a-z0-9])'
/** 域字符集按 kind 各保现状（G-3：不统一放宽） */
const DECISION_DOMAIN = '[A-Za-z0-9_\\-\\u4e00-\\u9fff]'
const FR_DOMAIN = '[a-z0-9_-]'

/** 决策节头：`## D-<域>-<尾>@v<N> 标题`（域可缺省 = legacy 局部号 D-011@v1） */
export function buildDecisionSectionRegex() {
  return new RegExp(`^## (D-(?:${DECISION_DOMAIN}+-)?${ID_TAIL})${END_BOUNDARY}@v(\\d+)\\s*(.*)$`)
}
/** FR 节头：`## FR-<域>-<尾>[@v<N>] 标题`（版本可选——与 src/fr-index.js FR_SECTION_RE 对齐） */
export function buildFrSectionRegex() {
  return new RegExp(`^## (FR-${FR_DOMAIN}+-${ID_TAIL})${END_BOUNDARY}(?:@v(\\d+))?\\s*(.*)$`)
}
/** 全局决策号全匹配（域前缀必选：legacy 局部号 D-011 不是全局号；带 @v 不是纯 id） */
export function buildGlobalDecisionIdRegex() {
  return new RegExp(`^D-${DECISION_DOMAIN}+-${ID_TAIL}${END_BOUNDARY}$`)
}
/** 全局 FR 号无锚核心（供 test-bindings ANCHOR_RE 等组合形态复用：`${GLOBAL_FR_ID_CORE}|FR-\\d+|…`） */
export const GLOBAL_FR_ID_CORE = `FR-${FR_DOMAIN}+-${ID_TAIL}${END_BOUNDARY}`
/** 全局 FR 号全匹配（局部 FR-07 不是全局号） */
export function buildGlobalFrIdRegex() {
  return new RegExp(`^${GLOBAL_FR_ID_CORE}$`)
}
/**
 * 消费面形态构造器（task-02 改引用——各消费方原有形态差异在此集中，尾段与结束边界恒来自本模块）：
 *  - buildDecisionHeaderRegex：docs-check parseDecisionEntries（`##\s+`、版本可选）
 *  - buildDecisionIdVersionHeaderRegex：knowledge-match parseDecisionEntries（组 1 = 号@v 整体）
 *  - buildDecisionWithVersionRegex：knowledge-graph supersedes 白名单 / ghostBase（捕获号）
 *  - buildDecisionOriginPrefixRegex：decision-distill 原编号前缀提取（原编号可为局部号 / 旧全局号含哈希尾）
 *  - buildDecisionNumericIdRegex / buildDecisionNumericTailScanRegex / buildFrNumericTailScanRegex：
 *    numeric 发号 max 扫描——只认数字尾（哈希尾不参与 max，纯数字哈希尾被吸入仅抬基线无害，D-009 盲区 #2）
 *  - buildFrHeaderRegex：knowledge-digest / redomain* / repair-paths（域类各保消费方现状；可含局部 FR-NN）
 *  - buildFrIdFindAllRegex：knowledge-graph 取代链 id 列表（无锚 + g，含结束边界防截断）
 */
export function buildDecisionHeaderRegex() {
  return new RegExp(`^##\\s+(D-(?:${DECISION_DOMAIN}+-)?${ID_TAIL})${END_BOUNDARY}(?:@v(\\d+))?\\s*(.*)$`)
}
export function buildDecisionIdVersionHeaderRegex() {
  // 组 1 = 号@v 整体（含结束边界）、组 2 = 标题——与消费方原两组结构一致
  return new RegExp(`^##\\s+(D-(?:${DECISION_DOMAIN}+-)?${ID_TAIL}${END_BOUNDARY}@v\\d+)\\s*(.*)$`)
}
export function buildDecisionWithVersionRegex() {
  return new RegExp(`^D-((?:${DECISION_DOMAIN}+-)?${ID_TAIL})${END_BOUNDARY}@v\\d+$`)
}
export function buildDecisionOriginPrefixRegex() {
  return new RegExp(`^(D-(?:${DECISION_DOMAIN}+-)?${ID_TAIL})${END_BOUNDARY}`)
}
export function buildDecisionNumericIdRegex() {
  return new RegExp(`^D-(${DECISION_DOMAIN}+)-(\\d+)$`)
}
export function buildDecisionNumericTailScanRegex() {
  return new RegExp(`^## D-(${DECISION_DOMAIN}+)-(\\d+)@v\\d+`, 'gm')
}
export function buildFrNumericTailScanRegex(domain) {
  return new RegExp(`^FR-${domain}-(\\d+)$`)
}
export function buildFrHeaderRegex({ domainClass = FR_DOMAIN, allowLocal = false } = {}) {
  return new RegExp(`^## (FR-${domainClass}+-${ID_TAIL}${END_BOUNDARY}${allowLocal ? '|FR-\\d+' : ''})\\s*(.*)$`)
}
export function buildFrIdFindAllRegex() {
  return new RegExp(GLOBAL_FR_ID_CORE, 'g')
}
/** 全局号在自由文本中的 g 匹配（decision / FR 双形态 + 左右 token 边界；契约样本摘要提取等消费方复用单一源） */
export function buildGlobalUidFindAllRegex() {
  return new RegExp(`(?<![A-Za-z0-9_])(?:D-${DECISION_DOMAIN}+-${ID_TAIL}@v\\d+|FR-${FR_DOMAIN}+-${ID_TAIL})${END_BOUNDARY}`, 'g')
}
export function isGlobalDecisionId(s) {
  return buildGlobalDecisionIdRegex().test(String(s ?? ''))
}
export function isGlobalFrId(s) {
  return buildGlobalFrIdRegex().test(String(s ?? ''))
}

/**
 * 确定性哈希发号：base36(sha256(changeName '\0' kind '\0' localNumber)) 前 8 位小写。
 * 纯函数：同输入跨平台同输出；kind ∈ {decision, fr}；不同 changeName / kind / 局部号互异。
 * @param {string} changeName 变更名
 * @param {'decision'|'fr'} kind 条目类型
 * @param {string|number} localNumber 变更内局部号（'D-011' / '011' / 11 均归一为 '11'）
 * @returns {string} 8 位小写 base36
 */
export function mintHashId(changeName, kind, localNumber) {
  const norm = normalizeLocalNumber(localNumber)
  const digest = createHash('sha256').update(`${String(changeName)}\0${String(kind)}\0${norm}`, 'utf8').digest()
  // 整 32 字节 digest → BigInt → base36（≈50 位）取前 8 位：高位 0 不丢失、分布均匀、无截断偏差
  let n = 0n
  for (const b of digest) n = (n << 8n) | BigInt(b)
  return n.toString(36).padStart(50, '0').slice(0, 8)
}

/** 局部号归一：取数字部分 parseInt 后十进制字符串；无法解析抛错（fail-closed） */
function normalizeLocalNumber(localNumber) {
  const m = /^(?:[A-Za-z_-]+)?(\d+)(?:@v\d+)?$/.exec(String(localNumber ?? '').trim()) // 整匹配：'1e3' / '7abc' / '3.5' 等尾随垃圾拒绝（Wave 3 复核反例）
  const n = m ? parseInt(m[1], 10) : NaN
  if (!Number.isFinite(n)) throw new Error(`mintHashId: 局部号无法解析（${JSON.stringify(localNumber)}），拒绝发号`)
  return String(n)
}

/**
 * FR 条目变更内局部号唯一提取规则（D-013@v2）：原编号字段 → 「全文：」锚 #FR-NN → null。
 * @param {{ origin?: string|null, lines?: string[] }|null} entry splitKnowledgeSections 产出的条目（或含 lines 的任意节段对象）
 * @returns {string|null} 局部号十进制字符串（'7'）；无法提取返回 null（不可自动迁移）
 */
export function extractFrLocalId(entry) {
  if (!entry) return null
  const origin = String(entry.origin ?? '').trim()
  const om = /^(?:FR-)?(\d+)(?:@v\d+)?$/.exec(origin)
  if (om) return String(parseInt(om[1], 10))
  const lines = Array.isArray(entry.lines) ? entry.lines : (entry.lines ? [entry.lines] : [])
  for (const l of lines) {
    // src/fr-index.js:454 写入形态为「全文：.sillyspec/…/requirements.md#FR-NN」（冒号后无空格）
    const m = /^全文[：:]\s*\S*requirements\.md#FR-(\d+)/.exec(String(l))
    if (m) return String(parseInt(m[1], 10))
  }
  return null
}
