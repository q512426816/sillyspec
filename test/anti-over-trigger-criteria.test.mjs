/**
 * anti-over-trigger-criteria.test.mjs — MASTER 防误触发约束跨入口一致性（D-016@v1）：
 *   brainstorm prompt（Step 2/3/8）、Design Grill / 独立审查清单、flow L1/L2 任务书、交付边界提示词、CLI 结构门
 *   使用同一判据：拆分默认关闭；仅用户明确要求或同时满足三条件（独立价值可分别验收 + 独立生命周期/治理真实需要 +
 *   单变更与 Wave/批量/跨仓机制无法合理满足）并说明保持单变更的具体问题与拆分收益；不得以规模/复杂度/工作量等为由拆分；
 *   多验收标准/多需求/多模块可单变更完整承接；CLI 只硬校验可证伪结构（空壳子包等）不猜语义。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { definition as brainstormDefinition } from '../src/stages/brainstorm.js'
import { REVIEW_CHECKLISTS } from '../src/stage-review-checklist.js'
import { renderQuickReviewTaskbook } from '../src/flow-review.js'
import { validateDeliveryStructure } from '../src/delivery-canonical.js'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const stepPrompt = (name) => brainstormDefinition.steps.find((s) => s.name === name)?.prompt ?? ''

test('AOT-1. brainstorm prompt 统一判据：旧「任意 2 条」判据删除；三条件 + 具体问题/收益说明 + 默认单变更 + 四判断分离', () => {
  const all = brainstormDefinition.steps.map((s) => s.prompt || '').join('\n')
  assert.equal(/任意\s*2\s*条建议拆分|3\+\s*个可独立交付的功能模块|3\+\s*种角色有不同权限和视图/.test(all), false, '旧「任意两条」规模合取判据已删除')
  const step2 = stepPrompt('加载项目上下文')
  assert.ok(step2.includes('MASTER 默认关闭自动拆分倾向') && step2.includes('优先保持单变更完整交付'))
  assert.ok(step2.includes('多个验收标准、多项需求、多个实现模块均允许在一个变更内完整承接'))
  assert.ok(step2.includes('存在多个具有独立价值且可分别验收的交付结果'))
  assert.ok(step2.includes('存在分别交付、验收、发布、归档、回滚或独立治理的真实需要'))
  assert.ok(step2.includes('单变更 + Wave/批量/跨仓机制无法合理满足交付治理需要'))
  assert.ok(step2.includes('仅因工作量、复杂度、文件数、模块数、角色数、页面数、上下文压力或并行开发需要，不得建议 MASTER'))
  assert.ok(step2.includes('保持单变更会产生的具体问题') && step2.includes('拆分获得的实际收益'))
  assert.ok(step2.includes('范围保全（原始承诺一项不丢）、范围取舍（defer/cancel 须用户依据）、规模判断（small/large）与 MASTER 拆分是四个独立判断'))
  const step3 = stepPrompt('对话式探索与需求澄清')
  assert.ok(step3.includes('默认单变更完整交付') && step3.includes('用户明确要求 MASTER 时按用户决定'))
  assert.ok(step3.includes('（单变更内的执行机制，不构成拆分/MASTER 理由）'))
  assert.ok(step3.includes('都不需要（含不满足三条件的复杂/大型/多模块/多验收标准需求）→ 继续（不拆，保持单变更完整交付）'))
  const step8 = stepPrompt('写设计文档并自审')
  assert.ok(step8.includes('**仅当用户明确要求或同时满足三条件') && step8.includes('保持单变更的具体问题与拆分收益'))
  assert.ok(step8.includes('范围保全、范围取舍、规模判断与 MASTER 拆分四类判断分开陈述'))
})

test('AOT-2. Design Grill / 独立审查清单 / flow L1&L2 / 交付边界提示词 同判据且不冲突', () => {
  const grill = stepPrompt('Design Grill 交叉审查')
  assert.ok(grill.includes('**MASTER 防误触发**'), 'Design Grill 渲染含 MASTER 防误触发清单项')
  const item = REVIEW_CHECKLISTS.brainstorm.find((it) => it.startsWith('**MASTER 防误触发**'))
  assert.ok(item && item.includes('同时满足三条件') && item.includes('不得新增必填长表/必调命令/额外确认轮次或要求用户主动声明「不拆分」'))
  const tmp = mkdtempSync(join(tmpdir(), 'aot-'))
  try {
    const tb = renderQuickReviewTaskbook({ change: '2026-12-14-x', changeDir: tmp, originalInput: { available: true, text: '多模块完整功能需求' } })
    assert.ok(!tb.includes('MASTER 防误触发'), 'P1-2：明确无拆分信号时省略 MASTER 细则')
    const tbSig = renderQuickReviewTaskbook({ change: '2026-12-14-x', changeDir: tmp, originalInput: { available: true, text: '需求涉及拆分多个子包并按 MASTER 交付' } })
    assert.ok(tbSig.includes('MASTER 防误触发'), '有拆分信号时保留 MASTER 防误触发核查')
    const tb2 = renderQuickReviewTaskbook({ change: '2026-12-14-x', changeDir: tmp, codeFiles: ['src/a.js'], originalInput: { available: false, text: '' } })
    assert.ok(tb2.includes('MASTER 防误触发') || tb2.includes('防误触发'), '信号缺失不确定时保守保留防误触发口径')
  } finally { rmSync(tmp, { recursive: true, force: true }) }
  const flowSrc = readFileSync(join(ROOT, 'src', 'flow-review.js'), 'utf8')
  assert.ok(flowSrc.includes("'MASTER 防误触发'") || flowSrc.includes('防误触发'), 'flow-review L1/L2 SCOPE_ITEM 同判据')
  const promptSrc = readFileSync(join(ROOT, 'src', 'run', 'prompt.js'), 'utf8')
  assert.ok(promptSrc.includes('MASTER 防误触发') && promptSrc.includes('多验收标准/多需求/多模块可单变更完整承接'), '交付边界提示词渲染同判据')
})

test('AOT-3. CLI 结构门只硬校验可证伪结构：空壳子包/app 无 split-child 指向被拦；普通单变更不新增必填长表/必调命令', () => {
  const base = { project: 'project:t', parentId: 'p', revision: 1, items: [{ id: 'i-a', sourceRef: 's1', acceptance: 'A', disposition: 'split-child', targetChildId: 'c-1' }], children: [{ id: 'c-1', dir: '2026-12-14-c1', required: true }], dependencies: [], contracts: [] }
  assert.equal(validateDeliveryStructure(base, [{ id: 's1' }]).ok, true)
  const phantom = structuredClone(base); phantom.children.push({ id: 'c-2', dir: '2026-12-14-c2', required: true })
  const r = validateDeliveryStructure(phantom, [{ id: 's1' }])
  assert.equal(r.ok, false); assert.ok(r.errors.some((e) => /空壳子包/.test(e) && /c-2/.test(e)), '空壳子包（无交付项分别验收）被结构门拦')
  const noRef = structuredClone(base); noRef.children = []; // split-child 悬空
  assert.equal(validateDeliveryStructure(noRef, [{ id: 's1' }]).ok, false)
  // 普通单变更零结构负担：in-scope 单目标、无 children/contracts 仍 ok
  const single = { project: 'project:t', parentId: 'p', revision: 1, items: [{ id: 'i-1', sourceRef: 's1', acceptance: '唯一验收', disposition: 'in-scope' }], children: [], dependencies: [], contracts: [] }
  assert.equal(validateDeliveryStructure(single, [{ id: 's1' }]).ok, true)
})
