/**
 * flow 族 local.yaml 读取与 config cat 同候选链（2026-12-25-workspace-bootstrap-consistency FR-01）
 *
 * 背景（2026-12-25 新工作区实测）：平台 pointer 的 specRoot 暂无 local.yaml，而仓内
 * `.sillyspec/local.yaml` 存在——`config cat` 走候选链（spec 根 → cwd 祖先链 → git
 * common-dir）能读到，flow 侧却只直读 `join(specBase,'local.yaml')`，误报
 * 「local.yaml 不存在」拒启（三轮尝试后才由 local detect 写进 specRoot 通过）。
 *
 * 覆盖：
 * 1. 平台 pointer 的 specRoot 缺 local.yaml 而仓内有 → flow start 正常立项；
 * 2. local.yaml 全缺席 → flow start 仍 exit 2 拒启（不放松既有 fail-fast）；
 * 3. readFlowConfig / readDirtyGateIgnore 传入 cwd 时走候选链读仓内配置；不传 cwd
 *    保持原 specBase 口径（存量直调零变化）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { readFlowConfig } from '../src/flow.js'
import { readDirtyGateIgnore } from '../src/flow-parity.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function sh(cwd, args) {
  return execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()
}

/** 临时 git 仓：.sillyspec/local.yaml 在场（含 flow.mode 与 dirty_gate_ignore）。 */
function makeRepo({ withLocalYaml = true } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'flow-ly-'))
  sh(cwd, ['init', '-q'])
  sh(cwd, ['config', 'user.email', 't@t'])
  sh(cwd, ['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  if (withLocalYaml) {
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'),
      'project:\n  type: generic\ncommands:\n  test: node -e "0"\nflow:\n  mode: thin\ndirty_gate_ignore: quicklog, test/.sillyspec\n')
  }
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  sh(cwd, ['add', '.'])
  sh(cwd, ['commit', '-q', '-m', 'base'])
  return cwd
}

function cli(cwd, args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0' },
  })
}

test('平台 pointer 的 specRoot 缺 local.yaml 而仓内有 → flow start 正常立项', () => {
  const cwd = makeRepo()
  const plat = mkdtempSync(join(tmpdir(), 'flow-ly-plat-'))
  writeFileSync(join(cwd, '.sillyspec-platform.json'), JSON.stringify({ specRoot: plat }))
  assert.equal(existsSync(join(plat, 'local.yaml')), false, '前提：platform specRoot 无 local.yaml')
  const change = '2026-12-25-bootstrap-t1'
  try {
    const r = cli(cwd, ['flow', 'start', '--change', change,
      '--input', '平台模式 spec 根缺配置仍可立项\n成功标准：\n- flow start 成功落在平台 spec 根'])
    assert.equal(r.status, 0, `flow start 应成功（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
    assert.ok(existsSync(join(plat, 'changes', change, 'flow-state.yaml')), '变更落在平台 spec 根')
    assert.doesNotMatch(r.stderr, /local\.yaml 不存在/, '不再误报 local.yaml 不存在')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
    rmSync(plat, { recursive: true, force: true })
  }
})

test('local.yaml 全缺席时 flow start 仍 exit 2 拒启', () => {
  const cwd = makeRepo({ withLocalYaml: false })
  try {
    const r = cli(cwd, ['flow', 'start', '--change', '2026-12-25-bootstrap-t2',
      '--input', '配置全缺时拒启\n成功标准：\n- flow start exit 2'])
    assert.equal(r.status, 2, `应 exit 2（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
    assert.match(r.stderr, /local\.yaml 不存在/, '保留既有 fail-fast 文案')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('readFlowConfig / readDirtyGateIgnore 传 cwd 走候选链读仓内配置，不传保持 specBase 口径', () => {
  const cwd = makeRepo()
  const plat = mkdtempSync(join(tmpdir(), 'flow-ly-plat2-'))
  try {
    // 仓内配置写成非缺省值，避免「回落默认值」掩盖读取失败
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'),
      'project:\n  type: generic\nflow:\n  mode: legacy\ndirty_gate_ignore: quicklog, test/.sillyspec\n')
    // 传 cwd：specRoot 无配置 → 回落 cwd 祖先链命中仓内 local.yaml
    assert.equal(readFlowConfig(plat, cwd).mode, 'legacy', '传 cwd 读到仓内 flow 配置')
    assert.deepEqual(readDirtyGateIgnore(plat, cwd), ['quicklog', 'test/.sillyspec'], '传 cwd 读到仓内 dirty_gate_ignore')
    // 不传 cwd：保持原 specBase 口径（缺省 thin / 空清单）
    assert.equal(readFlowConfig(plat).mode, 'thin', '不传 cwd 保持原口径（缺省 thin）')
    assert.deepEqual(readDirtyGateIgnore(plat), [], '不传 cwd 保持原口径（空清单）')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
    rmSync(plat, { recursive: true, force: true })
  }
})
