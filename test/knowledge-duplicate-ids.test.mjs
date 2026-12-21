/**
 * test/knowledge-duplicate-ids.test.mjs — 撞号检出 + 引用扫描 + doctor / validate / CI 接线
 * （2026-12-14-sillyspec-c1-c3-knowledge task-06；D-004 / D-011@v4 / D-013@v2）
 *
 * 防范的失败场景（每条独立，平台仓真实形态为样本）：
 * 1. legacy 局部号跨域合法共存被误判为重复
 * 2. fanout 多域副本被算成多方撞号
 * 3. N 方撞号只输出前两条（FR-llm_provider-001 五变更共号）
 * 4. 同全局号不同变更未检出（数字尾 / 哈希尾）
 * 5. 撞号 × identity_drift 交叉未标记（FR-backend-146/156 同变更同锚 #FR-07，156 又与 task-view-layer 撞号）
 * 6. identity_drift 漏报或误报（无锚 FR 局部号 null 不入）
 * 7. 引用扫描漏掉带变更名限定的取代链行 / 误扫 changes/archive 冻结快照 / 号 token 误命中前缀相同的号
 * 8. crossedWithDrift 字段名在生产者侧不是 camelCase（消费者读取键全等契约）
 * 9. doctor 维度对干净库报错 / 对撞号库不报；validate 对重复组不 fail-closed
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { findDuplicateGlobalIds, scanGlobalIdRefs, planRenumber, applyRenumberPlan } from '../src/decision-renumber.js'
import { detectKnowledgeDuplicateIds } from '../src/doctor-diagnostics.js'
import { mintHashId } from '../src/knowledge-id.js'
import { mergeKnowledgeSections } from '../src/merge-driver.js'
import { cmdKnowledge } from '../src/stages/knowledge.js'
import { writeAtomicSync } from '../src/fs-atomic.js'

const here = dirname(fileURLToPath(import.meta.url))
const roots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })
const dec = (num, title, change, extra = '') => `## ${num} ${title}\n状态：implemented\n${change ? `变更：${change}` : ''}\n${extra}`.trim()
const fr = (num, title, change, extra = '') => `## ${num} ${title}\n变更：${change}\n状态：active\n${extra}`.trim()
const mkKr = (p, decisions = '', frText = '', index = '') => {
  const kr = join(mk(p), 'knowledge')
  mkdirSync(join(kr, 'decisions'), { recursive: true }); mkdirSync(join(kr, 'fr'), { recursive: true })
  if (decisions) writeFileSync(join(kr, 'decisions', 'd.md'), `# 决策知识 — d\n\n${decisions}\n`)
  if (frText) writeFileSync(join(kr, 'fr', 'x.md'), `# FR 索引 — x\n\n${frText}\n`)
  if (index) writeFileSync(join(kr, 'INDEX.md'), index)
  return kr
}

test('数字尾 / 哈希尾撞号均检出；legacy 局部号跨域合法共存不入；fanout 多域副本算一段', () => {
  const kr = mkKr('dup-basic',
    [dec('D-011@v1', 'legacy a', 'chg-a'), dec('D-011@v1', 'legacy b', 'chg-b'), dec('D-daemon-284@v1', '甲', 'chg-a'), dec('D-daemon-284@v1', '乙', 'chg-b'), dec('D-daemon-3f9c2a12@v1', '丙', 'chg-a'), dec('D-daemon-3f9c2a12@v1', '丁', 'chg-b')].join('\n\n'),
    [fr('FR-x-001', 'a', 'chg-a'), fr('FR-x-001', 'b', 'chg-b')].join('\n\n'))
  // fanout：同变更同号字节一致两文件
  writeFileSync(join(kr, 'decisions', 'e.md'), `# 决策知识 — e\n\n${dec('D-daemon-284@v1', '甲', 'chg-a')}\n`)
  const r = findDuplicateGlobalIds({ knowledgeRoot: kr })
  const nums = r.duplicates.map((d) => `${d.kind}:${d.number}`).sort()
  assert.deepEqual(nums, ['decision:D-daemon-284', 'decision:D-daemon-3f9c2a12', 'fr:FR-x-001'], `数字尾 / 哈希尾 / fr 均检出，legacy 局部号不入（实际 ${JSON.stringify(nums)}）`)
  const d284 = r.duplicates.find((d) => d.number === 'D-daemon-284')
  assert.equal(d284.sections.length, 2, 'fanout 副本折叠为一段——恰两方')
  const a = d284.sections.find((s) => s.change === 'chg-a')
  assert.deepEqual(a.files, ['decisions/d.md', 'decisions/e.md'], 'fanout 两文件归一段')
})

test('N 方撞号：FR-llm_provider-001 五变更共号——sections 长度 5、按变更名字典序、不截断', () => {
  const changes = ['2026-11-13-turnsnapshot-settle-order', '2026-10-20-codex-models-fetch-candidates', '2026-11-12-provider-share-visibility-usage', '2026-11-01-provider-share-audit-fixes', '2026-11-11-ppm-detail-row-lock']
  const kr = mkKr('dup-nway', '', changes.map((c, i) => fr('FR-llm_provider-001', `需求 ${i}`, c)).join('\n\n'))
  const r = findDuplicateGlobalIds({ knowledgeRoot: kr })
  assert.equal(r.duplicates.length, 1)
  assert.equal(r.duplicates[0].sections.length, 5, '全量输出不截断')
  assert.deepEqual(r.duplicates[0].sections.map((s) => s.change), [...changes].sort(), '按变更名字典序')
})

test('撞号 × identity_drift 交叉：FR-backend-146/156 同变更同锚 #FR-07，156 又与 task-view-layer 撞号 → crossedWithDrift', () => {
  const kr = mkKr('dup-cross', '', [
    fr('FR-backend-146', '路径去重', '2026-11-18-session-linked-repos-git-refs', '全文：.sillyspec/changes/archive/2026-11-18-session-linked-repos-git-refs/requirements.md#FR-07'),
    fr('FR-backend-156', '类型契约同步', '2026-11-18-session-linked-repos-git-refs', '全文：.sillyspec/changes/archive/2026-11-18-session-linked-repos-git-refs/requirements.md#FR-07'),
    fr('FR-backend-156', '快照契约', '2026-11-20-task-view-layer', '全文：.sillyspec/changes/archive/2026-11-20-task-view-layer/requirements.md#FR-09'),
    fr('FR-backend-052', '被取代者', '2026-11-20-task-view-layer', 'superseded_by：FR-backend-156\n取代链：FR-backend-052 ← FR-backend-156（2026-11-20-task-view-layer 承接）'),
  ].join('\n\n'))
  const r = findDuplicateGlobalIds({ knowledgeRoot: kr })
  const g = r.duplicates.find((d) => d.number === 'FR-backend-156')
  assert.ok(g, '156 撞号组在场')
  assert.equal(g.crossedWithDrift, true, '交叉标记 camelCase 键')
  assert.ok(Object.prototype.hasOwnProperty.call(g, 'crossedWithDrift'), '生产者输出键名恰为 crossedWithDrift（消费者读取键全等契约）')
  assert.equal(g.refs.length, 2, '引用扫描命中 superseded_by 与取代链行（条目自身节头不计）')
  const q = g.refs.find((x) => x.changeQualified)
  assert.equal(q.changeQualified, '2026-11-20-task-view-layer', '取代链行变更名限定提取')
  assert.equal(g.refs.find((x) => x.text.startsWith('superseded_by')).changeQualified, null, '无限定行归属不明 → null')
  const drift = r.identityDrift.find((d) => d.change === '2026-11-18-session-linked-repos-git-refs')
  assert.deepEqual(drift.numbers, ['FR-backend-146', 'FR-backend-156'], 'identity_drift 按局部号 #FR-07 聚合')
  // 146/156 不在重复组（同变更同号 156 两段不同变更 → 重复；146 单段）——146 组不存在
  assert.ok(!r.duplicates.find((d) => d.number === 'FR-backend-146'))
})

test('identity_drift：无锚 FR 局部号 null 不入；同变更同标题不同局部号不入；决策原编号数字口径', () => {
  const kr = mkKr('dup-drift', [
    dec('D-d-001@v1', '甲', 'chg-a', '原编号：D-007@v1'),
    dec('D-d-002@v1', '乙', 'chg-a', '原编号：D-007@v1'), // 同变更同局部号 7 → 两个全局号 → drift
  ].join('\n\n'), [
    fr('FR-x-001', 'a', 'chg-a'),                                   // 无锚 → localId null → 不入
    fr('FR-x-002', 'b', 'chg-a'),                                   // 无锚
  ].join('\n\n'))
  const r = findDuplicateGlobalIds({ knowledgeRoot: kr })
  assert.equal(r.identityDrift.length, 1)
  assert.deepEqual(r.identityDrift[0], { kind: 'decision', change: 'chg-a', localId: '7', numbers: ['D-d-001', 'D-d-002'] })
})

test('引用扫描：token 边界（FR-x-156 不命中 FR-x-1560）、INDEX 路由行计入、changes/archive 不扫、只认引用面', () => {
  const kr = mkKr('refs', '', [
    fr('FR-x-156', '目标', 'chg-a'),
    fr('FR-x-1560', '前缀相同', 'chg-b'),
    fr('FR-x-200', '引用者', 'chg-c', '承接：FR-x-156\n正文提及 FR-x-156 不计'),
  ].join('\n\n'), '# Knowledge Index\n\n## FR 需求索引\n- x|FR|需求 → [fr/x.md](fr/x.md#FR-x-156)\n')
  // 冻结快照：同级 changes/archive 含引用——不应被扫
  const spec = join(kr, '..')
  mkdirSync(join(spec, 'changes', 'archive', 'chg'), { recursive: true })
  writeFileSync(join(spec, 'changes', 'archive', 'chg', 'requirements.md'), '承接：FR-x-156\n')
  const refs = scanGlobalIdRefs({ knowledgeRoot: kr, kind: 'fr', number: 'FR-x-156' })
  assert.deepEqual(refs.map((x) => x.file).sort(), ['INDEX.md', 'fr/x.md'], `恰两处（INDEX 路由行 + 承接行；正文提及与 archive 不计；实际 ${JSON.stringify(refs.map((x) => `${x.file}:${x.line} ${x.text}`))}）`)
  assert.ok(refs.find((x) => x.file === 'fr/x.md').text.startsWith('承接'), 'fr 侧命中的是承接行而非正文提及')
  assert.equal(refs.find((x) => x.file === 'fr/x.md').inChange, 'chg-c', '引用方所在条目的变更名')
})

test('sameChangeConflicts：同变更同号@版本 ≥2 段内容不同单列（不入重复组、不自动修复）', () => {
  const kr = mkKr('dup-samechg', dec('D-d-001@v1', '甲', 'chg-a') + '\n\n' + dec('D-d-001@v1', '甲改了标题', 'chg-a'), '')
  const r = findDuplicateGlobalIds({ knowledgeRoot: kr })
  assert.equal(r.duplicates.length, 0, '同变更同号不是撞号')
  assert.equal(r.sameChangeConflicts.length, 1)
  assert.equal(r.sameChangeConflicts[0].change, 'chg-a')
})

test('doctor 维度：干净库 pass；撞号库 WARNING 并标注 N 方；drift 只报不红', () => {
  const clean = join(mk('doc-clean'), '.sillyspec'); mkdirSync(join(clean, 'knowledge'), { recursive: true })
  const ok = detectKnowledgeDuplicateIds(process.cwd(), clean)
  assert.equal(ok.name, 'knowledge_duplicate_ids'); assert.equal(ok.pass, true)
  const dirty = join(mk('doc-dirty'), '.sillyspec'); mkdirSync(join(dirty, 'knowledge', 'decisions'), { recursive: true })
  writeFileSync(join(dirty, 'knowledge', 'decisions', 'd.md'), ['# 决策知识 — d', '', dec('D-d-001@v1', 'a', 'c1'), dec('D-d-001@v1', 'b', 'c2'), dec('D-d-001@v1', 'c', 'c3'), dec('D-d-002@v1', 'x', 'c1', '原编号：D-007@v1'), dec('D-d-003@v1', 'y', 'c1', '原编号：D-007@v1')].join('\n\n'))
  const bad = detectKnowledgeDuplicateIds(process.cwd(), dirty)
  assert.equal(bad.pass, false)
  assert.ok(bad.findings.some((f) => f.includes('3 方') && f.includes('N 方')), `N 方标注（实际 ${JSON.stringify(bad.findings)}）`)
  assert.ok(bad.findings.some((f) => f.includes('identity_drift')), 'drift 只报')
})

test('knowledge validate CLI：重复组 fail-closed（error duplicate_global_id）；drift 为 warning；干净库 ok', () => {
  const dirty = join(mk('val-dirty'), '.sillyspec'); mkdirSync(join(dirty, 'knowledge', 'decisions'), { recursive: true })
  writeFileSync(join(dirty, 'knowledge', 'decisions', 'd.md'), `# 决策知识 — d\n\n${dec('D-d-001@v1', 'a', 'c1')}\n\n${dec('D-d-001@v1', 'b', 'c2')}\n\n${dec('D-d-002@v1', 'x', 'c1', '原编号：D-007@v1')}\n\n${dec('D-d-003@v1', 'y', 'c1', '原编号：D-007@v1')}\n`)
  const cli = join(here, '..', 'bin', 'sillyspec.js')
  const run = (specDir) => {
    const r = spawnSync(process.execPath, [cli, 'knowledge', 'validate', '--json', '--spec-dir', specDir, '--allow-worktree-cwd', '--spec-dir', specDir], { encoding: 'utf8', env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
    return { status: r.status, body: JSON.parse(r.stdout) }
  }
  const bad = run(dirty)
  assert.equal(bad.status, 1, '重复组 error → 进程退出码 1')
  assert.equal(bad.body.ok, false)
  const err = bad.body.errors.find((e) => e.code === 'duplicate_global_id')
  assert.ok(err && err.number === 'D-d-001' && err.crossedWithDrift === false, 'error 对象携带 camelCase crossedWithDrift 键')
  assert.ok(bad.body.warnings.some((w) => w.code === 'identity_drift'), 'drift 为 warning 不红')
  const clean = join(mk('val-clean'), '.sillyspec'); mkdirSync(join(clean, 'knowledge'), { recursive: true })
  writeFileSync(join(clean, 'knowledge', 'INDEX.md'), '# Knowledge Index\n')
  const good = run(clean)
  assert.equal(good.status, 0)
  assert.equal(good.body.ok, true)
})

test('P1-1 knowledge validate 进程级正反例：撞号 error → exit 1（CI 实际阻断）；干净库 → exit 0', () => {
  const cli = join(here, '..', 'bin', 'sillyspec.js')
  const spawn = (specDir) => spawnSync(process.execPath, [cli, 'knowledge', 'validate', '--json', '--spec-dir', specDir, '--allow-worktree-cwd', '--spec-dir', specDir], { encoding: 'utf8', env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  const dirty = join(mk('val-exit-dirty'), '.sillyspec'); mkdirSync(join(dirty, 'knowledge', 'decisions'), { recursive: true })
  writeFileSync(join(dirty, 'knowledge', 'decisions', 'd.md'), `# 决策知识 — d\n\n${dec('D-d-001@v1', 'a', 'c1')}\n\n${dec('D-d-001@v1', 'b', 'c2')}\n`)
  const bad = spawn(dirty)
  assert.equal(bad.status, 1, `重复组 error → 进程退出码非 0（CI 阻断；实际 ${bad.status}，stderr ${bad.stderr}）`)
  assert.equal(JSON.parse(bad.stdout).ok, false, '输出 ok:false')
  const clean = join(mk('val-exit-clean'), '.sillyspec'); mkdirSync(join(clean, 'knowledge'), { recursive: true })
  writeFileSync(join(clean, 'knowledge', 'INDEX.md'), '# Knowledge Index\n')
  const good = spawn(clean)
  assert.equal(good.status, 0, `干净库 → 进程退出码 0（实际 ${good.status}）`)
  assert.equal(JSON.parse(good.stdout).ok, true)
  // CI 接线：docs-gate 跑 knowledge validate（退出码即阻断能力）
  const ci = readFileSync(join(here, '..', '.github', 'workflows', 'ci.yml'), 'utf8')
  assert.ok(/run:\s*node bin\/sillyspec\.js knowledge validate --spec-dir \.sillyspec/.test(ci), 'ci.yml docs-gate 接线在册')
})

test('P1-2 validate 失败出口统一进程级：spec_dir_missing / knowledge_dir_missing → exit 1；纯 warning → exit 0', () => {
  const cli = join(here, '..', 'bin', 'sillyspec.js')
  const spawn = (specDir, cwd) => {
    const r = spawnSync(process.execPath, [cli, 'knowledge', 'validate', '--json', '--spec-dir', specDir], { encoding: 'utf8', cwd, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
    let body = null
    try { body = JSON.parse(r.stdout) } catch {}
    return { status: r.status, body, stdout: r.stdout, stderr: r.stderr }
  }
  // spec_dir_missing
  const missRoot = mk('val-missing-spec')
  const missingSpec = join(missRoot, 'nope', '.sillyspec')
  const a = spawn(missingSpec, missRoot)
  assert.equal(a.status, 1, `spec_dir_missing → exit 1（实际 ${a.status}，stdout=${a.stdout} stderr=${a.stderr}）`)
  assert.equal(a.body?.ok, false)
  assert.equal(a.body?.error?.code, 'spec_dir_missing')
  assert.equal(existsSync(missingSpec), false, '不创建孤儿目录')
  // knowledge_dir_missing：specDir 存在但无 knowledge/
  const emptySpec = join(mk('val-no-kdir'), '.sillyspec'); mkdirSync(emptySpec, { recursive: true })
  const b = spawn(emptySpec, join(emptySpec, '..'))
  assert.equal(b.status, 1, `knowledge_dir_missing → exit 1（实际 ${b.status}，stdout=${b.stdout} stderr=${b.stderr}）`)
  assert.equal(b.body?.ok, false)
  assert.equal(b.body?.error?.code, 'knowledge_dir_missing')
  // 纯 warning（未注册文件）→ 仍 exit 0
  const warnSpec = join(mk('val-warn-only'), '.sillyspec'); mkdirSync(join(warnSpec, 'knowledge'), { recursive: true })
  writeFileSync(join(warnSpec, 'knowledge', 'INDEX.md'), '# Knowledge Index\n')
  writeFileSync(join(warnSpec, 'knowledge', 'random.md'), '# 随机笔记\n\n正文。\n')
  const c = spawn(warnSpec, join(warnSpec, '..'))
  assert.equal(c.status, 0, `纯 warning → exit 0（实际 ${c.status}，stdout=${c.stdout}）`)
  assert.equal(c.body?.ok, true)
  assert.ok(c.body.warnings.some((w) => w.code === 'unregistered_file'), 'warning 仍在输出')
  assert.equal((c.body.errors || []).length, 0)
})

test('P0-2 scanGlobalIdRefs 跨 kind：FR 依据决策引用 D、决策 impacts 引用 FR，decisions / fr 两目录均扫', () => {
  const kr = mkKr('refs-cross',
    [dec('D-core-001@v1', '受影响决策', 'chg-a', '- impacts: [FR-x-007]'), dec('D-core-002@v1', '被依据决策', 'chg-b')].join('\n\n'),
    [fr('FR-x-007', '需求', 'chg-c', '依据决策：D-core-002@v1')].join('\n\n'))
  const refsD = scanGlobalIdRefs({ knowledgeRoot: kr, kind: 'decision', number: 'D-core-002' })
  assert.equal(refsD.length, 1, `决策号命中 fr 侧依据决策行（实际 ${JSON.stringify(refsD)}）`)
  assert.ok(refsD[0].file.startsWith('fr/'), '来自 fr 目录')
  assert.ok(refsD[0].text.includes('依据决策'))
  const refsF = scanGlobalIdRefs({ knowledgeRoot: kr, kind: 'fr', number: 'FR-x-007' })
  assert.equal(refsF.length, 1, `FR 号命中 decisions 侧 impacts 行（实际 ${JSON.stringify(refsF)}）`)
  assert.ok(refsF[0].file.startsWith('decisions/'), '来自 decisions 目录')
  assert.ok(refsF[0].text.includes('impacts'))
})

test('P0-2 读取失败 fail-closed：不可读 md → scanGlobalIdRefs 抛错（不得返回 refs=[] 冒充安全）', () => {
  const kr = mkKr('refs-read-fail', dec('D-d-001@v1', '甲', 'chg-a'), fr('FR-x-001', '需求', 'chg-b'))
  // 同名目录冒充 .md 文件 → readFileSync 抛 EISDIR（跨平台）
  mkdirSync(join(kr, 'fr', 'broken.md'))
  assert.throws(() => scanGlobalIdRefs({ knowledgeRoot: kr, kind: 'fr', number: 'FR-x-001' }), /broken\.md|EISDIR|EPERM|EACCES|illegal operation/, 'fr 侧读失败必须抛错')
  assert.throws(() => scanGlobalIdRefs({ knowledgeRoot: kr, kind: 'decision', number: 'D-d-001' }), /broken\.md|EISDIR|EPERM|EACCES|illegal operation/, '决策号扫描同样跨 fr 目录 → 读失败同样抛错')
})

// ─────────────────────────────────────────────────────────────────────────────
// task-07 撞号人工修复（planRenumber duplicateOnly / applyRenumberPlan rehash / knowledge renumber --duplicates）
// ─────────────────────────────────────────────────────────────────────────────

const decEpoch = (num, title, change, local) => `## ${num}@v1 ${title}\n状态：implemented\n${change ? `变更：${change}\n` : ''}原编号：D-${local}@v1`
const frAnchor = (num, title, change, local, extra = '') => `## ${num} ${title}\n变更：${change}\n状态：active\n${extra}\n全文：.sillyspec/changes/archive/${change}/requirements.md#FR-${local}`.replace(/\n+/g, '\n').trimEnd()
const captureCmd = async (args, dir, opts) => {
  const lines = []
  const orig = console.log
  console.log = (...a) => lines.push(a.join(' '))
  try { await cmdKnowledge(args, dir, opts) } finally { console.log = orig }
  const text = lines.join('\n')
  let json = null
  for (const l of lines) { if (l.trim().startsWith('{')) { try { json = JSON.parse(l); break } catch {} } }
  return { text, json }
}

test('task-07 N 方组：FR-llm_provider-001 五变更共号全部无引用 → 字典序最小保留、其余 4 方各迁、同文件一次写、toNumber 互异', async () => {
  const changes = ['2026-10-20-codex-models-fetch-candidates', '2026-11-01-provider-share-audit-fixes', '2026-11-11-ppm-detail-row-lock', '2026-11-12-provider-share-visibility-usage', '2026-11-13-turnsnapshot-settle-order']
  const kr = mkKr('dup-nway-plan', '', changes.map((c, i) => frAnchor('FR-llm_provider-001', `需求${i}`, c, `0${i + 1}`)).join('\n\n'))
  const plan = planRenumber(kr, { duplicateOnly: true })
  assert.equal(plan.stats.groups, 1)
  assert.equal(plan.stats.autoOps, 4, '五方 → 保留 1 + 迁移 4')
  assert.equal(plan.files.length, 1, '4 op 同文件')
  const ops = plan.files[0].ops
  assert.equal(ops.length, 4)
  const tos = ops.map((o) => o.toNumber)
  assert.equal(new Set(tos).size, 4, 'toNumber 互异')
  assert.ok(tos.every((t) => /^FR-llm_provider-[a-z0-9]{6,8}$/.test(t) && t !== 'FR-llm_provider-001'), '哈希尾且不在场')
  const g = plan.groups[0]
  assert.equal(g.keepChange, changes[0], '字典序最小者保留')
  assert.equal(g.manual, false)
  assert.ok(g.ops.every((o) => Object.keys(o).sort().join(',') === 'file,fromId,refs,secIdx,toNumber'), 'op 形态严格 {file,secIdx,fromId,toNumber,refs[]}')
  // --apply：同文件 4 op 合并恰一次 write（可测缝注入写入计数器）
  const specBase = join(kr, '..')
  const writes = []
  const res = await captureCmd(['renumber', '--duplicates', '--apply'], specBase, { specDir: specBase, json: true, write: (p, c) => { writes.push(p); writeAtomicSync(p, c) } })
  assert.equal(writes.length, 1, '同文件 4 op 恰一次写（按文件原子）')
  assert.equal(res.json.filesWritten, 1)
  const after = readFileSync(join(kr, 'fr', 'x.md'), 'utf8')
  assert.equal((after.match(/^## FR-llm_provider-001/gm) || []).length, 1, '保留方仍持原号')
  for (const t of tos) assert.ok(after.includes(`## ${t} `), `${t} 已落库`)
  assert.ok(after.includes(`全文：.sillyspec/changes/archive/${changes[4]}/requirements.md#FR-05`), '其余行逐字保留')
  // 重跑幂等：重扫零 dup、零 op；mergeKnowledgeSections 自合并无 dup-global
  assert.equal(planRenumber(kr, { duplicateOnly: true }).stats.groups, 0, '重跑零重复组')
  assert.equal(mergeKnowledgeSections({ kind: 'fr', base: after, ours: after, theirs: after }).conflicts.length, 0)
  // 引用行未动 / 原编号行补旧全局号（无则写入）
  assert.ok(after.includes('原编号：FR-llm_provider-001'), 'FR 无原编号行 → 写入旧全局号')
})

test('task-07 两方被引用 → 整组 manual（multi_referenced，附 refs 与建议改写清单）；引用归属 keeper → 迁移他方且引用行逐字不动', async () => {
  // ① 两方被引用（qualifier 分别指两个成员变更；变更名须为真实日期/ql 形态才被归属信号识别）
  const A_CHG = '2026-10-20-chg-a', B_CHG = '2026-10-21-chg-b'
  const kr = mkKr('dup-two-ref', '', [
    frAnchor('FR-x-001', '甲', A_CHG, '01'), frAnchor('FR-x-001', '乙', B_CHG, '02'),
    `## FR-x-500 引用者\n变更：chg-r\n状态：active\n承接：FR-x-001（${A_CHG} 承接）\n承接：FR-x-001（${B_CHG} 承接）`,
  ].join('\n\n'))
  const plan = planRenumber(kr, { duplicateOnly: true })
  assert.equal(plan.stats.manualGroups, 1, '两方被引用 → 整组 manual')
  assert.equal(plan.stats.autoOps, 0)
  const g = plan.groups[0]
  assert.ok(g.manualReasons.includes('multi_referenced'))
  assert.equal(g.refs.length, 2)
  assert.ok(plan.manual[0].suggestions.length === 2, 'manual 附建议改写清单')
  // ② 恰好一方被引用 → 该方保留，另一方迁移；引用行逐字未动、旧号仍指向保留方
  const kr2 = mkKr('dup-one-ref', '', [
    frAnchor('FR-x-001', '甲', A_CHG, '01'), frAnchor('FR-x-001', '乙', B_CHG, '02'),
    `## FR-x-500 引用者\n变更：chg-r\n状态：active\n承接：FR-x-001（${A_CHG} 承接）`,
  ].join('\n\n'))
  const plan2 = planRenumber(kr2, { duplicateOnly: true })
  assert.equal(plan2.stats.autoOps, 1)
  assert.equal(plan2.groups[0].keepChange, A_CHG, '被引用方保留')
  const specBase = join(kr2, '..')
  const res = await captureCmd(['renumber', '--duplicates', '--apply'], specBase, { specDir: specBase, json: true })
  assert.equal(res.json.filesWritten, 1)
  const after = readFileSync(join(kr2, 'fr', 'x.md'), 'utf8')
  assert.ok(after.includes(`承接：FR-x-001（${A_CHG} 承接）`), '引用行逐字未动')
  assert.equal((after.match(/^## FR-x-001 /gm) || []).length, 1, '旧号仅保留方持有（不误连）')
})

test('task-07 归属不明 / 交叉漂移 / fanout / 局部号 null / 全 null 变更名 → 整组 manual', () => {
  // 归属不明：无限定 + 引用方变更不是成员（②-5 superseded_by 形态）
  const kr1 = mkKr('dup-unattr', '', [
    frAnchor('FR-x-001', '甲', 'chg-a', '01'), frAnchor('FR-x-001', '乙', 'chg-b', '02'),
    '## FR-x-500 引用者\n变更：chg-r\n状态：active\nsuperseded_by：FR-x-001',
  ].join('\n\n'))
  const p1 = planRenumber(kr1, { duplicateOnly: true })
  assert.ok(p1.groups[0].manualReasons.includes('ref_unattributed'), `无限定 superseded_by 归属不明 → manual（实际 ${JSON.stringify(p1.groups[0].manualReasons)}）`)
  // changeQualified 指向非成员 → 同样归属不明
  const kr1b = mkKr('dup-nonmember', '', [
    frAnchor('FR-x-001', '甲', 'chg-a', '01'), frAnchor('FR-x-001', '乙', 'chg-b', '02'),
    '## FR-x-500 引用者\n变更：chg-r\n状态：active\n承接：FR-x-001（chg-zzz 承接）',
  ].join('\n\n'))
  assert.ok(planRenumber(kr1b, { duplicateOnly: true }).groups[0].manualReasons.includes('ref_unattributed'), 'qualifier 指向非成员 → 不明')
  // 交叉漂移（FR-backend-146/156 形态）
  const kr2 = mkKr('dup-cross-plan', '', [
    fr('FR-backend-146', '路径去重', '2026-11-18-session-linked-repos-git-refs', '全文：.sillyspec/changes/archive/2026-11-18-session-linked-repos-git-refs/requirements.md#FR-07'),
    fr('FR-backend-156', '类型契约同步', '2026-11-18-session-linked-repos-git-refs', '全文：.sillyspec/changes/archive/2026-11-18-session-linked-repos-git-refs/requirements.md#FR-07'),
    fr('FR-backend-156', '快照契约', '2026-11-20-task-view-layer', '全文：.sillyspec/changes/archive/2026-11-20-task-view-layer/requirements.md#FR-09'),
    fr('FR-backend-052', '被取代者', '2026-11-20-task-view-layer', 'superseded_by：FR-backend-156\n取代链：FR-backend-052 ← FR-backend-156（2026-11-20-task-view-layer 承接）'),
  ].join('\n\n'))
  const p2 = planRenumber(kr2, { duplicateOnly: true })
  const g156 = p2.groups.find((g) => g.number === 'FR-backend-156')
  assert.ok(g156 && g156.crossedWithDrift === true, 'crossedWithDrift 读取键与生产者全等')
  assert.ok(g156.manualReasons.includes('crossedWithDrift'), '交叉漂移整组 manual')
  assert.ok(g156.refs.length > 0, 'manual 组附 refs[]')
  assert.equal(p2.manual.find((x) => x.number === 'FR-backend-156')?.suggestions?.length ?? 0, g156.refs.length)
  // fanout 多文件副本
  const kr3 = mkKr('dup-fanout', '', frAnchor('FR-x-001', '甲', 'chg-a', '01') + '\n\n' + frAnchor('FR-x-001', '乙', 'chg-b', '02'))
  writeFileSync(join(kr3, 'fr', 'y.md'), `# FR 索引 — y\n\n${frAnchor('FR-x-001', '甲', 'chg-a', '01')}\n`)
  const p3 = planRenumber(kr3, { duplicateOnly: true })
  assert.ok(p3.groups[0].manualReasons.includes('fanout'), 'fanout 整组 manual')
  // 局部号 null（FR 无锚）
  const kr4 = mkKr('dup-null-local', '', [
    frAnchor('FR-x-001', '甲', 'chg-a', '01'), fr('FR-x-001', '乙', 'chg-b'),
  ].join('\n\n'))
  assert.ok(planRenumber(kr4, { duplicateOnly: true }).groups[0].manualReasons.includes('local_id_null'))
  // 全 null 变更名组无保留方（②-6）→ manual；变更名为空者恒为被撞
  const kr5 = mkKr('dup-allnull', [decEpoch('D-core-001', '甲', '', '001'), decEpoch('D-core-001', '乙', '', '002')].join('\n\n'), '')
  const p5 = planRenumber(kr5, { duplicateOnly: true })
  assert.ok(p5.groups[0].manualReasons.includes('all_null_change'), `全 null 组 manual（实际 ${JSON.stringify(p5.groups[0].manualReasons)}）`)
})

test('task-07 空变更名成员恒为被撞 + mint 入参 unknown；不受 mint_scheme 门控；quicklog 缺席可跑', () => {
  const kr = mkKr('dup-null-migrate', [decEpoch('D-core-001', '甲', 'chg-a', '001'), decEpoch('D-core-001', '乙', '', '002')].join('\n\n'), '')
  const specBase = join(kr, '..')
  writeFileSync(join(specBase, 'local.yaml'), 'knowledge:\n  mint_scheme: numeric\n')
  const calls = []
  const mint = (change, kind, local) => { calls.push([change, kind, local]); return (local === 1 ? 'aaaa1111' : 'bbbb2222') }
  const plan = planRenumber(kr, { duplicateOnly: true, mint })
  assert.equal(plan.stats.autoOps, 1, '非空变更 chg-a 保留，空变更名成员迁移')
  assert.equal(plan.groups[0].keepChange, 'chg-a')
  assert.deepEqual(calls[0], ['unknown', 'decision', 2], '空变更名经 unknown 发号')
  assert.equal(plan.files[0].ops[0].toNumber, 'D-core-bbbb2222', '不受 mint_scheme=numeric 门控（哈希尾照发）')
})

test('task-07 干净形态自动 rehash 正例（决策原编号保留）+ FR 补原编号行 + 目标号占用 manual 不拖累同文件其余 op', () => {
  // 决策组：chg-b 迁哈希；已有原编号行保留原值；apply 后标题改号
  const kr = mkKr('dup-clean-dec', [decEpoch('D-core-001', '甲', 'chg-a', '001'), decEpoch('D-core-001', '乙', 'chg-b', '002')].join('\n\n'), '')
  const plan = planRenumber(kr, { duplicateOnly: true })
  assert.equal(plan.stats.autoOps, 1)
  const op = plan.files[0].ops[0]
  const exp = `D-core-${mintHashId('chg-b', 'decision', 2)}`
  assert.equal(op.fromId, 'D-core-001@v1')
  assert.equal(op.toNumber, exp)
  const next = applyRenumberPlan(new Map([['decisions/d.md', plan.files[0].content]]), plan).get('decisions/d.md')
  assert.ok(next.includes(`## ${exp}@v1 乙`), '决策标题改号保 @v')
  assert.ok(next.includes('原编号：D-002@v1'), '已有原编号行保留原值')
  assert.ok(next.includes('## D-core-001@v1 甲'), '保留方不动')
  // 目标号占用：第三方占号 → 该 op manual，同文件另一组照常
  const kr2 = mkKr('dup-occupy',
    [decEpoch('D-core-001', '甲', 'chg-a', '001'), decEpoch('D-core-001', '乙', 'chg-b', '002'), decEpoch('D-core-002', '丙', 'chg-c', '003'), decEpoch('D-core-002', '丁', 'chg-d', '004')].join('\n\n'), '')
  const occ = `D-core-${mintHashId('chg-d', 'decision', 4)}`
  writeFileSync(join(kr2, 'decisions', 'other.md'), `# 决策知识 — other\n\n## ${occ}@v1 占号\n状态：implemented\n变更：other\n原编号：D-099@v1\n`)
  const p2 = planRenumber(kr2, { duplicateOnly: true })
  assert.equal(p2.stats.autoOps, 1, '同文件其余组照常迁移')
  assert.equal(p2.stats.manualOps, 1, '占用目标号的 op 独立 manual')
  const mo = p2.manualOps[0]
  assert.equal(mo.reason, 'target_occupied'); assert.ok(mo.message.includes('已在场'))
  assert.ok(p2.files[0].ops.every((o) => o.toNumber !== occ), '占用 op 不入 ops 不写盘')
})

test('task-07 同批次 toNumber 互撞（mock mint 同值）→ 后者 manual；真哈希碰撞 toNumber==fromId → manual', () => {
  const kr = mkKr('dup-batch-collide', [decEpoch('D-core-001', '甲', 'chg-a', '001'), decEpoch('D-core-001', '乙', 'chg-b', '002'), decEpoch('D-core-001', '丙', 'chg-c', '003')].join('\n\n'), '')
  const p = planRenumber(kr, { duplicateOnly: true, mint: () => 'samehash' })
  assert.equal(p.stats.autoOps, 1, '第一个 op 照常')
  assert.equal(p.stats.manualOps, 1, '第二个 op 撞同批次 → manual')
  assert.equal(p.manualOps[0].reason, 'target_occupied')
  assert.ok(p.manualOps[0].message.includes('同批次'))
  // 哈希碰撞：mock 返回原号尾（toNumber === fromId）
  const kr2 = mkKr('dup-hash-collide', [decEpoch('D-core-001', '甲', 'chg-a', '001'), decEpoch('D-core-001', '乙', 'chg-b', '002')].join('\n\n'), '')
  const p2 = planRenumber(kr2, { duplicateOnly: true, mint: () => '001' })
  assert.equal(p2.stats.autoOps, 0)
  assert.equal(p2.manualOps[0].reason, 'hash_collision')
  assert.ok(p2.manualOps[0].message.includes('哈希碰撞'))
})

test('task-07 dry-run 零写盘 + 计划输出含各方变更名/摘要/refs/manual 原因；非全局 legacy 同侧两条不入修复', async () => {
  const kr = mkKr('dup-dry-run', [dec('D-001@v1', 'legacy甲', 'chg-a'), dec('D-001@v1', 'legacy乙', 'chg-b')].join('\n\n'),
    [frAnchor('FR-x-001', '甲', 'chg-a', '01'), frAnchor('FR-x-001', '乙', 'chg-b', '02')].join('\n\n'))
  const specBase = join(kr, '..')
  const beforeDec = readFileSync(join(kr, 'decisions', 'd.md'), 'utf8')
  const beforeFr = readFileSync(join(kr, 'fr', 'x.md'), 'utf8')
  let writes = 0
  const res = await captureCmd(['renumber', '--duplicates'], specBase, { specDir: specBase, json: true, write: () => { writes++ } })
  assert.equal(writes, 0, 'dry-run 零写盘')
  assert.equal(readFileSync(join(kr, 'decisions', 'd.md'), 'utf8'), beforeDec)
  assert.equal(readFileSync(join(kr, 'fr', 'x.md'), 'utf8'), beforeFr)
  assert.equal(res.json.mode, 'duplicates'); assert.equal(res.json.dryRun, true)
  assert.equal(res.json.stats.groups, 1, '(null,D-001@v1) 非全局形态不入修复')
  assert.ok(res.text.includes('chg-a') && res.text.includes('chg-b') && res.text.includes('甲') && res.text.includes('乙'), '计划输出含各方变更名与摘要')
  assert.ok(res.text.includes('rehash FR-x-001 ⇒ FR-x-'), '计划输出 rehash op')
})

test('task-07 跨文件中途失败注入 → 重跑幂等收敛（已成迁移文件不出 op 且内容不变，B 收敛）', async () => {
  const kr = mkKr('dup-partial-fail',
    [decEpoch('D-core-001', '甲', 'chg-a', '001'), decEpoch('D-core-001', '乙', 'chg-b', '002')].join('\n\n'),
    [frAnchor('FR-x-001', '甲', 'chg-a', '01'), frAnchor('FR-x-001', '乙', 'chg-b', '02')].join('\n\n'))
  const specBase = join(kr, '..')
  let firstWrite = true
  const failingWrite = (p, c) => {
    if (p.includes(`${join('knowledge', 'fr')}`)) throw new Error('inject-fail-on-B')
    writeAtomicSync(p, c); firstWrite = false
  }
  const r1 = await captureCmd(['renumber', '--duplicates', '--apply'], specBase, { specDir: specBase, json: true, write: failingWrite })
  assert.equal(r1.json.ok, false, 'B 写失败 → 本轮输出失败')
  assert.equal(firstWrite, false, 'A 已先写成')
  const afterA = readFileSync(join(kr, 'decisions', 'd.md'), 'utf8')
  const afterB = readFileSync(join(kr, 'fr', 'x.md'), 'utf8')
  assert.ok(afterA.includes(mintHashId('chg-b', 'decision', 2)), 'A 已迁移落盘')
  assert.ok(afterB.includes('## FR-x-001 甲') && afterB.includes('## FR-x-001 乙'), 'B 未动（失败注入成功）')
  // 重跑：A 不再出 op；B 收敛；A 内容逐字不变
  const plan2 = planRenumber(kr, { duplicateOnly: true })
  assert.deepEqual(plan2.files.map((f) => f.file), ['fr/x.md'], '仅 B 剩 op')
  const r2 = await captureCmd(['renumber', '--duplicates', '--apply'], specBase, { specDir: specBase, json: true })
  assert.equal(r2.json.filesWritten, 1)
  assert.equal(readFileSync(join(kr, 'decisions', 'd.md'), 'utf8'), afterA, 'A 逐字不变')
  const finalB = readFileSync(join(kr, 'fr', 'x.md'), 'utf8')
  assert.equal((finalB.match(/^## FR-x-001 /gm) || []).length, 1, 'B 收敛（保留方唯一）')
  assert.equal(planRenumber(kr, { duplicateOnly: true }).stats.groups, 0, '收敛后零重复组')
})
