/**
 * splitDepsByHub 的 directTests 放行契约测试（2026-12-19-test-selection-review-fixes task-01）
 *
 * 背景（用户评审重放实证）：直接修改的测试文件只要 import 了枢纽源文件（被大量测试引用），
 * 归因里含 hub src 即被裁成间接回归——收口必跑 0 个（2026-12-19-test-guidance-slimming 收口
 * 回执 skipped，三个直接修改的测试全被裁掉）。契约：
 *   D1 directTests 成员：即使归因含枢纽 src 也无条件 blocking
 *   D2 非 direct 测试：既有枢纽裁剪零回归（归因含 hub → indirect）
 *   D3 缺省不传 directTests：行为与旧签名逐字一致
 *   D4 归因缺失的测试：仍 blocking（既有 fail-open 多跑不变量）
 *   D5 discoverModuleDependentTests 归因出参带 directTests（changedTests 中存在于磁盘者）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { splitDepsByHub, discoverModuleDependentTests } from '../src/verify-postcheck.js'

const attribution = {
  'test/direct.test.mjs': ['src/hub.js'],       // 直接修改的测试，import 了枢纽源
  'test/indirect.test.mjs': ['src/hub.js'],     // 仅依赖命中枢纽的扩展回归
  'test/plain.test.mjs': ['src/quiet.js'],      // 依赖命中非枢纽源
}
const hitCountBySrc = { 'src/hub.js': 30, 'src/quiet.js': 1 }

test('D1 directTests 成员含枢纽归因仍 blocking（评审漏跑场景修复）', () => {
  const { blocking, indirect } = splitDepsByHub({
    deps: Object.keys(attribution),
    attribution,
    hitCountBySrc,
    directTests: ['test/direct.test.mjs'],
  })
  assert.ok(blocking.includes('test/direct.test.mjs'), '直接修改的测试必须在必跑集合')
  assert.ok(!indirect.includes('test/direct.test.mjs'))
  assert.ok(indirect.includes('test/indirect.test.mjs'), '非 direct 的枢纽命中仍归间接')
})

test('D2 非 direct 测试走既有枢纽裁剪零回归', () => {
  const { blocking, indirect } = splitDepsByHub({
    deps: Object.keys(attribution),
    attribution,
    hitCountBySrc,
    directTests: ['test/direct.test.mjs'],
  })
  assert.deepEqual(indirect, ['test/indirect.test.mjs'])
  assert.deepEqual(blocking.sort(), ['test/direct.test.mjs', 'test/plain.test.mjs'])
})

test('D3 缺省不传 directTests：与旧签名行为逐字一致', () => {
  const { blocking, indirect } = splitDepsByHub({ deps: Object.keys(attribution), attribution, hitCountBySrc })
  assert.deepEqual(indirect, ['test/direct.test.mjs', 'test/indirect.test.mjs'])
  assert.deepEqual(blocking, ['test/plain.test.mjs'])
})

test('D4 归因缺失的测试仍 blocking（fail-open 多跑不变量）', () => {
  const { blocking } = splitDepsByHub({
    deps: ['test/no-attr.test.mjs', 'test/indirect.test.mjs'],
    attribution: { 'test/indirect.test.mjs': ['src/hub.js'] },
    hitCountBySrc,
  })
  assert.ok(blocking.includes('test/no-attr.test.mjs'))
})

test('D5 discoverModuleDependentTests 归因出参带 directTests（changedTests 中在盘者）', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'deps-direct-'))
  try {
    mkdirSync(join(cwd, 'src'), { recursive: true })
    mkdirSync(join(cwd, 'test'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'hub.js'), 'export const a = 1\n')
    writeFileSync(join(cwd, 'test', 'x.test.mjs'), "import { a } from '../src/hub.js'\nconsole.log(a)\n")
    const out = discoverModuleDependentTests({
      cwd,
      changedFiles: ['test/x.test.mjs', 'src/hub.js'],
      withAttribution: true,
    })
    assert.ok(Array.isArray(out.directTests), '出参带 directTests 数组')
    assert.deepEqual(out.directTests, ['test/x.test.mjs'])
    assert.ok(out.files.includes('test/x.test.mjs'))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
