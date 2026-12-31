/**
 * _confirm-receipt-helper.mjs — D-024@v2（final6）测试用：平台裁决回执（Ed25519）夹具。
 *
 * 生产侧由平台后端 platform_sync/confirm_receipt.py 签发（Ed25519 私钥在平台 PlatformSetting），
 * CLI 用 local.yaml platform.confirm_pubkey 验签。测试侧生成临时 keypair，公钥写测试仓 local.yaml，
 * 私钥在测试进程内签名 —— 与生产回执字节格式逐字同构（receipt=b64(JSON bytes), sig=b64(signature)）。
 */
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

let cached = null

/** 测试进程共享 keypair（每进程一对，够用；各仓 local.yaml 写入同一公钥）。 */
export function testConfirmKey() {
  if (!cached) {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519')
    const spki = publicKey.export({ type: 'spki', format: 'der' })
    cached = { privateKey, pubB64: spki.subarray(spki.length - 32).toString('base64') }
  }
  return cached
}

/** 把测试公钥写入 specBase/local.yaml 的 platform.confirm_pubkey（幂等）。 */
export function installConfirmPubkey(specBase) {
  const { pubB64 } = testConfirmKey()
  const p = join(specBase, 'local.yaml')
  let raw = ''
  try { raw = readFileSync(p, 'utf8') } catch { /* 新建 */ }
  if (/^\s*confirm_pubkey\s*:/m.test(raw)) return
  if (raw && !raw.endsWith('\n')) raw += '\n'
  raw += `platform:\n  confirm_pubkey: ${JSON.stringify(pubB64)}\n`
  writeFileSync(p, raw, 'utf8')
}

/** answer → 平台会签的 decision（approve/reject）——与平台 classify_confirm_answer 同口径。 */
export function inferDecisionKind(answer) {
  const a = String(answer ?? '').trim()
  if (a.startsWith('approve:')) return 'approve'
  if (['确认拆分', '确认按此清单拆分', '确认修订'].includes(a)) return 'approve'
  return 'reject'
}

/**
 * 为一个待确认问题签发测试回执（返回 `--decision-receipt` 入参 JSON 字符串）。
 * @param {{questionId:string, revision:number, digest:string, kind:string}} pendingQuestion
 * @param {{answer?:string, decision?:string, decisionId?:string, expiresAtMs?:number, nowMs?:number, over?:object}} opts
 */
export function buildDecisionArg(pendingQuestion, opts = {}) {
  const { privateKey } = testConfirmKey()
  const answer = opts.answer ?? ''
  const decision = opts.decision ?? inferDecisionKind(answer)
  const now = opts.nowMs ?? Date.now()
  const receipt = {
    v: 1,
    decisionId: opts.decisionId ?? `did-${now}-${Math.random().toString(16).slice(2)}`,
    questionId: pendingQuestion.questionId,
    kind: pendingQuestion.kind,
    revision: pendingQuestion.revision,
    digest: pendingQuestion.digest,
    decision,
    answer: String(answer).trim(),
    decidedBy: 'test-user',
    decidedAt: new Date(now).toISOString(),
    expiresAt: new Date(opts.expiresAtMs ?? (now + 24 * 3600 * 1000)).toISOString(),
    ...(opts.over ?? {}),
  }
  const bytes = Buffer.from(JSON.stringify(receipt), 'utf8')
  const sig = sign(null, bytes, privateKey)
  return JSON.stringify({ receipt: bytes.toString('base64'), sig: sig.toString('base64') })
}

/**
 * 读 change 的 delivery-boundary.json pendingQuestion → 装公钥 → 返回回执参数串。
 * 无 ledger / 无 pendingQuestion 返回 null（调用方决定是否跳过）。
 */
export function confirmReceiptFor(specBase, changeName, answer, opts = {}) {
  const ledgerPath = join(specBase, 'changes', changeName, 'delivery-boundary.json')
  let pq = null
  try { pq = JSON.parse(readFileSync(ledgerPath, 'utf8')).pendingQuestion ?? null } catch { return null }
  if (!pq) return null
  installConfirmPubkey(specBase)
  return buildDecisionArg(pq, { answer, ...opts })
}
