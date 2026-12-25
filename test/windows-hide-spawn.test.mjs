// test/windows-hide-spawn.test.mjs
// 2026-12-25-cli-windows-hide：CLI 内 execFileSync/spawnSync 必须带 windowsHide: true
// （daemon 无自有控制台时，Windows 不会为 git 子进程新开控制台黑框）。

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const EXPECTED = [
  ['src/contract-reconcile.js', 1],
  ['src/delivery-canonical.js', 1],
  ['src/deps-symbol-narrow.js', 1],
  ['src/fr-index.js', 2],
  ['src/merge-driver.js', 1],
  ['src/worktree.js', 2],
  ['src/write-claims.js', 2],
]

/** 从 file 中提取所有 execFileSync(/spawnSync( 调用文本（跳过 import 行与注释行）。 */
function extractCalls(src) {
  const calls = []
  const re = /\b(execFileSync|spawnSync)\s*\(/g
  let m
  while ((m = re.exec(src)) !== null) {
    const lineStart = src.lastIndexOf('\n', m.index) + 1
    const linePrefix = src.slice(lineStart, m.index)
    if (/^\s*import\b/.test(linePrefix) || /^\s*(\*|\/\/)/.test(linePrefix)) continue
    let depth = 0
    let i = src.indexOf('(', m.index)
    let end = -1
    let quote = null
    for (; i < src.length; i += 1) {
      const ch = src[i]
      if (quote) {
        if (ch === '\\') { i += 1; continue }
        if (ch === quote) quote = null
        continue
      }
      if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue }
      if (ch === '(') depth += 1
      else if (ch === ')') {
        depth -= 1
        if (depth === 0) { end = i + 1; break }
      }
    }
    calls.push(end === -1 ? src.slice(m.index) : src.slice(m.index, end))
  }
  return calls
}

test('7 个文件 execFileSync/spawnSync 调用均带 windowsHide', () => {
  let total = 0
  for (const [rel, expected] of EXPECTED) {
    const src = readFileSync(resolve(ROOT, rel), 'utf8')
    const calls = extractCalls(src)
    assert.equal(calls.length, expected, `${rel} 调用数应为 ${expected}`)
    calls.forEach((call, idx) => {
      assert.ok(
        /windowsHide\s*:\s*true/.test(call),
        `${rel} 第 ${idx + 1} 处调用缺少 windowsHide: true:\n${call.slice(0, 200)}`,
      )
    })
    total += calls.length
  }
  assert.equal(total, 10, '7 个文件应共覆盖 10 处调用（9 处本次补齐 + worktree 既有 cmd.exe）')
})
