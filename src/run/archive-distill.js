/**
 * run/archive-distill.js（P0-4 安全变体，docs/sillyspec/noai-ir-roadmap.md §3）。
 *
 * archive「decision-distill 决策提炼」步 noAI 化：该步旧 prompt 本身就是「调用 CLI 纯函数
 * distillIntoKnowledge 并转述返回」——全流程最纯的中继步（提炼/幂等/INDEX 路由本体全在
 * src/decision-distill.js），LLM 在此零判断增量，仅 rejected 缺字段时的人工裁决留价值。
 *
 * 动作语义（与旧 prompt 三点分流逐字对齐）：
 *   - written 非空 → 已写盘，逐条打印（旧「常规」分支）；
 *   - needsWait 真 → 该批 rejected 条目未写盘，打印裁决指引：补录 decisions.md 后重跑提炼
 *     （幂等，命令行保留在指引里），或经用户裁决跳过并在「确认归档」--output 注记
 *     （旧 conditionalWait 三段式收敛到确认归档的用户确认点——归档的用户裁决本就归那里）；
 *   - skipped（无 decisions.md / 0 条入选）→ 零输出注记（同 docs-debt 无债零输出原则）；
 *   - 执行异常 → warn 降级跳过不阻断归档（旧步第 4 点 best-effort 语义）。
 *
 * 全路径不抛——本步永远可完成（裁决是确认归档步的输入，不是本步的阻断条件）。
 */
import { join } from 'node:path'
import { gitQuiet } from '../git-helper.js'

export async function executeArchiveDistill({ cwd, specBase, changeName }) {
  const changeDir = join(specBase, 'changes', changeName)
  const knowledgeRoot = join(specBase, 'knowledge')
  // 蒸馏写入凭证台账（2026-12-18-shared-repo-change-ownership task-04 / T33）：完整流程与轻量 flow done
  // 共用 appendCliClaimReceipts 写同一 cli-claims-<change>.json（结构与归属规则一致：preStateTrusted 递归判定、
  // writeVerified、afterHash 与磁盘比对）——归档 pathspec/蒸馏暂存只认台账可信条目，不按前缀扫描。
  const distillReceipts = []
  let headHash = ''
  try {
    headHash = gitQuiet(cwd, ['rev-parse', '--short', 'HEAD']) || ''
  } catch { /* git 不可用 → 空串（「最近确认」字段留空，不阻断） */ }
  try {
    const { distillIntoKnowledge } = await import('../decision-distill.js')
    const r = distillIntoKnowledge(changeDir, knowledgeRoot, headHash)
    for (const x of (r && r.receipts) || []) distillReceipts.push({ ...x, source: 'decision-distill' })
    const written = Array.isArray(r && r.written) ? r.written : []
    if (written.length > 0) {
      console.log(`\n📝 决策提炼（CLI 机械执行，幂等）：${written.length} 条已写入决策知识库——`)
      for (const w of written) console.log(`   - ${typeof w === 'string' ? w : JSON.stringify(w)}`)
    } else if (r && r.skipped) {
      console.log(`\nℹ️  决策提炼零输出：${r.skipped}`)
    }
    if (r && r.needsWait) {
      console.warn(`\n⚠️  rejected 决策缺否决理由/复潮条件（needsWait）——这些条目未写盘，其余条目照常提炼。`)
      console.warn(`   裁决指引（确认归档 --confirm 前处理）：`)
      console.warn(`   ① 补录：把缺失字段补进 ${join(changeDir, 'decisions.md')} 后重跑提炼（幂等）——`)
      console.warn(`      可复制补丁样例（在对应 D-xxx@vN 条目末尾追加两行，字段名与值之间用冒号+空格）：`)
      console.warn(`      - 否决理由: <一句话核心劣势>`)
      console.warn(`      - 复潮条件: <何种信号下可重议本方案>`)
      console.warn(`      node --input-type=module -e "import { distillIntoKnowledge } from '<sillyspec 源码路径>/src/decision-distill.js'; console.log(JSON.stringify(distillIntoKnowledge(${JSON.stringify(changeDir)}, ${JSON.stringify(knowledgeRoot)}, ${JSON.stringify(headHash)}), null, 2))"`)
      console.warn(`   ② 跳过：经用户裁决不入库该条，并在「确认归档」--output 注记跳过原因。`)
    }
  } catch (e) {
    console.warn(`\n⚠️  决策提炼执行异常，降级跳过（best-effort，不阻断归档——同旧步降级语义）: ${e && e.message ? e.message : e}`)
  }

  // ── FR 索引提炼（2026-09-18-fr-index-l1 L1：稳定 id 发号+承接翻链；同 best-effort 降级语义）──
  try {
    const { indexRequirements, archiveDeliverableFiles } = await import('../fr-index.js')
    // greenfield-bootstrap：供 deliverableFiles（design 表 ∪ apply-manifest）——此前缺供致域路由
    // 退化为 design 清单单源，全泛化段时落 unmapped（R17 臂3 实证），与轻量道口径对齐。
    const fr = indexRequirements({ changeDir, knowledgeRoot, headHash, deliverableFiles: archiveDeliverableFiles(changeDir) })
    for (const x of (fr && fr.receipts) || []) distillReceipts.push({ ...x, source: 'fr-index' })
    const frWritten = Array.isArray(fr && fr.written) ? fr.written : []
    if (fr && fr.skipped) {
      console.log(`\nℹ️  FR 索引零输出：${fr.skipped}`)
    } else if (frWritten.length > 0) {
      console.log(`\n📌 FR 索引（CLI 机械执行，幂等）：${frWritten.length} 条已发号入库——`)
      for (const w of frWritten) console.log(`   - ${w.id} → ${w.file}`)
    }
    for (const w of (fr && fr.warnings) || []) {
      console.warn(`   ⚠️  ${w}`)
    }
    // 遥测（L3 证据发生器指标，D-006/D-008）：取代链跟随事件
    const { appendKnowledgeHit } = await import('../knowledge-hits.js')
    const runtimeRoot = join(specBase, '.runtime')
    for (const s of (fr && fr.superseded) || []) {
      appendKnowledgeHit(runtimeRoot, { type: 'fr-supersede', change: changeName, from: s.from, to: s.to })
    }
    // 删除缺口探针（D-008 护栏③）：观察信号，不算 L3 门禁——L1 无删除声明义务，只采趋势数据
    for (const u of (fr && fr.unreferenced) || []) {
      // ids（2026-10-03-fr-governance-telemetry）：条目级信号透传（帽 20 已在探针端裁）——
      // stats 裁决候选视图聚合键；缺席（异常形态）省字段不伪造。
      appendKnowledgeHit(runtimeRoot, { type: 'fr-unreferenced', change: changeName, domain: u.domain, count: u.count, ...(Array.isArray(u.ids) && u.ids.length > 0 ? { ids: u.ids } : {}) })
      console.log(`   ℹ️  [观察信号·不算 L3 门禁] 触达域 ${u.domain} 有 ${u.count} 条 active FR 未被本次承接引用（fr-unreferenced 遥测，L3 裁决趋势数据）`)
    }
  } catch (e) {
    console.warn(`\n⚠️  FR 索引执行异常，降级跳过（best-effort，不阻断归档）: ${e && e.message ? e.message : e}`)
    // 死信留痕（ql-20260918-013）：降级只 warn 会蒸发（probe8 实证——D14 只能事后推断缺号）。
    // change 目录留标记，doctor/人工可见；手工重放 indexRequirements 补号后可删。
    try {
      const { writeFileSync: wf } = await import('node:fs')
      wf(join(changeDir, 'fr-index-skipped.md'), `# FR 索引降级死信\n\n- 时间：${new Date().toISOString()}\n- 原因：${e && e.message ? e.message : e}\n- 处置：node 重放 indexRequirements({changeDir, knowledgeRoot, headHash}) 补号后删本标记\n`)
    } catch { /* 死信写入失败不再降级（已在降级路径） */ }
  }
  // 台账落盘（与轻量 flow done 同助手同结构；零凭证亦写——归档 epilogue 据此区分「无蒸馏产物」与「无台账」）
  try {
    const { appendCliClaimReceipts } = await import('../write-claims.js')
    appendCliClaimReceipts({ specBase, change: changeName, entries: distillReceipts, repoRoot: cwd })
    if (distillReceipts.length > 0) console.log(`\n🧾 蒸馏写入凭证入台账：${distillReceipts.length} 条（cli-claims-${changeName}.json，与轻量流程同台账）`)
  } catch (e) { console.warn(`\n⚠️  蒸馏凭证台账写入失败（归档面将提示无归属蒸馏台账）: ${e && e.message ? e.message : e}`) }
}
