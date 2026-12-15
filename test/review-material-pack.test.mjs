/**
 * 评审材料包验收钉（2026-09-19-review-material-pack / FR-03 / D-003；
 * 组四 2026-09-19-review-material-cli-wiring / FR-03 / D-003）
 *
 * 四断言组：
 *   组一（机械钉）：src/ 全仓无「必须读取完整」「素材宁可多读」两原语（改写前命中
 *     brainstorm.js:417/:424，task-02 后应绝迹；test/ 不在改写面——如 test 内出现属测试
 *     自身文案，白名单本文件）。
 *   组二（包形态）：buildReviewMaterialPack 四 schema 渲染（基准面头/截断/空 inputs 兜底）；
 *     extractDesignHotZone 节抽取；两槽互斥——prompt.js 正常链与降级分支都 join
 *     {REVIEW_MATERIALS}，再审模板（stage-review.js 派发面）不含该槽。
 *   组三（排他语）：renderPriorRoundFindingsMd 渲染体含「唯一基准面」「包外查证口径」。
 *   组四（CLI 注入接线）：assembleStageReviewMaterials 三形态非空（fixture）＋主代理半边
 *     留位 ＋ prompt.js 主链 join 装配结果/降级 join 空串源码钉 ＋ 三模板槽在场。
 */
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// 仓根绝对锚（cwd 无关——全套件并行时有测试 process.chdir 不还原，相对 'src' 会解析到 test/ 下 ENOENT）
const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '..')
import { tmpdir } from 'node:os'
import { buildReviewMaterialPack, extractDesignHotZone, extractSnippets, extractDiffSummary } from '../src/review-material-pack.js'
import { renderPriorRoundFindingsMd } from '../src/stage-review.js'

function cleanupTmp(dir) {
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ }
}

let passed = 0, failed = 0
function assert(name, cond, detail = '') {
  if (cond) { console.log(`✅ PASS: ${name}`); passed++ }
  else { console.log(`❌ FAIL: ${name}${detail ? ' — ' + detail : ''}`); failed++ }
}

// ── 组一：两原语机械钉（全仓 src/ 扫描）──
{
  const PRIMITIVE_RES = [/必须读取完整/, /素材宁可多读/]
  const hits = []
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue }
      if (!e.name.endsWith('.js')) continue
      const lines = readFileSync(p, 'utf8').split('\n')
      lines.forEach((l, i) => { if (PRIMITIVE_RES.some(re => re.test(l))) hits.push(`${p}:${i + 1}: ${l.trim().slice(0, 60)}`) })
    }
  }
  walk(join(REPO_ROOT, 'src'))
  assert('组一：src/ 全仓无「必须读取完整/素材宁可多读」两原语（task-02 改写后绝迹）', hits.length === 0, hits.slice(0, 3).join('\n'))
}

// ── 组二：包形态 + 槽位 ──
{
  const g = buildReviewMaterialPack('grill-first', { designDigest: '要点', fileList: ['a.js'], crossPoints: [{ title: 'T1' }], repoRoot: '.' })
  assert('组二：grill-first 含基准面头+要点+清单+交叉点', g.includes('基准面') && g.includes('要点') && g.includes('- a.js') && g.includes('1. T1'))
  assert('组二：grill-first 无交叉点→列缺件提示', buildReviewMaterialPack('grill-first', {}).includes('cannot_verify'))
  const p = buildReviewMaterialPack('plan-review', { hardConstraints: [{ id: 'H1', text: '零回归' }], planDelta: [{ id: 'H1', status: '一致' }] })
  assert('组二：plan-review 硬约束+差量', p.includes('H1') && p.includes('零回归') && p.includes('一致'))
  const q = buildReviewMaterialPack('execute-qa', { diffSummary: { files: ['src/x.js'], stat: '+1 -1' }, designContent: '# D\n## 非目标\n- 不做Q\n', checklist: ['验收1'] })
  assert('组二：execute-qa diff+热区+清单', q.includes('src/x.js') && q.includes('### 非目标') && q.includes('验收1'))
  const r = buildReviewMaterialPack('re-review', { priorFindingsMd: 'P1', fixDiff: '+fix' })
  assert('组二：re-review findings+fixDiff', r.includes('P1') && r.includes('+fix'))
  assert('组二：未知 stage → 空串', buildReviewMaterialPack('nope', {}) === '')
  assert('组二：超限截断（12000 字符封顶）', buildReviewMaterialPack('grill-first', { designDigest: 'x'.repeat(20000) }).includes('截断'))
  assert('组二：extractDesignHotZone 节抽取与无命中空串', extractDesignHotZone('# D\n## 非目标\n- A\n## 其他\n- B\n', ['非目标']).includes('- A') && extractDesignHotZone('', ['非目标']) === '')

  // 槽位：prompt.js 两分支都 join {REVIEW_MATERIALS}；stage-review.js（再审渲染体）不含该槽字面量
  const promptSrc = readFileSync(join(REPO_ROOT, 'src/run/prompt.js'), 'utf8')
  const joins = promptSrc.split("'{REVIEW_MATERIALS}'").length - 1
  assert('组二：prompt.js 正常链+降级分支均 join {REVIEW_MATERIALS}（≥2 处）', joins >= 2, `实际 ${joins} 处`)
  const srSrc = readFileSync(join(REPO_ROOT, 'src/stage-review.js'), 'utf8')
  assert('组二：两槽互斥——stage-review.js 不含 {REVIEW_MATERIALS} 槽', !srSrc.includes('{REVIEW_MATERIALS}'))
}

// ── 组二补：extractSnippets/extractDiffSummary 导出面 ──
{
  const snip = extractSnippets(REPO_ROOT, [{ file: 'package.json', from: 1, to: 3 }])
  assert('组二补：extractSnippets 行号锚渲染', snip.includes('package.json:1-3') && snip.includes('`package.json:1-3`') === false ? snip.includes('1	{') : snip.includes('1	{') && snip.includes('package.json:1-3'))
  assert('组二补：extractSnippets 不可读文件跳过（空串）', extractSnippets(REPO_ROOT, [{ file: 'no-such.js' }]) === '')
  const ds = await extractDiffSummary({ cwd: REPO_ROOT, changeName: null, withStat: false })
  assert('组二补：extractDiffSummary 名单返回（数组形态）', Array.isArray(ds.files))
}

// ── 组三：再审排他语 ──
{
  const md = renderPriorRoundFindingsMd({ priorRunId: 'r1', verdicts: 'pass', openFindings: ['P1: 修我'], passItems: ['A 已实证'] })
  assert('组三：排他语在场（唯一基准面）', md.includes('唯一基准面'))
  assert('组三：包外查证口径在场（定向列明+禁全量）', md.includes('包外查证口径') && md.includes('禁全量扫读'))
  assert('组三：cannot_verify 兜底在场', md.includes('cannot_verify'))
  assert('组三：未决项+pass 面渲染', md.includes('P1: 修我') && md.includes('A 已实证'))
  assert('组三：collected 空 → 空串（向后兼容）', renderPriorRoundFindingsMd(null) === '')
}

// ── 组四：CLI 注入接线（2026-09-19-review-material-cli-wiring / FR-03 / D-003）──
// 装配函数三形态非空（fixture）＋主代理半边留位 ＋ prompt.js 接线源码钉 ＋ 三模板槽钉。
{
  const { assembleStageReviewMaterials } = await import('../src/review-material-pack.js')
  const tmp = mkdtempSync(join(tmpdir(), 'rmpack-wire-'))
  const fixtureChange = 'fixture-change'
  mkdirSync(join(tmp, 'changes', fixtureChange), { recursive: true })
  const designMd = [
    '# D', '',
    '## 背景', '成本复盘背景BG', '',
    '## 设计目标', '目标G1', '',
    '## 全局硬约束（绑定所有 task）', '',
    '1. **版本底线**：纯 JavaScript（ESM）', '',
    '2. 跨平台兼容', '',
    '## 文件变更清单', '',
    '| 操作 | 文件路径 | 说明 |', '|---|---|---|', '| 修改 | `src/a.js` | x |', '| 新增 | NEW:src/b.js | y |', '',
    '## 非目标', '- 不做Q', '',
    '## 兼容策略', '- 零回归', '',
  ].join('\n')
  writeFileSync(join(tmp, 'changes', fixtureChange, 'design.md'), designMd)
  const decisionsMd = [
    '# 决策记录', '',
    '## D-001@v1: 兜底决策甲', '- type: architecture', '- priority: P0', '- status: accepted', '',
    '## D-002@v1: 拒绝决策乙', '- type: architecture', '- priority: P1', '- status: rejected', '',
  ].join('\n')

  // grill-first：非空（digest 章节索引+背景/目标、fileList）＋交叉点留位
  const g = await assembleStageReviewMaterials({ stage: 'grill-first', cwd: tmp, changeName: fixtureChange, specBase: tmp })
  assert('组四：grill-first 非空注入——章节索引+背景/目标+文件清单', g.length > 0 && g.includes('章节行号索引') && g.includes('L3 ## 背景') && g.includes('成本复盘背景BG') && g.includes('目标G1') && g.includes('- src/a.js') && g.includes('- src/b.js') && !g.includes('NEW:src/b.js'))
  assert('组四：grill-first 交叉点留位（不预填，缺件提示形态）', g.includes('五个交叉点') && g.includes('主代理未点名'))

  // plan-review：design 硬约束节命中
  const p = await assembleStageReviewMaterials({ stage: 'plan-review', cwd: tmp, changeName: fixtureChange, specBase: tmp })
  assert('组四：plan-review 非空注入——硬约束行（design 节优先）', p.length > 0 && p.includes('HC-1') && p.includes('版本底线') && p.includes('HC-2') && !p.includes('D-001@v1'))
  assert('组四：plan-review 差量留位（不预填，缺件提示形态）', p.includes('plan 差量') && p.includes('主代理未提供差量'))

  // plan-review fallback：design 无「全局硬约束」节 → decisions.md accepted P0/P1 兜底（rejected 排除）
  mkdirSync(join(tmp, 'changes', fixtureChange, 'bak'), { recursive: true })
  writeFileSync(join(tmp, 'changes', fixtureChange, 'bak', 'design.md.bak'), designMd)
  writeFileSync(join(tmp, 'changes', fixtureChange, 'design.md'), designMd.split('## 全局硬约束（绑定所有 task）')[0] + '## 文件变更清单\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n')
  writeFileSync(join(tmp, 'changes', fixtureChange, 'decisions.md'), decisionsMd)
  const p2 = await assembleStageReviewMaterials({ stage: 'plan-review', cwd: tmp, changeName: fixtureChange, specBase: tmp })
  assert('组四：plan-review 缺节兜底——decisions accepted P0 命中、rejected 排除', p2.length > 0 && p2.includes('D-001@v1') && p2.includes('兜底决策甲') && !p2.includes('D-002@v1'))
  writeFileSync(join(tmp, 'changes', fixtureChange, 'design.md'), designMd)

  // execute-qa：热区+验收清单（diff 名单委托既有组二补覆盖；fixture 非 git 仓→名单空不炸）
  const q = await assembleStageReviewMaterials({ stage: 'execute-qa', cwd: tmp, changeName: fixtureChange, specBase: tmp })
  assert('组四：execute-qa 非空注入——热区+验收清单', q.length > 0 && q.includes('### diff 摘要') && q.includes('### design 热区') && q.includes('- 不做Q') && q.includes('### 验收清单') && q.includes('- [ ] '))

  // stat 形态回归钉（dogfood 咬出 [object Object] 后补）：真实 git 下 stat 为纯文本
  const dsStat = await extractDiffSummary({ cwd: '.', changeName: null })
  assert('组四：diff stat 无 [object Object]（safeGit 取 .value）', !String(dsStat.stat).includes('[object Object]'))

  // 边界：未知 stage / 素材全缺 / 参数缺失 → 空串
  assert('组四：未知 stage → 空串', await assembleStageReviewMaterials({ stage: 'nope', cwd: tmp, changeName: fixtureChange, specBase: tmp }) === '')
  assert('组四：素材全缺（change 不存在）→ 空串', await assembleStageReviewMaterials({ stage: 'grill-first', cwd: tmp, changeName: 'no-such-change', specBase: tmp }) === '')
  assert('组四：参数缺失（changeName null）→ 空串', await assembleStageReviewMaterials({ stage: 'execute-qa', cwd: tmp, changeName: null, specBase: tmp }) === '')

  // 接线源码钉：主链注入装配结果；降级分支空串保持；三模板槽在场（再审不含=组二既有钉）
  // （2026-10-16-release-3-33-0 改钉：fbf0ada4 把裸 split/join 收编进 substituteRaw——
  //   prompt.js:1701/1709，旧 `.split('{REVIEW_MATERIALS}').join(...)` 字面量已随迁移消失）
  const promptSrc = readFileSync(join(REPO_ROOT, 'src/run/prompt.js'), 'utf8')
  assert('组四：prompt.js 主链注入目标为装配结果（非空注入接线）', promptSrc.includes('assembleStageReviewMaterials') && promptSrc.includes("substituteRaw('{REVIEW_MATERIALS}', reviewMaterialsMd)"))
  assert('组四：降级分支空串保持', promptSrc.includes("substituteRaw('{REVIEW_MATERIALS}', '')"))
  const slotOk = ['src/stages/brainstorm.js', 'src/stages/plan.js', 'src/stages/execute.js'].every(f => readFileSync(join(REPO_ROOT, f), 'utf8').includes('{REVIEW_MATERIALS}'))
  assert('组四：三阶段模板含 {REVIEW_MATERIALS} 槽', slotOk)

  cleanupTmp(tmp)
}

// ── 组五：用户原始需求来源直采（2026-12-14-delivery-boundary-review task-03 / FR-04 / D-010@v1）──
// 四分标注：仅 (a) 类（user-inputs「- 输入：」块 / flow-state.input / 实质 wait 回答）可作原始需求判据；
// 「- 输出：」自述剔除只计数；确认类回答归 (c)；多行块完整采集（禁截首行）；缺源/仅确认走正常返回路径显式告警。
{
  const { assembleStageReviewMaterials, splitUserInputEntries, extractUserInputBlocks, countAgentOutputs, classifyWaitAnswers, extractFlowStateInput, collectOriginalUserInputs, renderOriginalInputSection } = await import('../src/review-material-pack.js')
  const CN = '2026-12-14-demo-change'
  const multiLineInput = '给交付边界加早退核对；动机：AI 沉默缩减范围\n\n成功标准：\n- 早退前回放全量来源\n- 多目标禁止早退\n- 单目标零拦截'
  const md = [
    '# 用户输入记录',
    '',
    `## 2026/12/14 10:00:00 | ${CN} | brainstorm: 加载项目上下文`,
    `- 输入：${multiLineInput}`,
    `- 输出：Agent 自述摘要——这段是 (d) 类，禁止出现在材料包`,
    '',
    `## 2026/12/14 10:05:00 | ${CN} | brainstorm: 对话式探索与需求澄清 [CONTINUED]`,
    `- 回答：继续`,
    '',
    `## 2026/12/14 10:06:00 | 2026-12-13-other-change | brainstorm: 加载项目上下文`,
    `- 输入：他变更的需求原话（不应被采入 ${CN}）`,
    `- 输出：他变更摘要`,
  ].join('\n')

  const entries = splitUserInputEntries(md)
  assert('组五：条目头切分——3 条目、变更名与步骤引用解析正确', entries.length === 3 && entries[0].change === CN && entries[0].stepRef === 'brainstorm: 加载项目上下文' && entries[1].continued === true)
  const blocks = extractUserInputBlocks(md, CN)
  assert('组五：「- 输入：」多行块完整采集（含空行与后续成功标准行，不截首行）', blocks.length === 1 && blocks[0].text === multiLineInput && blocks[0].text.includes('- 单目标零拦截'))
  assert('组五：按 changeName 过滤——他变更的输入块不采入', !blocks.some((b) => b.text.includes('他变更')))
  assert('组五：「- 输出：」块计数（本变更 1 条；他变更不计）', countAgentOutputs(md, CN) === 1 && countAgentOutputs(md, '2026-12-13-other-change') === 1)
  assert('组五：输入块文本不含 Agent 输出内容', !blocks.some((b) => b.text.includes('Agent 自述摘要')))

  const waRaw = [{ stepName: '对话式探索与需求澄清', rounds: [{ round: 1, answer: '继续' }, { round: 2, answer: 'A0～D1 四项都要做，不接受只做平台侧' }] }, { stepName: '分段展示设计', rounds: [{ round: 1, answer: '确认' }] }]
  const wa = classifyWaitAnswers(waRaw)
  assert('组五：waitAnswers 四分——确认类归 (c)、实质回答原话归 (a)', wa.filter((x) => x.cls === 'c').length === 2 && wa.filter((x) => x.cls === 'a').length === 1 && wa.find((x) => x.cls === 'a').text.startsWith('A0～D1'))

  const tmp = mkdtempSync(join(tmpdir(), 'rmp-orig-'))
  try {
    const changeDir = join(tmp, 'changes', CN)
    mkdirSync(changeDir, { recursive: true })
    writeFileSync(join(changeDir, 'flow-state.yaml'), `change: ${CN}\ninput: |\n  轻量道原始需求第一行\n  第二行：成功标准\n`)
    const fsIn = extractFlowStateInput(changeDir)
    assert('组五：flow-state.input 原文采集（多行块标量）', !!fsIn && fsIn.kind === 'flow-state-input' && fsIn.text.includes('第二行：成功标准'))
    assert('组五：flow-state 缺 input 字段 → null', extractFlowStateInput(join(tmp, 'changes', 'nope')) === null)

    // 真实读盘：runtimeRoot 下 user-inputs.md
    const runtimeRoot = join(tmp, '.runtime')
    mkdirSync(runtimeRoot, { recursive: true })
    writeFileSync(join(runtimeRoot, 'user-inputs.md'), md)
    const full = collectOriginalUserInputs({ changeName: CN, runtimeRoot, waitHistory: waRaw, changeDir })
    assert('组五：三源齐全——(a) 含 user-input 块 + 实质回答 + flow-state（3 条），(c) 2 条，(d) 计数 1', full.a.length === 3 && full.c.length === 2 && full.agentOutputCount === 1 && !full.restricted && !full.onlyConfirm)
    assert('组五：来源状态三源 ok', full.sources.userInputs === 'ok' && full.sources.waitAnswers === 'ok' && full.sources.flowState === 'ok')
    const sec = renderOriginalInputSection(full)
    assert('组五：渲染含四分口径与 (a)(c)(d) 三段', sec.includes('(a) 用户原始输入 3 条') && sec.includes('(c) 历史确认回答 2 条') && sec.includes('(d) Agent 输出已剔除：1 条') && sec.includes('来源通道未核验'))
    assert('组五：渲染不含 Agent 输出内容', !sec.includes('Agent 自述摘要'))
    assert('组五：齐全态无受限告警', !sec.includes('无法核验交付范围完整性'))

    // 缺源：三源全缺 → restricted + 显式告警（正常返回路径）
    const none = collectOriginalUserInputs({ changeName: CN, runtimeRoot: join(tmp, 'no-runtime'), waitHistory: null, changeDir: join(tmp, 'changes', 'nope') })
    const secNone = renderOriginalInputSection(none)
    assert('组五：三源全缺 → restricted 且显式「无法核验…禁止假装通过」告警', none.restricted && secNone.includes('⚠️ 原始用户来源缺失') && secNone.includes('gap/cannot_verify'))

    // 仅确认回答 → onlyConfirm 告警
    const onlyConfirm = collectOriginalUserInputs({ changeName: CN, runtimeRoot: join(tmp, 'no-runtime'), waitHistory: [{ stepName: 's', rounds: [{ round: 1, answer: '确认' }] }], changeDir: join(tmp, 'changes', 'nope') })
    assert('组五：仅确认类回答 → onlyConfirm 且禁止据此宣称完整', onlyConfirm.onlyConfirm && renderOriginalInputSection(onlyConfirm).includes('仅采集到确认类回答，原始需求完整性无法核验'))

    // 仅有 --output 自述 → 显式 warning（不得冒充原话）
    const outOnly = collectOriginalUserInputs({ changeName: CN, userInputsMd: `## t | ${CN} | brainstorm: x\n- 输出：只有自述\n`, waitHistory: null, flowStateInput: null })
    assert('组五：仅 Agent --output 记录 → (a) 空 + 显式「不得冒充用户原话」告警', outOnly.a.length === 0 && outOnly.agentOutputCount === 1 && outOnly.warnings.some((w) => w.includes('不得冒充用户原话')))

    // 端到端：assembleStageReviewMaterials('grill-first') 材料包含该段，且缺源告警出现在最终 prompt 文本中（不被外层 catch 吞）
    const designMd = `---\nauthor: t\n---\n# 设计文档（Design）— demo\n\n## 背景\nBG\n\n## 设计目标\nG1\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | src/a.js | x |\n`
    writeFileSync(join(changeDir, 'design.md'), designMd)
    const g = await assembleStageReviewMaterials({ stage: 'grill-first', cwd: tmp, changeName: CN, specBase: tmp, runtimeRoot, waitHistory: waRaw })
    assert('组五：grill-first 材料包含「用户原始需求来源」段与 (a) 原文', g.includes('### 用户原始需求来源') && g.includes('A0～D1 四项都要做') && g.includes('轻量道原始需求第一行'))
    assert('组五：grill-first 材料包含「交付范围完整性」必查项可对照的四分口径', g.includes('D-010@v1') && g.includes('(b) Agent 转述＝不采集'))
    // 三源全缺：另建仅有 design.md 的变更（无 flow-state.yaml、无 user-inputs、无 waitAnswers）
    const CN2 = '2026-12-14-no-source-change'
    mkdirSync(join(tmp, 'changes', CN2), { recursive: true })
    writeFileSync(join(tmp, 'changes', CN2, 'design.md'), designMd)
    const gNone = await assembleStageReviewMaterials({ stage: 'grill-first', cwd: tmp, changeName: CN2, specBase: tmp, runtimeRoot: join(tmp, 'no-runtime'), waitHistory: null })
    assert('组五：三源全缺时 grill-first 正常返回并含显式缺源告警（未被 catch 吞、非空串）', gNone.length > 0 && gNone.includes('⚠️ 原始用户来源缺失') && gNone.includes('禁止假装通过') && !gNone.includes('A0～D1'))
    // 仅确认类回答：waitHistory 只有「确认」→ onlyConfirm 告警（禁止据此宣称完整）
    const gConfirmOnly = await assembleStageReviewMaterials({ stage: 'grill-first', cwd: tmp, changeName: CN2, specBase: tmp, runtimeRoot: join(tmp, 'no-runtime'), waitHistory: [{ stepName: 's', rounds: [{ round: 1, answer: '确认' }] }] })
    assert('组五：仅确认回答时 grill-first 含「仅采集到确认类回答…无法核验」告警', gConfirmOnly.includes('仅采集到确认类回答，原始需求完整性无法核验'))
    const gOutOnly = await assembleStageReviewMaterials({ stage: 'grill-first', cwd: tmp, changeName: CN, specBase: tmp, runtimeRoot: null, waitHistory: null })
    assert('组五：runtimeRoot=null → userInputs 源 unavailable 显式标注', gOutOnly.includes('user-inputs.md=unavailable'))
  } finally {
    cleanupTmp(tmp)
  }
}

console.log(`\n✅ 通过: ${passed}  ❌ 失败: ${failed}`)
if (failed > 0) process.exit(1)
