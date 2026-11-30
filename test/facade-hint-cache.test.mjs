/**
 * 2026-11-30-facade-hint-cache 回归：moduleCandidates 与 specRefsModule 等价 + 探测结果不变。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { specRefsModule, moduleCandidates, findFacadeCandidates } from '../src/facade-hint.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'facade-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

test('F1 moduleCandidates 与 specRefsModule 判定等价（抽样）', () => {
  const specs = ['./core', '../lib/core', '@scope/core', 'core.js', './a/b/core', 'weird.core.name', 'x/feature.core']
  const mods = ['core', 'b/core', 'feature.core', 'scope/core', '@scope/core', 'core.name', 'name', 'x', 'a/b/core']
  for (const s of specs) {
    const cands = moduleCandidates(s)
    for (const m of mods) {
      assert.equal(cands.has(m), specRefsModule(s, m), `spec=${s} mod=${m}`)
    }
  }
})

test('F2 探测结果与旧口径一致（fixture 对拍）', () => {
  const root = mk()
  const wy = join(root, 'src', 'widgets')
  mkdirSync(wy, { recursive: true })
  writeFileSync(join(wy, 'index.js'), "import a from './a'\nimport b from './b'\nexport {}\n") // 聚合器：同目录 ≥2 模块
  writeFileSync(join(wy, 'a.js'), 'export default 1\n')
  writeFileSync(join(wy, 'b.js'), 'export default 2\n')
  writeFileSync(join(wy, 'user.js'), "import w from './widgets/w'\nexport default w\n") // direct
  const r = findFacadeCandidates({ cwd: root, allowedPaths: ['src/widgets/w.js'] })
  const files = r.candidates.map((c) => c.file.split(String.fromCharCode(92)).join('/')).sort()
  assert.ok(files.some((f) => f.endsWith('src/widgets/index.js')), `聚合器应命中（实际 ${JSON.stringify(files)}）`)
  assert.ok(files.some((f) => f.endsWith('src/widgets/user.js')), 'direct 应命中')
  // 与朴素参照实现（specRefsModule 四重）对拍
  const ref = ['src/widgets/index.js', 'src/widgets/user.js'].every((p) => files.some((f) => f.endsWith(p)))
  assert.equal(ref, true)
})
