/**
 * worktree-doctor 测试 — change 2026-08-05-tooling-feedback-fixes（task-03）
 *
 * 覆盖：
 *   1. deps-main-drift 探测：主仓 lockfile 漂移 + wt 自身未变 → 报 deps-main-drift（非 stale）
 *   2. provisionDeps force：force=true 绕过 lockfile 一致快路径（hash 一致也走 install）
 *   3. doctor --fix：_doctorReprovision 先解 junction 再 provisionDeps(force) → meta.depsStatus
 *      从 failed 重置为 installed（force 区别于非 force 的 linked），junction 已解
 *   4. doctor --change 过滤：多 wt 只扫指定 change
 *   5. in-place 守卫放宽：in-place-fallback 也跑 deps 检查（deps-failed 不再被整体跳过）
 *
 * 隔离：每个用例独立 tmp git 仓 + 独立 wt 目录；不依赖真实 sillyspec.db / 真实 worktree 注册。
 * Windows junction 清理前先解链，防 rmSync 跟随误删主仓 node_modules（与 cleanup 722-743 同源坑）。
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, lstatSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { tmpdir } from 'os';
import { execSync, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { WorktreeManager } from '../src/worktree.js';
import { provisionDeps } from '../src/worktree-deps.js';

let passed = 0, failed = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  ✅ PASS: ${msg}`); }
  else { failed++; failures.push(msg); console.log(`  ❌ FAIL: ${msg}`); }
}
function assertEqual(actual, expected, msg) {
  const ok = actual === expected;
  if (ok) { passed++; console.log(`  ✅ PASS: ${msg}`); }
  else { failed++; failures.push(`${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`); console.log(`  ❌ FAIL: ${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`); }
}

const hashOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

const tmpDirs = [];
function mkTmp(prefix) {
  const d = mkdtempSync(join(tmpdir(), `wtdoc-${prefix}-`));
  tmpDirs.push(d);
  return d;
}

/** 建 tmp git 仓（doctor 的 git worktree list / branch 扫描需要 this.cwd 是 git 仓）*/
function mkRepo() {
  const root = mkdtempSync(join(tmpdir(), 'wtdoc-repo-'));
  tmpDirs.push(root);
  execSync('git init -b main', { cwd: root, stdio: 'ignore' });
  execSync('git config user.email t@t && git config user.name t', { cwd: root, stdio: 'ignore' });
  writeFileSync(join(root, 'README.md'), 'x');
  execSync('git add . && git commit -m init', { cwd: root, stdio: 'ignore' });
  mkdirSync(join(root, '.sillyspec'), { recursive: true });
  return root;
}

/** Windows 保护：删 wt 目录前先解其 node_modules junction（指向主仓），防 rmSync 跟随误删 */
function safeRm(p) {
  if (!p || !existsSync(p)) return;
  const nm = join(p, 'node_modules');
  if (existsSync(nm)) {
    try {
      if (lstatSync(nm).isSymbolicLink()) {
        if (process.platform === 'win32') execSync(`rmdir "${nm}"`, { shell: 'cmd.exe', stdio: 'ignore' });
        else execSync(`rm -f "${nm}"`, { stdio: 'ignore' });
      }
    } catch {}
  }
  try { rmSync(p, { recursive: true, force: true }); } catch {}
}

function cleanup() {
  for (const d of tmpDirs) safeRm(d);
}

/** 在 worktreeBase 下手写一份 meta.json（模拟 create 产物，供 doctor 扫描）*/
function writeMeta(wm, name, meta) {
  const dir = join(wm.worktreeBase, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
}

console.log('=== worktree-doctor 测试（task-03: deps-main-drift + force + --change + in-place）===\n');

// ── 1. deps-main-drift 探测：主仓 lockfile 漂移，wt 自身未变 → main-drift（非 stale）──
console.log('--- 1. deps-main-drift：主仓 lockfile 漂移 → 报 main-drift（非 stale）---');
{
  const root = mkRepo();
  const wm = new WorktreeManager({ cwd: root });
  const wt = mkTmp('drift-wt');
  // wt 自身 lockfile + node_modules
  writeFileSync(join(wt, 'package.json'), '{"name":"wt"}');
  writeFileSync(join(wt, 'pnpm-lock.yaml'), 'lock-v1');
  mkdirSync(join(wt, 'node_modules'), { recursive: true });
  // 主仓 lockfile（漂移到 v2）
  writeFileSync(join(root, 'package.json'), '{"name":"main"}');
  writeFileSync(join(root, 'pnpm-lock.yaml'), 'lock-v2');
  mkdirSync(join(root, 'node_modules'), { recursive: true });

  writeMeta(wm, 'driftA', {
    changeName: 'driftA',
    worktreePath: wt,
    mode: 'worktree',
    branch: 'sillyspec/driftA',
    baseHash: 'deadbeef',
    createdAt: new Date(Date.now() - 3600 * 1000).toISOString(),
    depsStatus: 'linked',
    depsLockHash: hashOf('lock-v1'), // 与 wt 一致 → 非 stale
  });

  const diag = await wm.doctor();
  const drift = diag.issues.find(i => i.type === 'deps-main-drift' && i.name === 'driftA');
  assert(!!drift, `报 deps-main-drift（实际 issues: ${diag.issues.map(i => i.type).join(',')})`);
  assert(!!drift && drift.fixable, 'deps-main-drift fixable=true');
  const stale = diag.issues.find(i => i.type === 'deps-stale' && i.name === 'driftA');
  assert(!stale, 'wt 自身 lockfile 未变 → 不报 deps-stale（靠 main-drift 兜底）');
}

// ── 2. provisionDeps force：hash 一致也走 install（绕过 lockfile 一致快路径 #2）──
console.log('\n--- 2. provisionDeps force：hash 一致 → 非 force=linked，force=installed ---');
{
  const main = mkTmp('force-main');
  const wt = mkTmp('force-wt');
  mkdirSync(join(main, 'node_modules'));
  writeFileSync(join(main, 'node_modules', '.placeholder'), 'x');
  const lock = 'lock-same';
  writeFileSync(join(main, 'package-lock.json'), lock);
  writeFileSync(join(main, 'package.json'), '{"name":"main"}');
  writeFileSync(join(wt, 'package-lock.json'), lock); // 完全一致
  writeFileSync(join(wt, 'package.json'), '{"name":"wt"}');

  // 非 force：lockfile 一致 → 快路径 linked
  const r1 = provisionDeps(wt, main, {});
  assertEqual(r1.depsStatus, 'linked', `非 force + hash 一致 → linked（快路径，实际 ${r1.depsStatus}）`);

  // 清掉 wt/node_modules 以隔离下一次（避免 tryLink 幂等短路干扰）
  safeRm(join(wt, 'node_modules'));

  // force：绕过快路径 → 走 install 分支（local.yaml 提供 trivial install 命令避免真跑 pnpm；SEC-01 白名单后须用包管理器前缀——node -e 属任意代码执行面会被拒）
  const specBase = mkTmp('force-spec');
  writeFileSync(join(specBase, 'local.yaml'),
    'project:\n  type: nodejs\ncommands:\n  install: "npm install"\n');
  const r2 = provisionDeps(wt, main, { specBase, force: true });
  assertEqual(r2.depsStatus, 'installed',
    `force + hash 一致 → installed（绕过快路径走 install，实际 ${r2.depsStatus}）`);
}

// ── 3. doctor --fix：_doctorReprovision 先解 junction 再 provisionDeps(force) ──
console.log('\n--- 3. doctor --fix：解 junction + force 重装 → meta.depsStatus 重置 ---');
{
  const root = mkRepo();
  const wm = new WorktreeManager({ cwd: root });
  const wt = mkTmp('fix-wt');
  // 主仓 lockfile 与 wt 一致（让非 force 会走 linked 快路径，从而 force 的 install 区分明显）
  const lock = 'lock-fix';
  writeFileSync(join(root, 'package.json'), '{"name":"main"}');
  writeFileSync(join(root, 'pnpm-lock.yaml'), lock);
  mkdirSync(join(root, 'node_modules'), { recursive: true });
  writeFileSync(join(wt, 'package.json'), '{"name":"wt"}');
  writeFileSync(join(wt, 'pnpm-lock.yaml'), lock);
  // local.yaml：trivial install，避免真跑 pnpm（CI 慢/不可用）
  writeFileSync(join(root, '.sillyspec', 'local.yaml'),
    'project:\n  type: nodejs\ncommands:\n  install: "npm install"\n');

  // 先用 provisionDeps 建立 junction（wt/node_modules → 主仓 node_modules）
  const init = provisionDeps(wt, root, { specBase: join(root, '.sillyspec') });
  assertEqual(init.depsStatus, 'linked', '初始 provision 建立 junction → linked');
  const nmLink = join(wt, 'node_modules');
  assert(existsSync(nmLink), 'junction 已建立（wt/node_modules 存在）');

  // 写 meta 为 failed（触发 doctor fix；depsLockHash 与 wt 一致 → 非 stale）
  writeMeta(wm, 'fixA', {
    changeName: 'fixA',
    worktreePath: wt,
    mode: 'worktree',
    branch: 'sillyspec/fixA',
    baseHash: 'deadbeef',
    createdAt: new Date(Date.now() - 3600 * 1000).toISOString(),
    depsStatus: 'failed',
    depsError: 'prev pnpm boom',
    depsLockHash: hashOf(lock),
  });

  const diag = await wm.doctor({ fix: true });
  const issue = diag.issues.find(i => i.type === 'deps-failed' && i.name === 'fixA');
  assert(!!issue, `doctor 报 deps-failed（实际 ${diag.issues.map(i => i.type).join(',')}）`);
  assert(diag.fixed.some(m => /re-provisioned fixA/.test(m)),
    `diag.fixed 含 re-provisioned fixA（实际 [${diag.fixed.join(' | ')}]）`);

  // 新契约（坑 doctor-reprovision-junction-missing，2026-08-22）：deps-failed 触发 relinkFirst
  // ——非 force 跑 provisionDeps，lockfile 一致 → tryLink 重建 junction（快且对症 junction
  // 丢失），而非旧的 force install 重装。旧断言（installed + 真实目录）已废。
  const metaAfter = wm.getMeta('fixA');
  assertEqual(metaAfter.depsStatus, 'linked',
    `deps-failed → relinkFirst 重建 junction → linked（实际 ${metaAfter.depsStatus}）`);
  assertEqual(metaAfter.depsLockHash, hashOf(lock), 'meta.depsLockHash 更新为 wt lockfile hash');
  assert(!metaAfter.depsError, '重供给后 depsError 清空');

  // junction 重建为指向主仓的 link（解链后 tryLink 重链——这正是「junction 未建」场景的对症修复）
  assert(existsSync(nmLink) && lstatSync(nmLink).isSymbolicLink(),
    'wt/node_modules junction 已重建（指向主仓的 link）');
}

// ── 4. doctor --change 过滤：多 wt 只扫指定 change ──
console.log('\n--- 4. doctor --change：多 wt 只扫指定 change ---');
{
  const root = mkRepo();
  const wm = new WorktreeManager({ cwd: root });
  writeFileSync(join(root, 'package.json'), '{"name":"main"}');
  writeFileSync(join(root, 'pnpm-lock.yaml'), 'lock-main-v2'); // 主仓漂移到 v2
  mkdirSync(join(root, 'node_modules'), { recursive: true });

  const setupWt = (name) => {
    const wt = mkTmp(`chg-${name}`);
    writeFileSync(join(wt, 'package.json'), '{"name":"wt"}');
    writeFileSync(join(wt, 'pnpm-lock.yaml'), 'lock-v1'); // wt 仍是 v1 → main-drift
    mkdirSync(join(wt, 'node_modules'), { recursive: true });
    writeMeta(wm, name, {
      changeName: name,
      worktreePath: wt,
      mode: 'worktree',
      branch: `sillyspec/${name}`,
      baseHash: 'deadbeef',
      createdAt: new Date(Date.now() - 3600 * 1000).toISOString(),
      depsStatus: 'linked',
      depsLockHash: hashOf('lock-v1'),
    });
    return wt;
  };
  setupWt('chgA');
  setupWt('chgB');

  // 不传 change → 全量扫，两个都报
  const all = await wm.doctor();
  assert(all.issues.some(i => i.name === 'chgA' && i.type === 'deps-main-drift'),
    `全量扫报 chgA main-drift（issues: ${all.issues.map(i => i.name).join(',')})`);
  assert(all.issues.some(i => i.name === 'chgB'),
    '全量扫报 chgB');

  // 传 --change chgA → 只扫 chgA，chgB 不出现
  const only = await wm.doctor({ changeName: 'chgA' });
  assert(only.issues.some(i => i.name === 'chgA'),
    `--change chgA 仍报 chgA（issues: ${only.issues.map(i => i.name).join(',')})`);
  assert(!only.issues.some(i => i.name === 'chgB'),
    '--change chgA 不报 chgB（其他 change 不出现在 issues）');

  // 传不存在的 change → 空issues，不崩
  const none = await wm.doctor({ changeName: 'nonexistent' });
  assertEqual(none.issues.length, 0, '--change 不存在 → issues 空');
}

// ── 5. in-place 守卫放宽：in-place-fallback 也跑 deps 检查（deps-failed 不再被跳过）──
console.log('\n--- 5. in-place：mode=in-place-fallback 也检查 deps（不再整体跳过）---');
{
  const root = mkRepo();
  const wm = new WorktreeManager({ cwd: root });
  writeFileSync(join(root, 'package.json'), '{"name":"main"}');
  writeFileSync(join(root, 'pnpm-lock.yaml'), 'lock-ip');
  mkdirSync(join(root, 'node_modules'), { recursive: true });

  // in-place 模式：worktreePath 即主仓 root
  writeMeta(wm, 'ipA', {
    changeName: 'ipA',
    worktreePath: root,
    mode: 'in-place-fallback',
    branch: 'sillyspec/ipA',
    baseHash: 'deadbeef',
    createdAt: new Date(Date.now() - 3600 * 1000).toISOString(),
    depsStatus: 'failed',
    depsError: 'in-place prev fail',
    depsLockHash: hashOf('lock-ip'),
  });

  const diag = await wm.doctor();
  const ip = diag.issues.find(i => i.name === 'ipA' && i.type === 'deps-failed');
  assert(!!ip,
    `in-place 也报 deps-failed（909 守卫放宽，issues: ${diag.issues.map(i => `${i.name}:${i.type}`).join(',')}）`);
}

// ── 6. task-11 活跃度 stale 四类 + doctor --json 出口 ──
console.log('\n--- 6. stale-dirty / stale-delivered-unapplied / doctor --json ---');
{
  const root = mkRepo();
  const wm = new WorktreeManager({ cwd: root });
  const dirtyWt = mkRepo();
  writeFileSync(join(dirtyWt, 'untracked.txt'), 'dirty\n');
  writeMeta(wm, 'dirtyA', {
    changeName: 'dirtyA', worktreePath: dirtyWt, mode: 'worktree', branch: 'sillyspec/dirtyA',
    baseHash: 'deadbeef', createdAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
  });
  const { ProgressManager } = await import('../src/progress.js');
  await new ProgressManager({ specDir: join(root, '.sillyspec') }).init(root); // r4：库在场且变更非活跃，才会走到 stale-dirty 判定（无库 → stale-unknown-active）
  const diag = await wm.doctor({ staleHours: 24, changeName: 'dirtyA' });
  const dirtyIssue = diag.issues.find((i) => i.name === 'dirtyA' && i.type === 'stale-dirty');
  assert(!!dirtyIssue && dirtyIssue.fixable === false, `交付面脏 → stale-dirty fixable=false（issues: ${diag.issues.map(i=>i.name+':'+i.type).join(',')}）`);
}
{
  const root = mkRepo();
  const wm = new WorktreeManager({ cwd: root });
  const wt = mkRepo();
  writeMeta(wm, 'delA', {
    changeName: 'delA', worktreePath: wt, mode: 'worktree', branch: 'sillyspec/delA',
    baseHash: 'deadbeef', createdAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
  });
  const cdir = join(root, '.sillyspec', 'changes', 'delA');
  mkdirSync(cdir, { recursive: true });
  writeFileSync(join(cdir, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: 'p', parentId: 'p1', childId: 'C', publishedRevision: 1, roundSeq: 1, roundState: 'delivered', deliveryRoundId: 'r1-abcdef12' }));
  const pdir = join(root, '.sillyspec', 'changes', 'p1');
  mkdirSync(pdir, { recursive: true });
  writeFileSync(join(pdir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: 'p1', branches: [{ repo: 'main', name: 'sillyspec/master/p1', integrated: [] }] }));
  const { ProgressManager } = await import('../src/progress.js');
  await new ProgressManager({ specDir: join(root, '.sillyspec') }).init(root); // r4：库在场且变更非活跃（无库 → stale-unknown-active）
  const diag = await wm.doctor({ staleHours: 24, changeName: 'delA' });
  const issue = diag.issues.find((i) => i.name === 'delA' && i.type === 'stale-delivered-unapplied');
  assert(!!issue && issue.fixable === false, `delivered 未集成 → stale-delivered-unapplied fixable=false（issues: ${diag.issues.map(i=>i.name+':'+i.type).join(',')}）`);
  assert(!diag.fixed.some((x) => String(x).includes('delA')), 'delivered 未 apply 树 blocked 不被自动清理');
  const cli = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'src', 'index.js'), '--dir', root, 'worktree', 'doctor', '--change', 'delA', '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, SILLYSPEC_SESSION_ID: 'doctor-test' } });
  let json = null
  try { json = JSON.parse(cli.stdout) } catch { /* 留给断言 */ }
  assert(json && Array.isArray(json.issues) && Array.isArray(json.fixed) && Array.isArray(json.unfixable) && !('exitCode' in json), `doctor --json 输出 {issues,fixed,unfixable} 不含 exitCode（stdout=${String(cli.stdout).slice(0,120)}）`)
}

// ── 7. task-14 stale-active / 可 fix stale 清理 / delivered 未 apply 保护 ──
console.log('\n--- 7. stale-active / 可 fix stale cleaned / delivered 未 apply blocked ---');
{
  const root = mkRepo();
  const wm = new WorktreeManager({ cwd: root });
  const wt = mkRepo();
  writeMeta(wm, 'actA', {
    changeName: 'actA', worktreePath: wt, mode: 'worktree', branch: 'sillyspec/actA',
    baseHash: 'deadbeef', createdAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
  });
  const { ProgressManager } = await import('../src/progress.js');
  const pm = new ProgressManager({ specDir: join(root, '.sillyspec') });
  await pm.init(root);
  await pm.initChange(root, 'actA');
  const prog = await pm.read(root, 'actA');
  prog.currentChange = 'actA';
  prog.stages = { brainstorm: { status: 'in-progress', startedAt: 'x', completedAt: null, steps: [] } };
  await pm._write(root, prog, 'actA');
  const diag = await wm.doctor({ staleHours: 24, changeName: 'actA' });
  const issue = diag.issues.find((i) => i.name === 'actA' && i.type === 'stale-active');
  assert(!!issue && issue.fixable === false, `in-progress 心跳 → stale-active fixable=false（issues: ${diag.issues.map(i=>i.name+':'+i.type).join(',')}）`);
}
{
  const root = mkRepo();
  const wm = new WorktreeManager({ cwd: root });
  const wtDir = join(wm.worktreeBase, 'cleanA');
  mkdirSync(join(root, '.sillyspec', '.runtime', 'worktrees'), { recursive: true });
  execSync(`git worktree add -q -b sillyspec/cleanA "${wtDir}"`, { cwd: root, stdio: 'ignore' });
  writeMeta(wm, 'cleanA', {
    changeName: 'cleanA', worktreePath: wtDir, mode: 'worktree', branch: 'sillyspec/cleanA',
    baseHash: execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim(),
    createdAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
  });
  // r4 D-022@v1：进度库须在场且变更非活跃（未注册）才是可清理的普通 stale——无库 → stale-unknown-active 保守不清理
  const { ProgressManager } = await import('../src/progress.js');
  await new ProgressManager({ specDir: join(root, '.sillyspec') }).init(root);
  const diag = await wm.doctor({ staleHours: 24, changeName: 'cleanA' });
  const staleIssue = diag.issues.find((i) => i.name === 'cleanA' && i.type === 'stale' && i.fixable === true);
  assert(!!staleIssue, `全 negatives（库在场、变更未注册活跃）→ stale fixable=true（issues: ${diag.issues.map(i=>i.name+':'+i.type).join(',')}）`);
  const fixedDiag = await wm.doctor({ fix: true, staleHours: 24, changeName: 'cleanA' });
  assert(fixedDiag.fixed.some((x) => String(x).includes('cleaned stale: cleanA')), `stale --fix → cleaned（fixed: ${fixedDiag.fixed.join(',')}；unfixable: ${fixedDiag.unfixable.join(',')}）`);
}

// ── 8. r4 task-22（D-022@v1）活跃态全量矩阵 + 进度库不可读 + 他人所有权 + 已提交未落仓 + 清理前现场复核 ──
console.log('\n--- 8. r4 活跃态全量：revising/waiting/pending/blocked/failed 不清理；无库/他人所有权/未落仓提交不清理；现场复核 ---');
/** 真实 git worktree + 100h meta + 进度库（可选）；返回 { root, wm, pm, wtDir, name } */
async function mkStaleWt(prefix, { withDb = true, register = true, stageStatus = 'revising' } = {}) {
  const root = mkRepo();
  const wm = new WorktreeManager({ cwd: root });
  const name = prefix;
  const wtDir = join(wm.worktreeBase, name);
  mkdirSync(join(root, '.sillyspec', '.runtime', 'worktrees'), { recursive: true });
  execSync(`git worktree add -q -b sillyspec/${name} "${wtDir}"`, { cwd: root, stdio: 'ignore' });
  writeMeta(wm, name, {
    changeName: name, worktreePath: wtDir, mode: 'worktree', branch: `sillyspec/${name}`,
    baseHash: execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim(),
    createdAt: new Date(Date.now() - 100 * 3600 * 1000).toISOString(),
  });
  let pm = null;
  if (withDb) {
    const { ProgressManager } = await import('../src/progress.js');
    pm = new ProgressManager({ specDir: join(root, '.sillyspec') });
    await pm.init(root);
    if (register) {
      await pm.initChange(root, name);
      const prog = await pm.read(root, name);
      prog.currentChange = name;
      prog.stages = { execute: { status: 'in-progress', startedAt: 'x', completedAt: null, steps: [] } };
      await pm._write(root, prog, name);
      pm._ensureDB(root).getDb().prepare("UPDATE stages SET status = ? WHERE change_id = (SELECT id FROM changes WHERE name = ?)").run(stageStatus, name);
    }
  }
  return { root, wm, pm, wtDir, name };
}
for (const status of ['revising', 'waiting', 'pending', 'blocked', 'failed', 'stale']) {
  const { root, wm, wtDir, name } = await mkStaleWt('r4st-' + status, { stageStatus: status });
  const diag = await wm.doctor({ fix: true, staleHours: 72, changeName: name });
  const issue = diag.issues.find((i) => i.name === name && i.type.startsWith('stale'));
  assert(!!issue && issue.type === 'stale-active' && issue.fixable === false, `阶段=${status} → stale-active fixable=false（issues: ${diag.issues.map(i=>i.name+':'+i.type+':'+i.fixable).join(',')}）`);
  assert(!!issue && issue.detail.includes(`execute=${status}`), `detail 列出阶段=状态（${issue?.detail}）`);
  assert(!diag.fixed.some((x) => String(x).includes('cleaned stale')), `阶段=${status}：--fix 不清理`);
  assert(existsSync(wtDir), `阶段=${status}：工作树仍在`);
  assert(!diag.unfixable.some((x) => String(x).includes('cleanup blocked')), `阶段=${status}：不进入 cleanup（无 blocked 痕迹）`);
  safeRm(root);
}
{ // 无进度库 → stale-unknown-active（此前降级为 stale fixable 被清理）
  const { root, wm, wtDir, name } = await mkStaleWt('r4nodb', { withDb: false });
  const diag = await wm.doctor({ fix: true, staleHours: 72, changeName: name });
  const issue = diag.issues.find((i) => i.name === name && i.type.startsWith('stale'));
  assert(!!issue && issue.type === 'stale-unknown-active' && issue.fixable === false, `无进度库 → stale-unknown-active fixable=false（issues: ${diag.issues.map(i=>i.name+':'+i.type+':'+i.fixable).join(',')}）`);
  assert(existsSync(wtDir), '无进度库：--fix 不清理');
  safeRm(root);
}
{ // 他人活跃所有权 → stale-owned-by-other（变更全阶段 completed，但 owner 他人且心跳窗内）
  const { root, wm, pm, wtDir, name } = await mkStaleWt('r4owned', { stageStatus: 'completed' });
  pm.setChangeOwner(root, name, 'other-session-r4');
  const diag = await wm.doctor({ fix: true, staleHours: 72, changeName: name });
  const issue = diag.issues.find((i) => i.name === name && i.type.startsWith('stale'));
  assert(!!issue && issue.type === 'stale-owned-by-other' && issue.fixable === false, `他人活跃所有权 → stale-owned-by-other fixable=false（issues: ${diag.issues.map(i=>i.name+':'+i.type+':'+i.fixable).join(',')}）`);
  assert(existsSync(wtDir), '他人所有权：--fix 不清理');
  safeRm(root);
}
{ // 本人所有权 + 全阶段 completed + 干净 → 普通 stale 可清理（零回归）
  const { root, wm, pm, wtDir, name } = await mkStaleWt('r4selfok', { stageStatus: 'completed' });
  process.env.SILLYSPEC_SESSION_ID = 'doctor-self-r4';
  pm.setChangeOwner(root, name, 'doctor-self-r4');
  const diag = await wm.doctor({ fix: true, staleHours: 72, changeName: name });
  const issue = diag.issues.find((i) => i.name === name && i.type.startsWith('stale'));
  assert(!!issue && issue.type === 'stale' && issue.fixable === true, `本人所有权 + completed + 干净 → stale fixable=true（issues: ${diag.issues.map(i=>i.name+':'+i.type+':'+i.fixable).join(',')}）`);
  assert(diag.fixed.some((x) => String(x).includes(`cleaned stale: ${name}`)), `--fix cleaned（fixed: ${diag.fixed.join(',')}；unfixable: ${diag.unfixable.join(',')}）`);
  assert(!existsSync(wtDir), '清理后目录消失');
  safeRm(root);
}
{ // 已提交未落仓 → stale-unapplied-commits（分支有 main 没有的提交）
  const { root, wm, wtDir, name } = await mkStaleWt('r4unapplied', { stageStatus: 'completed' });
  writeFileSync(join(wtDir, 'src-wip.txt'), 'committed but not applied\n');
  execSync('git add src-wip.txt && git commit -qm wip', { cwd: wtDir, stdio: 'ignore' });
  const diag = await wm.doctor({ fix: true, staleHours: 72, changeName: name });
  const issue = diag.issues.find((i) => i.name === name && i.type.startsWith('stale'));
  assert(!!issue && issue.type === 'stale-unapplied-commits' && issue.fixable === false, `已提交未落仓 → stale-unapplied-commits fixable=false（issues: ${diag.issues.map(i=>i.name+':'+i.type+':'+i.fixable).join(',')}）`);
  assert(existsSync(wtDir), '已提交未落仓：--fix 不清理');
  safeRm(root);
}
{ // 未提交改动 → stale-dirty（既有）仍优先于普通 stale
  const { root, wm, wtDir, name } = await mkStaleWt('r4dirty', { stageStatus: 'completed' });
  writeFileSync(join(wtDir, 'dirty-wip.txt'), 'dirty\n');
  const diag = await wm.doctor({ fix: true, staleHours: 72, changeName: name });
  const issue = diag.issues.find((i) => i.name === name && i.type.startsWith('stale'));
  assert(!!issue && issue.type === 'stale-dirty' && issue.fixable === false, `未提交改动 → stale-dirty fixable=false（issues: ${diag.issues.map(i=>i.name+':'+i.type+':'+i.fixable).join(',')}）`);
  assert(existsSync(wtDir), '脏树：--fix 不清理');
  safeRm(root);
}
{ // 清理前现场复核：分类后、清理前阶段变为 revising → 放弃清理并留痕
  const { root, wm, pm, wtDir, name } = await mkStaleWt('r4recheck', { stageStatus: 'completed' });
  const orig = wm._classifyStaleWorktree.bind(wm);
  let calls = 0;
  wm._classifyStaleWorktree = (n, meta, ctx) => {
    calls++;
    const r = orig(n, meta, ctx);
    if (calls === 1) {
      // 首次分类（issues 报告）完成后、清理前复核读库之前，现场已变化：另一会话 reopen 了 execute
      pm._ensureDB(root).getDb().prepare("UPDATE stages SET status = 'revising' WHERE change_id = (SELECT id FROM changes WHERE name = ?)").run(name);
    }
    return r;
  };
  const diag = await wm.doctor({ fix: true, staleHours: 72, changeName: name });
  assert(calls >= 2, `分类函数被调用 ≥2 次（分类 + 清理前复核；实际 ${calls}）`);
  assert(!diag.fixed.some((x) => String(x).includes('cleaned stale')), '现场变化 → 不清理');
  assert(diag.unfixable.some((x) => String(x).includes('stale recheck')), `留痕 cleanup skipped (stale recheck)（unfixable: ${diag.unfixable.join(' | ')}）`);
  assert(existsSync(wtDir), '工作树仍在');
  safeRm(root);
}
{ // 清理前现场复核：目录在复核前被他人删除 → 不崩、不记 cleaned
  const { root, wm, wtDir, name } = await mkStaleWt('r4gone', { stageStatus: 'completed' });
  const orig = wm._classifyStaleWorktree.bind(wm);
  let calls = 0;
  wm._classifyStaleWorktree = (n, meta, ctx) => {
    calls++;
    const r = orig(n, meta, ctx);
    if (calls === 1) { try { execSync(`git worktree remove --force "${wtDir}"`, { cwd: root, stdio: 'ignore' }) } catch { /* ignore */ } }
    return r;
  };
  const diag = await wm.doctor({ fix: true, staleHours: 72, changeName: name });
  assert(!diag.fixed.some((x) => String(x).includes('cleaned stale')), '目录消失 → 不记 cleaned');
  safeRm(root);
}
{ // 清理前现场复核（审查 P2-1）：分类后他人 cleanup+create 重建同名新树（createdAt=now）→ 不得按旧快照清理
  const { root, wm, wtDir, name } = await mkStaleWt('r4recreated', { stageStatus: 'completed' });
  const orig = wm._classifyStaleWorktree.bind(wm);
  let calls = 0;
  wm._classifyStaleWorktree = (n, meta, ctx) => {
    calls++;
    const r = orig(n, meta, ctx);
    if (calls === 1) {
      const metaNow = JSON.parse(readFileSync(join(dirname(wtDir), name, 'meta.json'), 'utf8'));
      metaNow.createdAt = new Date().toISOString(); // 新建工作树
      writeFileSync(join(dirname(wtDir), name, 'meta.json'), JSON.stringify(metaNow, null, 2));
    }
    return r;
  };
  const diag = await wm.doctor({ fix: true, staleHours: 72, changeName: name });
  assert(!diag.fixed.some((x) => String(x).includes('cleaned stale')), '重建的新树 → 不清理');
  assert(diag.unfixable.some((x) => String(x).includes('stale recheck') && String(x).includes('创建时间已变化')), `留痕创建时间已变化（unfixable: ${diag.unfixable.join(' | ')}）`);
  assert(existsSync(wtDir), '工作树仍在');
  safeRm(root);
}
{ // 清理前现场复核：复核时进度库文件被删除 → fail-closed 不清理（审查 P3-1；Windows 打开句柄下删不掉则跳过）
  const { root, wm, wtDir, name } = await mkStaleWt('r4dbgone', { stageStatus: 'completed' });
  const orig = wm._classifyStaleWorktree.bind(wm);
  let calls = 0; let dbRemoved = false;
  wm._classifyStaleWorktree = (n, meta, ctx) => {
    calls++;
    const r = orig(n, meta, ctx);
    if (calls === 1) { try { rmSync(join(root, '.sillyspec', '.runtime', 'sillyspec.db'), { force: true }); dbRemoved = !existsSync(join(root, '.sillyspec', '.runtime', 'sillyspec.db')) } catch { dbRemoved = false } }
    return r;
  };
  const diag = await wm.doctor({ fix: true, staleHours: 72, changeName: name });
  if (dbRemoved) {
    assert(!diag.fixed.some((x) => String(x).includes('cleaned stale')), '进度库消失 → 不清理');
    assert(diag.unfixable.some((x) => String(x).includes('stale-unknown-active')), `留痕现场变化为 stale-unknown-active（unfixable: ${diag.unfixable.join(' | ')}）`);
    assert(existsSync(wtDir), '工作树仍在');
  } else {
    console.log('  ⏭️ SKIP: 进度库删除形态（Windows 打开句柄不可删）');
  }
  safeRm(root);
}

cleanup();

console.log(`\n==================================================`);
console.log(`✅ 通过: ${passed}  ❌ 失败: ${failed}`);
console.log(failed === 0 ? '全部通过' : `❌ 失败项: ${failures.join('; ')}`);
console.log(`==================================================`);
process.exit(failed === 0 ? 0 : 1);
