/**
 * 2026-11-30-code-face-reverse 回归：代码面判定反向口径（不枚举语言/扩展名）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isCodeFaceFile } from '../src/run/code-face-key.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('F1 语言中立：Dart/.m/.sql/.sh/.go/.ex 等均判代码面', () => {
  for (const p of ['lib/main.dart', 'ios/AppDelegate.m', 'db/migrations/001.sql', 'scripts/build.sh', 'cmd/server/main.go', 'src/x.ex', 'web/index.html', 'styles/app.css']) {
    assert.equal(isCodeFaceFile(p), true, `${p} 应判代码面`)
  }
})

test('F2 规范/文档面仍排除：.sillyspec/ docs/ *.md', () => {
  for (const p of ['.sillyspec/changes/x/design.md', 'docs/analysis/a.md', 'README.md', 'foo/bar.MD']) {
    assert.equal(isCodeFaceFile(p), false, `${p} 应判非代码面`)
  }
  assert.equal(isCodeFaceFile(''), false)
  assert.equal(isCodeFaceFile(null), false)
})

test('F3 消费面单源：quick 门与 verify-postcheck 均引用 isCodeFaceFile', () => {
  const qa = readFileSync(join(ROOT, 'src/run/quick-audit.js'), 'utf8')
  const vp = readFileSync(join(ROOT, 'src/verify-postcheck.js'), 'utf8')
  assert.ok(/filter\(isCodeFaceFile\)|filter\(\s*\(f\)\s*=>\s*isCodeFaceFile\(f\)/.test(qa), 'quick 门用 isCodeFaceFile 过滤代码面')
  assert.ok(/isCodeFaceFile\(p\)/.test(vp), 'verify-postcheck 依赖面用 isCodeFaceFile')
})
