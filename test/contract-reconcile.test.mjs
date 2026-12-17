/**
 * contract-reconcile.test.mjs — 四类判定 / 代别 / --untracked / .md 分拣 / 异常→manual 单测
 * （2026-11-29-flow-entry-table-acceptance task-02，D-002@v2 / D-009@v2 / FR-05~07）。
 * 临时 git 仓 fixture（mkdtemp + git init），teardown 清理。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { reconcileContract, isContractFormatGeneration } from '../src/contract-reconcile.js'

function mkRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'contract-reconcile-'))
  const git = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
  git(['init', '-q'])
  git(['config', 'user.email', 't@t'])
  git(['config', 'user.name', 't'])
  return { dir, git }
}

const ANCHOR_NEW = { designQuestions: { sections: [
  { key: 'contract', lines: ['动哪些接口？动词前缀格式：新增/删除/改签名/行为。'] },
] } }
const ANCHOR_OLD = { designQuestions: { sections: [
  { key: 'contract', lines: ['动了哪些函数/端点/命令/文件格式？'] },
] } }

const designWith = (contractBody) => `# d\n\n## 接口契约\n\n${contractBody}\n\n## 边界与并发\n\n答\n`

test.afterEach(() => {
  // mkdtemp 目录在 tmpdir 由 OS 清理；显式 rm 防短时累积
})

test('新增判定：未 git add 的新文件经 --untracked 命中判 done', () => {
  const { dir } = mkRepo()
  writeFileSync(join(dir, 'src-new.js'), 'export function freshSym() { return 1 }\n') // 未 add
  const r = reconcileContract({ designText: designWith('- 新增 `freshSym` @src-new.js'), anchor: ANCHOR_NEW, cwd: dir })
  assert.equal(r.enabled, true)
  assert.equal(r.items.length, 1)
  assert.equal(r.items[0].verdict, 'done')
  rmSync(dir, { recursive: true, force: true })
})

test('新增判定：@path 路径不存在 → drift + note 文件不存在（盲区 4）', () => {
  const { dir } = mkRepo()
  const r = reconcileContract({ designText: designWith('- 新增 `sym` @no-such-file.js'), anchor: ANCHOR_NEW, cwd: dir })
  assert.equal(r.items[0].verdict, 'drift')
  assert.ok(r.items[0].note.includes('文件不存在'))
  rmSync(dir, { recursive: true, force: true })
})

test('新增判定：符号在声明路径零命中 → drift', () => {
  const { dir, git } = mkRepo()
  writeFileSync(join(dir, 'a.js'), 'export function other(){}\n')
  git(['add', 'a.js'])
  const r = reconcileContract({ designText: designWith('- 新增 `missingSym` @a.js'), anchor: ANCHOR_NEW, cwd: dir })
  assert.equal(r.items[0].verdict, 'drift')
  rmSync(dir, { recursive: true, force: true })
})

test('删除判定：0 命中=done；测试文件残留=drift；.md 引用=manual', () => {
  const { dir, git } = mkRepo()
  writeFileSync(join(dir, 'gone-impl.js'), 'export const keepOther = 1\n') // 已无 goneSym
  writeFileSync(join(dir, 'test-gone.test.mjs'), 'import { goneSym } from "./gone-impl.js"\n')
  writeFileSync(join(dir, 'doc-gone.md'), '旧文档还写着 goneSym 的用法\n')
  git(['add', '.'])
  const r = reconcileContract({ designText: designWith('- 删除 `goneSym` @gone-impl.js'), anchor: ANCHOR_NEW, cwd: dir })
  // 命中含 test-gone.test.mjs（drift 源）与 doc-gone.md（manual 源）——.md 优先归人判
  const it = r.items[0]
  assert.equal(it.verdict, 'manual')
  assert.ok(it.note.includes('.md 引用'))
  assert.ok(it.hits.some((h) => h.includes('doc-gone.md')))
  rmSync(dir, { recursive: true, force: true })
})

test('删除判定：纯代码残留（无 .md）→ drift 列命中位置', () => {
  const { dir, git } = mkRepo()
  writeFileSync(join(dir, 'caller.js'), 'goneSym()\n')
  git(['add', '.'])
  const r = reconcileContract({ designText: designWith('- 删除 `goneSym` @old.js'), anchor: ANCHOR_NEW, cwd: dir })
  assert.equal(r.items[0].verdict, 'drift')
  assert.ok(r.items[0].hits.some((h) => h.includes('caller.js')))
  rmSync(dir, { recursive: true, force: true })
})

test('删除判定：排除面生效——.sillyspec/node_modules 内命中不算残留', () => {
  const { dir, git } = mkRepo()
  mkdirSync(join(dir, '.sillyspec', 'changes', 'x'), { recursive: true })
  writeFileSync(join(dir, '.sillyspec', 'changes', 'x', 'design.md'), '文档提 goneSym\n')
  git(['add', '.'])
  const r = reconcileContract({ designText: designWith('- 删除 `goneSym` @old.js'), anchor: ANCHOR_NEW, cwd: dir })
  assert.equal(r.items[0].verdict, 'done')
  rmSync(dir, { recursive: true, force: true })
})

test('删除判定：短词命中 >20 → manual 降级', () => {
  const { dir, git } = mkRepo()
  let src = ''
  for (let i = 0; i < 25; i++) src += `const v${i} = get; // 短词碰撞\n`
  writeFileSync(join(dir, 'wide.js'), src)
  git(['add', '.'])
  const r = reconcileContract({ designText: designWith('- 删除 `get` @old.js'), anchor: ANCHOR_NEW, cwd: dir })
  assert.equal(r.items[0].verdict, 'manual')
  assert.ok(r.items[0].note.includes('短词降人判'))
  rmSync(dir, { recursive: true, force: true })
})

test('改签名判定：旧形态残留 → drift', () => {
  const { dir, git } = mkRepo()
  writeFileSync(join(dir, 'caller.js'), 'ensureSessionPanel(api, sessionId)\n')
  git(['add', '.'])
  const r = reconcileContract({ designText: designWith('- 改签名 `ensureSessionPanel(api, sessionId)` → `ensureSessionPanel(api, sessionId, opts)` @dock.js'), anchor: ANCHOR_NEW, cwd: dir })
  assert.equal(r.items[0].verdict, 'drift')
  rmSync(dir, { recursive: true, force: true })
})

test('改签名裸类型名：无参数签名单符号转 manual 不做旧形态 grep（2026-12-15 坑）', () => {
  const { dir, git } = mkRepo()
  writeFileSync(join(dir, 'types.ts'),
    'export interface SubagentTaskSnapshotInfo { startedAt: number | null }\nexport const x: SubagentTaskSnapshotInfo = { startedAt: null }\n')
  git(['add', '.'])
  const r = reconcileContract({
    designText: designWith('- 改签名 `SubagentTaskSnapshotInfo` @types.ts（新增 startedAt: number | null）'),
    anchor: ANCHOR_NEW,
    cwd: dir,
  })
  assert.equal(r.items[0].verdict, 'manual')
  assert.ok(r.items[0].note.includes('裸类型名'), `note 标明裸类型名（实际: ${r.items[0].note}）`)
  rmSync(dir, { recursive: true, force: true })
})

test('行为行 → manual 并入验收清单', () => {
  const { dir } = mkRepo()
  const r = reconcileContract({ designText: designWith('- 行为：注册组宿主 sessionId=null 不清空树'), anchor: ANCHOR_NEW, cwd: dir })
  assert.equal(r.items[0].verdict, 'manual')
  rmSync(dir, { recursive: true, force: true })
})

test('非动词前缀行原样忽略不拒收（向后兼容自由文本）', () => {
  const { dir } = mkRepo()
  const r = reconcileContract({ designText: designWith('- `DockHost` 新增可选 prop `groupRegistered`…（自由文本形态）'), anchor: ANCHOR_NEW, cwd: dir })
  assert.equal(r.items.length, 0)
  rmSync(dir, { recursive: true, force: true })
})

test('git grep 异常 → manual 不折叠成 0 命中（cwd 非法触发）', () => {
  // 非法 cwd：git grep 返回 fatal（exit 128）→ manual + note
  const r = reconcileContract({ designText: designWith('- 删除 `sym` @old.js'), anchor: ANCHOR_NEW, cwd: 'Z:/definitely-not-a-repo-xyz' })
  assert.equal(r.items[0].verdict, 'manual')
  assert.ok(r.items[0].note.includes('git grep 异常'))
})

test('isContractFormatGeneration 代别锚：含动词前缀=true；旧自由文本/无 anchor=false', () => {
  assert.equal(isContractFormatGeneration(ANCHOR_NEW), true)
  assert.equal(isContractFormatGeneration(ANCHOR_OLD), false)
  assert.equal(isContractFormatGeneration(null), false)
  assert.equal(isContractFormatGeneration({}), false)
  assert.equal(isContractFormatGeneration({ designQuestions: {} }), false)
})

test('reconcileContract：存量代别 anchor → enabled=false 跳过', () => {
  const { dir } = mkRepo()
  const r = reconcileContract({ designText: designWith('- 删除 `sym` @old.js'), anchor: ANCHOR_OLD, cwd: dir })
  assert.equal(r.enabled, false)
  assert.deepEqual(r.items, [])
  rmSync(dir, { recursive: true, force: true })
})

// ── 坑 2026-11-30-flow-done-contract-path-misjudge：全角注记吞路径 ──
// `\s` 不匹配全角字符——`@path（shell 函数）` 的路径捕获吞进 `xxx.sh（shell` 整段，
// existsSync 恒 false 误报「文件不存在」（坑文归因 shell 符号/monorepo 口径均不对：
// 对账是 grep 制，路径正确时 shell 函数与仓根相对多级路径都可过——两实证形态同根）。
test('坑实证形态①：@path 后紧跟全角括号注记——路径截断于全角字符，shell 函数 grep 命中', () => {
  const { dir } = mkRepo()
  mkdirSync(join(dir, 'sillyhub-daemon', 'scripts'), { recursive: true })
  writeFileSync(join(dir, 'sillyhub-daemon', 'scripts', 'build-bundle.sh'), 'find_pkg_dir() {\n  echo d\n}\n')
  const r = reconcileContract({ designText: designWith('- 新增 `find_pkg_dir` @sillyhub-daemon/scripts/build-bundle.sh（shell 函数）'), anchor: ANCHOR_NEW, cwd: dir })
  const item = r.items.find((i) => i.symbol === 'find_pkg_dir')
  assert.ok(item, '条目在场')
  assert.equal(item.path, 'sillyhub-daemon/scripts/build-bundle.sh', '路径截断于全角括号（不含注记）')
  assert.equal(item.verdict, 'done', 'shell 函数 grep 命中判 done')
})

test('坑实证形态②：带签名符号 + 全角注记 + 仓根相对多级路径——逐字命中判 done', () => {
  const { dir } = mkRepo()
  mkdirSync(join(dir, 'sillyhub-extension', 'src'), { recursive: true })
  writeFileSync(join(dir, 'sillyhub-extension', 'src', 'background.ts'), 'export function shouldAutoOpenOnAllFailed(pickerTabIsRegistered: boolean, staleCount: number): boolean {\n  return pickerTabIsRegistered && staleCount > 0\n}\n')
  const r = reconcileContract({ designText: designWith('- 新增 `shouldAutoOpenOnAllFailed(pickerTabIsRegistered: boolean, staleCount: number): boolean` @sillyhub-extension/src/background.ts（TS 纯函数）'), anchor: ANCHOR_NEW, cwd: dir })
  const item = r.items.find((i) => i.symbol && i.symbol.startsWith('shouldAutoOpenOnAllFailed'))
  assert.ok(item, '条目在场')
  assert.equal(item.path, 'sillyhub-extension/src/background.ts', '路径截断于全角括号')
  assert.equal(item.verdict, 'done', '全签名逐字 grep 命中判 done')
})

test('负例：真不存在的路径仍报 drift（文件不存在），全角截断不虚造', () => {
  const { dir } = mkRepo()
  const r = reconcileContract({ designText: designWith('- 新增 `sym` @no-such-dir/no-file.js（注记）'), anchor: ANCHOR_NEW, cwd: dir })
  const item = r.items.find((i) => i.symbol === 'sym')
  assert.equal(item.verdict, 'drift')
  assert.equal(item.note, '文件不存在')
  assert.equal(item.path, 'no-such-dir/no-file.js', '路径不含注记尾巴')
})

// ── 2026-12-03-closeout-guidance-polish FR-04：验收清单「契约需人判」行渲染纯函数──
//   kind=行为 的 manual 行与入口表「入口 → 预期行为」语义重叠且 📋 契约对账段已逐行显示——
//   验收清单折叠为一行计数；符号类（新增/删除/改签名）manual 照旧逐行。
test('renderManualContractLines：行为类折叠一行计数，符号类逐行保序', async () => {
  const { renderManualContractLines } = await import('../src/contract-reconcile.js')
  assert.equal(typeof renderManualContractLines, 'function', 'contract-reconcile.js 导出 renderManualContractLines')
  const items = [
    { kind: '行为', symbol: 'foo', verdict: 'manual', note: '行为类契约需人判（并入验收清单）' },
    { kind: '新增', symbol: 'x', verdict: 'manual', note: '未能从行内提取 `sym` 反引号符号——人判' },
    { kind: '行为', symbol: 'bar', verdict: 'manual', note: '行为类契约需人判（并入验收清单）' },
    { kind: '删除', symbol: 'y', verdict: 'manual', note: 'git grep 异常:timeout(SIGTERM)' },
    { kind: '行为', symbol: 'baz', verdict: 'manual', note: '行为类契约需人判（并入验收清单）' },
  ]
  assert.deepEqual(renderManualContractLines(items), [
    '   ☐ 契约需人判：[新增] x——未能从行内提取 `sym` 反引号符号——人判',
    '   ☐ 契约需人判：[删除] y——git grep 异常:timeout(SIGTERM)',
    '   ☐ 行为契约 3 条需人判（见上方入口表 / 📋 契约对账段）',
  ])
})

test('renderManualContractLines：零行为类零新增行；空/非数组输入空数组；note 缺省不带破折号', async () => {
  const { renderManualContractLines } = await import('../src/contract-reconcile.js')
  assert.deepEqual(renderManualContractLines([{ kind: '新增', symbol: 'x', verdict: 'manual', note: 'n' }]), ['   ☐ 契约需人判：[新增] x——n'])
  assert.deepEqual(renderManualContractLines([{ kind: '新增', symbol: 'x', verdict: 'manual' }]), ['   ☐ 契约需人判：[新增] x'], 'note 缺省零尾巴')
  assert.deepEqual(renderManualContractLines([{ kind: '行为', symbol: 'b', verdict: 'manual' }]), ['   ☐ 行为契约 1 条需人判（见上方入口表 / 📋 契约对账段）'], '单条也折叠')
  assert.deepEqual(renderManualContractLines([]), [], '空输入')
  assert.deepEqual(renderManualContractLines(null), [], 'null 当空')
  assert.deepEqual(renderManualContractLines('nope'), [], '非数组当空')
})

test('源码守卫：flow.js 验收清单经 renderManualContractLines 渲染，不残留逐行「契约需人判：[${m.kind}」旧模板', () => {
  const src = readFileSync(new URL('../src/flow.js', import.meta.url), 'utf8')
  assert.ok(src.includes('renderManualContractLines('), 'flow.js 调用 renderManualContractLines')
  assert.ok(!src.includes('☐ 契约需人判：[${m.kind}]'), '旧逐行模板已移除（折叠行只由纯函数产出）')
})
