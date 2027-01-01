/**
 * worktree-evidence 统一交付过滤单源测试（2026-12-28-mm-t3-worktree-evidence task-01）
 *
 * 锁死契约（FR-03 / D-008@v1）：
 *   - 排除 .sillyspec/changes/、.sillyspec/.runtime/、.sillyspec/quicklog/、meta.json、
 *     meta.json.bak-*（setBase 备份模式）与 platform 档工具脚手架
 *   - 保留 .sillyspec/docs/、合法项目文档与未知语言/未知扩展名文件（不做语言白名单）
 *   - 仅剩元数据或备份时过滤后为空 → 不判有交付
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyDeliverablePath, filterDeliverableFiles, isPlatformScaffold } from '../src/worktree-evidence.js'

test('meta.json 与 meta.json.bak-* 备份模式排除，交付物保留', () => {
  const files = [
    'meta.json',
    'meta.json.bak-set-base-1700000000000',
    'meta.json.bak-set-base-2027-01-01',
    'src/run.js',
    'src/worktree-evidence.js',
  ]
  assert.deepEqual(filterDeliverableFiles(files), ['src/run.js', 'src/worktree-evidence.js'])
  assert.equal(classifyDeliverablePath('meta.json'), 'excluded')
  assert.equal(classifyDeliverablePath('meta.json.bak-set-base-1'), 'excluded')
  assert.equal(classifyDeliverablePath('src/run.js'), 'deliverable')
})

test('.sillyspec/changes/、.runtime/、quicklog/ 排除；.sillyspec/docs/ 保留', () => {
  const files = [
    '.sillyspec/changes/2026-12-28-x/design.md',
    '.sillyspec/.runtime/sillyspec.db',
    '.sillyspec/.runtime/worktree-backups/x/meta.json.bak-set-base-1',
    '.sillyspec/quicklog/QUICKLOG.md',
    '.sillyspec/docs/sillyspec/modules/foo.md',
    '.sillyspec/docs/sillyspec/scan/PROJECT.md',
    'docs/a.md',
  ]
  assert.deepEqual(filterDeliverableFiles(files), [
    '.sillyspec/docs/sillyspec/modules/foo.md',
    '.sillyspec/docs/sillyspec/scan/PROJECT.md',
    'docs/a.md',
  ])
})

test('platform 档脚手架排除，工具软桶/普通文件保留', () => {
  assert.equal(classifyDeliverablePath('.worktrees/nested/README.md'), 'excluded')
  assert.equal(classifyDeliverablePath('.sillyspec-platform.json'), 'excluded')
  assert.equal(classifyDeliverablePath('.sillyspec-platform-cleaned'), 'excluded')
  assert.equal(classifyDeliverablePath('.sillyspec/knowledge/INDEX.md'), 'excluded')
  assert.equal(classifyDeliverablePath('.sillyspec/local.yaml'), 'excluded')
  // 工具软桶不是硬排（可能被 design 清单正当声明）
  assert.equal(classifyDeliverablePath('.claude/skills/sillyspec-flow/SKILL.md'), 'deliverable')
  assert.equal(classifyDeliverablePath('CLAUDE.md'), 'deliverable')
  assert.equal(classifyDeliverablePath('attachments/a.md'), 'deliverable')
  assert.equal(isPlatformScaffold('.worktrees/x'), true)
  assert.equal(isPlatformScaffold('.sillyspec/docs/x.md'), false)
  assert.equal(isPlatformScaffold(''), false)
})

test('未知扩展名与未知语言文件保留（不做语言白名单）', () => {
  const files = ['foo.unknownext', 'data.xyz', 'Makefile', 'path/with space/file.conf', 'README']
  assert.deepEqual(filterDeliverableFiles(files), files)
})

test('仅剩元数据或备份文件 → 过滤结果为空（不判有交付）', () => {
  assert.deepEqual(filterDeliverableFiles(['meta.json']), [])
  assert.deepEqual(filterDeliverableFiles(['meta.json', 'meta.json.bak-set-base-1700000000000']), [])
  assert.deepEqual(filterDeliverableFiles([]), [])
})

test('反斜杠路径归一后同口径匹配', () => {
  assert.equal(classifyDeliverablePath('.sillyspec\\changes\\x\\design.md'), 'excluded')
  assert.equal(classifyDeliverablePath('.sillyspec\\docs\\x.md'), 'deliverable')
  assert.equal(classifyDeliverablePath('meta.json'), 'excluded')
  assert.equal(isPlatformScaffold('.sillyspec\\knowledge\\INDEX.md'), true)
})
