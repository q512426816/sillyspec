// 流程命令卡注入器测试（2026-09-21-flow-command-cards task-01）
// 三态四分支逐态断言 + 双落点 + 资产齐全 + 四段契约内容锚（FR-01~04）
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, statSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { injectCommandCards, readCardAssets, COMMAND_CARD_TARGETS, COMMAND_CARD_NAMES } from '../src/command-cards.js'

let failed = 0, total = 0
const t = (cond, msg) => { total++; if (!cond) { failed++; console.log(`  ❌ FAIL: ${msg}`) } else console.log(`  ✅ PASS: ${msg}`) }
const tmpRoots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); tmpRoots.push(d); return d }
const anchorRe = /<!-- sillyspec-card: v(\S+) sha256=([0-9a-f]{64}) -->$/

// ── 1. 资产齐全（发布白屏本地防线）──
// 计数由名单派生（2026-11-29-verify-retire-template-cards：run-verify 卡随 verify 退役删除，
// 名单 8→7——魔法数字改派生，增删卡不再需要同步改测试）
const N = COMMAND_CARD_NAMES.length
const assets = readCardAssets()
t(assets.size === N, `包内卡资产 ${N} 张（实得 ${assets.size}）`)
for (const n of COMMAND_CARD_NAMES) t(assets.has(n), `资产在列：${n}.md`)

// ── 2. 四段契约内容锚（FR-04）──
for (const [name, body] of assets) {
  const stage = name.replace('run-', '')
  t(body.includes('# 何时用') && body.includes('# 生命周期速查') && body.includes('# 防坑清单') && body.includes('# 边界声明'), `${name} 四段契约齐`)
  t(name === 'status' || name === 'flow' || name === 'push' ? body.includes(`sillyspec ${stage}`) : body.includes(`sillyspec run ${stage}`), `${name} 生命周期含命令`)
}
// flow 卡为默认快道入口：含两步协议与清晰度门格式锚
const flowCard = assets.get('flow')
t(flowCard.includes('flow start') && flowCard.includes('成功标准：') && flowCard.includes('flow done'), 'flow 卡含两步协议与清晰度门格式')

// ── 3. 注入产生双落点 7 卡（FR-01/03）──
const proj = mk('cc-')
const r1 = await injectCommandCards(proj, { tools: ['zcode', 'claude'], version: '9.9.9' })
t(r1.written.length === N * 2 && r1.warnings.length === 0, `首轮全写（${N}×2，实得 ${r1.written.length}；警告 ${r1.warnings.length}）`)
t(existsSync(join(proj, COMMAND_CARD_TARGETS.zcode, 'run-plan.md')), 'zcode 落点在')
t(existsSync(join(proj, COMMAND_CARD_TARGETS.claude, 'status.md')), 'claude 落点在')
const landed = readFileSync(join(proj, COMMAND_CARD_TARGETS.zcode, 'run-plan.md'), 'utf8')
t(anchorRe.test(landed.replace(/\n$/, '')) && landed.includes('v9.9.9'), '锚行含版本与 sha')

// ── 4. 同参重跑 no-op（mtime 不动，FR-02 分支 2a）──
const f1 = join(proj, COMMAND_CARD_TARGETS.zcode, 'run-plan.md')
const before = readFileSync(f1).toString()
const stat = statSync(f1)
await new Promise((r) => setTimeout(r, 1100))
const r2 = await injectCommandCards(proj, { tools: ['zcode'], version: '9.9.9' })
t(r2.written.length === 0 && r2.updated.length === 0 && r2.skipped.length === N, `同参重跑 no-op（skipped=${r2.skipped.length}）`)
t(r2.warnings.length === 0, `no-op 零警告（完好文件勿误判手改——实得 ${JSON.stringify(r2.warnings)}）`)
t(statSync(f1).mtimeMs === stat.mtimeMs, 'mtime 不动')
t(readFileSync(f1).toString() === before, '内容零变化')

// ── 5. 纯版本变 → 仅回写锚版本（正文不变）；内容更新覆盖（分支 2b）──
const fPre = readFileSync(join(proj, COMMAND_CARD_TARGETS.zcode, 'flow.md'), 'utf8')
const r3a = await injectCommandCards(proj, { tools: ['zcode'], version: '9.9.10' })
t(r3a.updated.length === N && r3a.skipped.length === 0, `纯版本变内容同 → 锚版本回写（updated=${r3a.updated.length}/${N}）`)
const fPost = readFileSync(join(proj, COMMAND_CARD_TARGETS.zcode, 'flow.md'), 'utf8')
t(fPost.includes('v9.9.10') && !fPost.includes('v9.9.9'), '纯版本变内容同 → 锚版本更新为当前 version')
t(fPost.slice(0, fPost.match(/<!-- sillyspec-card/).index) === fPre.slice(0, fPre.match(/<!-- sillyspec-card/).index), '纯版本变内容同 → 正文逐字节不变')
const fFlow = join(proj, COMMAND_CARD_TARGETS.zcode, 'flow.md')
const curLanded = readFileSync(fFlow, 'utf8')
const curBody = curLanded.slice(0, curLanded.match(/<!-- sillyspec-card/).index)
const oldBody = curBody.replace('# 何时用', '# 何时用（旧版内容）')
const { createHash } = await import('crypto')
const oldSha = createHash('sha256').update(oldBody, 'utf8').digest('hex')
writeFileSync(fFlow, `${oldBody}<!-- sillyspec-card: v9.9.9 sha256=${oldSha} -->
`, 'utf8')
const r3 = await injectCommandCards(proj, { tools: ['zcode'], version: '9.9.10' })
t(r3.updated.length === 1 && r3.updated.includes('flow') && r3.skipped.length === N - 1, `内容更新覆盖（仅旧内容那张：updated=${JSON.stringify(r3.updated)} skipped=${r3.skipped.length}）`)
t(readFileSync(fFlow, 'utf8').includes('v9.9.10') && !readFileSync(fFlow, 'utf8').includes('旧版内容'), '覆盖后为新内容+新锚')

// ── 6. 手改正文 → 跳过；force → 覆盖（分支 3）──
writeFileSync(fFlow, readFileSync(fFlow, 'utf8').replace('# 何时用', '# 何时用（用户手改）'), 'utf8')
const r4 = await injectCommandCards(proj, { tools: ['zcode'], version: '9.9.10' })
t(r4.updated.length === 0 && r4.skipped.includes('flow') && r4.warnings.some((w) => w.includes('手改')), '手改正文被跳过并 warn')
const r5 = await injectCommandCards(proj, { tools: ['zcode'], version: '9.9.11', force: true })
t(r5.updated.includes('flow'), 'force 覆盖手改文件')
t(!readFileSync(fFlow, 'utf8').includes('用户手改'), '手改内容已被覆盖')

// ── 7. 外来同名无锚行 → 跳过（分支 3'）──
const fExt = join(proj, COMMAND_CARD_TARGETS.claude, 'status.md')
writeFileSync(fExt, '# 我自己的 status 卡，别动\n', 'utf8')
const r6 = await injectCommandCards(proj, { tools: ['claude'], version: '9.9.12' })
t(r6.skipped.includes('status') && r6.warnings.some((w) => w.includes('外来')), '外来同名跳过并 warn')
t(readFileSync(fExt, 'utf8').startsWith('# 我自己的'), '外来文件原样保留')

// ── 8. 未知工具零动作（FR-06 侧）──
const r7 = await injectCommandCards(proj, { tools: ['codex'], version: '1' })
t(r7.written.length === 0 && r7.updated.length === 0, 'codex 等未映射工具零落点')

for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} }
console.log(`\n${failed === 0 ? '✅ ALL PASS' : '❌ FAILED'}: ${total - failed}/${total}`)
process.exit(failed === 0 ? 0 : 1)
