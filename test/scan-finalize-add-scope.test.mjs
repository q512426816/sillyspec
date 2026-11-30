/**
 * scan 收尾 git add 面收窄（2026-11-30-scan-toolchain-fixes FR-03）。
 *
 * executeScanFinalize 只暂存「本次扫描项目」的 docs/<p>/scan 与 knowledge 已知文件；
 * 非本次项目（如另一注册项目）的改动不得被夹带。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { executeScanFinalize } from '../src/run/scan-profile.js'

const DOCS = ['ARCHITECTURE.md', 'CONVENTIONS.md', 'STRUCTURE.md', 'INTEGRATIONS.md', 'TESTING.md', 'CONCERNS.md', 'PROJECT.md']
const fm = (d) => `---\nauthor: t\ncreated_at: 2026-11-30 00:00:00\nsource_commit: abc1234\nupdated_at: 2026-11-30T00:00:00Z\ngenerator: sillyspec-scan\n---\n\n# ${d}\n`
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

test('finalize 只暂存本次项目 scan 与 knowledge 已知文件', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'scan-finalize-'))
  try {
    git(cwd, ['init', '-q'])
    git(cwd, ['config', 'user.email', 't@t.local'])
    git(cwd, ['config', 'user.name', 't'])
    git(cwd, ['config', 'commit.gpgsign', 'false'])
    mkdirSync(join(cwd, '.sillyspec', 'projects'), { recursive: true })
    for (const p of ['alpha', 'beta']) {
      writeFileSync(join(cwd, '.sillyspec', 'projects', `${p}.yaml`), `name: ${p}\npath: ${p}\nstatus: active\n`)
      const scanDir = join(cwd, '.sillyspec', 'docs', p, 'scan')
      mkdirSync(scanDir, { recursive: true })
      for (const d of DOCS) writeFileSync(join(scanDir, d), fm(d))
    }
    writeFileSync(join(cwd, 'README.md'), 'init\n')
    git(cwd, ['add', '-A'])
    git(cwd, ['commit', '-q', '-m', 'init'])

    // 两个项目各改一份（模拟工作区脏面）
    writeFileSync(join(cwd, '.sillyspec', 'docs', 'alpha', 'scan', 'ARCHITECTURE.md'), fm('ARCHITECTURE.md') + '\n更新 alpha\n')
    writeFileSync(join(cwd, '.sillyspec', 'docs', 'beta', 'scan', 'ARCHITECTURE.md'), fm('ARCHITECTURE.md') + '\n更新 beta\n')

    await executeScanFinalize(cwd, null, ['alpha'])

    const staged = git(cwd, ['diff', '--cached', '--name-only']).split('\n').filter(Boolean).map(s => s.replace(/\\/g, '/'))
    assert.ok(staged.some(f => f.includes('.sillyspec/docs/alpha/scan/')), `应暂存 alpha scan 改动，实际 ${JSON.stringify(staged)}`)
    assert.ok(!staged.some(f => f.includes('.sillyspec/docs/beta/')), `不应暂存 beta（非本次项目），实际 ${JSON.stringify(staged)}`)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
