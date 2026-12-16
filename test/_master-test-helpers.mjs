/**
 * MASTER 父子治理测试共享 helper（非 .test.mjs 后缀 → run-tests 不当测试跑，仅供 import）。
 * jointReportMd / writeJointReport：D-012@v1 结构化联验报告（frontmatter 绑定当前 active 与各必需子包当前轮次）。
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { inspectMaster } from '../src/master-status.js'
import { readMaster } from '../src/master-manifest.js'

export function jointReportMd(parentId, revision, digest, children, verdict = 'accepted', body = '人工验收记录：逐子包核对交付证据与验收标准。') {
  return ['---', 'kind: joint-acceptance-report', 'schemaVersion: 1', `parentId: ${parentId}`, `revision: ${revision}`, `digest: "${digest}"`, 'children:',
    ...children.map((c) => `  - childId: ${c.childId}\n    deliveryRoundId: "${c.deliveryRoundId}"`),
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
