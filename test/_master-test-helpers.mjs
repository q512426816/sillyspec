/**
 * MASTER 父子治理测试共享 helper（非 .test.mjs 后缀 → run-tests 不当测试跑，仅供 import）。
 * jointReportMd / writeJointReport：D-012@v1 结构化联验报告（frontmatter 绑定当前 active 与各必需子包当前轮次）。
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { inspectMaster } from '../src/master-status.js'
import { readMaster } from '../src/master-manifest.js'

export function jointReportMd(parentId, revision, digest, children, verdict = 'accepted', body = '人工验收记录：逐子包核对交付证据与验收标准。') {
  // 零子包父包（single-change-with-triage）：children 须显式 []（null 不合格，2026-12-21-master-joint-gate-zero-children）
  const childrenLines = children.length === 0 ? ['children: []'] : ['children:', ...children.map((c) => `  - childId: ${c.childId}\n    deliveryRoundId: "${c.deliveryRoundId}"`)]
  return ['---', 'kind: joint-acceptance-report', 'schemaVersion: 1', `parentId: ${parentId}`, `revision: ${revision}`, `digest: "${digest}"`, ...childrenLines,
    `verdict: ${verdict}`, '---', '', '# 联合验收报告（Joint Acceptance Report）', '', body, ''].join('\n')
}

/** 按当前真实 active/子包轮次写一份绑定吻合的联验报告（测试扮演父包 execute 期间的 agent 产物）。 */
export function writeJointReport(specBase, parentId, { cwd = specBase, project = null, fileName = 'joint-acceptance-report.md', verdict = 'accepted' } = {}) {
  const summary = inspectMaster(parentId, null, { specBase, cwd, project })
  const master = readMaster({ specBase, parentId })
  const children = summary.requiredChildren.map((c) => ({ childId: c.childId, deliveryRoundId: c.deliveryRoundId }))
  const pDir = join(specBase, 'changes', parentId)
  mkdirSync(pDir, { recursive: true })
  const p = join(pDir, fileName)
  writeFileSync(p, jointReportMd(parentId, master.active.revision, master.active.digest, children, verdict))
  return p
}

/** Wave 9 / D-017@v1 测试助手：为受管子包种入真实进度库某阶段状态（默认 in-progress；completed 用 true）。 */
export async function seedChildStageCompleted(specBase, dirName, stageName, status = 'completed') {
  const { ProgressManager } = await import('../src/progress.js')
  const pm = new ProgressManager({ specDir: specBase })
  let prog = pm.read(specBase, dirName)
  if (!prog) prog = await pm.initChange(specBase, dirName)
  prog.stages = prog.stages || {}
  for (const s of (Array.isArray(stageName) ? stageName : [stageName])) {
    prog.stages[s] = { status, startedAt: '2026-09-01 00:00:00', completedAt: status === 'completed' ? '2026-09-01 00:01:00' : null, steps: [] }
  }
  pm._write(specBase, prog, dirName)
  // Windows 句柄纪律：关闭并移出模块级 DB 池，避免临时目录 teardown rmSync EPERM（仅测试夹具）
  try {
    const dbPath = pm._runtimePath(specBase, 'sillyspec.db')
    try { pm._ensureDB(specBase).close() } catch { /* ignore */ }
    ProgressManager._dbPool.delete(dbPath)
  } catch { /* ignore */ }
  return prog
}

/** Wave 9 / D-017@v1 测试助手：为受管子包种入真实进度库 brainstorm=completed（不依赖文件存在性）。 */
export async function seedChildBrainstormCompleted(specBase, dirName) {
  return seedChildStageCompleted(specBase, dirName, 'brainstorm', 'completed')
}

