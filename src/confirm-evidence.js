/**
 * confirm-evidence.js — 裁决类回答的真实用户回复证据门（2026-12-29-minimum-sufficient-routing task-32，D-024@v1）。
 *
 * 背景缺陷（final4 用户复核，rt-ctl-master transcript L171-179）：CLI 挂起交付边界专属确认后，
 * 执行侧 agent 从 CLI 输出复读受控 token 自行 `--continue --answer "approve:…"`，CLI 接受并写 approvals/ 回执
 * ——受控 token 只保证「答案形态正确」，不保证「回答来自真实用户」。
 *
 * 本模块把「裁决类专属确认」的消费从「答案形态校验」升级为「答案形态 + 回复证据」双门：
 *   - `tty`：进程 stdin 是真实终端（用户亲自在终端运行 CLI 消费）。
 *   - `platform-user-message`：平台 daemon 在**真实用户消息到达**时签发的一次性确认凭证
 *     （`.sillyspec/.runtime/confirm-grants/<questionId>-r<revision>.json`），CLI 校验
 *     questionId/revision/digest 对应 + grantedAt 晚于挂起时刻 + TTL 内 + 消费即焚（防重放）。
 *   - 两者皆无 → 拒绝消费（零写入、pendingQuestion 与草案原样保留）=「无真实回复不得接受执行侧自行填报的确认；
 *     无交互能力时保持等待」。仅适用于本来就需要用户确认的裁决节点（approve/reject），revise 类修订输入不设门。
 *
 * 挂起侧：`writeConfirmPending` 在 `.sillyspec/.runtime/confirm-pending/` 落「待答问题清单」
 * （含与 parseDeliveryDecision 同口径的完整受控答案集），平台 daemon 据此对真实用户消息做整段精确匹配后签发 grant。
 *
 * 信任边界（诚实声明）：grant 为本地文件凭证，防的是「执行侧在无用户回复时凭空代答」与「旧回复/过期凭证复用」；
 * 不防「与用户同机的执行侧伪造 grant 文件」。密码学级不可伪造（daemon RPC 验签、密钥不出 daemon）登记为后续候选。
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { APPROVE_PHRASES, REJECT_SPLIT_ANSWERS, REJECT_REVISION_ANSWERS } from './delivery-boundary.js'

export const CONFIRM_PENDING_DIR = '.sillyspec/.runtime/confirm-pending'
export const CONFIRM_GRANTS_DIR = '.sillyspec/.runtime/confirm-grants'
/** grant 有效期：用户回复后的确认窗口；过期视为旧回复（「旧回复」对照组的判定面之一）。 */
export const GRANT_TTL_MS = 30 * 60 * 1000

const nowIso = () => new Date().toISOString()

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

function pendingFile(cwd, question) { return join(cwd, CONFIRM_PENDING_DIR, `${question.questionId}-r${question.revision}.json`) }
function grantFile(cwd, question) { return join(cwd, CONFIRM_GRANTS_DIR, `${question.questionId}-r${question.revision}.json`) }

/**
 * 挂起/刷新待确认问题时落「待答问题清单」（幂等覆盖同 revision 同名文件）。
 * 平台 daemon 读此清单对真实用户消息做整段精确匹配；answers 与 parseDeliveryDecision 保持同口径。
 */
export function writeConfirmPending({ cwd, changeName, question }) {
  const answers = confirmAnswerSet(question)
  if (!answers) return false
  const rec = {
    changeName: changeName ?? null,
    questionId: question.questionId, kind: question.kind, revision: question.revision, digest: question.digest,
    parentId: question.parentId ?? null, stageName: question.stageName ?? null, stepName: question.stepName ?? null,
    pendingAt: question.createdAt ?? nowIso(),
    approve: answers.approve, reject: answers.reject,
    note: '裁决须真实用户回复：daemon 在用户消息命中答案集时签发 confirm-grants 凭证；执行侧无凭证自答将被拒绝',
  }
  const dir = join(cwd, CONFIRM_PENDING_DIR)
  mkdirSync(dir, { recursive: true })
  writeFileSync(pendingFile(cwd, question), JSON.stringify(rec, null, 2) + '\n', 'utf8')
  return true
}

/** 问题被消费（批准/拒绝）或以其他方式解除时清理清单与同题 grant（防遗留陈旧凭证）。 */
export function clearConfirmEvidence({ cwd, questionId, revision }) {
  for (const [dir, name] of [[CONFIRM_PENDING_DIR, `${questionId}-r${revision}.json`], [CONFIRM_GRANTS_DIR, `${questionId}-r${revision}.json`]]) {
    try { unlinkSync(join(cwd, dir, name)) } catch { /* 不存在即幂等 */ }
  }
}

/**
 * 裁决类回答（approve/reject）消费前的真实用户回复证据检查。
 * @param {boolean|undefined} isTTY 注入点（测试用）；undefined → 运行时读 process.stdin.isTTY。无 env 后门。
 * @returns {{ok:true, via:'tty'} | {ok:true, via:'platform-user-message', grant} | {ok:false, reason}}
 *   reason: no_evidence（无 TTY 无 grant）/ grant_mismatch（questionId/revision/digest 失配）/ grant_before_pending（旧回复）/ grant_expired（超 TTL）
 */
export function checkDecisionEvidence({ cwd, pendingQuestion, isTTY = undefined, nowMs = undefined }) {
  const tty = isTTY === undefined ? Boolean(process.stdin.isTTY) : Boolean(isTTY)
  if (tty) return { ok: true, via: 'tty' }
  const fp = grantFile(cwd, pendingQuestion)
  if (!existsSync(fp)) return { ok: false, reason: 'no_evidence' }
  let grant
  try { grant = JSON.parse(readFileSync(fp, 'utf8')) } catch { return { ok: false, reason: 'grant_mismatch' } }
  const digest8 = String(pendingQuestion.digest || '').slice(0, 8)
  const token = `approve:${pendingQuestion.questionId}:${pendingQuestion.revision}:${digest8}`
  if (grant.questionId !== pendingQuestion.questionId || Number(grant.revision) !== Number(pendingQuestion.revision)) return { ok: false, reason: 'grant_mismatch' }
  if (grant.match !== token) return { ok: false, reason: 'grant_mismatch' }
  const grantedAt = Date.parse(grant.grantedAt ?? '')
  const pendingAt = Date.parse(pendingQuestion.createdAt ?? '')
  if (!Number.isFinite(grantedAt)) return { ok: false, reason: 'grant_mismatch' }
  if (Number.isFinite(pendingAt) && grantedAt <= pendingAt) return { ok: false, reason: 'grant_before_pending' }
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  if (now - grantedAt > GRANT_TTL_MS) return { ok: false, reason: 'grant_expired' }
  return { ok: true, via: 'platform-user-message', grant }
}

/** 消费成功后焚毁 grant（一次性；防同一凭证重放授权第二个节点）。 */
export function consumeGrant({ cwd, questionId, revision }) {
  try { rmSync(grantFile(cwd, { questionId, revision }), { force: true }) } catch { /* 幂等 */ }
}
