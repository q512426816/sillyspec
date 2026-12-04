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
import { describeFatalError, classifyFatalError } from '../src/cli-error.js'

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
