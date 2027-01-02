/**
 * micro-contract 分类器回归（2026-12-30-micro-contract-and-hunk-noise FR-01/02/03）。
 *
 * 锁定：内部模块共享导出不升档 vs 公开面（入口/可达链/路由/DTO/SDK/契约路径/跨包依赖）升档；
 * 保守回退（无 cwd / 无 package.json / 解析失败 / 未知语言）；权限文案与文档豁免；Python/Go 同类。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  classifyDeclarationEscalation, classifyFilePublic, createFaceCache, isDocLikeFile, maskNonCodeLine,
  maskSegmentChangedLines,
} from '../src/micro-contract.js'
import { evaluateMicroEscalation } from '../src/flow-micro.js'
import { MICRO_PERMISSION_RE } from '../src/risk-signals.js'

const segMod = (p, body) => `diff --git a/${p} b/${p}\nindex 1111111..2222222 100644\n--- a/${p}\n+++ b/${p}\n${body}`

function cleanup(dir) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ } }

function write(cwd, rel, content) {
  const full = join(cwd, rel)
  mkdirSync(join(full, '..'), { recursive: true })
  writeFileSync(full, content)
}

/** 应用型仓：前端 web 应用（private、无 exports/main）——内部组件目录。 */
function makeAppRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'micro-contract-app-'))
  write(cwd, 'package.json', JSON.stringify({ name: 'web-app', private: true }, null, 2))
  write(cwd, 'src/components/daemon/runtime-session-helpers.tsx', 'export const x = 1\n')
  return cwd
}

/** 库型仓：exports/main 指向 dist/index.js，源码入口 src/index.ts 经 re-export 暴露。 */
function makeLibRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'micro-contract-lib-'))
  write(cwd, 'package.json', JSON.stringify({
    name: 'my-lib',
    main: './dist/index.js',
    exports: { '.': { import: './dist/index.js', types: './dist/index.d.ts' } },
  }, null, 2))
  write(cwd, 'src/index.ts', "export * from './helpers'\nexport function topLevel() { return 1 }\n")
  write(cwd, 'src/helpers.ts', 'export function helperA() { return 1 }\n')
  write(cwd, 'src/internal-tool.ts', 'export function tool() { return 1 }\n')
  return cwd
}

test('内部共享导出非公开面不升档；公开入口/包导出/重新导出/路由/DTO/SDK/签名修改/跨包消费升档', () => {
  const cwd = makeAppRepo()
  try {
    // 1) 内部组件 helper 新增导出 → 内部共享，不升档，留痕带文件行号
    const p1 = segMod('src/components/daemon/runtime-session-helpers.tsx', '@@ -1,0 +2,2 @@\n+export function reviveUnpairedToolSegments(segments: TurnSegment[]): TurnSegment[] {\n+  return segments\n')
    const r1 = classifyDeclarationEscalation({ cwd, patchText: p1, files: ['src/components/daemon/runtime-session-helpers.tsx'] })
    assert.equal(r1.escalate, false, `内部共享不应升档：${JSON.stringify(r1.hits)}`)
    assert.equal(r1.internal.length, 1)
    assert.equal(r1.internal[0].file, 'src/components/daemon/runtime-session-helpers.tsx')
    assert.equal(r1.internal[0].line, 2)
    assert.equal(r1.internal[0].symbol, 'reviveUnpairedToolSegments')
    assert.ok(r1.checkedSignals.some((s) => s.includes('internal-share:src/components/daemon/runtime-session-helpers.tsx:reviveUnpairedToolSegments')))

    // 2) 路由文件（Next.js app router route.ts）→ 公开契约 → 升档
    const routeFile = 'src/app/api/health/route.ts'
    const rRoute = classifyDeclarationEscalation({ cwd, patchText: segMod(routeFile, '@@ -0,0 +1 @@\n+export function GET() { return new Response("ok") }\n'), files: [routeFile] })
    assert.equal(rRoute.escalate, true, '路由文件 export 应升档')
    assert.equal(rRoute.hits[0].kind, 'public-face')

    // 3) 契约层路径：api/、sdk/、api-types、*.d.ts
    for (const [f, line, kind] of [
      ['src/api/user.ts', '+export function createUser() {}', 'public-face'],
      ['src/sdk/client.ts', '+export function openClient() {}', 'public-face'],
      ['src/lib/api-types.ts', '+export function makeDto() {}', 'public-face'],
      ['src/contracts/order.ts', '+export interface OrderDto { id: string }', 'public-face'],
    ]) {
      const r = classifyDeclarationEscalation({ cwd, patchText: segMod(f, `@@ -0,0 +1 @@\n${line}\n`), files: [f] })
      assert.equal(r.escalate, true, `${f} 应判公开面升档`)
      assert.equal(r.hits[0].kind, kind)
    }
    const dts = classifyDeclarationEscalation({ cwd, patchText: segMod('src/types.d.ts', '@@ -0,0 +1 @@\n+export interface ApiShape { id: string }\n'), files: ['src/types.d.ts'] })
    assert.equal(dts.escalate, true, '*.d.ts 应升档')

    // 4) 显式 re-export / CJS 导出赋值：无论位置恒升档
    const reexport = classifyDeclarationEscalation({ cwd, patchText: segMod('src/components/daemon/barrel.ts', "@@ -0,0 +1 @@\n+export { reviveUnpairedToolSegments } from './runtime-session-helpers'\n"), files: ['src/components/daemon/barrel.ts'] })
    assert.equal(reexport.escalate, true, 'export {...} 恒升档')
    assert.equal(reexport.hits[0].kind, 're-export')
    const cjs = classifyDeclarationEscalation({ cwd, patchText: segMod('src/components/daemon/old.js', '@@ -0,0 +1 @@\n+module.exports = { revive }\n'), files: ['src/components/daemon/old.js'] })
    assert.equal(cjs.escalate, true, 'module.exports 恒升档')

    // 5) 保守回退：export 解构无符号名 → unclassified 升档
    const destructure = classifyDeclarationEscalation({ cwd, patchText: segMod('src/components/daemon/h.tsx', '@@ -0,0 +1 @@\n+export const { a, b } = obj\n'), files: ['src/components/daemon/h.tsx'] })
    assert.equal(destructure.escalate, true, '无符号导出形态保守升档')
  } finally { cleanup(cwd) }

  // 6) 库型仓：入口可达链 + 内部 import 不判安全 + 签名修改 + 非入口文件
  const lib = makeLibRepo()
  try {
    const cache = createFaceCache()
    assert.equal(classifyFilePublic({ cwd: lib, relFile: 'src/index.ts', cache }).isPublic, true)
    // 入口 re-export 可达的 helpers 属于公开面 → 新增导出升档，且不能被「有内部 import」判安全
    const reachPatch = segMod('src/helpers.ts', '@@ -1,0 +2 @@\n+export function newApi() { return 2 }\n')
      + segMod('src/internal-tool.ts', "@@ -1,0 +2 @@\n+import { newApi } from './helpers'\n+export const x = newApi()\n")
    const rReach = classifyDeclarationEscalation({ cwd: lib, patchText: reachPatch, files: ['src/helpers.ts', 'src/internal-tool.ts'] })
    assert.equal(rReach.escalate, true, '入口 re-export 可达 + 内部 import 共存仍须升档')
    assert.ok(rReach.hits.some((h) => h.file === 'src/helpers.ts' && h.kind === 'public-face'))
    // 公开入口新增 API
    const rAdd = classifyDeclarationEscalation({ cwd: lib, patchText: segMod('src/index.ts', '@@ -2,0 +3 @@\n+export function addedApi() { return 3 }\n'), files: ['src/index.ts'] })
    assert.equal(rAdd.escalate, true, '公开入口新增 API 应升档')
    // 公开入口已有导出签名修改（- 与 + 均升档，多行不丢）
    const rMod = classifyDeclarationEscalation({ cwd: lib, patchText: segMod('src/index.ts', '@@ -2,1 +2,1 @@\n-export function topLevel() { return 1 }\n+export function topLevel(a: number) { return a }\n'), files: ['src/index.ts'] })
    assert.equal(rMod.escalate, true, '公开入口签名修改应升档')
    assert.equal(rMod.hits.length, 2)
    // 公开入口删除导出
    const rDel = classifyDeclarationEscalation({ cwd: lib, patchText: segMod('src/index.ts', '@@ -2 +1,0 @@\n-export function topLevel() { return 1 }\n'), files: ['src/index.ts'] })
    assert.equal(rDel.escalate, true, '公开入口删除导出应升档')
    // 非公开面文件（不在入口可达链、非 import 型）的导出声明/签名修改 → 内部共享
    const rInternal = classifyDeclarationEscalation({ cwd: lib, patchText: segMod('src/internal-tool.ts', '@@ -1,1 +1,1 @@\n-export function tool() { return 1 }\n+export function tool(x: number) { return x }\n'), files: ['src/internal-tool.ts'] })
    assert.equal(rInternal.escalate, false, `非公开面文件的签名修改属内部共享：${JSON.stringify(rInternal.hits)}`)
    assert.equal(rInternal.internal.length, 2)
    // 公开入口重新导出（index.ts 新增 re-export 行）→ 恒升档
    const rReexp = classifyDeclarationEscalation({ cwd: lib, patchText: segMod('src/index.ts', "@@ -2,0 +3 @@\n+export { tool } from './internal-tool'\n"), files: ['src/index.ts'] })
    assert.equal(rReexp.escalate, true)
    assert.equal(rReexp.hits[0].kind, 're-export')
  } finally { cleanup(lib) }

  // 7) 跨包消费：同仓其他 package.json 依赖该包名 → 整包公开面
  const mono = mkdtempSync(join(tmpdir(), 'micro-contract-mono-'))
  try {
    write(mono, 'packages/a/package.json', JSON.stringify({ name: '@scope/a', main: './src/index.ts' }, null, 2))
    write(mono, 'packages/a/src/index.ts', 'export const base = 1\n')
    write(mono, 'packages/a/src/foo.ts', 'export const foo = 1\n')
    write(mono, 'packages/b/package.json', JSON.stringify({ name: '@scope/b', dependencies: { '@scope/a': 'workspace:*' } }, null, 2))
    write(mono, 'packages/b/src/index.ts', "import { foo } from '@scope/a'\nexport const y = foo\n")
    const rCross = classifyDeclarationEscalation({ cwd: mono, patchText: segMod('packages/a/src/foo.ts', '@@ -1,0 +2 @@\n+export function crossApi() { return 2 }\n'), files: ['packages/a/src/foo.ts'] })
    assert.equal(rCross.escalate, true, '跨包被依赖包的导出改动应升档')
    assert.equal(rCross.hits[0].kind, 'public-face')
  } finally { cleanup(mono) }
})

test('保守回退：无 cwd、无 package.json、解析失败、degraded 证据仍升档', () => {
  const patch = (f) => segMod(f, '@@ -1,0 +2 @@\n+export function f() { return 1 }\n')
  // 1) 无 cwd → 保守升档
  const noCwd = classifyDeclarationEscalation({ cwd: null, patchText: patch('src/components/a.tsx'), files: ['src/components/a.tsx'] })
  assert.equal(noCwd.escalate, true, '无 cwd 必须保守升档')
  assert.equal(noCwd.hits[0].kind, 'unresolved-public-face')
  // 2) 无 package.json 的目录 → 保守升档
  const bare = mkdtempSync(join(tmpdir(), 'micro-contract-bare-'))
  try {
    write(bare, 'src/a/util.ts', 'export const a = 1\n')
    const r = classifyDeclarationEscalation({ cwd: bare, patchText: patch('src/a/util.ts'), files: ['src/a/util.ts'] })
    assert.equal(r.escalate, true, '无 package.json 必须保守升档')
    assert.equal(r.hits[0].kind, 'unresolved-public-face')
  } finally { cleanup(bare) }
  // 3) package.json 解析失败 → 保守升档
  const broken = mkdtempSync(join(tmpdir(), 'micro-contract-broken-'))
  try {
    write(broken, 'package.json', '{ not json')
    write(broken, 'src/a/util.ts', 'export const a = 1\n')
    const r = classifyDeclarationEscalation({ cwd: broken, patchText: patch('src/a/util.ts'), files: ['src/a/util.ts'] })
    assert.equal(r.escalate, true, '坏 package.json 必须保守升档')
    assert.equal(r.hits[0].kind, 'unresolved-public-face')
  } finally { cleanup(broken) }
  // 4) 入口声明了导出但源文件不可解析（dist 产物不在仓里且无 src 候选）→ 保守（entry-unresolved-conservative）
  const unresolved = mkdtempSync(join(tmpdir(), 'micro-contract-unres-'))
  try {
    write(unresolved, 'package.json', JSON.stringify({ name: 'lib-x', exports: { './*': './dist/*.js' } }))
    write(unresolved, 'src/a/util.ts', 'export const a = 1\n')
    const r = classifyDeclarationEscalation({ cwd: unresolved, patchText: patch('src/a/util.ts'), files: ['src/a/util.ts'] })
    assert.equal(r.escalate, true, '入口通配无法解析须保守升档')
  } finally { cleanup(unresolved) }
  // 5) 未知语言（public class）→ 保守升档
  const javaRepo = mkdtempSync(join(tmpdir(), 'micro-contract-java-'))
  try {
    write(javaRepo, 'package.json', JSON.stringify({ name: 'j', private: true }))
    const r = classifyDeclarationEscalation({ cwd: javaRepo, patchText: segMod('src/Main.java', '@@ -0,0 +1 @@\n+public class Main {}\n'), files: ['src/Main.java'] })
    assert.equal(r.escalate, true, 'Java public class 保守升档')
  } finally { cleanup(javaRepo) }
})

test('权限文案与注释字面量不误判、文档文件豁免、真实权限原语仍升档', () => {
  // 字符串/注释剥离：案例一的 "Runtime Policy 拒绝" 文案与 JSDoc 注释不再命中权限信号
  const proseLine = '  if (body.startsWith("Runtime Policy 拒绝")) return true;'
  assert.equal(MICRO_PERMISSION_RE.test(maskNonCodeLine(proseLine, 'src/a.ts')), false, '字符串文案不应命中')
  const jsdocLine = ' * 最终结果权威；真正的 Runtime Policy 拒绝只体现在 result 文本）。故关键词必须精准，'
  assert.equal(MICRO_PERMISSION_RE.test(maskNonCodeLine(jsdocLine, 'src/a.ts')), false, 'JSDoc 续行不应命中')
  const commentLine = '// policy check note: grant access later'
  assert.equal(MICRO_PERMISSION_RE.test(maskNonCodeLine(commentLine, 'src/a.ts')), false, '行注释不应命中')
  const pyComment = '# permission policy toggles in follow-up'
  assert.equal(MICRO_PERMISSION_RE.test(maskNonCodeLine(pyComment, 'pkg/a.py')), false, 'Python 注释不应命中')
  // 真实代码标识符/对象键/调用不剥离 → 仍命中
  for (const codeLine of [
    'const permissions = getPermissions()',
    'if (!user.authorize()) throw new Error("deny")',
    'const cfg = { permission: "write", policy: "strict" }',
    'acl.push(entry)',
    'grant(userId)',
    'revoke(token)',
  ]) {
    assert.equal(MICRO_PERMISSION_RE.test(maskNonCodeLine(codeLine, 'src/a.ts')), true, `真实权限原语仍应命中：${codeLine}`)
  }
  // 文档文件不参与内容信号扫描（留痕 doc_exempt）
  assert.equal(isDocLikeFile('docs/module.md'), true)
  assert.equal(isDocLikeFile('src/a.ts'), false)
  const cwd = makeAppRepo()
  try {
    write(cwd, '.sillyspec/docs/frontend/modules/x.md', '# doc\n')
    const patch = segMod('.sillyspec/docs/frontend/modules/x.md', '@@ -0,0 +1,2 @@\n+<tool_use_error> Runtime Policy 拒绝\n+export function documented() {}\n')
    const r = classifyDeclarationEscalation({ cwd, patchText: patch, files: ['.sillyspec/docs/frontend/modules/x.md'] })
    assert.equal(r.escalate, false, '文档文件不应触发声明升档')
    assert.ok(r.checkedSignals.includes('doc_exempt:.sillyspec/docs/frontend/modules/x.md'))
  } finally { cleanup(cwd) }
})

test('Python 公开面与 Go main/internal 同类误判处理', () => {
  // Python：有包结构标记 → 包内非公开 def / 缩进方法不升档；__init__ re-export / __all__ 公开 def 升档
  const py = mkdtempSync(join(tmpdir(), 'micro-contract-py-'))
  try {
    write(py, 'pyproject.toml', '[project]\nname = "pkg"\n')
    write(py, 'pkg/__init__.py', 'from .helpers import public_fn\n__all__ = ["public_fn"]\n')
    write(py, 'pkg/helpers.py', 'def public_fn():\n    return 1\n\ndef internal_helper():\n    return 2\n')
    write(py, 'pkg/models.py', 'class M:\n    def method(self):\n        return 1\n')
    const rInternal = classifyDeclarationEscalation({ cwd: py, patchText: segMod('pkg/helpers.py', '@@ -1,0 +4 @@\n+def internal_helper():\n'), files: ['pkg/helpers.py'] })
    assert.equal(rInternal.escalate, false, `Python 包内非公开 def 属内部共享：${JSON.stringify(rInternal.hits)}`)
    assert.equal(rInternal.internal[0].symbol, 'internal_helper')
    const rPublic = classifyDeclarationEscalation({ cwd: py, patchText: segMod('pkg/helpers.py', '@@ -1,0 +2 @@\n+def public_fn():\n'), files: ['pkg/helpers.py'] })
    assert.equal(rPublic.escalate, true, 'Python re-export 公开符号应升档')
    const rMethod = classifyDeclarationEscalation({ cwd: py, patchText: segMod('pkg/models.py', '@@ -2,0 +3 @@\n+    def another(self):\n'), files: ['pkg/models.py'] })
    assert.equal(rMethod.escalate, false, '缩进 def 是方法，不属模块导出')
    const rInit = classifyDeclarationEscalation({ cwd: py, patchText: segMod('pkg/__init__.py', '@@ -1,0 +3 @@\n+def exposed():\n'), files: ['pkg/__init__.py'] })
    assert.equal(rInit.escalate, true, '__init__.py 公开面声明应升档')
  } finally { cleanup(py) }
  // Python 无包结构标记 → 保守升档
  const pyBare = mkdtempSync(join(tmpdir(), 'micro-contract-pybare-'))
  try {
    write(pyBare, 'script.py', 'def f():\n    return 1\n')
    const r = classifyDeclarationEscalation({ cwd: pyBare, patchText: segMod('script.py', '@@ -1,0 +3 @@\n+def g():\n'), files: ['script.py'] })
    assert.equal(r.escalate, true, '无包结构标记的 Python 保守升档')
  } finally { cleanup(pyBare) }
  // Go：package main / internal/ 路径不升档；普通包导出 func 升档；文件缺失保守升档
  const go = mkdtempSync(join(tmpdir(), 'micro-contract-go-'))
  try {
    write(go, 'package.json', JSON.stringify({ name: 'gosvc', private: true }))
    write(go, 'cmd/tool/main.go', 'package main\n\nfunc main() {}\n')
    write(go, 'internal/util/util.go', 'package util\n\nfunc Existing() {}\n')
    write(go, 'pkg/api/api.go', 'package api\n\nfunc Existing() {}\n')
    const rMain = classifyDeclarationEscalation({ cwd: go, patchText: segMod('cmd/tool/main.go', '@@ -1,0 +3 @@\n+func Helper() {}\n'), files: ['cmd/tool/main.go'] })
    assert.equal(rMain.escalate, false, 'package main 的导出 func 不属对外契约')
    const rInt = classifyDeclarationEscalation({ cwd: go, patchText: segMod('internal/util/util.go', '@@ -1,0 +3 @@\n+func Helper() {}\n'), files: ['internal/util/util.go'] })
    assert.equal(rInt.escalate, false, 'internal/ 路径不属对外契约')
    const rApi = classifyDeclarationEscalation({ cwd: go, patchText: segMod('pkg/api/api.go', '@@ -1,0 +3 @@\n+func Helper() {}\n'), files: ['pkg/api/api.go'] })
    assert.equal(rApi.escalate, true, '普通包导出 func 仍升档')
    const rMissing = classifyDeclarationEscalation({ cwd: go, patchText: segMod('pkg/other/x.go', '@@ -1,0 +3 @@\n+func Helper() {}\n'), files: ['pkg/other/x.go'] })
    assert.equal(rMissing.escalate, true, 'Go 文件不可读保守升档')
  } finally { cleanup(go) }
})

test('升档诊断：命中文件行号原因完整、多信号同时命中不丢原因', () => {
  const cwd = makeAppRepo()
  try {
    write(cwd, 'src/api/user.ts', 'export const api = 1\n')
    const patch = [
      segMod('src/components/daemon/util.tsx', '@@ -1,0 +2 @@\n+export function internalHelper() { return 1 }\n'),
      segMod('src/api/user.ts', '@@ -1,0 +2 @@\n+export function publicApi() { return 2 }\n'),
      segMod('src/components/daemon/perm.ts', '@@ -0,0 +1 @@\n+const permissions = getPermissions()\n'),
    ].join('')
    const files = ['src/components/daemon/util.tsx', 'src/api/user.ts', 'src/components/daemon/perm.ts', 'migrations/001.sql']
    const ev = evaluateMicroEscalation({ cwd, patchText: patch, frozenFiles: files, scope: [] })
    assert.equal(ev.escalate, true)
    // 多信号同时命中不丢原因（DECL 公开面 + 权限 + 路径）
    assert.ok(ev.reasons.includes('content_signal:DECLARATION_RE'), `reasons: ${JSON.stringify(ev.reasons)}`)
    assert.ok(ev.reasons.includes('content_signal:PERMISSION_RE'))
    assert.ok(ev.reasons.includes('path_signal:migrations/001.sql'))
    // 内部共享留痕且不进入 DECL 升档命中
    assert.ok(ev.checkedSignals.some((s) => s.includes('internal-share:src/components/daemon/util.tsx:internalHelper')), '内部共享留痕')
    const declFinding = ev.findings.find((f) => f.rule === 'content-signal:DECLARATION_RE')
    assert.ok(declFinding, 'DECL 升档 finding 在场')
    assert.deepEqual(declFinding.files, ['src/api/user.ts'], '只有公开面文件进入升档命中')
    assert.ok(declFinding.evidence.some((e) => e.includes('src/api/user.ts:2')), `evidence 含文件:行号：${JSON.stringify(declFinding.evidence)}`)
    const permFinding = ev.findings.find((f) => f.rule === 'content-signal:PERMISSION_RE')
    assert.ok(permFinding && permFinding.evidence.some((e) => e.includes('src/components/daemon/perm.ts:1')), `权限 evidence 带文件行号：${JSON.stringify(permFinding && permFinding.evidence)}`)
    const pathFinding = ev.findings.find((f) => f.rule === 'path-signal')
    assert.ok(pathFinding && pathFinding.files.includes('migrations/001.sql'))
    // 无公开面信号时：内部共享不升档（正常选道/复核链路）
    const internalOnly = evaluateMicroEscalation({
      cwd,
      patchText: segMod('src/components/daemon/util.tsx', '@@ -1,0 +2 @@\n+export function anotherHelper() { return 1 }\n'),
      frozenFiles: ['src/components/daemon/util.tsx'], scope: ['src/components/daemon/util.tsx'],
    })
    assert.equal(internalOnly.escalate, false, `内部共享不应升档：${JSON.stringify(internalOnly.reasons)}`)
  } finally { cleanup(cwd) }
})

// ── P1-15（2027-01-02-micro-escalation-false-positives）：跨行掩蔽状态机 + DECLARATION 测试豁免 ──
// 用户实测坑：多行三引号 docstring 的续行（行内无引号）逃过单行 maskNonCodeLine 命中 PERMISSION_RE；
// 测试模块 def test_* 声明被分类器判 unresolved-public-face 连锁升档。

test('maskSegmentChangedLines：多行 docstring 续行掩蔽，真实代码行保留（P1-15 坑1-连锁3 单元）', () => {
  const seg = [
    '@@ -10,2 +10,8 @@',
    ' def existing():',
    '+def new_case():',
    '+    """',
    '+    autoStart 键，grant 授权行为与 CREATE TABLE 说明',
    '+    """',
    '+    return client.grant(role)',
    '+    x = policy_map["k"]',
  ].join('\n')
  const rows = maskSegmentChangedLines({ seg, file: 'backend/src/patrol_service.py' })
  assert.equal(rows.length, 6)
  assert.deepEqual(rows.map((r) => r.sign), ['+', '+', '+', '+', '+', '+'])
  const byLine = new Map(rows.map((r) => [r.lineNo, r]))
  assert.ok(byLine.get(11).masked.includes('def new_case'), 'docstring 首行前正常代码保留')
  assert.equal(byLine.get(12).masked.trim(), '', 'docstring 开引号行掩蔽')
  assert.ok(!/grant|CREATE|autoStart/.test(byLine.get(13).masked), 'docstring 续行（行内无引号）被段级状态掩蔽')
  assert.ok(!/grant|CREATE/.test(byLine.get(14).masked), 'docstring 闭引号行掩蔽（引号占位除外）')
  assert.ok(byLine.get(15).masked.includes('grant'), 'docstring 结束后真实代码行保留（grant 可命中）')
  assert.ok(byLine.get(16).masked.includes('policy_map'), '后续代码行正常保留')
  // 原行文本保留（lint 扫描面需要原行）
  assert.ok(rows.every((r) => typeof r.text === 'string' && r.text.length > 0))
})

test('maskSegmentChangedLines：块注释续行掩蔽（C 系）与 JS 模板字面量跨行掩蔽', () => {
  // 块注释续行：首行 /* 无闭合、中间行无引号无注释符
  const cmt = [
    '@@ -1,1 +1,5 @@',
    ' const a = 1',
    '+/* grant 授权策略说明：',
    '+   多行注释续行含 policy 词',
    '+ */',
    '+const b = a + 1',
  ].join('\n')
  const r1 = maskSegmentChangedLines({ seg: cmt, file: 'web/src/policy.ts' })
  assert.equal(r1[0].masked.trim(), '', '/* 开启行掩蔽')
  assert.equal(r1[1].masked.trim(), '', '块注释续行掩蔽')
  assert.equal(r1[2].masked.trim(), '', '*/ 闭合行掩蔽')
  assert.ok(r1[3].masked.includes('const b'), '块注释结束后代码保留')
  // JS 模板字面量跨行（SQL 模板场景）
  const tpl = [
    '@@ -1,1 +1,4 @@',
    ' const q = 1',
    '+const sql = `SELECT 1',
    '+FROM t WHERE grant = 1`',
    '+const ok = sql',
  ].join('\n')
  const r2 = maskSegmentChangedLines({ seg: tpl, file: 'web/src/db.ts' })
  assert.ok(!r2[1].masked.includes('grant'), '模板字面量续行掩蔽（闭合占位除外）')
  assert.ok(r2[2].masked.includes('const ok'), '模板闭合后代码保留')
})

test('maskSegmentChangedLines：hunk 起点重置状态（hunk 间不传染）；- 行走旧状态流', () => {
  const seg = [
    '@@ -1,2 +1,3 @@',
    ' base = 0',
    '+"""',
    '+ hunk 内 docstring',
    '@@ -20,2 +21,3 @@',
    ' other = 0',
    '+grant(role)',
  ].join('\n')
  const rows = maskSegmentChangedLines({ seg, file: 'backend/src/svc.py' })
  // 第二 hunk 起点重置：hunk 1 尾部未闭合不传染到 hunk 2——真实代码行 grant 必须保留可命中
  const grantRow = rows.find((r) => r.text.includes('grant(role)'))
  assert.ok(grantRow.masked.includes('grant'), 'hunk 边界重置后真实代码不因前 hunk 未闭合被掩蔽')
  // - 行（删除行）也进结果且走旧文件状态流
  const del = [
    '@@ -5,2 +5,2 @@',
    '-"""',
    '-旧 docstring 行含 grant',
    '+def fresh():',
    '+    pass',
  ].join('\n')
  const rd = maskSegmentChangedLines({ seg: del, file: 'backend/src/x.py' })
  assert.deepEqual(rd.map((r) => r.sign), ['-', '-', '+', '+'])
  assert.equal(rd[1].masked.trim(), '', '- 行续行同样掩蔽')
})

test('maskNonCodeLine 单行语义不变（既有行为锚）', () => {
  assert.equal(maskNonCodeLine('const x = 1 // grant', 'a.js'), 'const x = 1 ')
  assert.ok(!maskNonCodeLine('"""grant in one line"""', 'a.py').includes('grant'), '同行闭合三引号内容剔除')
  // 同行闭合块注释 → 注释剔除、代码骨架保留
  const m = maskNonCodeLine('/* grant */ const y = policy_map', 'a.ts')
  assert.ok(!m.includes('grant'), '同行闭合块注释内容剔除')
  assert.ok(m.includes('policy_map'), '代码骨架保留')
  assert.equal(maskNonCodeLine('# grant 注释', 'a.py'), '')
  assert.equal(maskNonCodeLine('x = "grant in string"  # 尾注释', 'a.py'), 'x = ""  ')
})

test('evaluateMicroEscalation：多行 docstring / 块注释续行不命中内容信号，真实代码行命中仍升档（P1-15 坑1-连锁3 集成）', () => {
  // 场景 1：非测试 py 文件的多行 docstring 含权限/DDL 词 → 掩蔽不升档
  const f = 'backend/src/patrol_service.py'
  const segDoc = segMod(f, [
    '@@ -10,2 +10,9 @@',
    ' def run(self):',
    '+    """',
    '+    autoStart 键，grant 授权后再入队；',
    '+    历史迁移用 CREATE TABLE 语句已废弃',
    '+    """',
    '+    return self.queue.push(job)',
  ].join('\n') + '\n')
  const r1 = evaluateMicroEscalation({ patchText: segDoc, frozenFiles: [f], scope: [], cwd: null })
  assert.equal(r1.escalate, false, `docstring 续行掩蔽：${JSON.stringify(r1.reasons)}`)
  // 场景 2：真实代码行含 grant（调用形态）→ 仍升档
  const segCode = segMod(f, [
    '@@ -10,2 +10,4 @@',
    ' def run(self):',
    '+    client.grant(role, user)',
    '+    return ok',
  ].join('\n') + '\n')
  const r2 = evaluateMicroEscalation({ patchText: segCode, frozenFiles: [f], scope: [], cwd: null })
  assert.ok(r2.escalate, '真实代码行命中仍升档')
  assert.ok(r2.reasons.includes('content_signal:PERMISSION_RE'))
  // 场景 3：JS 块注释续行含权限词 → 掩蔽不升档
  const jf = 'web/src/policy.ts'
  const segCmt = segMod(jf, [
    '@@ -1,2 +1,5 @@',
    ' const x = 1',
    '+/* grant 授权策略说明：',
    '+   多行注释续行含 policy 词',
    '+ */',
    '+const y = compute(x)',
  ].join('\n') + '\n')
  const r3 = evaluateMicroEscalation({ patchText: segCmt, frozenFiles: [jf], scope: [], cwd: null })
  assert.equal(r3.escalate, false, `块注释续行掩蔽：${JSON.stringify(r3.reasons)}`)
})

test('DECLARATION 测试豁免：测试模块文件级 + def test_* 符号级 test-exempt；re-export 恒升档；非测试 def 判定不变（P1-15 坑1-连锁2）', () => {
  // 1) 测试用例文件的 async def test_* → 豁免（无 cwd 也不再 unresolved-public-face）
  const tf = 'backend/tests/test_master_patrol.py'
  const r1 = classifyDeclarationEscalation({ cwd: null, patchText: segMod(tf, '@@ -10,0 +11,2 @@\n+async def test_reentry_guard():\n+    assert True\n'), files: [tf] })
  assert.equal(r1.escalate, false, `测试模块声明豁免：${JSON.stringify(r1.hits)}`)
  assert.ok(r1.checkedSignals.some((s) => s.includes('test-exempt')), `留痕：${JSON.stringify(r1.checkedSignals)}`)
  assert.ok(r1.internal.some((x) => x.symbol === 'test_reentry_guard'))
  // 2) 非测试文件里的 def test_* 符号级豁免
  const sf = 'backend/src/checks.py'
  const r2 = classifyDeclarationEscalation({ cwd: null, patchText: segMod(sf, '@@ -0,0 +1 @@\n+def test_internal_smoke():\n'), files: [sf] })
  assert.equal(r2.escalate, false, `def test_* 符号级豁免：${JSON.stringify(r2.hits)}`)
  assert.ok(r2.internal.some((x) => x.symbol === 'test_internal_smoke'))
  // 3) 非测试文件的普通 def 判定不变（无 cwd → 保守升档）
  const nf = 'backend/src/service.py'
  const r3 = classifyDeclarationEscalation({ cwd: null, patchText: segMod(nf, '@@ -0,0 +1 @@\n+def normal_func(x):\n'), files: [nf] })
  assert.equal(r3.escalate, true)
  assert.equal(r3.hits[0].kind, 'unresolved-public-face')
  // 4) 测试文件里显式 re-export 恒升档不变
  const r4 = classifyDeclarationEscalation({ cwd: null, patchText: segMod('web/src/login-flow.test.ts', "@@ -0,0 +1 @@\n+export { helper } from './h'\n"), files: ['web/src/login-flow.test.ts'] })
  assert.equal(r4.escalate, true, '显式 re-export 恒升档')
  assert.equal(r4.hits[0].kind, 're-export')
  // 5) 测试用例文件里普通 export 声明 → 文件级 test-exempt
  const r5 = classifyDeclarationEscalation({ cwd: null, patchText: segMod('web/src/login-flow.test.ts', '@@ -0,0 +1 @@\n+export function makeFixture() {}\n'), files: ['web/src/login-flow.test.ts'] })
  assert.equal(r5.escalate, false, `测试文件普通导出文件级豁免：${JSON.stringify(r5.hits)}`)
  assert.ok(r5.internal.some((x) => x.kind === 'test-exempt' && x.symbol === 'makeFixture'))
})
