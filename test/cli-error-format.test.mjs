/**
 * 主入口致命错误归类测试（2026-12-04-cli-defect-fixes / FR-01）
 *
 * 缺陷①：shim 入口下 --step 业务错误被 ESM SyntaxError 栈「伪装」。根因是加载类错误被
 * main().catch 以 `❌ SillySpec 发生错误：` + 原始 ESM 栈原样打印，读起来像业务错误。
 * 修复：describeFatalError 把加载类错误归为「模块加载失败」并附入口/包根诊断；业务错误原样。
 */
import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { describeFatalError, classifyFatalError, locateSyntaxErrors } from '../src/cli-error.js'

const SELF_URL = new URL('../src/cli-error.js', import.meta.url).href

describe('describeFatalError', () => {
  it('SyntaxError 归为模块加载失败，不以「SillySpec 发生错误」伪装', () => {
    const err = new SyntaxError("Unexpected identifier 'run_in_background'")
    const d = describeFatalError(err, { argv1: new URL('../bin/sillyspec.js', import.meta.url).pathname, moduleUrl: SELF_URL })
    assert.equal(d.kind, 'module-load')
    assert.match(d.headline, /模块加载失败/)
    assert.doesNotMatch(d.headline, /SillySpec 发生错误/)
    assert.ok(d.detailLines.some(l => l.includes('入口进程')), '应附入口诊断')
    assert.ok(d.detailLines.some(l => l.includes('模块包根')), '应附包根诊断')
  })

  it('ERR_MODULE_NOT_FOUND 归为模块加载失败', () => {
    const err = Object.assign(new Error("Cannot find module './x.js'"), { code: 'ERR_MODULE_NOT_FOUND' })
    assert.equal(classifyFatalError(err), 'module-load')
    assert.match(describeFatalError(err, { argv1: null, moduleUrl: SELF_URL }).headline, /模块加载失败/)
  })

  it('业务错误原样输出，不附模块加载诊断', () => {
    const err = new Error('--step 意图断言不匹配：声明完成「Wave 11 执行」')
    const d = describeFatalError(err, { argv1: new URL('../bin/sillyspec.js', import.meta.url).pathname, moduleUrl: SELF_URL })
    assert.equal(d.kind, 'business')
    assert.match(d.headline, /^❌ SillySpec 发生错误：--step 意图断言不匹配/)
    assert.ok(!d.detailLines.some(l => l.includes('入口进程')), '业务错误不应附加载诊断')
  })

  it('入口包根与模块包根不一致时给出副本提示', () => {
    const a = mkdtempSync(join(tmpdir(), 'cli-entry-a-'))
    const b = mkdtempSync(join(tmpdir(), 'cli-entry-b-'))
    mkdirSync(join(a, 'bin'), { recursive: true })
    mkdirSync(join(b, 'src'), { recursive: true })
    const argv1 = join(a, 'bin', 'sillyspec.js')
    const moduleFile = join(b, 'src', 'cli-error.js')
    writeFileSync(argv1, '// entry\n')
    writeFileSync(moduleFile, '// module\n')
    try {
      const err = new SyntaxError("Unexpected identifier 'run_in_background'")
      const d = describeFatalError(err, { argv1, moduleUrl: pathToFileURL(moduleFile).href })
      assert.ok(d.detailLines.some(l => l.includes('疑似运行了另一份 sillyspec 副本')), d.detailLines.join('\n'))
    } finally {
      rmSync(a, { recursive: true, force: true })
      rmSync(b, { recursive: true, force: true })
    }
  })
})

// 2026-12-31-syntax-error-locate：SyntaxError 不携带坏文件路径（url/fileName 空、栈只有
// Node 内部帧）→ npm link 直指源码仓时并行会话半写态文件炸「模块加载失败」却查不到坏文件，
// 实证被误诊为「--input 污染进度库」（坑 2026-12-31-flow-start-input-regex-poisons-change-record）。
describe('SyntaxError 语法错误定位（2026-12-31-syntax-error-locate）', () => {
  let root
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'cli-syntax-locate-'))
    mkdirSync(join(root, 'src'), { recursive: true })
    // moduleUrl 锚：pkgRootOf(<root>/src/cli-error.js) = root（describeFatalError 探测范围 = root/src + root/bin）
    writeFileSync(join(root, 'src', 'cli-error.js'), '// anchor\n')
  })
  afterEach(() => { rmSync(root, { recursive: true, force: true }) })

  it('locateSyntaxErrors：最近修改的语法非法 js 命中 path:line，合法文件不命中', () => {
    writeFileSync(join(root, 'src', 'half-written.js'), 'this is half-written garbage @@@\n')
    writeFileSync(join(root, 'src', 'fine.js'), '// fine\nexport const ok = 1\n')
    const hits = locateSyntaxErrors(root)
    assert.equal(hits.length, 1, hits.join('\n'))
    assert.match(hits[0], /half-written\.js:\d/)
    // 窗口外的坏文件不扫（半写态文件必然 mtime 新；窗口外不花子进程成本）
    writeFileSync(join(root, 'src', 'old-bad.js'), 'garbage @@@\n')
    const stale = locateSyntaxErrors(root, { now: Date.now() + 60 * 60 * 1000 })
    assert.equal(stale.length, 0, stale.join('\n'))
  })

  it('locateSyntaxErrors：pkgRoot 为 null / 目录不可读时返回空不抛错', () => {
    assert.deepEqual(locateSyntaxErrors(null), [])
    assert.deepEqual(locateSyntaxErrors(join(root, 'no-such-dir')), [])
  })

  it('describeFatalError：SyntaxError 时输出语法错误定位行（含坏文件与行号）', () => {
    writeFileSync(join(root, 'src', 'half-written.js'), 'this is half-written garbage @@@\n')
    const err = new SyntaxError('Invalid or unexpected token')
    const d = describeFatalError(err, { argv1: null, moduleUrl: pathToFileURL(join(root, 'src', 'cli-error.js')).href })
    const locateLine = d.detailLines.find(l => l.includes('语法错误定位'))
    assert.ok(locateLine, d.detailLines.join('\n'))
    assert.match(locateLine, /half-written\.js:\d/)
    assert.match(locateLine, /并行会话写入/)
    assert.match(locateLine, /--input 内容无关/)
  })

  it('describeFatalError：无语法非法文件时不多出定位行（输出与现状一致）', () => {
    const err = new SyntaxError('Invalid or unexpected token')
    const d = describeFatalError(err, { argv1: null, moduleUrl: pathToFileURL(join(root, 'src', 'cli-error.js')).href })
    assert.ok(!d.detailLines.some(l => l.includes('语法错误定位')), d.detailLines.join('\n'))
  })

  it('describeFatalError：业务错误与非 SyntaxError 模块加载错不触发探测', () => {
    let probeCalls = 0
    const probe = () => { probeCalls++; return ['should-not-appear.js:1'] }
    describeFatalError(new Error('--step 意图断言不匹配'), { argv1: null, moduleUrl: SELF_URL, syntaxProbe: probe })
    assert.equal(probeCalls, 0, '业务错误不得触发探测')
    const modErr = Object.assign(new Error("Cannot find module './x.js'"), { code: 'ERR_MODULE_NOT_FOUND' })
    const d = describeFatalError(modErr, { argv1: null, moduleUrl: SELF_URL, syntaxProbe: probe })
    assert.equal(probeCalls, 0, 'ERR_MODULE_NOT_FOUND 自带路径，不得触发探测')
    assert.ok(!d.detailLines.some(l => l.includes('语法错误定位')))
  })

  it('describeFatalError：注入 stub probe 的定位透传输出（探测异常吞掉不抛）', () => {
    const err = new SyntaxError('Invalid or unexpected token')
    const d = describeFatalError(err, { argv1: null, moduleUrl: SELF_URL, syntaxProbe: () => ['src/x.js:3'] })
    assert.ok(d.detailLines.some(l => l.includes('🎯 语法错误定位：src/x.js:3')), d.detailLines.join('\n'))
    const boom = describeFatalError(err, { argv1: null, moduleUrl: SELF_URL, syntaxProbe: () => { throw new Error('probe exploded') } })
    assert.ok(!boom.detailLines.some(l => l.includes('语法错误定位')), '探测异常必须吞掉')
  })
})
