/**
 * approval-token.js — spec 断点审批凭据（2026-12-29-minimum-sufficient-routing D-012@v1）。
 *
 * 背景：`flow approve --user-confirmed` 只是 agent 的声明；auto-selected micro 可在无用户交互时
 * 自批，归档通道与真实用户批准不可区分。平台签发绑定凭据后，CLI 只做离线校验：
 *   token = base64url(payloadJson) + "." + base64url(HMAC-SHA256(secret, payloadJson))
 *   payload = { v: 1, change, spec_digest, exp (epoch seconds), nonce }
 * 绑定当前变更与 spec 基线摘要；nonce 由调用方持久化做单次使用（防重放）。
 *
 * 本模块纯函数：不读盘、不读 env、不写 flow-state；密钥与 nonce 存储由调用方注入。
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromB64url(s) {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4))
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64')
}

function hmacHex(secret, data) {
  return createHmac('sha256', String(secret)).update(data).digest('hex')
}

/**
 * 签发审批 token（测试/平台侧同款算法；生产签发端点在平台后端）。
 * @param {{change:string, specDigest:string, secret:string, ttlSec?:number, nonce?:string, now?:number}} opts
 * @returns {string}
 */
export function signApprovalToken({ change, specDigest, secret, ttlSec = 600, nonce = null, now = Date.now() }) {
  if (!change || !specDigest || !secret) throw new Error('signApprovalToken: change/specDigest/secret 必填')
  const payload = {
    v: 1,
    change: String(change),
    spec_digest: String(specDigest),
    exp: Math.floor(now / 1000) + Math.max(1, Number(ttlSec) || 600),
    nonce: String(nonce || randomBytes(12).toString('hex')),
  }
  const body = b64url(JSON.stringify(payload))
  const sig = createHmac('sha256', String(secret)).update(body).digest()
  return `${body}.${b64url(sig)}`
}

/**
 * 校验审批 token。
 * @param {{token:string, change:string, specDigest:string|null, secret:string, now?:number}} opts
 * @returns {{ok:boolean, reason?:string, payload?:object}}
 */
export function verifyApprovalToken({ token, change, specDigest, secret, now = Date.now() }) {
  if (!token || typeof token !== 'string') return { ok: false, reason: 'missing_token' }
  if (!secret) return { ok: false, reason: 'missing_secret' }
  const parts = String(token).split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed_token' }
  const [body, sig] = parts
  let payload
  try {
    payload = JSON.parse(fromB64url(body).toString('utf8'))
  } catch {
    return { ok: false, reason: 'malformed_payload' }
  }
  if (!payload || typeof payload !== 'object') return { ok: false, reason: 'malformed_payload' }
  const expected = Buffer.from(hmacHex(secret, body), 'hex')
  let sigBytes
  try { sigBytes = fromB64url(sig) } catch { return { ok: false, reason: 'malformed_signature' } }
  if (sigBytes.length !== expected.length || !timingSafeEqual(sigBytes, expected)) {
    return { ok: false, reason: 'bad_signature' }
  }
  if (Number(payload.v) !== 1) return { ok: false, reason: 'unsupported_version' }
  if (String(payload.change) !== String(change)) return { ok: false, reason: 'change_mismatch' }
  if (specDigest !== null && specDigest !== undefined && String(payload.spec_digest) !== String(specDigest)) {
    return { ok: false, reason: 'spec_digest_mismatch' }
  }
  const exp = Number(payload.exp)
  if (!Number.isFinite(exp) || exp * 1000 < now) return { ok: false, reason: 'expired' }
  if (!payload.nonce) return { ok: false, reason: 'missing_nonce' }
  return { ok: true, payload }
}

/** token 摘要（写入 flow-state approval.token_id；不存原 token）。 */
export function approvalTokenId(token) {
  return createHmac('sha256', 'sillyspec-approval-token-id').update(String(token)).digest('hex').slice(0, 32)
}
