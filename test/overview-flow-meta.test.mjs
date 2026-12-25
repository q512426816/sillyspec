// 2026-12-25-sillyspec-progress-flow-fields：progress show --json（overview）changes[]
// 新增四计算字段 flow_kind / master_role / flow_upgraded / ceremony_tier。
//
// 钉住四字段全分支与 fail-open 缺省：
// 1. flow_kind：micro（mode=micro 且无 escalated_from_micro）/ thin（有 flow-state 其他）/
//    full（无或坏 flow-state）
// 2. master_role：child（master-ownership.json）/ parent（master.json）/ null（子包优先）
// 3. flow_upgraded：tier=thick / legacy_fallback=true / escalated_from_micro
// 4. ceremony_tier：runtime state/ 新布局 + 旧根布局回退 / 分量过滤 / 非法 tier / 坏 JSON / 缺失
// 5. runStatusOverview envelope 同源
//
// 隔离：cwd 用 os.tmpdir() 临时目录，绝不碰真实 .sillyspec/.runtime。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { ProgressManager } from '../src/progress.js';
import { runStatusOverview } from '../src/machine-interface.js';
import { overviewFlowMeta } from '../src/progress/stage-machine.js';

let failures = 0;
const assert = (cond, msg) => {
  if (cond) console.log('  ✅ ' + msg);
  else { console.error('  ❌ ' + msg); failures++; }
};
const assertEq = (actual, expected, msg) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  assert(ok, `${msg}（实际 ${JSON.stringify(actual)} 期望 ${JSON.stringify(expected)}）`);
};

const tmpRoot = mkdtempSync(join(tmpdir(), `sillyspec-overview-flow-meta-${process.pid}-`));

const makeFixture = (name, files = {}) => {
  const cwd = join(tmpRoot, name);
  mkdirSync(cwd, { recursive: true });
  const pm = new ProgressManager({ specDir: join(cwd, '.sillyspec') });
  pm.init(cwd);
  pm.initChange(cwd, 'chg');
  const changeDir = join(cwd, '.sillyspec', 'changes', 'chg');
  mkdirSync(changeDir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    // `@runtime/` 前缀 → 写 .sillyspec/.runtime 下（ceremony-tier 文件位于 runtime 根/state/）；
    // 其余相对 changeDir。
    const fp = rel.startsWith('@runtime/')
      ? join(cwd, '.sillyspec', '.runtime', rel.slice('@runtime/'.length))
      : join(changeDir, rel);
    mkdirSync(join(fp, '..'), { recursive: true });
    writeFileSync(fp, content, 'utf8');
  }
  return { cwd, changeDir };
};

const entryOf = (cwd) => new ProgressManager({ specDir: join(cwd, '.sillyspec') }).overview(cwd).changes[0];

console.log('\n[overview-flow-meta] progress show --json 四计算字段');

// ── 1. 普通变更：默认 full / null / false / null ──
console.log('\n--- 1. 缺省值（普通完整流程变更）---');
{
  const { cwd } = makeFixture('plain');
  const e = entryOf(cwd);
  assertEq(e.flow_kind, 'full', 'flow_kind=full');
  assertEq(e.master_role, null, 'master_role=null');
  assertEq(e.flow_upgraded, false, 'flow_upgraded=false');
  assertEq(e.ceremony_tier, null, 'ceremony_tier=null');
}

// ── 2. flow_kind：micro / thin / 坏 YAML ──
console.log('\n--- 2. flow_kind 三分支 ---');
{
  const micro = makeFixture('micro', { 'flow-state.yaml': 'mode: micro\nmicro_anchor:\n  title: x\n' });
  const e = entryOf(micro.cwd);
  assertEq(e.flow_kind, 'micro', 'mode=micro 且无 escalated → micro');
  assertEq(e.flow_upgraded, false, 'micro 未升档 flow_upgraded=false');

  const thin = makeFixture('thin', { 'flow-state.yaml': 'tier: thin\n' });
  assertEq(entryOf(thin.cwd).flow_kind, 'thin', 'tier=thin → thin');

  const bad = makeFixture('bad-yaml', { 'flow-state.yaml': 'mode: [unclosed\n  - {{{\n' });
  assertEq(entryOf(bad.cwd).flow_kind, 'full', '坏 YAML → fail-open full');
}

// ── 3. flow_upgraded 三来源 ──
console.log('\n--- 3. flow_upgraded 三来源 ---');
{
  const thick = makeFixture('thick', { 'flow-state.yaml': 'tier: thick\nupgrade_reason: test\n' });
  const e1 = entryOf(thick.cwd);
  assertEq(e1.flow_upgraded, true, 'tier=thick → flow_upgraded=true');
  assertEq(e1.flow_kind, 'thin', 'tier=thick → flow_kind 仍 thin（轻量出身）');

  const legacy = makeFixture('legacy', { 'flow-state.yaml': 'tier: thin\nlegacy_fallback: true\n' });
  assertEq(entryOf(legacy.cwd).flow_upgraded, true, 'legacy_fallback=true → flow_upgraded=true');

  const escalated = makeFixture('escalated', {
    'flow-state.yaml': "tier: thin\nescalated_from_micro: '2026-12-25T00:00:00Z'\n",
  });
  const e3 = entryOf(escalated.cwd);
  assertEq(e3.flow_kind, 'thin', 'escalated_from_micro → flow_kind=thin（非 micro）');
  assertEq(e3.flow_upgraded, true, 'escalated_from_micro → flow_upgraded=true');
}

// ── 4. master_role ──
console.log('\n--- 4. master_role 三分支 ---');
{
  const parent = makeFixture('parent', { 'master.json': '{}' });
  assertEq(entryOf(parent.cwd).master_role, 'parent', 'master.json → parent');

  const child = makeFixture('child', { 'master-ownership.json': '{}' });
  assertEq(entryOf(child.cwd).master_role, 'child', 'master-ownership.json → child');

  const both = makeFixture('both', { 'master.json': '{}', 'master-ownership.json': '{}' });
  assertEq(entryOf(both.cwd).master_role, 'child', '同场子包优先 child');
}

// ── 5. ceremony_tier ──
console.log('\n--- 5. ceremony_tier ---');
{
  const stateLayout = makeFixture('ceremony-state', {
    '@runtime/state/ceremony-tier-chg.json': JSON.stringify({
      tier: 'S2',
      components: { blast: 'S1', span: 'S2', friction: 'S0', extra: 'x' },
    }),
  });
  const e1 = entryOf(stateLayout.cwd);
  assertEq(
    e1.ceremony_tier,
    { tier: 'S2', components: { blast: 'S1', span: 'S2', friction: 'S0' } },
    'state/ 新布局读取 + components 白名单过滤',
  );

  const legacyLayout = makeFixture('ceremony-legacy', {
    '@runtime/ceremony-tier-chg.json': JSON.stringify({ tier: 'S1' }),
  });
  assertEq(entryOf(legacyLayout.cwd).ceremony_tier, { tier: 'S1' }, '旧布局根路径回退 + 无分量省略');

  const badTier = makeFixture('ceremony-bad-tier', {
    '@runtime/state/ceremony-tier-chg.json': JSON.stringify({ tier: 'S9' }),
  });
  assertEq(entryOf(badTier.cwd).ceremony_tier, null, '非法 tier → null');

  const badJson = makeFixture('ceremony-bad-json', {
    '@runtime/state/ceremony-tier-chg.json': '{not-json',
  });
  assertEq(entryOf(badJson.cwd).ceremony_tier, null, '坏 JSON → null（不抛）');
}

// ── 6. runStatusOverview envelope 同源 ──
console.log('\n--- 6. envelope 同源 ---');
{
  const fx = makeFixture('envelope', {
    'flow-state.yaml': 'mode: micro\n',
    'master-ownership.json': '{}',
    '@runtime/state/ceremony-tier-chg.json': JSON.stringify({ tier: 'S3' }),
  });
  const { envelope } = runStatusOverview({ cwd: fx.cwd, specBase: join(fx.cwd, '.sillyspec') });
  const item = envelope?.data?.changes?.[0];
  assert(item && item.flow_kind === 'micro', `envelope flow_kind=micro（实际 ${item && item.flow_kind}）`);
  assert(item && item.master_role === 'child', `envelope master_role=child（实际 ${item && item.master_role}）`);
  assert(item && item.flow_upgraded === false, `envelope flow_upgraded=false（实际 ${item && item.flow_upgraded}）`);
  assert(item && item.ceremony_tier && item.ceremony_tier.tier === 'S3', `envelope ceremony_tier.tier=S3（实际 ${JSON.stringify(item && item.ceremony_tier)}）`);
  // 既有字段仍在（micro 无 tier → current_stage 维持行值 brainstorm）
  assert(item && item.name === 'chg' && item.current_stage === 'brainstorm', '既有字段 name/current_stage 保持');
}

// ── 7. overviewFlowMeta 纯函数直接调用 fail-open ──
console.log('\n--- 7. overviewFlowMeta 纯函数缺件 fail-open ---');
{
  const missingDir = join(tmpRoot, 'no-such-change');
  const meta = overviewFlowMeta(missingDir, join(tmpRoot, 'no-such-runtime'), 'ghost');
  assertEq(meta, { flow_kind: 'full', master_role: null, flow_upgraded: false, ceremony_tier: null }, '缺目录/缺运行时 → 缺省值不抛');
}

// 清理（Windows 下偶发 EPERM，吞错不阻断退出码）
try { rmSync(tmpRoot, { recursive: true, force: true }); }
catch { /* temp dir 由 OS 清理 */ }

if (failures > 0) {
  console.error(`\n[overview-flow-meta] ❌ ${failures} 项失败`);
  process.exit(1);
}
console.log('\n[overview-flow-meta] ✅ 全部通过');
