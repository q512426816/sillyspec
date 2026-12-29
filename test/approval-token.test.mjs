import { test } from 'node:test'
import assert from 'node:assert/strict'
import { signApprovalToken, verifyApprovalToken, approvalTokenId } from '../src/approval-token.js'

const SECRET = 'unit-secret'
const change = '2026-12-29-token-unit'
const digest = 'a'.repeat(64)

test('approval token：有效签名/change/digest/exp/nonce 通过', () => {
  const token = signApprovalToken({ change, specDigest: digest, secret: SECRET, nonce: 'nonce-1' })
  const v = verifyApprovalToken({ token, change, specDigest: digest, secret: SECRET })
  assert.equal(v.ok, true)
  assert.equal(v.payload.change, change)
  assert.equal(v.payload.spec_digest, digest)
  assert.equal(v.payload.nonce, 'nonce-1')
  assert.equal(approvalTokenId(token).length, 32)
})

test('approval token：错签名/错 change/错 digest/过期/畸形均拒绝', () => {
  const token = signApprovalToken({ change, specDigest: digest, secret: SECRET, nonce: 'nonce-2' })
  assert.equal(verifyApprovalToken({ token, change, specDigest: digest, secret: 'other' }).reason, 'bad_signature')
  assert.equal(verifyApprovalToken({ token, change: 'other-change', specDigest: digest, secret: SECRET }).reason, 'change_mismatch')
  assert.equal(verifyApprovalToken({ token, change, specDigest: 'b'.repeat(64), secret: SECRET }).reason, 'spec_digest_mismatch')
  const expired = signApprovalToken({ change, specDigest: digest, secret: SECRET, now: Date.now() - 7_200_000 })
  assert.equal(verifyApprovalToken({ token: expired, change, specDigest: digest, secret: SECRET }).reason, 'expired')
  assert.equal(verifyApprovalToken({ token: 'not-a-token', change, specDigest: digest, secret: SECRET }).ok, false)
  assert.equal(verifyApprovalToken({ token: '', change, specDigest: digest, secret: SECRET }).reason, 'missing_token')
})
