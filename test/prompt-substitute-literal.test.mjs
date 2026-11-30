/**
 * 2026-11-30-prompt-substitute-literal 回归：注入值中的 $ 替换模式必须按字面保留。
 *
 * 旧实现 `String.replace(re, 字符串值)` 会把值里的 $&/$`/$'/$1/$$ 当替换模式展开——
 * 注入的 git diff / 知识片段 / 命令清单含 $ 时整段 prompt 重复或占位符字面泄漏。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyDynamicReplace, applyRootPlaceholders } from '../src/run/prompt.js'

test('P1 四种 $ 形态在正则替换中字面保留', () => {
  const text = 'A {X} B {X} C'
  const values = ['x$&y', "x$'y", 'x$`y', 'x$$y', 'x$1y']
  for (const v of values) {
    const out = applyDynamicReplace(text, /\{X\}/g, v)
    assert.equal(out, `A ${v} B ${v} C`, `值 ${JSON.stringify(v)} 应字面保留（实际 ${JSON.stringify(out)}）`)
  }
})

test('P2 根路径含 $ 在 applyRootPlaceholders 中字面保留', () => {
  const roots = {
    specRoot: 'C:\\repo$&x',
    docsRoot: '/d$`root',
    projectsRoot: '/p$$',
    workflowsRoot: '/w',
    knowledgeRoot: "/k$'",
  }
  const out = applyRootPlaceholders('{SPEC_ROOT}/a|{DOCS_ROOT}|{PROJECTS_ROOT}|{WORKFLOWS_ROOT}|{KNOWLEDGE_ROOT}', roots)
  assert.equal(out, "C:\\repo$&x/a|/d$`root|/p$$|/w|/k$'")
})

test('P3 常规值替换零回归', () => {
  assert.equal(applyDynamicReplace('A {X} B', /\{X\}/g, 'plain-value'), 'A plain-value B')
  assert.equal(applyDynamicReplace('{X}{X}', /\{X\}/g, 'v'), 'vv')
  const roots = { specRoot: '/root', docsRoot: '/docs', projectsRoot: '/projects', workflowsRoot: '/wf', knowledgeRoot: '/kb' }
  assert.equal(applyRootPlaceholders('{SPEC_ROOT}/s {DOCS_ROOT}/d', roots), '/root/s /docs/d')
  assert.equal(applyRootPlaceholders('no tokens', roots), 'no tokens')
})
