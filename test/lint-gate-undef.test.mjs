/**
 * 2026-11-30-lint-undef-gate 回归：lint 门 ESLint 阶段的拦截能力与现网零命中。
 *
 * FR-01：fixture 含未声明变量/const 重赋值/重复键 → runStaticLint exit 1 并点名
 * FR-02：src/ bin/ 现网面小集规则零命中（exit 0）
 * 耗时面：全仓 src+bin 实测 ~8-10s（npx 缓存热），套件内可接受。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runStaticLint } from './_static-lint.mjs'

const ROOT = dirname(fileURLToPath(import.meta.url))
const tmpRoots = []
function mkTmp(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix))
  tmpRoots.push(d)
  return d
}
function cleanup() {
  for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows 句柄 */ } }
}

// fixture 目录需要仓根 eslint.config.mjs——复制进去（-c 相对 cwd，fixture 跑在临时 cwd）
function makeFixtureDir() {
  const d = mkTmp('lg-undef-')
  copyFileSync(join(ROOT, '..', 'eslint.config.mjs'), join(d, 'eslint.config.mjs'))
  return d
}

test('FR-01 fixture 含未声明变量/const 重赋值/重复键 → ESLint 阶段 exit 1 并点名', async () => {
  const d = makeFixtureDir()
  writeFileSync(join(d, 'bad-undef.js'), 'export const x = undefinedSymbolHere;\n')
  writeFileSync(join(d, 'bad-const.js'), 'const y = 1;\nexport const f = () => { y = 2; return y; };\n')
  writeFileSync(join(d, 'bad-dupe.js'), 'export const obj = { a: 1, a: 2 };\n')
  const r = await runStaticLint(['.'], { cwd: d, timeoutMs: 120_000 })
  assert.equal(r.code, 1, `应 exit 1（实得 code=${r.code}；output 尾：${(r.output || '').slice(-300)}）`)
  assert.ok(r.output.includes('bad-undef.js'), '输出点名 bad-undef.js')
  assert.ok(r.output.includes('no-undef'), '输出点名 no-undef 规则')
  assert.ok(r.output.includes('bad-const.js'), '输出点名 bad-const.js')
  assert.ok(r.output.includes('no-const-assign'), '输出点名 no-const-assign 规则')
  assert.ok(r.output.includes('bad-dupe.js'), '输出点名 bad-dupe.js')
  assert.ok(r.output.includes('no-dupe-keys'), '输出点名 no-dupe-keys 规则')
})

test('FR-01b 干净 fixture → exit 0（拦截非误伤）', async () => {
  const d = makeFixtureDir()
  writeFileSync(join(d, 'clean.js'), 'const ok = 1;\nexport const g = () => ok + 1;\n')
  const r = await runStaticLint(['.'], { cwd: d, timeoutMs: 120_000 })
  assert.equal(r.code, 0, `干净面应通过（output：${(r.output || '').slice(-200)}）`)
})

test('FR-02 src/ bin/ 现网面小集规则零命中', async () => {
  const r = await runStaticLint(['src', 'bin'], { cwd: join(ROOT, '..'), timeoutMs: 300_000 })
  assert.equal(r.code, 0, `现网面应零命中（output 尾：${(r.output || '').slice(-400)}）`)
})

process.on('exit', cleanup)
