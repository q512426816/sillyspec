#!/usr/bin/env node
/**
 * run.mjs — flow start 隔离回放入口（2026-12-30-init-and-spec-experience-p1-3 FR-06）
 *
 * 用法：
 *   node eval/replay/run.mjs [--json] [--out <file>] [--scenario <name>] [--keep]
 * 说明：在 mkdtemp 沙箱里一次准备跑默认立项场景矩阵（普通/免评审/评审/极速/Micro 正常/漏参/授权/
 * 互斥/manual/标题变体/多条件缺失），输出结构化结果；--json 打印 JSON；--out 落盘结果文件；
 * 退出码 0=全部场景符合预期，1=有场景不符。
 */
import { writeFileSync } from 'node:fs'
import { createSandbox, buildStartMatrix, runStartMatrix, checkExpectations } from './lib/flow-replay.mjs'

function parseArgs(argv) {
  const opts = { json: false, out: null, scenario: null, keep: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') opts.json = true
    else if (a === '--keep') opts.keep = true
    else if (a === '--out') opts.out = argv[++i] || null
    else if (a === '--scenario') opts.scenario = argv[++i] || null
    else if (a === '--help' || a === '-h') { console.log('用法: node eval/replay/run.mjs [--json] [--out <file>] [--scenario <name>] [--keep]'); process.exit(0) }
  }
  return opts
}

const opts = parseArgs(process.argv.slice(2))
const sandbox = createSandbox()
let results = []
try {
  const scenarios = buildStartMatrix().filter((s) => !opts.scenario || s.name === opts.scenario)
  if (opts.scenario && scenarios.length === 0) {
    console.error(`❌ 未知场景：${opts.scenario}`)
    process.exit(2)
  }
  results = runStartMatrix(sandbox, { scenarios })
} finally {
  if (!opts.keep) sandbox.cleanup()
}

const failed = checkExpectations(results)
const payload = {
  sandbox: opts.keep ? sandbox.root : '(cleaned)',
  total: results.length,
  passed: results.length - failed.length,
  failed,
  results,
}
if (opts.out) writeFileSync(opts.out, JSON.stringify(payload, null, 2) + '\n', 'utf8')
if (opts.json) {
  console.log(JSON.stringify(payload, null, 2))
} else {
  for (const r of results) {
    console.log(`${r.expectOk ? '✅' : '❌'} ${r.name}  exit=${r.exit} tier=${r.tier} mode=${r.mode} review_force=${r.review_force} turbo=${r.turbo} chars=${r.outputChars}`)
  }
  console.log(`\n合计 ${results.length} 场景，符合预期 ${results.length - failed.length}${failed.length ? `，不符：${failed.join('、')}` : ''}`)
  if (opts.out) console.log(`结果已落盘：${opts.out}`)
}
process.exit(failed.length > 0 ? 1 : 0)
