/**
 * runner-modes 输出折叠与冒烟档选择纯函数测试（2026-12-19-test-silent-smoke task-01）
 *
 * 覆盖 FR-01/FR-02/FR-04：
 *   M1 formatFileReport 三态——通过且非 verbose → summary 单行摘要（stdout/stderr 丢弃）；
 *      通过且 verbose → full 全透传（现状形态）；失败 → 恒 full（与 verbose 无关，失败现场零损失）
 *   M2 parseSmokeList——# 注释/空行剔除、CRLF 容忍、分隔符归一、去重保序
 *   M3 selectSmokeFace——相对路径命中 / basename 兜底 / dropped 失踪项报告 / 空清单空面
 *   M4 validateModeFlags——--smoke 与 --failed 互斥；validateSmokeList——清单缺席/为空 fail-closed（exit 2）
 * 风格：node:test + node:assert（与 test-incremental-rerun 同族）；直调真函数不 mock。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  formatFileReport,
  parseSmokeList,
  selectSmokeFace,
  validateModeFlags,
  validateSmokeList,
  resolveFailureListPath,
  validateSmokeFace,
} from './runner-modes.mjs'

// ── M1 formatFileReport 三态 ──
test('M1-1 通过且非 verbose：summary 模式，一行摘要含文件名与耗时', () => {
  const r = formatFileReport({ ok: true, verbose: false, file: 'db-engine.test.mjs', ms: 123 })
  assert.equal(r.mode, 'summary')
  assert.match(r.line, /db-engine\.test\.mjs/)
  assert.match(r.line, /123ms/)
})

test('M1-2 通过且 verbose：full 模式（现状全透传形态由调用方原样 write）', () => {
  const r = formatFileReport({ ok: true, verbose: true, file: 'a.test.mjs', ms: 5 })
  assert.equal(r.mode, 'full')
})

test('M1-3 失败：恒 full，与 verbose 取值无关（失败现场零损失）', () => {
  assert.equal(formatFileReport({ ok: false, verbose: false, file: 'a.test.mjs', ms: 9 }).mode, 'full')
  assert.equal(formatFileReport({ ok: false, verbose: true, file: 'a.test.mjs', ms: 9 }).mode, 'full')
})

test('M1-4 summary 行不含输出正文（折叠语义：stdout/stderr 不进入返回值）', () => {
  const r = formatFileReport({ ok: true, verbose: false, file: 'a.test.mjs', ms: 1, stdout: 'PASS 细节', stderr: 'warn 细节' })
  assert.equal(r.mode, 'summary')
  assert.ok(!String(r.line).includes('PASS 细节') && !String(r.line).includes('warn 细节'))
})

// ── M2 parseSmokeList ──
test('M2-1 注释/空行剔除、去重保序', () => {
  const names = parseSmokeList('# 核心路径\ndb-engine.test.mjs\n\npush-cli.test.mjs\ndb-engine.test.mjs\n')
  assert.deepEqual(names, ['db-engine.test.mjs', 'push-cli.test.mjs'])
})

test('M2-2 CRLF 与反斜杠分隔符归一', () => {
  const names = parseSmokeList('dispatch\r\ndispatch\\a.test.mjs\r\n')
  // 第一行 'dispatch' 非注释非空 → 保留为普通项（清单语义不做存在性校验，失踪由 selectSmokeFace 报 dropped）
  assert.deepEqual(names, ['dispatch', 'dispatch/a.test.mjs'])
})

test('M2-3 null/空文本 → 空数组', () => {
  assert.deepEqual(parseSmokeList(null), [])
  assert.deepEqual(parseSmokeList(''), [])
  assert.deepEqual(parseSmokeList('# 只有注释\n'), [])
})

// ── M3 selectSmokeFace ──
test('M3-1 相对路径命中 + basename 兜底（子目录测试两种形态都可命中）', () => {
  const files = ['C:/t/db-engine.test.mjs', 'C:/t/dispatch/x.test.mjs', 'C:/t/other.test.mjs']
  const relOf = (f) => f.slice('C:/t/'.length)
  const { face, dropped } = selectSmokeFace(files, ['db-engine.test.mjs', 'x.test.mjs'], relOf)
  assert.deepEqual(face, ['C:/t/db-engine.test.mjs', 'C:/t/dispatch/x.test.mjs'])
  assert.deepEqual(dropped, [])
})

test('M3-2 失踪项（改名/已删）进 dropped 不静默', () => {
  const { face, dropped } = selectSmokeFace(['C:/t/a.test.mjs'], ['a.test.mjs', 'ghost.test.mjs'], (f) => f.slice(5))
  assert.equal(face.length, 1)
  assert.deepEqual(dropped, ['ghost.test.mjs'])
})

test('M3-3 清单项全部失踪 → 空面（调用方按既有空面早退路径处理）', () => {
  const { face, dropped } = selectSmokeFace(['C:/t/a.test.mjs'], ['ghost1.test.mjs', 'ghost2.test.mjs'])
  assert.deepEqual(face, [])
  assert.equal(dropped.length, 2)
})

test('M3-4 不带 relOf：仅 basename 匹配（与 filterToFailedFace 同构契约）', () => {
  const { face } = selectSmokeFace(['C:/t/dispatch/x.test.mjs'], ['dispatch/x.test.mjs'])
  assert.equal(face.length, 0) // 无 relOf 时相对路径形态不命中——调用方须传 relOf（run-tests 传 relative(testDir)）
  const { face: face2 } = selectSmokeFace(['C:/t/dispatch/x.test.mjs'], ['x.test.mjs'])
  assert.equal(face2.length, 1)
})

// ── M4 模式守卫 ──
test('M4-1 --smoke 与 --failed 互斥：同给报错 exit 2', () => {
  const v = validateModeFlags({ smoke: true, failed: true })
  assert.equal(v.exitCode, 2)
  assert.match(v.error, /互斥/)
})

test('M4-2 单模式/无模式：null 放行', () => {
  assert.equal(validateModeFlags({ smoke: true, failed: false }), null)
  assert.equal(validateModeFlags({ smoke: false, failed: true }), null)
  assert.equal(validateModeFlags({ smoke: false, failed: false }), null)
})

test('M4-3 冒烟清单缺席/为空：fail-closed exit 2（防误判在跑冒烟实际全量/空跑）', () => {
  assert.equal(validateSmokeList([]).exitCode, 2)
  assert.equal(validateSmokeList(null).exitCode, 2)
  assert.equal(validateSmokeList(['a.test.mjs']), null)
})

// ── S 组：冒烟边界（2026-12-19-test-selection-review-fixes task-02）──
test('S1-1 冒烟失败清单路径分家：smoke 模式返回独立 test-smoke-last-failures.txt（与全量互不清除）', () => {
  const p = resolveFailureListPath({ smoke: true, failureListPath: 'C:/r/.runtime/test-last-failures.txt' })
  assert.equal(p, 'C:/r/.runtime/test-smoke-last-failures.txt')
})

test('S1-2 非 smoke 模式路径原样（全量/--failed 行为零回归）；env 覆写优先', () => {
  assert.equal(resolveFailureListPath({ smoke: false, failureListPath: 'C:/r/x.txt' }), 'C:/r/x.txt')
  const p = resolveFailureListPath({ smoke: true, failureListPath: 'C:/r/x.txt', envOverride: 'D:/custom.txt' })
  assert.equal(p, 'D:/custom.txt')
})

test('S2-1 有效冒烟集合为空（清单非空但项全部失踪）：fail-closed exit 2（评审复现的零测试成功缺陷）', () => {
  const v = validateSmokeFace({ face: [], dropped: ['ghost1.test.mjs', 'ghost2.test.mjs'] })
  assert.equal(v.exitCode, 2)
  assert.match(v.error, /全部失踪|为空/)
})

test('S2-2 有效冒烟集合非空：null 放行', () => {
  assert.equal(validateSmokeFace({ face: ['a.test.mjs'], dropped: ['ghost.test.mjs'] }), null)
  assert.equal(validateSmokeFace({ face: ['a.test.mjs'], dropped: [] }), null)
})
