import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateApprovalKeyPair, signApprovalToken, verifyApprovalToken, approvalTokenId } from '../src/approval-token.js'

const KEYS = generateApprovalKeyPair()
const OTHER = generateApprovalKeyPair()
const change = '2026-12-29-token-unit'
const digest = 'a'.repeat(64)

test('approval token：有效 Ed25519 签名/change/digest/exp/nonce 通过', () => {
  const token = signApprovalToken({ change, specDigest: digest, privateKey: KEYS.privateKey, nonce: 'nonce-1' })
  const v = verifyApprovalToken({ token, change, specDigest: digest, publicKey: KEYS.publicKey })
  assert.equal(v.ok, true)
  assert.equal(v.payload.change, change)
  assert.equal(v.payload.spec_digest, digest)
  assert.equal(v.payload.nonce, 'nonce-1')
  assert.equal(v.payload.alg, 'ed25519')
  assert.equal(approvalTokenId(token).length, 32)
})

test('approval token：错公钥/错 change/错 digest/过期/畸形均拒绝', () => {
  const token = signApprovalToken({ change, specDigest: digest, privateKey: KEYS.privateKey, nonce: 'nonce-2' })
  assert.equal(verifyApprovalToken({ token, change, specDigest: digest, publicKey: OTHER.publicKey }).reason, 'bad_signature')
  assert.equal(verifyApprovalToken({ token, change: 'other-change', specDigest: digest, publicKey: KEYS.publicKey }).reason, 'change_mismatch')
  assert.equal(verifyApprovalToken({ token, change, specDigest: 'b'.repeat(64), publicKey: KEYS.publicKey }).reason, 'spec_digest_mismatch')
  const expired = signApprovalToken({ change, specDigest: digest, privateKey: KEYS.privateKey, now: Date.now() - 7_200_000 })
  assert.equal(verifyApprovalToken({ token: expired, change, specDigest: digest, publicKey: KEYS.publicKey }).reason, 'expired')
  assert.equal(verifyApprovalToken({ token: 'not-a-token', change, specDigest: digest, publicKey: KEYS.publicKey }).ok, false)
  assert.equal(verifyApprovalToken({ token: '', change, specDigest: digest, publicKey: KEYS.publicKey }).reason, 'missing_token')
  assert.equal(verifyApprovalToken({ token, change, specDigest: digest, publicKey: '' }).reason, 'missing_public_key')
  // 篡改 payload 后签名失效
  const [body, sig] = token.split('.')
  const tampered = Buffer.from(body, 'base64url').toString('utf8').replace('nonce-2', 'nonce-9')
  const bad = `${Buffer.from(tampered).toString('base64url').replace(/=+$/g, '')}.${sig}`
  assert.equal(verifyApprovalToken({ token: bad, change, specDigest: digest, publicKey: KEYS.publicKey }).reason, 'bad_signature')
})
