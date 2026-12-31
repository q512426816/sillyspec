/**
 * 测试策略单一来源与入口引用（原 2026-10-14-tdd-scope-guidance；2026-12-31-test-strategy-slimming 重写；
 * 2026-12-31-test-policy-consistency-fixes 改为「静态只留通用条款、入口引用档位」口径）
 *
 * 背景：旧测试逐字钉旧版 7 条检查标题（模板重写后 7 条红）。现行契约：
 *   - testcase-design.md 是各档**通用**条款的单一来源（风险分类/测试必要性/复用优先/低价值禁令/质量条款），
 *     档位专属的测试先行规则只经 {TDD_POLICY} 注入（tdd-policy.test 按三档最终渲染验收）；
 *   - 各入口（execute / dispatch 双后端 / flow 命令卡 / CLAUDE.md）引用当前 tdd 档位而非写死规则；
 *   - 2026-12-31 前写死的 auto 口径措辞在任何静态入口零命中。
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

console.log('=== 测试策略单一来源与入口引用（2026-12-31-test-policy-consistency-fixes）===\n')

// ① 单一源：各档通用条款的语义锚（不含任何档位专属的测试先行规则）
const tcd = read('templates/prompts/testcase-design.md')
assertTrue(tcd.startsWith('### 测试用例设计（写测试时按此检查）'), '单一源标题逐字保留（既有注入测试断言面）')
assertTrue(tcd.includes('{TDD_POLICY}'), '单一源含 {TDD_POLICY} 占位符（档位规则按档位注入）')
assertTrue(tcd.includes('低风险') && tcd.includes('普通风险') && tcd.includes('高风险'), '单一源含风险三档分类')
assertTrue(tcd.includes('默认不新增自动化测试'), '低风险测试必要性条款在场（各档通用）')
assertTrue(tcd.includes('复用优先') && tcd.includes('允许零新增测试'), '复用优先 + 允许零新增测试')
assertTrue(tcd.includes('说不出来 = 不写'), '独立失败场景判据在场')
assertTrue(tcd.includes('低价值测试禁令'), '低价值测试禁令在场')
assertTrue(tcd.includes('一个测试可覆盖多个 FR'), '一个测试覆盖多个 FR 措辞在场')
assertTrue(tcd.includes('不得仅因文件类别、新增函数、新增分支'), '禁止机械判定条款在场')
assertTrue(!/仅高风险强制测试先行|按层适用·风险三档|高风险强制 TDD|纯逻辑先写测试再实现/.test(tcd),
  '单一源不写死档位专属测试先行规则')

// ② 入口引用当前档位而非写死规则
assertTrue(read('src/stages/execute.js').includes('{TDD_POLICY}'), 'execute.js 任务闭环行引用 {TDD_POLICY}')
assertTrue(read('src/dispatch/backends/local-agent.js').includes('{TDD_POLICY}'), 'local-agent.js 写模式行引用 {TDD_POLICY}')
assertTrue(read('src/dispatch/backends/sillyhub-mcp.js').includes('{TDD_POLICY}'), 'sillyhub-mcp.js worker_prompt 引用 {TDD_POLICY}')
assertTrue(read('assets/command-cards/flow.md').includes('TDD 档位'), 'flow 命令卡「干活」行引用当前 TDD 档位')
assertTrue(read('.claude/skills/sillyspec-flow/SKILL.md').includes('TDD 档位'), 'sillyspec-flow skill「干活」行引用当前 TDD 档位')
assertTrue(read('CLAUDE.md').includes('`tdd` 档位'), 'CLAUDE.md 规则 5 引用当前 tdd 档位')
assertTrue(read('docs/prompt/execute.md').includes('{TDD_POLICY}'), 'docs/prompt/execute.md 镜像同步（含占位符）')

// ③ 静态入口退役措辞零命中
for (const p of ['src/stages/execute.js', 'src/dispatch/backends/local-agent.js', 'src/dispatch/backends/sillyhub-mcp.js',
  'assets/command-cards/flow.md', '.claude/skills/sillyspec-flow/SKILL.md', 'CLAUDE.md', '.claude/CLAUDE.md', 'AGENTS.md', 'templates/agents-instruction.md']) {
  const s = read(p)
  assertTrue(!/仅高风险强制测试先行|按层适用·风险三档|普通按需、低风险默认不新增自动化测试/.test(s), `${p} 无退役静态措辞`)
}

console.log('')
if (failed > 0) {
  console.error(`❌ ${failed} 项失败：${failures.join('；')}`)
  process.exit(1)
}
console.log('✅ 全部通过')
