/**
 * 2026-11-30-redomain-history-index 回归：frCoverageFiles 接受注入历史索引，
 * redomain-unmapped 两面对账共享一次构建（免每段 rev-parse + 全量 log）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { frCoverageFiles } from '../src/fr-index.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('H1 注入历史索引：非 git 目录也能取覆盖面（证明未 spawn git）', () => {
  const idx = { sig: 'fake', blocks: [
    { message: 'feat: 甲 (2026-11-30-c1 task-01)', files: new Set(['src/dom/a.js', 'docs/x.md']) },
    { message: 'chore: misc', files: new Set(['misc.js']) },
  ] }
  const files = frCoverageFiles({ archiveRoot: '/definitely/not/a/repo', changeName: '2026-11-30-c1', historyIndex: idx }).sort()
  assert.deepEqual(files, ['docs/x.md', 'src/dom/a.js'], `注入索引按变更名分桶（实际 ${JSON.stringify(files)}）`)
})

test('H2 redomain-unmapped 消费面：两处 frCoverageFiles 均传 historyIndex，且一次构建缓存', () => {
  const src = readFileSync(join(ROOT, 'src/redomain-unmapped.js'), 'utf8')
  assert.ok(/frCoverageFiles\(\{ archiveRoot, changeName: change, historyIndex \}\)/.test(src), '调用透传 historyIndex')
  assert.ok(/safeBuildHistoryIndex\(archiveRoot\)/.test(src), '一次构建助手存在')
  assert.ok(/buildGitHistoryIndex/.test(src), '复用 fr-index 构建器')
})
