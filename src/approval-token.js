/**
 * approval-token.js — spec 断点审批凭据（2026-12-29-minimum-sufficient-routing D-012@v1）。
 *
 * 背景：`flow approve --user-confirmed` 只是 agent 的声明；auto-selected micro 可在无用户交互时
 * 自批，归档通道与真实用户批准不可区分。平台用 Ed25519 私钥签发绑定凭据，CLI 仅持公钥离线校验
 * （agent 即使读到公钥/源码也无法伪造签名）：
 *   token = base64url(payloadJson) + "." + base64url(Ed25519-Signature(payloadJson))
 *   payload = { v: 1, alg: "ed25519", change, spec_digest, exp (epoch seconds), nonce }
 * 绑定当前变更与 spec 基线摘要；nonce 由调用方持久化做单次使用（防重放）。
 *
 * 本模块纯函数：不读盘、不读 env、不写 flow-state；公钥与 nonce 存储由调用方注入。
 */
import { createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto'

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex')

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromB64url(s) {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4))
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64')
}

/** 生成一对 Ed25519 审批密钥（base64url 原始 32 字节）；测试与平台配置共用同款格式。 */
export function generateApprovalKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const pubDer = publicKey.export({ format: 'der', type: 'spki' })
  const privDer = privateKey.export({ format: 'der', type: 'pkcs8' })
  return {
    publicKey: b64url(pubDer.subarray(-32)),
    privateKey: b64url(privDer.subarray(-32)),
  }
}

function toPrivateKey(privateKey) {
  if (privateKey && typeof privateKey === 'object' && privateKey.asymmetricKeyType) return privateKey
  const s = String(privateKey || '')
  if (!s) throw new Error('signApprovalToken: privateKey 必填')
  if (s.includes('BEGIN PRIVATE KEY')) return createPrivateKey(s)
  const raw = fromB64url(s)
  if (raw.length !== 32) throw new Error('signApprovalToken: privateKey 须为原始 32 字节 base64url 或 PKCS8 PEM')
  return createPrivateKey({ key: Buffer.concat([ED25519_PKCS8_PREFIX, raw]), format: 'der', type: 'pkcs8' })
}

function toPublicKey(publicKey) {
  if (publicKey && typeof publicKey === 'object' && publicKey.asymmetricKeyType) return publicKey
  const s = String(publicKey || '')
  if (!s) return null
  if (s.includes('BEGIN PUBLIC KEY')) return createPublicKey(s)
  let raw
  try { raw = fromB64url(s) } catch { return null }
  if (raw.length !== 32) return null
  return createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, raw]), format: 'der', type: 'spki' })
}

/**
 * 签发审批 token（平台私钥 / 测试同款算法；生产签发端点在平台后端）。
 * @param {{change:string, specDigest:string, privateKey:string|object, ttlSec?:number, nonce?:string, now?:number}} opts
 * @returns {string}
 */
export function signApprovalToken({ change, specDigest, privateKey, ttlSec = 600, nonce = null, now = Date.now() }) {
  if (!change || !specDigest || !privateKey) throw new Error('signApprovalToken: change/specDigest/privateKey 必填')
  const payload = {
    v: 1,
    alg: 'ed25519',
    change: String(change),
    spec_digest: String(specDigest),
    exp: Math.floor(now / 1000) + Math.max(1, Number(ttlSec) || 600),
    nonce: String(nonce || randomBytes(12).toString('hex')),
  }
  const body = b64url(JSON.stringify(payload))
  const sig = sign(null, Buffer.from(body), toPrivateKey(privateKey))
  return `${body}.${b64url(sig)}`
}

/**
 * 校验审批 token（CLI 仅持公钥；Ed25519 签名防 agent 伪造）。
 * @param {{token:string, change:string, specDigest:string|null, publicKey:string|object, now?:number}} opts
 * @returns {{ok:boolean, reason?:string, payload?:object}}
 */
export function verifyApprovalToken({ token, change, specDigest, publicKey, now = Date.now() }) {
  if (!token || typeof token !== 'string') return { ok: false, reason: 'missing_token' }
  const pub = toPublicKey(publicKey)
  if (!pub) return { ok: false, reason: 'missing_public_key' }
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
  let sigBytes
  try { sigBytes = fromB64url(sig) } catch { return { ok: false, reason: 'malformed_signature' } }
  let ok = false
  try { ok = verify(null, Buffer.from(body), pub, sigBytes) } catch { ok = false }
  if (!ok) return { ok: false, reason: 'bad_signature' }
  if (Number(payload.v) !== 1) return { ok: false, reason: 'unsupported_version' }
  if (String(payload.alg || '') !== 'ed25519') return { ok: false, reason: 'unsupported_algorithm' }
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
