/**
 * 项目名占位回退（2026-11-30-scan-toolchain-fixes FR-01）。
 *
 * 进度库 project 名为历史占位 "project" 时，渲染点须回退 basename(cwd)——
 * 否则 scan 的 {DOCS_ROOT} 错渲染为 docs/project/。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { resolveProjectName, isPlaceholderProjectName } from '../src/run/shared.js'

test('占位 project 回退 basename(cwd)', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'proj-name-'))
  try {
    assert.equal(resolveProjectName('project', cwd), basename(cwd), '占位名回退')
    assert.equal(resolveProjectName('', cwd), basename(cwd), '空串回退')
    assert.equal(resolveProjectName(null, cwd), basename(cwd), 'null 回退')
    assert.equal(resolveProjectName('  project  ', cwd), basename(cwd), '空白包裹占位名回退')
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('正常项目名不回退', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'proj-name2-'))
  try {
    assert.equal(resolveProjectName('sillyspec', cwd), 'sillyspec', '正常名原样')
    assert.equal(isPlaceholderProjectName('sillyspec'), false)
    assert.equal(isPlaceholderProjectName('project'), true)
    assert.equal(isPlaceholderProjectName(''), true)
    assert.equal(isPlaceholderProjectName(null), true)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})
