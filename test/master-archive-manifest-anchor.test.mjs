/** D-021@v1（P0-1）archive-manifest.json 防手改锚：父包 delivered 判定单元级回归。
 * 形态：A 半残归档（锚一致但 risk_recheck≠done）→ 判未交付；B 手改 flow-state（sha 不一致）→ 判未交付；
 *      C 正常（复核 done + 锚一致）→ delivered；D legacy 无 manifest → 既有口径不变。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { inspectChildren } from '../src/master-status.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PROJECT = 'p-anchor'
const PARENT = '2026-12-30-p-anchor-parent'
const DIGEST = 'd'.repeat(64)
const SUBSTEPS_KEYS = ['artifacts', 'contract', 'ledger', 'acceptance', 'patch', 'risk-recheck', 'review', 'probes', 'distill', 'archive', 'events']
const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex')

function initRepo(tag) {
  const cwd = mkdtempSync(join(tmpdir(), `anchor-${tag}-`))
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: p-anchor\n')
  return { cwd, specBase }
}

function writeParent(repo, childDir) {
  const dir = join(repo.specBase, 'changes', PARENT)
  mkdirSync(join(dir, 'approvals'), { recursive: true })
  const master = {
    schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1,
    active: {
      project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST,
      items: [{ id: 'i-A', sourceRef: 'sr-A', acceptance: '验收', disposition: 'split-child', targetChildId: 'A' }],
      children: [{ id: 'A', dir: childDir, required: true, responsibility: '责任', acceptanceRefs: ['i-A'] }],
      dependencies: [], contracts: [],
    },
    pending: null, intent: null, history: [],
  }
  writeFileSync(join(dir, 'master.json'), JSON.stringify(master, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
}

function writeOwnership(specBase, childDir, { roundState, roundId }) {
  // 归档后形态：ownership 随归档搬迁位于 archive/<child>/（flow done 归档链行为）
  const d = join(specBase, 'changes', 'archive', childDir)
  mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'master-ownership.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: 'A', publishedRevision: 1,
    roundSeq: 1, deliveryRoundId: roundId, roundState, deliveredAt: roundState === 'delivered' ? '2026-12-30T00:00:00Z' : null, invalidatedAt: null,
  }, null, 2))
}

function writeArchivedChild(specBase, childDir, { riskStatus, escalated }) {
  const dir = join(specBase, 'changes', 'archive', childDir)
  mkdirSync(dir, { recursive: true })
  const fsText = 'tier: thin\n'
    + (escalated ? "escalated_from_micro: '2026-12-30T00:00:00Z'\nescalated_to: v3\n" : '')
    + `risk_recheck:\n  status: ${riskStatus}\n  mode: micro\nsubsteps:\n`
    + SUBSTEPS_KEYS.map((k) => `  ${k}: done`).join('\n') + '\n'
  writeFileSync(join(dir, 'flow-state.yaml'), fsText)
  writeFileSync(join(dir, 'close-receipt.md'), '# close receipt\nPASS\n')
  writeFileSync(join(dir, 'change-patch.json'), JSON.stringify({ files: [] }))
  writeFileSync(join(dir, 'tasks.md'), '- [x] task-01: x\n')
  return { dir, fsText }
}

function writeManifest(dir, fsText, { riskStatus, escalated, substeps }) {
  writeFileSync(join(dir, 'archive-manifest.json'), JSON.stringify({
    version: 1, change: childName(dir), archived_at: '2026-12-30T00:00:00Z',
    escalated_from_micro: escalated ? '2026-12-30T00:00:00Z' : null,
    risk_recheck_status: riskStatus,
    substeps: substeps || Object.fromEntries(SUBSTEPS_KEYS.map((k) => [k, 'done'])),
    flow_state_sha256: sha256(fsText),
  }, null, 2))
}

function childName(dir) { return dir.split(/[\\/]/).pop() }

async function deliveredOf(repo, childDir) {
  const master = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master.json'), 'utf8'))
  const children = await inspectChildren(repo.specBase, PARENT, master, { project: PROJECT })
  return children.find((c) => c.dir === childDir || c.id === 'A')
}

test('D-021@v1 形态 A：半残归档（锚一致但 risk_recheck≠done）→ delivered=false', async () => {
  const repo = initRepo('a')
  const childDir = '2026-12-30-child-a'
  try {
    writeParent(repo, childDir)
    writeOwnership(repo.specBase, childDir, { roundState: 'delivered', roundId: 'r1-9783a9a1' })
    const { dir, fsText } = writeArchivedChild(repo.specBase, childDir, { riskStatus: 'escalated', escalated: true })
    writeManifest(dir, fsText, { riskStatus: 'escalated', escalated: true })
    const c = await deliveredOf(repo, childDir)
    assert.equal(c.delivered, false, `半残归档不得计交付：${JSON.stringify(c.blockers)}`)
    assert.ok(c.blockers.some((b) => /升档风险复核未完成/.test(String(b))), `blocker 含复核未完成：${JSON.stringify(c.blockers)}`)
  } finally { rmSync(repo.cwd, { recursive: true, force: true }) }
})

test('D-021@v1 形态 B：手改 flow-state（substeps/risk 语义与锚不一致）→ delivered=false（防 sed 翻转）', async () => {
  const repo = initRepo('b')
  const childDir = '2026-12-30-child-b'
  try {
    writeParent(repo, childDir)
    writeOwnership(repo.specBase, childDir, { roundState: 'delivered', roundId: 'r1-9783a9a1' })
    const { dir, fsText } = writeArchivedChild(repo.specBase, childDir, { riskStatus: 'escalated', escalated: true })
    writeManifest(dir, fsText, { riskStatus: 'escalated', escalated: true })
    // 模拟 agent sed：risk_recheck.status escalated→done（flow-state 变了，锚没变——语义字段不一致）
    const tampered = fsText.replace('  status: escalated', '  status: done')
    writeFileSync(join(dir, 'flow-state.yaml'), tampered)
    const c = await deliveredOf(repo, childDir)
    assert.equal(c.delivered, false, `手改后不得翻转交付判定：${JSON.stringify(c.blockers)}`)
    assert.ok(c.blockers.some((b) => /签发锚不一致|被改动/.test(String(b))), `blocker 含锚不一致：${JSON.stringify(c.blockers)}`)
  } finally { rmSync(repo.cwd, { recursive: true, force: true }) }
})

test('D-021@v1 形态 E：归档终写 updatedAt 漂移（语义字段一致）→ delivered=true（不误伤）', async () => {
  const repo = initRepo('e')
  const childDir = '2026-12-30-child-e'
  try {
    writeParent(repo, childDir)
    writeOwnership(repo.specBase, childDir, { roundState: 'delivered', roundId: 'r1-9783a9a1' })
    const { dir, fsText } = writeArchivedChild(repo.specBase, childDir, { riskStatus: 'done', escalated: true })
    writeManifest(dir, fsText, { riskStatus: 'done', escalated: true })
    // 模拟归档链终写：updatedAt 变化但 substeps/risk_recheck 语义不变
    writeFileSync(join(dir, 'flow-state.yaml'), fsText + "updatedAt: '2026-12-30T01:00:00.000Z'\n")
    const c = await deliveredOf(repo, childDir)
    assert.equal(c.delivered, true, `终写漂移不得误伤：${JSON.stringify(c.blockers)}`)
  } finally { rmSync(repo.cwd, { recursive: true, force: true }) }
})

test('D-021@v1 形态 C：正常归档（复核 done + 锚一致）→ delivered=true（不误伤）', async () => {
  const repo = initRepo('c')
  const childDir = '2026-12-30-child-c'
  try {
    writeParent(repo, childDir)
    writeOwnership(repo.specBase, childDir, { roundState: 'delivered', roundId: 'r1-9783a9a1' })
    const { dir, fsText } = writeArchivedChild(repo.specBase, childDir, { riskStatus: 'done', escalated: true })
    writeManifest(dir, fsText, { riskStatus: 'done', escalated: true })
    const c = await deliveredOf(repo, childDir)
    assert.equal(c.delivered, true, `正常归档不得误伤：${JSON.stringify(c.blockers)}`)
  } finally { rmSync(repo.cwd, { recursive: true, force: true }) }
})

test('D-021@v1 形态 D：legacy 归档无 manifest → 既有口径（不追加阻断）', async () => {
  const repo = initRepo('d')
  const childDir = '2026-12-30-child-d'
  try {
    writeParent(repo, childDir)
    writeOwnership(repo.specBase, childDir, { roundState: 'delivered', roundId: 'r1-9783a9a1' })
    writeArchivedChild(repo.specBase, childDir, { riskStatus: 'done', escalated: false })
    const c = await deliveredOf(repo, childDir)
    assert.equal(c.delivered, true, `legacy 无 manifest 保持既有口径：${JSON.stringify(c.blockers)}`)
  } finally { rmSync(repo.cwd, { recursive: true, force: true }) }
})

test('2027-01-01-master-child-delivered-gaps：旧锚缺 archive/events 后置键 → delivered=true（T1 形态不误伤）', async () => {
  const repo = initRepo('old-anchor')
  const childDir = '2026-12-30-child-old-anchor'
  try {
    writeParent(repo, childDir)
    writeOwnership(repo.specBase, childDir, { roundState: 'delivered', roundId: 'r1-9783a9a1' })
    const { dir, fsText } = writeArchivedChild(repo.specBase, childDir, { riskStatus: 'done', escalated: false })
    // 旧版签发时点：archive/events 尚未落盘，manifest substeps 仅含前 8 个键
    const preArchive = Object.fromEntries(SUBSTEPS_KEYS.filter((k) => k !== 'archive' && k !== 'events').map((k) => [k, 'done']))
    writeManifest(dir, fsText, { riskStatus: 'done', escalated: false, substeps: preArchive })
    const c = await deliveredOf(repo, childDir)
    assert.equal(c.delivered, true, `旧锚缺 archive/events 不得误判锚不一致：${JSON.stringify(c.blockers)}`)
    assert.ok(!c.blockers.some((b) => /签发锚不一致/.test(String(b))), `不应出现锚不一致 blocker：${JSON.stringify(c.blockers)}`)
  } finally { rmSync(repo.cwd, { recursive: true, force: true }) }
})

test('2027-01-01-master-child-delivered-gaps：手改 review 子步（锚与现值不一致）→ 仍阻断（防手改不放松）', async () => {
  const repo = initRepo('review-tamper')
  const childDir = '2026-12-30-child-review-tamper'
  try {
    writeParent(repo, childDir)
    writeOwnership(repo.specBase, childDir, { roundState: 'delivered', roundId: 'r1-9783a9a1' })
    const { dir, fsText } = writeArchivedChild(repo.specBase, childDir, { riskStatus: 'done', escalated: false })
    // anchor 签发时 review 为 fail；现值 flow-state 被 sed 改成 review: done
    const anchored = Object.fromEntries(SUBSTEPS_KEYS.map((k) => [k, k === 'review' ? 'fail' : 'done']))
    writeManifest(dir, fsText, { riskStatus: 'done', escalated: false, substeps: anchored })
    const c = await deliveredOf(repo, childDir)
    assert.equal(c.delivered, false, `手改 review 不得翻转交付判定：${JSON.stringify(c.blockers)}`)
    assert.ok(c.blockers.some((b) => /签发锚不一致/.test(String(b))), `blocker 含锚不一致：${JSON.stringify(c.blockers)}`)
  } finally { rmSync(repo.cwd, { recursive: true, force: true }) }
})
