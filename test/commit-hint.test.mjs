/**
 * apply 成功提交指引渲染测试（2026-12-04-cli-defect-fixes / FR-02）
 *
 * 缺陷②：apply 输出建议 `git add --pathspec-from-file=…` 被代提交通道（D-002 只收纯 git
 * 单段命令）拒绝，agent 被迫改用目录级 pathspec 误卷并行会话文件。修复：只给逐文件级
 * `git add --`（分块）+ 同清单 pathspec `git commit`，不再示范 flag/目录级。
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { renderExplicitCommitCommands } from '../src/commit-hint.js'

describe('renderExplicitCommitCommands', () => {
  it('逐文件分块 add + 同清单 pathspec commit，无 pathspec-from-file', () => {
    const files = ['a/1.py', 'a/2.py', 'b/3.ts', 'b/4.ts', 'c/5.ts']
    const h = renderExplicitCommitCommands(files, { chunkSize: 2, message: 'feat: x' })
    assert.equal(h.addLines.length, 3, '5 文件按 2/块 → 3 行')
    assert.ok(h.addLines[0].startsWith('git add -- '))
    assert.deepEqual(h.addLines[0].slice('git add -- '.length).split(' '), ['a/1.py', 'a/2.py'])
    assert.match(h.commitLine, /^git commit -m "feat: x" -- /)
    for (const f of files) assert.ok(h.commitLine.includes(f), `commit 行应含 ${f}`)
    const joined = [...h.addLines, h.commitLine].join('\n')
    assert.ok(!joined.includes('--pathspec-from-file'), '不得出现 --pathspec-from-file')
  })

  it('文件数 ≤ chunkSize 时单行 add', () => {
    const h = renderExplicitCommitCommands(['x.ts'], { chunkSize: 10, message: 'm' })
    assert.deepEqual(h.addLines, ['git add -- x.ts'])
    assert.equal(h.commitLine, 'git commit -m "m" -- x.ts')
  })

  it('空清单返回空结构', () => {
    const h = renderExplicitCommitCommands([], {})
    assert.deepEqual(h.addLines, [])
    assert.equal(h.commitLine, '')
  })

  it('含空格的路径被引号包裹', () => {
    const h = renderExplicitCommitCommands(['has space.py'], { chunkSize: 10 })
    assert.ok(h.addLines[0].includes('"has space.py"'), h.addLines[0])
  })
})
