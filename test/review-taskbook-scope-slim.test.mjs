/**
 * review-taskbook-scope-slim.test.mjs — FR-02 评审任务书按拆分/延期信号三态裁剪
 *
 * 覆盖：明确无信号（原始输入可用、文本/文件无关键词且无 delivery-proposal）→ L1/L2 省略
 * MASTER 防误触发与延期/architectureAssessment 细则；核心范围完整性 + cannot_verify +
 * fact-check 证据契约保留。真实拆分/延期信号（关键词或 delivery-proposal.json /
 * architectureAssessment 文件）→ 保留对应细则；信号不确定（原始输入缺失/不可用）→ 保守保留。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const { detectScopeSignals, buildDeliveryScopeItem, renderReviewerTaskbook, renderQuickReviewTaskbook } = await import(
  pathToFileURL(join(ROOT, '..', 'src', 'flow-review.js')).href
)

function mkChange({ design = null, proposal = null, archFile = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rts-'))
  if (design !== null) writeFileSync(join(dir, 'design.md'), design)
  if (proposal !== null) writeFileSync(join(dir, 'delivery-proposal.json'), proposal)
  if (archFile !== null) writeFileSync(join(dir, 'architectureAssessment.md'), archFile)
  return dir
}

const INPUT_NO_SIGNAL = { available: true, text: '修复会话重连时偶发断开的问题\n\n成功标准：\n- 重连稳定' }

test('① 无信号：L1/L2 省略 MASTER 与延期/架构评估细则，保留核心范围与证据契约', () => {
  const dir = mkChange({ design: '## 做法概述\n修复重连。\n' })
  try {
    const sig = detectScopeSignals({ changeDir: dir, originalInput: INPUT_NO_SIGNAL })
    assert.equal(sig.split, false)
    assert.equal(sig.deferral, false)
    assert.equal(sig.uncertain, false)
    const l1 = renderQuickReviewTaskbook({ change: 'c', changeDir: dir, originalInput: INPUT_NO_SIGNAL })
    const l2 = renderReviewerTaskbook({ change: 'c', changeDir: dir, originalInput: INPUT_NO_SIGNAL })
    for (const [name, tb] of [['L1', l1], ['L2', l2]]) {
      assert.ok(tb.includes('交付范围完整性'), `${name} 核心范围必查保留`)
      assert.ok(tb.includes('cannot_verify'), `${name} cannot_verify 保留`)
      assert.ok(!tb.includes('MASTER 防误触发'), `${name} 无信号省略 MASTER 细则`)
      assert.ok(!tb.includes('延期绕过'), `${name} 无信号省略延期细则`)
      assert.ok(!tb.includes('architectureAssessment'), `${name} 无信号省略架构评估细则`)
      assert.ok(tb.includes('只读') && tb.includes('review.json'), `${name} 产物/纪律契约保留`)
    }
    assert.ok(l1.includes('fact-check 纪律'), 'L1 证据契约保留')
    assert.ok(l2.includes('fact-check 纪律') || l2.includes('产物 schema'), 'L2 契约保留')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('② 信号不确定（原输入缺失/不可用）：保守保留 MASTER 与延期细则', () => {
  const dir = mkChange()
  try {
    const sig = detectScopeSignals({ changeDir: dir, originalInput: { available: false, text: '', reason: '缺' } })
    assert.equal(sig.split, null)
    assert.equal(sig.deferral, null)
    assert.equal(sig.uncertain, true)
    const l1 = renderQuickReviewTaskbook({ change: 'c', changeDir: dir, originalInput: { available: false, text: '' } })
    assert.ok(l1.includes('MASTER 防误触发') && l1.includes('延期绕过'), '不确定保守保留')
    const item = buildDeliveryScopeItem('L2', { split: null, deferral: null })
    assert.ok(item.includes('MASTER 防误触发') && item.includes('architectureAssessment'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('③ 真实拆分/延期信号（关键词或交付物文件）：保留对应细则且只保留命中的一类', () => {
  // 关键词：拆分（仅 split）
  const dir1 = mkChange({ design: '本方案涉及拆分子包并给出 MASTER 方案。\n' })
  try {
    const sig = detectScopeSignals({ changeDir: dir1, originalInput: INPUT_NO_SIGNAL })
    assert.equal(sig.split, true)
    assert.equal(sig.deferral, false)
    const l2 = renderReviewerTaskbook({ change: 'c', changeDir: dir1, originalInput: INPUT_NO_SIGNAL })
    assert.ok(l2.includes('MASTER 防误触发'), '真实拆分信号保留 MASTER 细则')
    assert.ok(!l2.includes('延期绕过'), '无延期信号时省略延期细则')
  } finally { rmSync(dir1, { recursive: true, force: true }) }
  // delivery-proposal.json 实体 + architectureAssessment 文件
  const dir2 = mkChange({ proposal: '{"items":[]}', archFile: '评估' })
  try {
    const sig = detectScopeSignals({ changeDir: dir2, originalInput: INPUT_NO_SIGNAL })
    assert.equal(sig.split, true)
    assert.equal(sig.deferral, true)
    const l1 = renderQuickReviewTaskbook({ change: 'c', changeDir: dir2, originalInput: INPUT_NO_SIGNAL })
    assert.ok(l1.includes('MASTER 防误触发') && l1.includes('延期绕过'), '实体信号保守保留两类细则')
  } finally { rmSync(dir2, { recursive: true, force: true }) }
  // 原始输入含延期信号（deferred）
  const dir3 = mkChange()
  try {
    const sig = detectScopeSignals({ changeDir: dir3, originalInput: { available: true, text: '先做 A，B 项 deferred 延期到下一期' } })
    assert.equal(sig.split, false)
    assert.equal(sig.deferral, true)
    const item = buildDeliveryScopeItem('L1', sig)
    assert.ok(!item.includes('MASTER 防误触发'))
    assert.ok(item.includes('延期绕过'))
  } finally { rmSync(dir3, { recursive: true, force: true }) }
})
