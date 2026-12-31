/**
 * 测试策略单一来源与按层适用（原 2026-10-14-tdd-scope-guidance；2026-12-31-test-strategy-slimming 重写）
 *
 * 背景：模板已于 2026-12-19 重写为「先查已有覆盖 / 新增用例质量条款 / 验证范围 / 验收对账」，
 * 2026-12-31 再重写为风险三档测试策略单一来源——旧 7 条检查标题逐字断言已失效（7 条红）。
 * 修法：断言现行模板的结构语义锚（风险三档/默认零新增/复用优先/低价值禁令/{TDD_POLICY}），
 * 不再钉旧版逐字清单；入口措辞断言随传播链统一同步。
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

let failed = 0
const failures = []
function assertTrue(cond, msg) {
  if (cond) console.log(`  ✅ PASS: ${msg}`)
  else { failed++; failures.push(msg); console.log(`  ❌ FAIL: ${msg}`) }
}

console.log('=== 测试策略单一来源（2026-12-31-test-strategy-slimming / 原 tdd-scope-guidance）===\n')

// ① 单一源：现行模板的结构语义锚（替代旧 7 条逐字清单）
const tcd = read('templates/prompts/testcase-design.md')
assertTrue(tcd.startsWith('### 测试用例设计（写测试时按此检查）'),
  '单一源标题逐字保留（既有注入测试断言面）')
assertTrue(tcd.includes('{TDD_POLICY}'), '单一源含 {TDD_POLICY} 占位符（按 tdd 档位注入）')
assertTrue(tcd.includes('低风险') && tcd.includes('普通风险') && tcd.includes('高风险'), '单一源含风险三档')
assertTrue(tcd.includes('默认不新增自动化测试'), '低风险默认不新增自动化测试')
assertTrue(tcd.includes('强制 TDD'), '高风险强制 TDD 措辞在场')
assertTrue(tcd.includes('复用优先') && tcd.includes('允许零新增测试'), '复用优先 + 允许零新增测试')
assertTrue(tcd.includes('说不出来 = 不写'), '独立失败场景判据在场')
assertTrue(tcd.includes('低价值测试禁令'), '低价值测试禁令在场')
assertTrue(tcd.includes('一个测试可覆盖多个 FR'), '一个测试覆盖多个 FR 措辞在场')
assertTrue(tcd.includes('不得仅因文件类别、新增函数、新增分支'), '禁止机械判定条款在场')

// ② 规则 3 实例：分层尾注（模板与 AGENTS.md 已精简为概况，详细规则留在 CLAUDE.md）
for (const p of ['CLAUDE.md']) {
  assertTrue(read(p).includes('测试按层适用'), `${p} 规则含「测试按层适用」尾注`)
}

// ③ 提示词与命令卡：TDD 措辞带按层限定
assertTrue(read('src/stages/execute.js').includes('TDD 按层适用'), 'execute.js 任务闭环行带按层限定')
assertTrue(read('src/dispatch/backends/local-agent.js').includes('按层适用'), 'local-agent.js 写模式行带按层限定')
assertTrue(read('src/dispatch/backends/sillyhub-mcp.js').includes('按层适用'), 'sillyhub-mcp.js 实现行带按层限定')
assertTrue(read('assets/command-cards/flow.md').includes('按层适用'), 'flow 命令卡「直接干活」行带按层限定')

// ④ docs/prompt 提取副本同步（_extract.mjs 重提取后 execute/quick 正文含按层适用块）
assertTrue(read('docs/prompt/execute.md').includes('按层适用'), 'docs/prompt/execute.md 提取副本同步')
assertTrue(read('docs/prompt/quick.md').includes('按层适用'), 'docs/prompt/quick.md 提取副本同步')

console.log('')
if (failed > 0) {
  console.error(`❌ ${failed} 项失败：${failures.join('；')}`)
  process.exit(1)
}
console.log('✅ 全部通过')
