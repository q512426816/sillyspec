/**
 * confirm-evidence.js — 裁决类回答的真实用户回复证据门（D-024@v2，final6 分机部署架构）。
 *
 * 背景（final4 用户复核 rt-ctl-master L171-179）：受控 token 印在 CLI 输出里，执行侧 agent 复读即
 * 「形态正确」——CLI 曾接受 `--continue --answer "approve:…"` 自答并写 approvals/r1.json。
 * D-024@v1 曾以「本地 grant 文件」为凭证，final5 复核指出两处架构错误：
 *   ① 签发方不能是平台后端（分机部署下平台服务器无法读写开发者电脑的工作区文件）；
 *   ② 同一执行身份可任意写入的本地文件不能单独证明平台授权（可伪造）。
 *
 * D-024@v2：证据门升级为「答案形态 + 平台签发的可验证裁决回执」——
 *   - `tty`：进程 stdin 是真实终端（用户亲自在终端运行 CLI 消费）。
 *   - `platform-receipt`：平台（SillyHub 后端）在用户于结构化确认卡片上明确选择后签发的
 *     Ed25519 裁决回执（`--decision-receipt <json>`，由本地 Daemon 核验后原样转交）：
 *       校验签名（公钥来自 local.yaml `platform.confirm_pubkey`）、questionId/revision/digest/kind
 *       与本地 pendingQuestion 绑定、answer 与回执一致、decision 与答案形态一致、未过 expiresAt、
 *       decisionId 未被消费（防重放，消费后写 .sillyspec/.runtime/confirm-consumed/ 标记）。
 *   - 两者皆无 → 拒绝消费（零写入、pendingQuestion 与草案保留）——「无真实回复不得接受执行侧
 *     自行填报的确认；无交互能力时保持等待」。仅裁决类节点（approve/reject）设门；revise 不设门。
 *
 * 信任边界（诚实声明）：回执由平台私钥签名，私钥不出平台后端（存 PlatformSetting）；同机执行身份
 * 无法伪造（公钥公开也不足签名）。防护覆盖「凭空代答」「旧回复/过期回执复用」「跨问题回执挪用」
 * 「消费后重放」。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { verify as cryptoVerify, createPublicKey } from 'node:crypto'
import { APPROVE_PHRASES, REJECT_SPLIT_ANSWERS, REJECT_REVISION_ANSWERS } from './delivery-boundary.js'

/** 已消费 decisionId 留痕目录（防重放；消费成功后写标记）。 */
export const CONFIRM_CONSUMED_DIR = '.sillyspec/.runtime/confirm-consumed'
/** Ed25519 原始 32 字节公钥 → SPKI DER 的前缀（RFC 8410）。 */
export const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

/** 与 parseDeliveryDecision / deliveryControlledOptions 同口径的完整受控答案集（token + 各类型短语）。 */
export function confirmAnswerSet(question) {
  const kind = question?.kind
  const digest8 = String(question?.digest || '').slice(0, 8)
  if (!question?.questionId || !Number.isInteger(question?.revision) || !digest8 || !APPROVE_PHRASES[kind]) return null
  const token = `approve:${question.questionId}:${question.revision}:${digest8}`
  if (kind === 'delivery-split') {
    return { approve: [token, ...APPROVE_PHRASES[kind]], reject: [...REJECT_SPLIT_ANSWERS] }
  }
  return { approve: [token, ...APPROVE_PHRASES[kind]], reject: [...REJECT_REVISION_ANSWERS] }
}

/** 解析 `--decision-receipt` 入参（JSON 字符串 {"receipt":"<b64>","sig":"<b64>"}）。失败返回 null。 */
export function parseDecisionReceiptArg(raw) {
  if (raw == null) return null
  let obj = raw
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw) } catch { return null }
  }
  if (!obj || typeof obj !== 'object') return null
  const receiptB64 = typeof obj.receipt === 'string' ? obj.receipt : (typeof obj.payload === 'string' ? obj.payload : null)
  const sigB64 = typeof obj.sig === 'string' ? obj.sig : null
  if (!receiptB64 || !sigB64) return null
  try {
    const receiptBytes = Buffer.from(receiptB64, 'base64')
    const sig = Buffer.from(sigB64, 'base64')
    const receipt = JSON.parse(receiptBytes.toString('utf8'))
    if (!receipt || typeof receipt !== 'object') return null
    return { receiptBytes, sig, receipt }
  } catch { return null }
}

/** 读 local.yaml 的 platform.confirm_pubkey（Ed25519 原始公钥 base64；缺/坏返回 null）。 */
export function readConfirmPubkey({ specBase, cwd } = {}) {
  const candidates = []
  if (specBase) candidates.push(join(specBase, 'local.yaml'))
  if (cwd) candidates.push(join(String(cwd), '.sillyspec', 'local.yaml'))
  for (const p of candidates) {
    try {
      if (!existsSync(p)) continue
      const raw = readFileSync(p, 'utf8')
      const m = raw.match(/^\s*confirm_pubkey\s*:\s*["']?([A-Za-z0-9+/=_-]+)["']?\s*$/m)
      if (m && m[1]) return m[1].trim()
    } catch { /* 读取失败继续下一候选 */ }
  }
  return null
}

/**
 * 校验平台签发的裁决回执（Ed25519 + 绑定）。
 * @param {{decisionReceipt: string|object, pendingQuestion: object, answer?: string, decisionKind?: string, pubkeyB64: string|null, nowMs?: number}} args
 * @returns {{ok:true, receipt:object} | {ok:false, reason:string}}
 */
export function verifyDecisionReceipt({ decisionReceipt, pendingQuestion, answer = undefined, decisionKind = undefined, pubkeyB64 = null, nowMs = undefined }) {
  const parsed = parseDecisionReceiptArg(decisionReceipt)
  if (!parsed) return { ok: false, reason: 'receipt_malformed' }
  const { receiptBytes, sig, receipt } = parsed
  if (!pubkeyB64) return { ok: false, reason: 'pubkey_missing' }
  let keyObj
  try {
    const raw = Buffer.from(String(pubkeyB64), 'base64')
    if (raw.length !== 32) return { ok: false, reason: 'pubkey_missing' }
    keyObj = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, raw]), format: 'der', type: 'spki' })
  } catch { return { ok: false, reason: 'pubkey_missing' } }
  let sigOk = false
  try { sigOk = cryptoVerify(null, receiptBytes, keyObj, sig) } catch { sigOk = false }
  if (!sigOk) return { ok: false, reason: 'receipt_sig_invalid' }
  // 绑定校验：回执必须精确绑定本地 pendingQuestion（问题 × 版本 × 摘要 × 类型）
  if (receipt.v !== 1) return { ok: false, reason: 'receipt_invalid' }
  if (typeof receipt.decisionId !== 'string' || !receipt.decisionId) return { ok: false, reason: 'receipt_invalid' }
  if (receipt.questionId !== pendingQuestion?.questionId) return { ok: false, reason: 'receipt_binding_mismatch' }
  if (Number(receipt.revision) !== Number(pendingQuestion?.revision)) return { ok: false, reason: 'receipt_binding_mismatch' }
  if (receipt.digest !== pendingQuestion?.digest) return { ok: false, reason: 'receipt_binding_mismatch' }
  if (receipt.kind !== pendingQuestion?.kind) return { ok: false, reason: 'receipt_binding_mismatch' }
  if (answer !== undefined && String(answer).trim() !== String(receipt.answer ?? '').trim()) return { ok: false, reason: 'receipt_answer_mismatch' }
  if (decisionKind !== undefined) {
    const consistent = (receipt.decision === 'approve' && decisionKind === 'approve')
      || (receipt.decision === 'reject' && (decisionKind === 'reject_split' || decisionKind === 'reject_revision'))
    if (!consistent) return { ok: false, reason: 'receipt_answer_mismatch' }
  }
  const exp = Date.parse(receipt.expiresAt ?? '')
  if (!Number.isFinite(exp)) return { ok: false, reason: 'receipt_invalid' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  if (now > exp) return { ok: false, reason: 'receipt_expired' }
  return { ok: true, receipt }
}

function consumedMarker(cwd, decisionId) {
  return join(cwd, CONFIRM_CONSUMED_DIR, `${String(decisionId).replace(/[^A-Za-z0-9._-]/g, '_')}.json`)
}

/** decisionId 是否已被消费（防重放）。 */
export function isDecisionConsumed({ cwd, decisionId }) {
  try { return existsSync(consumedMarker(cwd, decisionId)) } catch { return false }
}

/**
 * 消费成功后写 decisionId 留痕（同 id 再次消费被拒）。
 * final8：留痕同时记录回执绑定三元组（questionId/revision/digest）——Daemon 重启后内存登记丢失时，
 * 以「decisionId + 绑定三元组同时吻合」作为可信已消费记录恢复原结果（任意同名文件不算消费）。
 * @param {{cwd:string, decisionId:string, receipt?:{questionId?:string, revision?:number, digest?:string, kind?:string}}} args
 */
export function consumeDecisionReceipt({ cwd, decisionId, receipt }) {
  try {
    mkdirSync(join(cwd, CONFIRM_CONSUMED_DIR), { recursive: true })
    writeFileSync(
      consumedMarker(cwd, decisionId),
      JSON.stringify({
        decisionId,
        consumedAt: new Date().toISOString(),
        ...(receipt ? { questionId: receipt.questionId, revision: receipt.revision, digest: receipt.digest, kind: receipt.kind } : {}),
      }) + '\n',
      'utf8',
    )
  } catch { /* 留痕失败不阻断已成立的消费（下次同 id 会被重放的 receipt 拒绝侧兜底） */ }
}

/**
 * 裁决类回答（approve/reject）消费前的真实用户回复证据检查。
 * @param {{cwd:string, pendingQuestion:object, isTTY?:boolean, nowMs?:number, decisionReceipt?:string|object, specBase?:string, answer?:string, decisionKind?:string}} args
 * @returns {{ok:true, via:'tty'} | {ok:true, via:'platform-receipt', receipt:object} | {ok:false, reason:string}}
 */
export function checkDecisionEvidence({ cwd, pendingQuestion, isTTY = undefined, nowMs = undefined, decisionReceipt = undefined, specBase = undefined, answer = undefined, decisionKind = undefined }) {
  const tty = isTTY === undefined ? Boolean(process.stdin.isTTY) : Boolean(isTTY)
  if (tty) return { ok: true, via: 'tty' }
  if (decisionReceipt) {
    const v = verifyDecisionReceipt({
      decisionReceipt, pendingQuestion, answer, decisionKind,
      pubkeyB64: readConfirmPubkey({ specBase, cwd }), nowMs,
    })
    if (!v.ok) return v
    if (isDecisionConsumed({ cwd, decisionId: v.receipt.decisionId })) return { ok: false, reason: 'receipt_replayed' }
    return { ok: true, via: 'platform-receipt', receipt: v.receipt }
  }
  return { ok: false, reason: 'no_evidence' }
}
