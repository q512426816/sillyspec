/**
 * test/knowledge-contract-sample.test.mjs — 契约 v1-draft 样本（2026-12-14-sillyspec-c1-c3-knowledge task-08 / FR-07）
 * 字段集断言 + CLI 真实输出固化 + 非归档变更拒绝 + 契约文档状态头断言
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildKnowledgeEntrySample, buildModuleIndexEventSample, buildEvidenceSample, canonicalSortDiffOps, buildDiffSamplesFromOps, sha256DigestManifest, sha256Hex, UNKNOWN_FIELD_NAME, UNKNOWN_FIELD_VALUE, buildUnknownFieldRoundtripSample, buildSameNameDiffSourceSample, buildSameKeyDiffSummarySample } from '../src/knowledge-contract-sample.js'
import { splitKnowledgeSections } from '../src/decision-distill.js'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = join(here, '..')
const CLI = join(ROOT, 'bin', 'sillyspec.js')
const roots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const KE_FIELDS = ['uid', 'kind', 'domain', 'version', 'status', 'title', 'summary', 'change', 'origin_id', 'supersedes', 'anchor', 'body_ref']
const MIE_FIELDS = ['project', 'module', 'change', 'date', 'summary', 'target_uid']
const EVIDENCE_FIELDS = ['kind', 'change', 'repo', 'name', 'command', 'exit_code', 'status', 'output_sha256', 'sources', 'required', 'dedup_key', 'anchors', 'meta']
const EVIDENCE_ANCHOR_FIELDS = ['baseline', 'head', 'patch_sha256']
const EVIDENCE_META_FIELDS = ['plan_hash', 'anchor_hash', 'checks_config_hash', 'deps_hash']
const DIFF_OPS = ['add', 'update', 'delete', 'rename']
const LOCKED_FILES = ['knowledge-entry.json', 'module-index-event.json', 'evidence.json', 'diff-delete.json', 'diff-rename.json', 'diff-retry.json', 'diff-unknown-field.json']
const LOCKED_DIR = join(ROOT, 'docs', 'sillyspec', 'contracts', 'samples', 'v1-locked')
const HEX64 = /^[0-9a-f]{64}$/

function makeSpecRoot() {
  const root = mk('kc-sample-')
  const spec = join(root, '.sillyspec')
  // 已归档变更：原始 decisions.md
  const arch = join(spec, 'changes', 'archive', '2026-12-15-demo-change')
  mkdirSync(arch, { recursive: true })
  writeFileSync(join(arch, 'decisions.md'), '# 决策记录\n\n## D-001@v1 演示决策\n- 状态：accepted\n- 答案：演示理由正文\n')
  // 蒸馏条目
  mkdirSync(join(spec, 'knowledge', 'decisions'), { recursive: true })
  writeFileSync(join(spec, 'knowledge', 'decisions', 'unmapped.md'), [
    '# 决策知识 — unmapped', '',
    '## D-unmapped-537@v1 演示决策', '状态：implemented', '变更：2026-12-15-demo-change', '原编号：D-001@v1',
    '锚点：src/demo.js', '理由：演示理由正文', '',
  ].join('\n'))
  // 模块 changelog 行
  mkdirSync(join(spec, 'docs', 'demo-proj', 'modules'), { recursive: true })
  writeFileSync(join(spec, 'docs', 'demo-proj', 'modules', 'core-engine.changelog.md'), [
    '# core-engine.changelog', '',
    '| 日期 | 变更 | 摘要 |', '|---|---|---|',
    '| 2026-12-15 | 2026-12-15-demo-change | 演示摘要；动机：演示 |',
  ].join('\n') + '\n')
  return { root, spec }
}
const runCli = (specDir, args, cwd) => spawnSync(process.execPath, [CLI, 'knowledge', 'contract-sample', ...args, '--spec-dir', specDir], { cwd, encoding: 'utf8', env: { ...process.env, SILLYSPEC_WATCHER: '0' } })

test('buildKnowledgeEntrySample：字段集与归一（supersedes 空数组 / anchor 未记录→null / body_ref）', () => {
  const sec = splitKnowledgeSections([
    '## D-core-001@v1 标题甲', '状态：implemented', '变更：chg-a', '原编号：D-007@v1', '锚点：未记录', '理由：摘要正文', '',
  ].join('\n')).sections[0]
  const s = buildKnowledgeEntrySample({ section: sec, knowledgeFile: 'knowledge/decisions/core.md' })
  assert.deepEqual(Object.keys(s), KE_FIELDS, '字段集与顺序')
  assert.equal(s.uid, 'D-core-001@v1'); assert.equal(s.kind, 'decision'); assert.equal(s.domain, 'core'); assert.equal(s.version, 1)
  assert.equal(s.status, 'implemented'); assert.equal(s.title, '标题甲'); assert.equal(s.summary, '摘要正文'); assert.equal(s.change, 'chg-a')
  assert.equal(s.origin_id, 'D-007@v1'); assert.deepEqual(s.supersedes, []); assert.equal(s.anchor, null)
  assert.equal(s.body_ref, '.sillyspec/knowledge/decisions/core.md#D-core-001@v1')
  // 归档原始决策 supersedes 兜底
  const sec2 = splitKnowledgeSections('## D-core-002@v1 乙\n状态：implemented\n变更：chg-b\n原编号：D-002@v1\n').sections[0]
  const s2 = buildKnowledgeEntrySample({ section: sec2, rawDecisionsText: '## D-002@v1 乙\n- supersedes: D-001@v1\n', knowledgeFile: 'knowledge/decisions/core.md' })
  assert.deepEqual(s2.supersedes, ['D-001@v1'], '原始决策 supersedes 兜底')
})

test('buildModuleIndexEventSample：表格行与列表行/目标 uid 提取', () => {
  const t = buildModuleIndexEventSample({ project: 'demo', module: 'core', line: '| 2026-12-15 | 2026-12-15-chg | 摘要文本 |' })
  assert.deepEqual(Object.keys(t), MIE_FIELDS)
  assert.deepEqual(t, { project: 'demo', module: 'core', change: '2026-12-15-chg', date: '2026-12-15', summary: '摘要文本', target_uid: null })
  const l = buildModuleIndexEventSample({ project: 'demo', module: 'core', line: '- 2026-12-15-chg2 | 关联 FR-core-123abcde 摘要' })
  assert.equal(l.date, '2026-12-15'); assert.equal(l.target_uid, 'FR-core-123abcde')
})

test('CLI contract-sample：knowledge-entry 真实输出含全部字段；--out 落文件；未归档变更被拒', () => {
  const { root, spec } = makeSpecRoot()
  const r = runCli(spec, ['knowledge-entry', '--change', '2026-12-15-demo-change'], root)
  assert.equal(r.status, 0, `CLI 应成功（stderr=${r.stderr}）`)
  const body = JSON.parse(r.stdout)
  assert.equal(body.ok, true)
  for (const f of KE_FIELDS) assert.ok(f in body, `stdout 含字段 ${f}`)
  assert.equal(body.uid, 'D-unmapped-537@v1')
  assert.equal(body.origin_id, 'D-001@v1')
  assert.equal(body.anchor, 'src/demo.js')
  assert.equal(body.body_ref, '.sillyspec/knowledge/decisions/unmapped.md#D-unmapped-537@v1')
  // --out 固化文件与 stdout 样本一致
  const out = join(root, 'samples', 'ke.json')
  const ro = runCli(spec, ['knowledge-entry', '--change', '2026-12-15-demo-change', '--out', out], root)
  assert.equal(ro.status, 0)
  assert.equal(existsSync(out), true)
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), Object.fromEntries(KE_FIELDS.map((f) => [f, body[f]])))
})

test('CLI contract-sample：module-index-event 真实输出字段；未归档/缺产物报错码', () => {
  const { root, spec } = makeSpecRoot()
  const r = runCli(spec, ['module-index-event', '--change', '2026-12-15-demo-change'], root)
  assert.equal(r.status, 0, r.stderr)
  const body = JSON.parse(r.stdout)
  for (const f of MIE_FIELDS) assert.ok(f in body, `stdout 含字段 ${f}`)
  assert.equal(body.project, 'demo-proj'); assert.equal(body.module, 'core-engine'); assert.equal(body.date, '2026-12-15')
  assert.equal(body.summary, '演示摘要；动机：演示')
  // 未归档变更（MUST NOT 用本变更/未归档名造样本）
  const bad = runCli(spec, ['knowledge-entry', '--change', '2026-12-20-not-archived'], root)
  assert.equal(JSON.parse(bad.stdout).error.code, 'archived_change_missing')
  // 归档存在但缺 changelog 行 → module_index_event_missing
  mkdirSync(join(spec, 'changes', 'archive', '2026-12-16-no-changelog'), { recursive: true })
  const miss = runCli(spec, ['module-index-event', '--change', '2026-12-16-no-changelog'], root)
  assert.equal(JSON.parse(miss.stdout).error.code, 'module_index_event_missing')
})

test('主本契约文档锁定态：v1-locked 状态头 / 四类结构 + 版本语义 + 回执指引 / 无占位残留；v1-draft 历史样本未改写', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'sillyspec', 'spec-sync-contract-data-format.md'), 'utf8')
  assert.ok(doc.includes('v1-locked') && doc.includes('已锁定'), '状态头 v1-locked/已锁定')
  assert.ok(/^- status:\s*`v1-locked`/m.test(doc), '头部 status 行 v1-locked')
  assert.ok(!/^- status:\s*`?v1-draft/m.test(doc), '头部状态不得残留 v1-draft')
  assert.ok(doc.includes('工具仓') && doc.includes('权威仓'), '权威仓标注')
  assert.ok(doc.includes('知识条目') && doc.includes('模块索引事件') && doc.includes('证据结构') && doc.includes('差异结构'), '四类结构章节在场')
  assert.ok(doc.includes('版本语义与兼容规则'), '版本语义章节在场')
  assert.ok(doc.includes('SHA256SUMS.json'), '清单口径在场')
  assert.ok(doc.includes('联合冻结回执'), '联合冻结回执指引在场')
  for (const bad of ['占位', 'T1(A1)', '本节留白']) assert.ok(!doc.includes(bad), `无占位残留：${bad}`)
  // v1-draft 历史样本原样保留、MUST NOT 标 v1-locked（既有断言保留）
  const ke = JSON.parse(readFileSync(join(ROOT, 'docs', 'sillyspec', 'contracts', 'samples', 'v1-draft', 'knowledge-entry.json'), 'utf8'))
  const mie = JSON.parse(readFileSync(join(ROOT, 'docs', 'sillyspec', 'contracts', 'samples', 'v1-draft', 'module-index-event.json'), 'utf8'))
  assert.deepEqual(Object.keys(ke), KE_FIELDS, '固化样本字段集')
  assert.deepEqual(Object.keys(mie), MIE_FIELDS, '固化样本字段集')
  assert.equal(ke.uid, 'D-unmapped-537@v1', '真实来源样本（已归档变更 2026-12-15-autotick-token-right-boundary）')
  assert.equal(ke.change, '2026-12-15-autotick-token-right-boundary')
  assert.equal(mie.change, '2026-12-15-autotick-token-right-boundary')
  assert.ok(!JSON.stringify([ke, mie]).includes('v1-locked'), '样本 MUST NOT 标 v1-locked')
})

test('v1-locked 固化样本：字段序 / 枚举 / 四条兼容语义（evidence · delete · rename · retry · unknown-field）', () => {
  for (const f of LOCKED_FILES) assert.ok(existsSync(join(LOCKED_DIR, f)), `v1-locked 样本在场：${f}`)
  // knowledge-entry / module-index-event：锁定层副本（同形同字段序）
  const ke = JSON.parse(readFileSync(join(LOCKED_DIR, 'knowledge-entry.json'), 'utf8'))
  const mie = JSON.parse(readFileSync(join(LOCKED_DIR, 'module-index-event.json'), 'utf8'))
  assert.deepEqual(Object.keys(ke), KE_FIELDS, 'knowledge-entry 字段序')
  assert.deepEqual(Object.keys(mie), MIE_FIELDS, 'module-index-event 字段序')
  // evidence：字段序即序列化序 + 通过证据三要件 + 本机字段不入记录
  const ev = JSON.parse(readFileSync(join(LOCKED_DIR, 'evidence.json'), 'utf8'))
  assert.deepEqual(Object.keys(ev), EVIDENCE_FIELDS, 'evidence 字段序即序列化序')
  assert.equal(ev.kind, 'verification')
  assert.ok(['executed', 'skipped', 'failed'].includes(ev.status), 'evidence status 枚举')
  if (ev.status === 'executed') {
    assert.equal(ev.exit_code, 0, '通过证据三要件：exit_code=0')
    assert.match(ev.output_sha256 || '', HEX64, '通过证据三要件：output_sha256 在场')
  }
  assert.ok(Array.isArray(ev.sources) && ev.sources.every((s) => ['inferred', 'named', 'ad-hoc'].includes(s)), 'sources 枚举')
  assert.equal(typeof ev.required, 'boolean')
  assert.match(ev.dedup_key || '', HEX64)
  assert.deepEqual(Object.keys(ev.anchors), EVIDENCE_ANCHOR_FIELDS, 'anchors 字段序')
  assert.deepEqual(Object.keys(ev.meta), EVIDENCE_META_FIELDS, 'meta 字段序')
  for (const banned of ['cwd', 'logPath', 'durationMs', 'presetStatus']) assert.ok(!(banned in ev), `本机字段不入证据记录：${banned}`)
  // diff-delete：只带 path + base_version，MUST NOT 带 content/hash/new_path
  const del = JSON.parse(readFileSync(join(LOCKED_DIR, 'diff-delete.json'), 'utf8'))
  assert.ok(Array.isArray(del) && del.length > 0, 'diff-delete 非空')
  for (const o of del) {
    assert.equal(o.op, 'delete')
    assert.deepEqual(Object.keys(o), ['op', 'path', 'base_version'], 'delete 只带 path + base_version')
  }
  // diff-rename：必带 path + new_path 且不等
  const ren = JSON.parse(readFileSync(join(LOCKED_DIR, 'diff-rename.json'), 'utf8'))
  assert.ok(Array.isArray(ren) && ren.length > 0, 'diff-rename 非空')
  for (const o of ren) {
    assert.equal(o.op, 'rename')
    assert.ok(o.path && o.new_path && o.new_path !== o.path, 'rename path 与 new_path 均在场且不等')
    assert.ok(typeof o.base_version === 'number', 'rename 带 base_version')
  }
  // diff-retry：规范排序 (path, rename<update<delete<add)
  const retry = JSON.parse(readFileSync(join(LOCKED_DIR, 'diff-retry.json'), 'utf8'))
  assert.ok(Array.isArray(retry) && retry.length > 0, 'diff-retry 非空')
  assert.deepEqual(retry, canonicalSortDiffOps(retry), '规范排序')
  for (const o of retry) assert.ok(DIFF_OPS.includes(o.op), `op 枚举：${o.op}`)
  // diff-unknown-field：真实 op + 确定性未知扩展字段，已知字段投影不变
  const uf = JSON.parse(readFileSync(join(LOCKED_DIR, 'diff-unknown-field.json'), 'utf8'))
  assert.equal(uf.length, 1, 'unknown-field 单 op 样本')
  assert.equal(uf[0][UNKNOWN_FIELD_NAME], UNKNOWN_FIELD_VALUE, '确定性未知扩展字段在场')
  const { [UNKNOWN_FIELD_NAME]: _ext, ...known } = uf[0]
  assert.deepEqual(known, retry[0], '已知字段投影与真实 op 全等')
  // 全部 diff 样本 path 为 POSIX 相对（无盘符/反斜杠/前导斜杠）
  for (const arr of [del, ren, retry, uf]) {
    for (const o of arr) {
      assert.ok(!o.path.includes('\\') && !o.path.startsWith('/') && !/^[A-Za-z]:/.test(o.path), `POSIX 相对路径：${o.path}`)
    }
  }
})

test('SHA256SUMS.json：逐文件摘要一致 / aggregate 复算 / 自身不入清单', () => {
  const manifest = JSON.parse(readFileSync(join(LOCKED_DIR, 'SHA256SUMS.json'), 'utf8'))
  assert.equal(manifest.version, 'v1')
  assert.equal(manifest.algorithm, 'sha256')
  assert.deepEqual(manifest.files.map((f) => f.path), [...LOCKED_FILES].sort(), 'files 恰为 7 样本按 path 升序')
  assert.ok(!manifest.files.some((f) => f.path === 'SHA256SUMS.json'), '清单自身不入 files')
  for (const f of manifest.files) {
    assert.equal(f.sha256, sha256Hex(readFileSync(join(LOCKED_DIR, f.path))), `sha256 复算：${f.path}`)
  }
  assert.equal(manifest.aggregate, sha256DigestManifest(manifest.files).aggregate, 'aggregate 复算一致')
  const lines = manifest.files.map((f) => `${f.path}\t${f.sha256}\n`).join('')
  assert.equal(manifest.aggregate, sha256Hex(Buffer.from(lines, 'utf8')), 'aggregate = sha256(path<TAB>sha256<LF> 按 path 排序拼接)')
})

test('纯函数：buildEvidenceSample 字段映射与字段序（本机字段剔除）', () => {
  const s = buildEvidenceSample({
    change: '2026-12-15-demo',
    repo: 'main',
    verifyItem: {
      name: 'test', sources: ['inferred'], required: true, repo: 'main', cwd: 'C:/repo', command: 'node --test',
      dedupKey: 'd'.repeat(64), exitCode: 0, durationMs: 123, outputSha256: 'a'.repeat(64), logPath: 'C:/log',
      status: 'executed', presetStatus: null,
    },
    meta: { planHash: 'p', codeVersion: { head: 'h' }, anchorHash: 'a', checksConfigHash: 'c', depsHash: null },
    anchors: { baseline: 'b', head: 'h', patch_sha256: null },
  })
  assert.deepEqual(Object.keys(s), EVIDENCE_FIELDS, '字段序')
  assert.equal(s.exit_code, 0)
  assert.equal(s.output_sha256, 'a'.repeat(64))
  assert.deepEqual(s.anchors, { baseline: 'b', head: 'h', patch_sha256: null })
  assert.deepEqual(s.meta, { plan_hash: 'p', anchor_hash: 'a', checks_config_hash: 'c', deps_hash: null })
  for (const banned of ['cwd', 'logPath', 'durationMs', 'presetStatus']) assert.ok(!(banned in s), `本机字段剔除：${banned}`)
  const s2 = buildEvidenceSample({ change: 'c', verifyItem: { name: 'x' }, meta: null, anchors: null })
  assert.equal(s2.meta, null)
  assert.deepEqual(s2.anchors, { baseline: null, head: null, patch_sha256: null })
})

test('纯函数：canonicalSortDiffOps 规范排序（path 码点序 → rename<update<delete<add）且不改入参', () => {
  const ops = [
    { op: 'add', path: 'b.md' },
    { op: 'delete', path: 'a.md' },
    { op: 'update', path: 'a.md' },
    { op: 'rename', path: 'a.md', new_path: 'c.md' },
    { op: 'update', path: 'b.md' },
  ]
  const snapshot = JSON.stringify(ops)
  const out = canonicalSortDiffOps(ops)
  assert.equal(JSON.stringify(ops), snapshot, '不改入参')
  assert.deepEqual(out.map((o) => `${o.path}:${o.op}`), ['a.md:rename', 'a.md:update', 'a.md:delete', 'b.md:update', 'b.md:add'])
})

test('纯函数：buildDiffSamplesFromOps 四形态与未知字段投影不变', () => {
  const ops = [
    { op: 'update', path: 'x.md', hash: 'h', content: 'Yw==', base_version: 1, mtime: 5 },
    { op: 'delete', path: 'y.md', base_version: 2 },
    { op: 'rename', path: 'a.md', new_path: 'b.md', base_version: 1, content: 'Yw==' },
  ]
  const s = buildDiffSamplesFromOps({ ops })
  assert.deepEqual(s.delete, [{ op: 'delete', path: 'y.md', base_version: 2 }])
  assert.equal(s.rename.length, 1)
  assert.deepEqual(s.retry, canonicalSortDiffOps(ops))
  assert.equal(s.unknownField.length, 1)
  assert.equal(s.unknownField[0][UNKNOWN_FIELD_NAME], UNKNOWN_FIELD_VALUE)
  const { [UNKNOWN_FIELD_NAME]: _ext, ...known } = s.unknownField[0]
  assert.deepEqual(known, s.retry[0], '已知字段投影不变')
})

test('纯函数：sha256DigestManifest（排序 / aggregate 复算 / 输入顺序无关）', () => {
  const a = { path: 'a.json', sha256: 'a'.repeat(64) }
  const b = { path: 'b.json', sha256: 'b'.repeat(64) }
  const m1 = sha256DigestManifest([b, a])
  const m2 = sha256DigestManifest([a, b])
  assert.deepEqual(m1, m2)
  assert.deepEqual(m1.files, [a, b])
  assert.equal(m1.version, 'v1')
  assert.equal(m1.algorithm, 'sha256')
  assert.equal(m1.aggregate, sha256Hex(Buffer.from(`a.json\t${'a'.repeat(64)}\nb.json\t${'b'.repeat(64)}\n`, 'utf8')))
})

function makeLockedFixture() {
  const root = mk('kc-locked-')
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
    return String(r.stdout || '').trim()
  }
  git(['init', '-q'])
  git(['config', 'user.email', 't@t.local'])
  git(['config', 'user.name', 't'])
  const spec = join(root, '.sillyspec')
  const chg = join(spec, 'changes', '2026-12-15-demo')
  mkdirSync(chg, { recursive: true })
  writeFileSync(join(chg, 'proposal.md'), '# proposal\n v1\n')
  writeFileSync(join(chg, 'old.md'), 'rename me\n')
  writeFileSync(join(chg, 'gone.md'), 'delete me\n')
  writeFileSync(join(chg, 'keep.md'), 'keep\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'base'])
  const baseline = git(['rev-parse', 'HEAD'])
  // head：同内容改名（R100）+ 删除 + 新增 + 修改
  git(['mv', '.sillyspec/changes/2026-12-15-demo/old.md', '.sillyspec/changes/2026-12-15-demo/renamed.md'])
  rmSync(join(chg, 'gone.md'))
  writeFileSync(join(chg, 'added.md'), 'brand new\n')
  writeFileSync(join(chg, 'proposal.md'), '# proposal\n v2\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'head'])
  const head = git(['rev-parse', 'HEAD'])
  const arch = join(spec, 'changes', 'archive', '2026-12-15-demo-change')
  mkdirSync(arch, { recursive: true })
  writeFileSync(join(arch, 'change-patch.json'), JSON.stringify({ change: '2026-12-15-demo-change', baseline, head }))
  writeFileSync(join(arch, 'flow-state.yaml'), [
    'verify_plan:',
    '  items:',
    '    - name: test',
    '      sources:',
    '        - inferred',
    '      required: true',
    '      repo: main',
    '      command: node --test',
    `      dedupKey: ${'d'.repeat(64)}`,
    '      exitCode: 0',
    '      durationMs: 1200',
    `      outputSha256: ${'a'.repeat(64)}`,
    '      logPath: /tmp/x.log',
    '      status: executed',
    '  meta:',
    '    planHash: plan-1',
    '    codeVersion:',
    `      head: ${head}`,
    '      patchSha256: null',
    '    anchorHash: anchor-1',
    '    checksConfigHash: cfg-1',
    '    depsHash: null',
    '',
  ].join('\n'))
  return { root, spec, baseline, head }
}

test('CLI contract-sample：新 kinds 临时夹具真实输出（evidence / diff 四形态 / 未归档拒绝）', () => {
  const { root, spec, baseline, head } = makeLockedFixture()
  // evidence：字段序 + 锚与 meta 映射 + 本机字段不入
  const ev = JSON.parse(runCli(spec, ['evidence', '--change', '2026-12-15-demo-change'], root).stdout)
  assert.equal(ev.ok, true)
  assert.deepEqual(Object.keys(ev), ['ok', ...EVIDENCE_FIELDS], 'evidence 字段序')
  assert.equal(ev.anchors.baseline, baseline)
  assert.equal(ev.anchors.head, head)
  assert.equal(ev.anchors.patch_sha256, null)
  assert.deepEqual(ev.meta, { plan_hash: 'plan-1', anchor_hash: 'anchor-1', checks_config_hash: 'cfg-1', deps_hash: null })
  assert.equal(ev.exit_code, 0)
  assert.equal(ev.output_sha256, 'a'.repeat(64))
  for (const banned of ['cwd', 'logPath', 'durationMs', 'presetStatus']) assert.ok(!(banned in ev), `本机字段不入记录：${banned}`)
  // diff-delete：删除样本来自 baseline 有 / head 无 且基线含该路径
  const del = JSON.parse(runCli(spec, ['diff-delete', '--change', '2026-12-15-demo-change'], root).stdout)
  assert.equal(del.ok, true)
  assert.ok(del.sample.some((o) => o.op === 'delete' && o.path === 'changes/2026-12-15-demo/gone.md'), '真实 delete op')
  for (const o of del.sample) assert.deepEqual(Object.keys(o), ['op', 'path', 'base_version'])
  // diff-rename：同内容改名命中 rename
  const ren = JSON.parse(runCli(spec, ['diff-rename', '--change', '2026-12-15-demo-change'], root).stdout)
  assert.equal(ren.ok, true)
  assert.ok(ren.sample.some((o) => o.op === 'rename' && o.path === 'changes/2026-12-15-demo/old.md' && o.new_path === 'changes/2026-12-15-demo/renamed.md'), '真实 rename op')
  // diff-retry：规范排序的全量真实 op（含 add/update/delete/rename 四形态）
  const retry = JSON.parse(runCli(spec, ['diff-retry', '--change', '2026-12-15-demo-change'], root).stdout)
  assert.equal(retry.ok, true)
  assert.deepEqual(retry.sample, canonicalSortDiffOps(retry.sample), '规范排序')
  const ops = new Set(retry.sample.map((o) => o.op))
  for (const k of ['add', 'update', 'delete', 'rename']) assert.ok(ops.has(k), `真实 op 形态齐备：${k}`)
  // diff-unknown-field：真实 op + 确定性未知扩展字段
  const uf = JSON.parse(runCli(spec, ['diff-unknown-field', '--change', '2026-12-15-demo-change'], root).stdout)
  assert.equal(uf.ok, true)
  assert.equal(uf.sample.length, 1)
  assert.equal(uf.sample[0][UNKNOWN_FIELD_NAME], UNKNOWN_FIELD_VALUE)
  // 未归档变更仍按既有错误码拒绝
  const bad = runCli(spec, ['evidence', '--change', '2026-12-20-not-archived'], root)
  assert.equal(JSON.parse(bad.stdout).error.code, 'archived_change_missing')
})

// ── knowledge-dual-read 共享样本组（2026-12-28-mm-t5-knowledge-gap，D-003@v1）──

const DUAL_FILES = ['unknown-field-roundtrip.json', 'same-name-diff-source.json', 'same-key-diff-summary.json']
const DUAL_DIR = join(ROOT, 'docs', 'sillyspec', 'contracts', 'samples', 'knowledge-dual-read')
const sectionFromEntry = (e) => [
  `## ${e.uid} ${e.title}`,
  `状态：${e.status}`,
  `变更：${e.change}`,
  ...(e.origin_id ? [`原编号：${e.origin_id}`] : []),
  `锚点：${e.anchor || '未记录'}`,
  `理由：${e.summary}`,
  '',
].join('\n')

test('纯函数：buildUnknownFieldRoundtripSample / buildSameNameDiffSourceSample / buildSameKeyDiffSummarySample', () => {
  const ke = JSON.parse(readFileSync(join(LOCKED_DIR, 'knowledge-entry.json'), 'utf8'))
  const uf = buildUnknownFieldRoundtripSample({ entrySample: ke })
  assert.deepEqual(Object.keys(uf), [...KE_FIELDS, UNKNOWN_FIELD_NAME], '字段序 = 原字段序 + 尾部未知字段')
  assert.equal(uf[UNKNOWN_FIELD_NAME], UNKNOWN_FIELD_VALUE)
  const { [UNKNOWN_FIELD_NAME]: _x, ...known } = uf
  assert.deepEqual(known, ke, '已知字段不变')
  assert.throws(() => buildUnknownFieldRoundtripSample({ entrySample: null }), /entrySample/)
  const a = { ...ke, uid: 'D-x-1@v1', change: 'c-1', title: '同名' }
  const b = { ...ke, uid: 'D-x-2@v1', change: 'c-2', title: '同名' }
  assert.deepEqual(buildSameNameDiffSourceSample({ entries: [a, b] }), [a, b])
  assert.throws(() => buildSameNameDiffSourceSample({ entries: [a, { ...b, title: '异名' }] }), /同 title/)
  assert.throws(() => buildSameNameDiffSourceSample({ entries: [a, a] }), /uid 必须不同/)
  const e1 = buildModuleIndexEventSample({ project: 'p', module: 'm', line: '| 2026-12-15 | 2026-12-15-chg | 摘要甲 |' })
  const e2 = { ...e1, summary: '摘要乙' }
  assert.deepEqual(buildSameKeyDiffSummarySample({ events: [e1, e2] }), [e1, e2])
  assert.throws(() => buildSameKeyDiffSummarySample({ events: [e1, { ...e2, change: '2026-12-16-chg' }] }), /同 \(project, module, change\) 键/)
  assert.throws(() => buildSameKeyDiffSummarySample({ events: [e1, { ...e1 }] }), /summary 必须不同/)
})

test('knowledge-dual-read 样本组固化：字段语义 / 清单复算 / v1-locked 冻结未变', () => {
  for (const f of DUAL_FILES) assert.ok(existsSync(join(DUAL_DIR, f)), `样本在场：${f}`)
  const v1ke = JSON.parse(readFileSync(join(LOCKED_DIR, 'knowledge-entry.json'), 'utf8'))
  const uf = JSON.parse(readFileSync(join(DUAL_DIR, 'unknown-field-roundtrip.json'), 'utf8'))
  assert.deepEqual(Object.keys(uf), [...KE_FIELDS, UNKNOWN_FIELD_NAME], 'unknown-field-roundtrip 字段序')
  assert.equal(uf[UNKNOWN_FIELD_NAME], UNKNOWN_FIELD_VALUE, '确定性未知字段值')
  const { [UNKNOWN_FIELD_NAME]: _x, ...ufKnown } = uf
  assert.deepEqual(ufKnown, v1ke, '已知字段投影与 v1-locked/knowledge-entry.json 全等')
  const sn = JSON.parse(readFileSync(join(DUAL_DIR, 'same-name-diff-source.json'), 'utf8'))
  assert.ok(Array.isArray(sn) && sn.length === 2, '同名不同源两条成对')
  for (const e of sn) assert.deepEqual(Object.keys(e), KE_FIELDS, '每条为完整 knowledge-entry 字段序')
  assert.equal(sn[0].title, sn[1].title, '同 title（同名）')
  assert.notEqual(sn[0].uid, sn[1].uid, '不同 uid（不同源）')
  assert.notEqual(sn[0].change, sn[1].change, '不同 change（不同源）')
  const sk = JSON.parse(readFileSync(join(DUAL_DIR, 'same-key-diff-summary.json'), 'utf8'))
  assert.ok(Array.isArray(sk) && sk.length === 2, '同键异摘要两条成对')
  for (const e of sk) assert.deepEqual(Object.keys(e), MIE_FIELDS, '每条为完整 module-index-event 字段序')
  assert.deepEqual([sk[0].project, sk[0].module, sk[0].change], [sk[1].project, sk[1].module, sk[1].change], '同 (project, module, change) 键')
  assert.notEqual(sk[0].summary, sk[1].summary, '异 summary')
  assert.ok(sk[1].summary.endsWith(sk[0].summary), '对照侧 summary 由真实行确定性派生（派生前缀 + 原摘要）')
  // 清单：3 样本按 path 码点升序 + 逐文件摘要 + aggregate 复算；自身不入清单
  const manifest = JSON.parse(readFileSync(join(DUAL_DIR, 'SHA256SUMS.json'), 'utf8'))
  assert.equal(manifest.version, 'v1'); assert.equal(manifest.algorithm, 'sha256')
  assert.deepEqual(manifest.files.map((f) => f.path), [...DUAL_FILES].sort(), 'files 恰为 3 样本按 path 升序')
  for (const f of manifest.files) assert.equal(f.sha256, sha256Hex(readFileSync(join(DUAL_DIR, f.path))), `sha256 复算：${f.path}`)
  assert.equal(manifest.aggregate, sha256DigestManifest(manifest.files).aggregate, 'aggregate 复算一致')
  // v1-locked 冻结未变：7 样本逐文件摘要复算通过且 aggregate 与冻结回执一致
  const locked = JSON.parse(readFileSync(join(LOCKED_DIR, 'SHA256SUMS.json'), 'utf8'))
  assert.deepEqual(locked.files.map((f) => f.path), [...LOCKED_FILES].sort(), 'v1-locked 7 样本清单未变')
  for (const f of locked.files) assert.equal(f.sha256, sha256Hex(readFileSync(join(LOCKED_DIR, f.path))), `v1-locked 样本未改写：${f.path}`)
  assert.ok(readFileSync(join(ROOT, 'docs', 'sillyspec', 'contracts', 'v1-locked-receipt.md'), 'utf8').includes(locked.aggregate), 'v1-locked aggregate 与冻结回执一致')
})

test('CLI contract-sample：三个新 kinds 真实输出与固化样本逐字节一致（CLI 复跑），报错路径明确', () => {
  const ufFrozen = readFileSync(join(DUAL_DIR, 'unknown-field-roundtrip.json'), 'utf8')
  const snFrozen = readFileSync(join(DUAL_DIR, 'same-name-diff-source.json'), 'utf8')
  const skFrozen = readFileSync(join(DUAL_DIR, 'same-key-diff-summary.json'), 'utf8')
  const v1ke = JSON.parse(readFileSync(join(LOCKED_DIR, 'knowledge-entry.json'), 'utf8'))
  const sn = JSON.parse(snFrozen)
  const sk = JSON.parse(skFrozen)
  // 由固化样本反推最小真实来源夹具（蒸馏节段 + 已归档变更目录 + 模块 changelog 行）
  const root = mk('kc-dual-')
  const spec = join(root, '.sillyspec')
  for (const chg of [v1ke.change, sn[0].change]) mkdirSync(join(spec, 'changes', 'archive', chg), { recursive: true })
  mkdirSync(join(spec, 'knowledge', 'decisions'), { recursive: true })
  writeFileSync(join(spec, 'knowledge', 'decisions', 'unmapped.md'), [
    '# 决策知识 — unmapped', '',
    sectionFromEntry(v1ke), sectionFromEntry(sn[0]), sectionFromEntry(sn[1]),
  ].join('\n'))
  mkdirSync(join(spec, 'docs', sk[0].project, 'modules'), { recursive: true })
  writeFileSync(join(spec, 'docs', sk[0].project, 'modules', `${sk[0].module}.changelog.md`),
    `# ${sk[0].module}.changelog\n\n| 日期 | 变更 | 摘要 |\n|---|---|---|\n| ${sk[0].date} | ${sk[0].change} | ${sk[0].summary} |\n`)
  const runOut = (args) => {
    const out = join(root, 'out', `${args[0]}.json`)
    const r = runCli(spec, [...args, '--out', out], root)
    assert.equal(r.status, 0, `CLI 失败：${r.stdout}${r.stderr}`)
    return readFileSync(out, 'utf8')
  }
  assert.equal(runOut(['unknown-field-roundtrip', '--change', v1ke.change]), ufFrozen, 'unknown-field-roundtrip 复跑逐字节一致')
  assert.equal(runOut(['same-name-diff-source', '--change', sn[0].change]), snFrozen, 'same-name-diff-source 复跑逐字节一致')
  assert.equal(runOut(['same-key-diff-summary', '--change', sk[0].change]), skFrozen, 'same-key-diff-summary 复跑逐字节一致')
  // 报错路径：同名对照缺失 / 未归档变更
  const noMate = mk('kc-dual-nomate-')
  const spec2 = join(noMate, '.sillyspec')
  mkdirSync(join(spec2, 'changes', 'archive', '2026-12-20-no-mate'), { recursive: true })
  mkdirSync(join(spec2, 'knowledge', 'decisions'), { recursive: true })
  writeFileSync(join(spec2, 'knowledge', 'decisions', 'solo.md'), [
    '## D-solo-1@v1 孤名条目', '状态：implemented', '变更：2026-12-20-no-mate', '锚点：未记录', '理由：无同名对照', '',
  ].join('\n'))
  const miss = runCli(spec2, ['same-name-diff-source', '--change', '2026-12-20-no-mate'], noMate)
  assert.equal(JSON.parse(miss.stdout).error.code, 'same_name_counterpart_missing')
  const bad = runCli(spec, ['same-key-diff-summary', '--change', '2026-12-20-not-archived'], root)
  assert.equal(JSON.parse(bad.stdout).error.code, 'archived_change_missing')
})
