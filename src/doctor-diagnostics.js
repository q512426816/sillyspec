/**
 * doctor-diagnostics.js — 结构化项目自检（平台模式状态分裂检测）
 *
 * 为什么需要这个模块：
 *   现状 doctor 阶段是 prompt 驱动的 bash 清单，假设单一本地 .sillyspec/，
 *   看不见平台模式下的本地/平台状态分裂（孤儿 db、changes 历史断裂、pointer
 *   失效静默回退）。本模块补这一层：
 *     - 维度化检测（D1 多 db / D2 pointer / D3 changes 分裂 / D4 change↔db 一致
 *                          / D5 execute-progress-plan-mismatch execute 派生戳 vs plan.md 声明）
 *     - 结构化 JSON 输出（sillyspec doctor --json），agent 可直接解析
 *     - safe_actions：只描述建议动作与风险等级，绝不自动执行
 *
 * 安全约束（硬性）：
 *   - 所有检测只读。DB 以 node:sqlite 只读连接打开（readOnly + existsSync 前置门），不调用
 *     export/writeFileSync，不跑建表/迁移，close 后丢弃——绝不写回原 db 文件。
 *   - 不删除/移动任何文件；orphan db 仅报告，处理交给后续 --dump-db / --confirm 流程。
 *   - execute-progress-plan-mismatch 维度同样只读：仅读 plan.md checkbox + 只读查 stages 表，
 *     绝不调用 ProgressManager 写方法（写操作是 progress.alignExecuteToPlan 的职责，D-001@v2 诊断/写分离）。
 *   - 写动作是独立 opt-in 导出（--cleanup-ghosts / --gc-unstamped-runs / --cleanup-remnant），
 *     与 --json 诊断路径分离；默认 dry-run，--confirm 才落盘。
 *
 * 风格对齐 scan-postcheck.js：checks 用 CHECK_SEVERITY，formatter 产出 schema_version JSON，
 * writer 落盘到 <authoritySpecDir>/.runtime/。
 */
import { openDatabase, pluckGet, pluckAll } from './db-engine.js';
import { runtimeTempPath } from './runtime-paths.js'
import { buildDecisionSectionRegex } from './knowledge-id.js';
import { checkMergeDriverStatus, MERGE_DRIVER_CONFIGS } from './merge-driver-install.js';
import { safeGit } from './git-helper.js';
import { batchCatFileExists } from './git-helper.js';
import { batchStageBlobSha256 } from './git-helper.js';
import { createHash } from 'crypto';
import { existsSync, statSync, readFileSync, readdirSync, mkdirSync, writeFileSync, unlinkSync, rmSync } from 'fs';
import { join, relative, resolve, dirname } from 'path';
import { gitQuiet } from './git-helper.js'
import { readDocTrackingFromRepo, DOC_TRACKING_DEFAULT } from './config-schema.js'
import jsYaml from 'js-yaml';
import { pruneTimestampedEntries } from './runtime-hygiene.js';
import { CHECK_SEVERITY } from './constants.js';
import { getVersion } from './version.js';
import { checkInstructionFreshness } from './instruction-freshness.js';
import { readGateSnapshotLedger, selectStaleSnapshots } from './run/gate-snapshot-ledger.js'
import { checkPlatformManaged, isSelfReferentialSpecRoot, PLATFORM_MANAGED_FILENAME, QUICK_SID_RE, resolveRuntimeRoot } from './run/shared.js';
import { readFrictionLedger } from './friction-ledger.js'
import { archiveLandedInHeadTree } from './run/complete-handlers.js';
// FR 索引消费（2026-09-18-fr-index-l1 L1，D-007）：D14 第四检查——epoch 后归档的索引在场+取代完整。
// fr-index 是纯 fs 叶子链（仅 decision-distill 底座），doctor 静态引入无环。
import { FR_INDEX_EPOCH, scanFrIndex, parseChangeRequirements } from './fr-index.js';
// 影子对照账消费（2026-09-18-ceremony-risk-pricing task-06 / FR-04 / R-04 / R-06）：读
// stage-reviews-shadow/shadow-ledger.json 累计账。review-dispatch 依赖链（fs-atomic /
// stage-review / quicklog / ceremony-tier）均不回指 doctor，静态引入无环。
import { readShadowLedger, SHADOW_NAMESPACE_DIR, SHADOW_PROMOTION_SAMPLE_TARGET } from './review-dispatch.js';

// db 角色标签
const DB_ROLE = {
  AUTHORITY: 'authority',        // pointer 指向 / 当前权威
  ORPHAN: 'orphan',              // 有内容但非权威 → pointer 失效时会静默读到它（定时炸弹）
  EMPTY_REMNANT: 'empty_remnant', // 0 字节或不可读的历史占位
};

// ── pointer 解析 ───────────────────────────────────────────────────────

function resolvePointer(cwd) {
  const pointerPath = join(cwd, '.sillyspec-platform.json');
  if (!existsSync(pointerPath)) return { present: false, path: pointerPath };
  try {
    const ptr = JSON.parse(readFileSync(pointerPath, 'utf8'));
    return {
      present: true,
      path: pointerPath,
      specRoot: ptr.specRoot || null,
      runtimeRoot: ptr.runtimeRoot || null,
      workspaceId: ptr.workspaceId || null,
      savedAt: ptr.savedAt || null,
      corrupted: !ptr.specRoot,
    };
  } catch (e) {
    return { present: true, path: pointerPath, specRoot: null, corrupted: true, error: e.message };
  }
}

// ── DB 只读探测 ────────────────────────────────────────────────────────

/**
 * 只读打开一个 db 文件，提取诊断信号。绝不写回。
 * 返回 null 表示文件不存在。
 */
function probeDb(dbPath) {
  if (!existsSync(dbPath)) return null;
  const st = statSync(dbPath);
  const base = { path: dbPath, exists: true, size: st.size, mtime: st.mtime.toISOString() };
  if (st.size === 0) {
    return { ...base, readable: false, reason: '0 字节文件（历史占位）' };
  }
  let db = null;
  try {
    db = openDatabase(dbPath, { readOnly: true });
    const pick = (sql, fallback = null) => {
      try {
        const r = pluckGet(db, sql);
        return r === undefined ? fallback : r;
      } catch { return fallback; }
    };
    const pickCol = (sql) => {
      try {
        return pluckAll(db, sql);
      } catch { return []; }
    };
    // 每个 active change 的 execute stage status（只读查询；stages 表的 status 列）。
    // 用于 execute-progress-plan-mismatch 诊断：execute 派生戳 vs plan.md 声明。
    // change_name → execute stage status（无 execute 行则 absent）。
    const pickExecuteStatusByChange = () => {
      try {
        const rows = db.prepare(
          `SELECT c.name, s.status FROM changes c
           LEFT JOIN stages s ON s.change_id = c.id AND s.stage = 'execute'`
        ).all();
        const out = {};
        for (const row of rows) out[row.name] = row.status || null;
        return out;
      } catch { return {}; }
    };
    return {
      ...base,
      readable: true,
      schema_version: pick('SELECT schema_version FROM project LIMIT 1'),
      change_count: pick('SELECT count(*) FROM changes', 0),
      active_changes: pickCol("SELECT name FROM changes WHERE status='active'"),
      // SS-2b（2026-08-20）：active 行 name → last_active 映射，供 D4 空壳判定做时间门槛
      //（刚创建的合法变更目录本来就是空的，见 GHOST_EMPTY_DIR_STALE_MS 注释）。
      active_last_active: (() => {
        try {
          const rows = db.prepare("SELECT name, last_active FROM changes WHERE status='active'").all();
          return Object.fromEntries(rows.map((r) => [r.name, r.last_active]));
        } catch { return {}; }
      })(),
      last_active: pick('SELECT MAX(last_active) FROM changes'),
      execute_status_by_change: pickExecuteStatusByChange(),
      // 退役阶段在途检测（2026-11-26-verify-stage-retire）：verify 行 status 映射
      verify_status_by_change: (() => {
        try {
          const rows = db.prepare(
            `SELECT c.name, s.status FROM changes c
             LEFT JOIN stages s ON s.change_id = c.id AND s.stage = 'verify'
             WHERE c.status = 'active'`
          ).all();
          return Object.fromEntries(rows.map((r) => [r.name, r.status || null]));
        } catch { return {}; }
      })(),
    };
  } catch (e) {
    return { ...base, readable: false, reason: `打开失败: ${e.message}` };
  } finally {
    if (db) {
      try { db.close(); } catch { /* noop */ }
    }
  }
}

function summarizeActive(changes) {
  // 完整列表交给 changes_split 维度做对比；db 摘要里只给 count + 前 3 个 sample
  return { count: changes.length, sample: changes.slice(0, 3) };
}

// ── D1 多 db 探测与权威判定 ────────────────────────────────────────────

function detectMultiDb(cwd, pointer) {
  const localSpec = join(cwd, '.sillyspec');
  const candidates = [
    { path: join(localSpec, 'sillyspec.db'), kind: 'local_root' },
    { path: join(localSpec, '.runtime', 'sillyspec.db'), kind: 'local_runtime' },
  ];
  if (pointer.specRoot) {
    candidates.push({ path: join(pointer.specRoot, '.runtime', 'sillyspec.db'), kind: 'platform_runtime' });
    candidates.push({ path: join(pointer.specRoot, 'sillyspec.db'), kind: 'platform_root' });
  }

  const dbs = [];
  for (const c of candidates) {
    const probed = probeDb(c.path);
    if (!probed) continue;
    dbs.push({ kind: c.kind, ...probed });
  }

  // 权威判定：pointer 在 → platform_runtime 为权威；否则 local_runtime
  const authorityKind = pointer.present && pointer.specRoot ? 'platform_runtime' : 'local_runtime';
  for (const d of dbs) {
    if (!d.readable) d.role = DB_ROLE.EMPTY_REMNANT;
    else if (d.kind === authorityKind) d.role = DB_ROLE.AUTHORITY;
    else d.role = DB_ROLE.ORPHAN;
  }

  const orphans = dbs.filter((d) => d.role === DB_ROLE.ORPHAN);
  const authorities = dbs.filter((d) => d.role === DB_ROLE.AUTHORITY);
  const remnants = dbs.filter((d) => d.role === DB_ROLE.EMPTY_REMNANT);

  const findings = [];
  let pass = true;
  let severity = null;
  const safeActions = [];

  if (orphans.length > 0) {
    pass = false;
    severity = CHECK_SEVERITY.FAILED;
    for (const o of orphans) {
      findings.push(
        `孤儿 db [${o.kind}] ${o.path}：${o.size}B，${o.change_count} changes，最后写入 ${o.last_active || '?'}；` +
        `pointer 指向 ${authorityKind}，此 db 无人读——pointer 失效时 resolvePlatformSpecDir 会静默回退到这个过期状态`
      );
      safeActions.push({
        dimension: 'multi_db',
        action: 'dump_and_classify_orphan_db',
        target: o.path,
        risk: 'read_only',
        rationale: `孤儿 db 含 ${o.change_count} 个 change 的进度但已无人读；先 dump 到 .runtime/doctor-dumps/ 再决定导入/归档，绝不直接删除`,
        next_step: '后续实现 sillyspec doctor --dump-db --path <path> 后可直接执行',
      });
    }
  }
  if (authorities.length === 0 && dbs.some((d) => d.readable)) {
    pass = false;
    severity = CHECK_SEVERITY.FAILED;
    findings.push(`未找到权威 db（期望 ${authorityKind}，但该位置无有效 db），却存在其它可读 db——状态真相源缺失`);
  }
  for (const r of remnants) {
    findings.push(`空占位 db [${r.kind}] ${r.path}：${r.size}B——历史遗留，建议清理`);
    safeActions.push({
      dimension: 'multi_db',
      action: 'remove_empty_remnant',
      target: r.path,
      risk: 'confirm_required',
      rationale: '0 字节占位文件，无数据，可安全删除',
      next_step: 'sillyspec doctor --cleanup-remnant --path <path>（需 --confirm）',
    });
  }
  if (pass && findings.length === 0) {
    findings.push(`db 状态健康：权威为 ${authorityKind}，无孤儿`);
  }

  return {
    name: 'multi_db',
    label: '多 db 探测与权威判定',
    pass,
    severity,
    findings,
    safe_actions: safeActions,
    dbs: dbs.map((d) => ({
      kind: d.kind,
      role: d.role,
      path: d.path,
      size: d.size,
      mtime: d.mtime,
      readable: d.readable,
      schema_version: d.schema_version,
      change_count: d.change_count,
      last_active: d.last_active,
      active: d.readable ? summarizeActive(d.active_changes) : null,
      // SS-2：全量名单随摘要透传，供 D4 精确集合对账（ghost/orphan）消费。
      active_changes: d.readable ? (d.active_changes || []) : [],
      // SS-2b：name → last_active 映射随摘要透传，供 D4 空壳判定（时间门槛）消费。
      active_last_active: d.readable ? (d.active_last_active || {}) : {},
      // 退役阶段在途检测（2026-11-26-verify-stage-retire）：verify 行 status 映射随摘要透传
      verify_status_by_change: d.readable ? (d.verify_status_by_change || {}) : {},
    })),
  };
}

// ── D2 pointer 健康 ───────────────────────────────────────────────────

function detectPointerHealth(pointer, cwd = null) {
  if (!pointer.present) {
    // FR-06：指针缺失但接管声明存在 → 报 pointer_missing_but_managed（warning 非阻断）。
    // 此状态 resolvePlatformSpecDir / runCommand 恢复链会 fail-closed 拒绝静默落本地，
    // doctor 只读诊断给出同款恢复引导（不自动执行任何修复）。
    if (cwd) {
      const decl = checkPlatformManaged(cwd);
      if (decl) {
        // 悬空声明检测（2026-09-09 §7-2，会话实证：.sillyspec-platform-managed 指向已删除的
        // tmp 目录会挡住一切 CLI 命令）：声明 specRoot 不存在 = 平台会话已死/测试残留——
        // disconnect 是唯一正解，点名前置（防用户对着死路径反复重建指针）。
        const declDead = !!decl.specRoot && !existsSync(decl.specRoot)
        return {
          name: 'pointer_health',
          label: '平台指针健康',
          pass: false,
          severity: CHECK_SEVERITY.WARNING,
          findings: [
            `pointer_missing_but_managed: 平台接管声明存在但恢复指针缺失（原 specRoot: ${decl.specRoot || '(未记录)'}${declDead ? '——⚠️ 该路径已不存在（平台会话已死/测试残留），重建指针无意义' : ''}）——` +
            `裸调命令将 fail-closed 拒绝静默落本地。恢复：${declDead ? '建议直接 sillyspec platform disconnect（删除接管声明，脱离平台后走本地库）；' : '① 重跑平台 scan/init（带 --spec-root）重建指针；② sillyspec platform disconnect（删除接管声明，彻底脱离平台）；'}③ 显式 --spec-dir <路径> 临时指定。`,
          ],
          safe_actions: [{ dimension: 'pointer_health', action: 'recreate_pointer', risk: 'confirm_required', rationale: '接管声明存在但指针缺失，需重建指针或显式脱离平台', next_step: '重跑平台 scan（带 --spec-root）或 sillyspec platform disconnect' }],
        };
      }
    }
    return {
      name: 'pointer_health',
      label: '平台指针健康',
      pass: true,
      severity: null,
      findings: ['无平台 pointer，本地模式（无平台分裂风险）'],
      safe_actions: [],
    };
  }
  const findings = [];
  let pass = true;
  let severity = null;
  if (pointer.corrupted) {
    return {
      name: 'pointer_health',
      label: '平台指针健康',
      pass: false,
      severity: CHECK_SEVERITY.FAILED,
      findings: [`pointer 损坏: ${pointer.error || '缺少 specRoot 字段'}——建议删除后重跑平台 scan`],
      safe_actions: [{ dimension: 'pointer_health', action: 'recreate_pointer', risk: 'confirm_required', rationale: 'pointer 损坏，需重建', next_step: 'sillyspec platform pointer --cleanup 后重新 scan' }],
    };
  }
  const reachable = !!pointer.specRoot && existsSync(pointer.specRoot);
  if (!reachable) {
    pass = false;
    severity = CHECK_SEVERITY.FAILED;
    findings.push(
      `pointer.specRoot 不可达: ${pointer.specRoot}（daemon 未起？已迁移？）——` +
      `resolvePlatformSpecDir 当前会静默回退到本地孤儿 db，这是危险行为（建议改 fail-closed）`
    );
  }
  const authDb = pointer.specRoot ? join(pointer.specRoot, '.runtime', 'sillyspec.db') : null;
  if (authDb && !existsSync(authDb)) {
    pass = false;
    severity = severity || CHECK_SEVERITY.WARNING;
    findings.push(`权威 db 不存在: ${authDb}`);
  }
  if (pass) findings.push(`pointer 正常，specRoot 可达`);
  return {
    name: 'pointer_health',
    label: '平台指针健康',
    pass,
    severity,
    findings,
    safe_actions: [],
    pointer: { specRoot: pointer.specRoot, runtimeRoot: pointer.runtimeRoot, reachable, savedAt: pointer.savedAt },
  };
}

// ── D3 本地/平台 changes 分裂 ──────────────────────────────────────────

function listChanges(specRoot) {
  const dir = join(specRoot, 'changes');
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== 'archive')
      .map((d) => d.name);
  } catch {
    return [];
  }
}

function detectChangesSplit(cwd, pointer) {
  const localChanges = listChanges(join(cwd, '.sillyspec'));
  const findings = [];
  let pass = true;
  let severity = null;
  const dim = {
    name: 'changes_split',
    label: '本地/平台 changes 分裂',
    local: localChanges,
    safe_actions: [],
  };

  if (!(pointer.present && pointer.specRoot && existsSync(pointer.specRoot))) {
    dim.platform = [];
    dim.findings = ['无可达平台 specRoot，仅本地 changes（无分裂可比较）'];
    return { ...dim, pass: true, severity: null };
  }

  const platformChanges = listChanges(pointer.specRoot);
  dim.platform = platformChanges;
  const platformSet = new Set(platformChanges);
  const localSet = new Set(localChanges);
  dim.local_only = localChanges.filter((c) => !platformSet.has(c));
  dim.platform_only = platformChanges.filter((c) => !localSet.has(c));
  dim.intersection = localChanges.filter((c) => platformSet.has(c));

  const lo = dim.local_only.length;
  const po = dim.platform_only.length;
  const ix = dim.intersection.length;

  if (lo > 0 && po > 0 && ix === 0) {
    pass = false;
    severity = CHECK_SEVERITY.FAILED;
    findings.push(
      `严重分裂：本地 ${localChanges.length} 个 changes 与平台 ${platformChanges.length} 个 零交集——` +
      `本地→平台模式切换时迁移未完成，变更历史断裂（6月在本地、7月在平台各走各的）`
    );
    dim.safe_actions.push({
      dimension: 'changes_split',
      action: 'migrate_local_changes',
      risk: 'confirm_required',
      rationale: `本地 ${lo} 个变更平台没有，需决定逐个导入进度 or 归档；属于数据迁移，必须逐项确认`,
      next_step: '后续实现 sillyspec doctor --merge-local-to-platform（带 --confirm）',
    });
  } else if (lo > 3 || po > 3) {
    pass = false;
    severity = CHECK_SEVERITY.WARNING;
    findings.push(`部分分裂：local_only ${lo}，platform_only ${po}，intersection ${ix}`);
  } else {
    findings.push(`本地/平台 changes 基本同步（intersection ${ix}，local_only ${lo}，platform_only ${po}）`);
  }

  return { ...dim, pass, severity, findings };
}

// ── D4 change↔db 一致性（针对权威 db + 权威 changes 目录）──────────────

// SS-2b（2026-08-20）：空壳目录判定的 last_active 时间门槛（7 天）。
// 背景：brainstorm 刚注册的合法变更目录本来就是 0 文件（首份产物 proposal.md
// 落盘前有空窗，2026-08-20 task-truth-unify 即空目录数小时）。「active 行 + 目录
// 0 文件」不能直接判幽灵，必须叠加 last_active 陈旧度；门槛取 7 天（quick 会话
// 生命周期通常当天结束，正规变更 brainstorm 首产物也远早于 7 天）。
const GHOST_EMPTY_DIR_STALE_MS = 7 * 24 * 60 * 60 * 1000;

/** 目录内是否 0 个常规文件（递归；空目录/仅空子目录都算 0 文件）。读失败按非空处理（宁漏勿杀）。 */
function dirHasNoFiles(dirPath) {
  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try { entries = readdirSync(cur, { withFileTypes: true }); } catch { return false; }
    for (const e of entries) {
      if (e.isFile()) return false;
      if (e.isDirectory()) stack.push(join(cur, e.name));
    }
  }
  return true;
}

/** last_active 是否陈旧超过 GHOST_EMPTY_DIR_STALE_MS。无值/不可解析按非陈旧处理（宁漏勿杀）。 */
function isStaleLastActive(lastActive, now = Date.now()) {
  if (!lastActive) return false;
  const ts = Date.parse(lastActive);
  return Number.isFinite(ts) && (now - ts) > GHOST_EMPTY_DIR_STALE_MS;
}

/**
 * 退役阶段在途检测（2026-11-26-verify-stage-retire task-09 / D-004）：
 * verify 阶段已注销，存量进度库中 stage=verify 未完成的活跃变更会卡在四阶段流转外
 * （TRANSITION 无 verify 边，run archive 也会被前置校验拦下）。本维度只读列出，并给
 * legacy 盖戳出路（sillyspec doctor --legacy-complete-verify --change <名> --confirm）。
 * 无 verify 在途 → pass: true 零噪音（存量库常见形态）。
 */
function detectRetiredVerifyInFlight(pointer, multiDb) {
  const dim = { name: 'retired-verify-in-flight', label: '退役阶段在途（verify）', pass: true, severity: null, findings: [], safe_actions: [] };
  const auth = (multiDb.dbs || []).find((d) => d.role === DB_ROLE.AUTHORITY);
  if (!auth || !auth.readable) {
    dim.findings.push('无权威 db，跳过');
    return dim;
  }
  const byChange = auth.verify_status_by_change || {};
  const stuck = Object.entries(byChange)
    .filter(([, status]) => status !== null && status !== 'completed')
    .map(([name]) => name);
  if (stuck.length === 0) {
    dim.findings.push('无 verify 阶段在途变更');
    return dim;
  }
  dim.pass = false;
  dim.severity = CHECK_SEVERITY.WARNING;
  dim.findings.push(
    `verify 阶段已退役，但 ${stuck.length} 个活跃变更仍停在 verify：${stuck.slice(0, 10).join(', ')}${stuck.length > 10 ? ' …' : ''}——` +
    '按新的四阶段流转无法继续（TRANSITION 无 verify 边）'
  );
  // 2026-11-30-doctor-safe-actions：对象形态（字符串会被 formatDoctorJson 展开成字符索引垃圾对象）
  dim.safe_actions.push({ action: 'sillyspec doctor --legacy-complete-verify --change <名>（dry-run）→ 加 --confirm 盖戳后 run archive' });
  return dim;
}

function detectChangeDbConsistency(cwd, pointer, multiDb) {
  const auth = (multiDb.dbs || []).find((d) => d.role === DB_ROLE.AUTHORITY);
  if (!auth) {
    return {
      name: 'change_db_consistency',
      label: 'change↔db 一致性',
      pass: true,
      severity: null,
      findings: ['无权威 db，跳过一致性校验'],
      safe_actions: [],
    };
  }
  const authoritySpecRoot = pointer.present && pointer.specRoot ? pointer.specRoot : join(cwd, '.sillyspec');
  const dirChanges = listChanges(authoritySpecRoot);
  // SS-2（2026-08-20）：从 count 粗对齐升级为精确集合对账——ghost_rows（db active
  // 无目录）与 orphan_dirs（目录无 db active 行）逐名列出，供 doctor --cleanup-ghosts
  // 消费，不再让 52 条残留只停留在「需 dump 后细对齐」。
  const activeNames = (auth.active_changes && Array.isArray(auth.active_changes))
    ? auth.active_changes
    : [];
  const dirSet = new Set(dirChanges);
  const activeSet = new Set(activeNames);
  // ghost 判定排除 quick 会话行（quick-<8hex>）：initChange 对 quick 特意不建 changes/ 目录
  // （进度存 SQL 不需要实体目录），「active + 无目录」是它的设计形态而非残留——不排除则
  // 进行中 quick 从写库起即误报（2026-09-07 quick-inflight-ghost-misjudge）。与
  // stage-machine overview/show 同源（同正则）；cleanupGhostChanges 不在此排除——
  // 「QUICKLOG 已完成但 DB 行仍 active」的收尾中断行仍由它归档（兜底出口）。
  const ghostRows = activeNames.filter((n) => !dirSet.has(n) && !QUICK_SID_RE.test(n));
  const orphanDirs = dirChanges.filter((n) => !activeSet.has(n));
  // SS-2b：空壳——db active + 目录存在但 0 文件 + last_active 超过 7 天。有目录所以
  // 逃过 ghostRows 的「无目录」判定（2026-08-15 清理时 6 个空壳即此漏网形态）。
  const activeLastActive = (auth.active_last_active && typeof auth.active_last_active === 'object')
    ? auth.active_last_active
    : {};
  const emptyShells = activeNames.filter((n) =>
    dirSet.has(n) && isStaleLastActive(activeLastActive[n]) && dirHasNoFiles(join(authoritySpecRoot, 'changes', n)));
  const findings = [];
  let pass = true;
  let severity = null;
  if (ghostRows.length > 0) {
    pass = false;
    severity = CHECK_SEVERITY.WARNING;
    findings.push(
      `幽灵记录 ${ghostRows.length} 条（db active 但无目录）：${ghostRows.slice(0, 10).join(', ')}${ghostRows.length > 10 ? ' …' : ''}——` +
      `可用 sillyspec doctor --cleanup-ghosts --confirm 归档清理`
    );
  }
  if (emptyShells.length > 0) {
    pass = false;
    severity = severity || CHECK_SEVERITY.WARNING;
    findings.push(
      `空壳目录 ${emptyShells.length} 个（db active + 目录 0 文件 + last_active 超 7 天）：${emptyShells.slice(0, 10).join(', ')}${emptyShells.length > 10 ? ' …' : ''}——` +
      `可用 sillyspec doctor --cleanup-ghosts --confirm 归档行并移除空目录`
    );
  }
  if (orphanDirs.length > 0) {
    pass = false;
    severity = severity || CHECK_SEVERITY.WARNING;
    findings.push(
      `孤儿目录 ${orphanDirs.length} 个（目录存在但无 db active 行）：${orphanDirs.slice(0, 10).join(', ')}${orphanDirs.length > 10 ? ' …' : ''}——` +
      `先 dump 确认再手工归位，doctor 不自动删目录`
    );
  }
  if (pass) {
    findings.push(`权威 db active changes (${activeNames.length}) 与 changes/ 目录数 (${dirChanges.length}) 完全一致`);
  }
  return {
    name: 'change_db_consistency',
    label: 'change↔db 一致性',
    pass,
    severity,
    findings,
    safe_actions: ghostRows.length > 0 || emptyShells.length > 0
      ? [{ action: 'sillyspec doctor --cleanup-ghosts（dry-run）→ 加 --confirm 归档幽灵行/空壳目录' }]
      : [],
    authority_spec_root: authoritySpecRoot,
    dir_count: dirChanges.length,
    db_active_count: activeNames.length,
    ghost_rows: ghostRows,
    orphan_dirs: orphanDirs,
    empty_shells: emptyShells,
  };
}

// ── D5 execute-progress-plan-mismatch（execute 派生戳 vs plan.md 声明）─────

/**
 * 只读解析 plan.md（回退 tasks.md）的 task checkbox 全勾状态。
 * 真相源语义对齐 run.js:832 + execute.js 的 checkbox 格式：
 *   `- [ ] task-NN: ...` / `- [x] task-NN: ...`
 * 只读文件，不调用任何 ProgressManager 写方法（D-001@v2 诊断/写分离）。
 * @returns {{total:number, checked:number} | null} null = plan/tasks.md 都不存在或无 task 行
 */
function readPlanCheckboxStatus(changeDir) {
  // 2026-08-20-task-truth-unify：tasks.md（任务注册表）优先；plan.md 纯 ID 引用行无 checkbox，
  // 旧「plan 优先」顺序对新契约变更恒 null（D5 诊断静默致盲）。tasks.md 缺失回退 plan.md（旧变更兼容）。
  const tasksPath = join(changeDir, 'tasks.md');
  const planPath = join(changeDir, 'plan.md');
  let content = null;
  if (existsSync(tasksPath)) {
    try { content = readFileSync(tasksPath, 'utf8'); } catch { content = null; }
  }
  if (content == null && existsSync(planPath)) {
    try { content = readFileSync(planPath, 'utf8'); } catch { content = null; }
  }
  if (content == null) return null;
  // match both "- [ ] task-01: title" and "- [x] task-01: title"
  const taskLine = /(?:^- \[[ x]\] )task-\d+[^:]*:?\s*.+$/gm;
  const matches = content.match(taskLine) || [];
  if (matches.length === 0) return null;
  const checked = matches.filter((l) => /^- \[x\] task-\d+/i.test(l)).length;
  return { total: matches.length, checked };
}

/**
 * D5 诊断维度（advisory，CHECK_SEVERITY.WARNING，不阻断）：
 *   触发条件：change 的 execute stage status≠completed，且其 plan.md 所有 task checkbox 全勾。
 *   命中即输出 safe_action 建议显式对齐命令（绝不执行）。
 * 只读：仅读 changes/<name>/plan.md + 只读用 probeDb 已取回的 execute stage status 字段，
 *       绝不写 db、不动文件（D-001@v2）。
 */
function detectExecuteProgressPlanMismatch(authoritySpecRoot, authDb) {
  const dim = {
    name: 'execute-progress-plan-mismatch',
    label: 'execute 派生戳 vs plan.md 声明',
    safe_actions: [],
    findings: [],
    per_change: [],
  };
  if (!authoritySpecRoot || !existsSync(authoritySpecRoot)) {
    dim.pass = true;
    dim.severity = null;
    dim.findings = ['无权威 specRoot，跳过 execute-progress-plan-mismatch 诊断'];
    return dim;
  }
  const executeStatusByChange = (authDb && authDb.execute_status_by_change) || {};
  const changes = listChanges(authoritySpecRoot);
  let triggered = false;
  let severity = null;
  for (const name of changes) {
    const planStatus = readPlanCheckboxStatus(join(authoritySpecRoot, 'changes', name));
    if (!planStatus || planStatus.total === 0) {
      dim.per_change.push({ change: name, plan_total: 0, skipped: '无 task checkbox' });
      continue;
    }
    const execStatus = executeStatusByChange[name] !== undefined
      ? executeStatusByChange[name]
      : null;
    dim.per_change.push({
      change: name,
      plan_total: planStatus.total,
      plan_checked: planStatus.checked,
      execute_status: execStatus,
    });
    const allChecked = planStatus.checked >= planStatus.total;
    const execNotCompleted = execStatus !== 'completed';
    // 触发：execute status≠completed 且 plan.md 全勾
    if (allChecked && execNotCompleted) {
      triggered = true;
      severity = CHECK_SEVERITY.WARNING;
      dim.findings.push(
        `change [${name}]：plan.md ${planStatus.checked}/${planStatus.total} task 全勾，` +
        `但 execute stage status=${execStatus || 'absent'}（≠completed）——派生戳未对齐真相源声明`
      );
      dim.safe_actions.push({
        dimension: 'execute-progress-plan-mismatch',
        action: `sillyspec doctor --align-execute-progress --change ${name}`,
        risk: 'low',
        rationale: `plan.md 声明全完成但 execute 派生戳未对齐（${planStatus.checked}/${planStatus.total} 全勾，execute status=${execStatus || 'absent'}）；doctor 信任 plan.md 声明，对齐由 --confirm 显式触发`,
        next_step: 'sillyspec doctor --align-execute-progress --change ' + name + ' --confirm',
      });
    }
  }
  dim.pass = !triggered;
  dim.severity = triggered ? CHECK_SEVERITY.WARNING : null;
  if (!triggered) {
    dim.findings.push(
      changes.length === 0
        ? '无 changes，无 execute-progress-plan-mismatch 可检测'
        : `所有 ${changes.length} 个 change 的 execute 派生戳与 plan.md 声明一致（或 plan.md 未全勾）`
    );
  }
  return dim;
}

// ── D6 repo-native 断链画像（FR-4，变更 2026-08-23-repo-native-spec-backfill）─────
//
// repo-native 工作区的投毒残留三画像（daemon junction 回环：--spec-root 缓存路径指回源项目
// <cwd>/.sillyspec）。新版 CLI（≥3.27.3）对三者均自动免疫（恢复忽略/写入拦截/声明降级），
// 本维度把残留显性化给用户/agent——残留本身无阻断风险，凭据缺失才是上行断链的无感知杀手
//（design 风险 5：内置 sync best-effort 静默跳过）。自指判定复用 run/shared.js 单一数据源
//（本模块已有 checkPlatformManaged 静态 import 链，无独立脚本复制问题）。
//
// 三画像（均 WARNING 级 advisory，doctor 只读绝不自动清理）：
//   ① 指针存在且自指（旧 CLI 中毒残留，建议升级 CLI 或删指针文件）
//   ② 接管声明存在但指针缺失且自指（陈旧声明，可 sillyspec platform disconnect 清理）
//   ③ cwd/.sillyspec 存在但 local.yaml 无 platform 段 + 自指残留（凭据缺失，上行静默失败）

/** local.yaml 是否有 platform 段（url/token 凭据）。读失败/无文件/无段 → false（宁报缺勿漏报）。 */
function localYamlHasPlatformSection(cwd) {
  try {
    const p = join(cwd, '.sillyspec', 'local.yaml');
    if (!existsSync(p)) return false;
    const doc = jsYaml.load(readFileSync(p, 'utf8'));
    return !!(doc && typeof doc === 'object' && doc.platform && typeof doc.platform === 'object');
  } catch {
    return false;
  }
}

// ── local.yaml 完整性维度（2026-10-21-p0-p1-hardening FR-07 / dsh z2 实证）────────────
// agent 手改 local.yaml（PS5.1 Set-Content -Encoding UTF8）把 50KB 文件写成 GBK mojibake
// （不可逆，510 个 ?）——commands/known_failures/门禁全部 reader 对坏文件 fail-open/降级，
// doctor 却零提示（agent 原话推理实证「Doctor doesn't complain about local.yaml」），最终等
// 用户人工贴备份 2h13m。本维度把「文件存在但不可解析 / 含 BOM」显性化（只读，绝不自动修）。
export function detectLocalYamlIntegrity(cwd) {
  const dim = {
    name: 'local_yaml_integrity',
    label: 'local.yaml 完整性',
    safe_actions: [],
    findings: [],
  };
  const p = join(cwd, '.sillyspec', 'local.yaml');
  if (!existsSync(p)) return dim; // 无文件是合法状态（本地模式），不报
  let text;
  try {
    text = readFileSync(p, 'utf8');
  } catch (e) {
    dim.findings.push(
      `local_yaml_unreadable: local.yaml 读取失败（${String(e && e.message ? e.message : e).split('\n')[0]}）——` +
      `权限/占用问题；修复后用 sillyspec config known-failures list 校验键面`
    );
    return dim;
  }
  if (text.charCodeAt(0) === 0xfeff) {
    dim.findings.push(
      `local_yaml_bom: local.yaml 含 UTF-8 BOM——PS5.1 写文件常见（-Encoding UTF8 恒写 BOM）；` +
      `YAML 解析器多可容忍，但定向行扫描 reader 与 PowerShell 工具链易致盲。` +
      `修复：node -e "const fs=require('fs');const p=process.argv[1];fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace(/^\\uFEFF/,''))" ${p}`
    );
  }
  try {
    jsYaml.load(text);
  } catch (e) {
    dim.findings.push(
      `local_yaml_unparsable: local.yaml YAML 解析失败（${String(e && e.message ? e.message : e).split('\n')[0]}）——` +
      `commands/known_failures/门禁等全部 reader 对坏文件 fail-open 或降级，后续 gate 行为不可信` +
      `（dsh z2 实证：手改炸文件后 doctor 失明，人工恢复耗时 2h13m）。` +
      `修复：从备份/git 历史恢复或按 sillyspec config schema 重建；known_failures 键改用 ` +
      `sillyspec config known-failures add/remove 管理（坏文件上该命令拒改并给指引）`
    );
    dim.safe_actions.push({
      dimension: 'local_yaml_integrity',
      action: 'restore_local_yaml',
      target: p,
      risk: 'confirm_required',
      rationale: '坏配置是所有门的输运层——文件不可解析时任何 reader 行为都不可信，必须先恢复再谈其他',
      next_step: `从备份/git 历史恢复或重建 ${p}，然后 sillyspec config known-failures list 校验`,
    });
  }
  return dim;
}

function detectRepoNativeChain(cwd, pointer) {
  const dim = {
    name: 'repo_native_chain',
    label: 'repo-native 断链画像',
    safe_actions: [],
    findings: [],
  };
  const decl = checkPlatformManaged(cwd);
  const ptrSelfRef = pointer.present && !pointer.corrupted && isSelfReferentialSpecRoot(cwd, pointer.specRoot);
  const declSelfRef = !!decl && isSelfReferentialSpecRoot(cwd, decl.specRoot);
  let triggered = false;

  // 画像①：自指指针在盘（runCommand 会忽略并按本地模式运行，但残留说明旧 CLI 投过毒）
  if (ptrSelfRef) {
    triggered = true;
    dim.findings.push(
      `repo_native_self_referential_pointer: 平台指针 specRoot 自指回环（realpath = 本地 .sillyspec，` +
      `repo-native junction 投毒残留）：${pointer.specRoot}——新版 CLI 已自动忽略按本地模式运行；` +
      `建议删除指针文件 ${pointer.path} 或升级 CLI（≥3.27.3）防旧版再中毒`
    );
    dim.safe_actions.push({
      dimension: 'repo_native_chain',
      action: 'remove_self_referential_pointer',
      target: pointer.path,
      risk: 'confirm_required',
      rationale: '自指指针对新版 CLI 无效但会持续触发忽略告警；删除后本地模式零残留',
      next_step: `rm "${pointer.path}"（保留 local.yaml 平台凭据）`,
    });
  }

  // 画像②：陈旧自指声明（指针已删/未写，声明残留——runCommand 降级本地模式不阻断）
  if (!pointer.present && declSelfRef) {
    triggered = true;
    dim.findings.push(
      `repo_native_stale_declaration: 自指平台接管声明残留（原 specRoot 自指回环且恢复指针缺失）：` +
      `${join(cwd, PLATFORM_MANAGED_FILENAME)}——新版 CLI 已降级按本地模式运行（不 fail-closed）；` +
      `可 sillyspec platform disconnect 清理声明残留`
    );
    dim.safe_actions.push({
      dimension: 'repo_native_chain',
      action: 'platform_disconnect_cleanup',
      risk: 'low',
      rationale: '陈旧自指声明只触发降级告警；disconnect 三清（指针/声明/local.yaml platform 段）彻底出清',
      next_step: 'sillyspec platform disconnect（若仍需上行同步，先确认 local.yaml 凭据再重连）',
    });
  }

  // 画像③：repo-native 凭据缺失 + 自指残留（design 风险 5：内置 sync best-effort 静默跳过，
  // 上行断链且无感知——CLI 本地模式化后 local.yaml platform 段是唯一上行通道）
  if (existsSync(join(cwd, '.sillyspec')) && !localYamlHasPlatformSection(cwd) && (ptrSelfRef || declSelfRef)) {
    triggered = true;
    dim.findings.push(
      `repo_native_missing_credentials: cwd/.sillyspec 存在但 local.yaml 无 platform 段，` +
      `且存在自指指针/声明残留——内置 sync 因凭据缺失静默跳过，本地变更上行将静默失败` +
      `（平台变更中心看不到，无任何告警）。恢复：sillyspec platform connect <url> <token> 写入凭据`
    );
    dim.safe_actions.push({
      dimension: 'repo_native_chain',
      action: 'platform_connect_credentials',
      risk: 'low',
      rationale: 'repo-native 源项目的上行通道是 CLI 内置 sync（local.yaml platform 段凭据 + resolve-by-root-path），凭据缺失即断链',
      next_step: 'sillyspec platform connect <url> <token>（写入 local.yaml platform 段后自动恢复上行）',
    });
  }

  dim.pass = !triggered;
  dim.severity = triggered ? CHECK_SEVERITY.WARNING : null;
  if (!triggered) {
    dim.findings.push('无 repo-native 自指残留（指针/接管声明均健康或不存在）');
  }
  return dim;
}

// ── 主入口 ────────────────────────────────────────────────────────────

// ── 文档膨胀检测（token 成本优化 P0b/P2b，2026-08-22-token-cost-optimization）──
// 模块卡与 knowledge/uncategorized.md 是每个 task 子代理的重复读取税：实测 backend.md
// 18 天 15KB→55KB（变更索引段每变更追加、单调膨胀）、uncategorized.md 38KB 从未迁出。
// 只读软检查（WARNING 级，不阻断）：超限给 safe_action 指路，不自动改文件。

/** 模块卡整卡可读软上限（字节），与 module-resolve.js MODULE_CARD_SOFT_LIMIT_BYTES 同值 */
const DOC_BLOAT_MODULE_CARD_LIMIT = 12 * 1024;
/** knowledge/uncategorized.md 软上限（字节）——待确认条目应经知识审阅迁移，不该只增不减 */
const DOC_BLOAT_UNCATEGORIZED_LIMIT = 20 * 1024;

export function detectDocBloat(specRoot) {
  const dim = { name: 'doc_bloat', label: '文档膨胀（模块卡/知识库读取税）', safe_actions: [] };
  const findings = [];
  if (!specRoot || !existsSync(specRoot)) {
    return { ...dim, findings: ['无可达 specRoot，跳过文档膨胀检测'], pass: true, severity: null };
  }
  // 模块卡：docs/<p>/modules/*.md（排除 _module-map.yaml 与 *.changelog.md sidecar）
  try {
    for (const proj of readdirSync(join(specRoot, 'docs'), { withFileTypes: true })) {
      if (!proj.isDirectory()) continue;
      const modulesDir = join(specRoot, 'docs', proj.name, 'modules');
      if (!existsSync(modulesDir)) continue;
      for (const f of readdirSync(modulesDir)) {
        if (!f.endsWith('.md') || f === '_module-map.yaml' || f.endsWith('.changelog.md')) continue;
        const size = statSync(join(modulesDir, f)).size;
        if (size > DOC_BLOAT_MODULE_CARD_LIMIT) {
          findings.push(`模块卡超软上限 ${DOC_BLOAT_MODULE_CARD_LIMIT / 1024}KB：docs/${proj.name}/modules/${f}（${(size / 1024).toFixed(1)}KB）——子代理每次整读都是读取税`);
        }
      }
    }
  } catch { /* docs 不可读 → 跳过该项 */ }
  if (findings.length > 0) {
    dim.safe_actions.push({ action: '跑 sillyspec modules split-changelog（先 dry-run 预览，确认后 --force）把「变更索引」历史段迁出大卡', risk: 'low' });
  }
  // knowledge/uncategorized.md
  try {
    const uncPath = join(specRoot, 'knowledge', 'uncategorized.md');
    if (existsSync(uncPath)) {
      const size = statSync(uncPath).size;
      if (size > DOC_BLOAT_UNCATEGORIZED_LIMIT) {
        findings.push(`knowledge/uncategorized.md 超软上限 ${DOC_BLOAT_UNCATEGORIZED_LIMIT / 1024}KB（${(size / 1024).toFixed(1)}KB）——已确认/已修复条目应迁入专题文件后从待确认清单删除，而非只增不减`);
        dim.safe_actions.push({ action: 'execute 末步「知识库审阅」把已确认条目归档迁出 uncategorized.md（迁入专题文件后删除原条目）', risk: 'low' });
      }
    }
  } catch { /* knowledge 不可读 → 跳过该项 */ }

  dim.findings = findings;
  return findings.length === 0
    ? { ...dim, findings: ['模块卡与知识库体量在软限内'], pass: true, severity: CHECK_SEVERITY.PASSED }
    : { ...dim, pass: false, severity: CHECK_SEVERITY.WARNING };
}
// ══ 2026-09-09-doctor-noai：净增三类探测器（只读 fail-soft，skipped 带内降级）══

// ── 常驻注入面体积预算（2026-11-04-doctor-injection-budget）──────────────────
// Claude Code 系 harness 压缩后将已装载技能截断到 20,000 字符（superpowers #2481 实证：
// SDD 技能截断丢五轮修复上限，单任务跑 18 轮修复）；AGENTS/CLAUDE.md 类常驻指引超线同样
// 吃全局预算。WARN 制不改收口通过性——阈值先对齐压缩截断线，待真实截断事故校准后再升格。
const INJECTION_BUDGET_BYTES = 20000;

/**
 * 常驻注入面体积预算（WARN 只读）：逐文件 statSync 扫描仓根 AGENTS.md / CLAUDE.md /
 * SKILL.md、templates/agents-instruction.md（模板源，本仓开发面）与 .claude/skills 下
 * 各技能的 SKILL.md。
 * 预算内回显最大面（体积可观测）；无任何注入面（非 init 仓）跳过不误报。
 */
export function detectInjectionBudget(cwd) {
  const dim = { name: 'injection_budget', label: '常驻注入面体积预算（压缩生存）', safe_actions: [] };
  const oversized = [];
  let scanned = 0;
  let maxSeen = null;
  const consider = (abs, rel) => {
    try {
      const size = statSync(abs).size;
      scanned += 1;
      if (!maxSeen || size > maxSeen.size) maxSeen = { rel, size };
      if (size > INJECTION_BUDGET_BYTES) oversized.push(`${rel}（${(size / 1024).toFixed(1)}KB）`);
    } catch { /* 单文件 stat 失败跳过（fail-soft 同 detectDocBloat 口径） */ }
  };
  for (const f of ['AGENTS.md', 'CLAUDE.md', 'SKILL.md', join('templates', 'agents-instruction.md')]) {
    const abs = join(cwd, f);
    if (existsSync(abs)) consider(abs, f.split('\\').join('/'));
  }
  try {
    const skillsDir = join(cwd, '.claude', 'skills');
    if (existsSync(skillsDir)) {
      for (const e of readdirSync(skillsDir, { withFileTypes: true })) {
        if (!e.isDirectory()) continue;
        const skillMd = join(skillsDir, e.name, 'SKILL.md');
        if (existsSync(skillMd)) consider(skillMd, `.claude/skills/${e.name}/SKILL.md`);
      }
    }
  } catch { /* skills 目录不可读跳过 */ }
  if (scanned === 0) {
    return { ...dim, pass: true, severity: null, findings: ['无 AGENTS/CLAUDE/SKILL.md 注入面（非 init 仓或未安装，跳过）'] };
  }
  if (oversized.length > 0) {
    dim.safe_actions.push({ action: '按 superpowers references/ 拆分模式瘦身：SKILL.md 只留全程骨架，步骤局部内容拆 references/ 到步现读（压缩后截断线内自洽）', risk: 'low' });
  }
  dim.findings = oversized.length > 0
    ? [`超 ${INJECTION_BUDGET_BYTES} 字节压缩截断线（超线内容压缩后对 agent 不可见，纪律静默丢失）：${oversized.join('、')}`]
    : [`常驻注入面在预算内（扫描 ${scanned} 个面，最大 ${maxSeen.rel} ${(maxSeen.size / 1024).toFixed(1)}KB / 预算 20KB）`];
  return oversized.length === 0
    ? { ...dim, pass: true, severity: CHECK_SEVERITY.PASSED }
    : { ...dim, pass: false, severity: CHECK_SEVERITY.WARNING };
}

// ── Agent 指引版本新鲜度（2026-12-24-agent-instructions-refresh）──────────────────
// 动机：指引只在 init 时写入，npm 升级后无发现点——消费仓 AGENTS.md 停在旧版缺 micro 选道行，
// 用户原话「走极简变更」时 Agent 看不到 --micro。WARN 只读；修复动作给专用刷新命令
// （init --refresh-instructions：全入口刷新——AGENTS.md 节级合并 / CLAUDE.md 旧完整态迁移 / skills / 命令卡，
// 同目录备份，仓特定节与手改保留，不触发安装副作用）。2026-12-24-instruction-capability-sync 起按清单
// 逐入口（深档：skills/卡 sha 先行，手改优先于过期）。
/**
 * 指引新鲜度检测（只读 WARN）：AGENTS.md / CLAUDE.md 头注释版本、各在场落点 skills 的 SKILL.md 锚、带锚卡版本 vs 当前包版本。
 * outdated / unanchored（skills 无锚）/ legacy-full（CLAUDE.md 旧完整态无独占行 @AGENTS.md）→ WARNING + 修复动作；
 * modified（手改）→ 列入 findings 供人工核对（不算过期）；全部当前 → PASSED；无指引文件（非 init 仓）→ 跳过不误报。
 */
export function detectInstructionFreshness(cwd) {
  const dim = { name: 'instruction_freshness', label: 'Agent 指引版本新鲜度', safe_actions: [] };
  let r;
  try {
    r = checkInstructionFreshness({ projectDir: cwd, currentVersion: getVersion(), deep: true });
  } catch (e) {
    return { ...dim, pass: false, severity: CHECK_SEVERITY.WARNING, findings: [`指引版本检查异常：${(e && e.message) || e}`] };
  }
  const present = r.entries.filter((e) => e.exists);
  if (present.length === 0) {
    return { ...dim, pass: true, severity: null, findings: ['无 AGENTS.md / CLAUDE.md 指引（非 init 仓或未安装，跳过）'] };
  }
  const findings = [];
  for (const e of r.entries) {
    if (e.state === 'outdated') findings.push(`${e.file} 指引头版本 v${e.existingVersion}（当前 CLI v${e.currentVersion}）——可能缺少新版指引能力（如 micro 极简变更选道）`);
    else if (e.state === 'legacy-full') findings.push(`${e.file} 为旧版完整态（v${e.existingVersion}，无 @AGENTS.md 导入）——Claude Code 读不到 AGENTS.md 单源`);
    else if (e.state === 'unanchored') findings.push(`${e.file} 无版本锚（旧版 init 复制件）——刷新后进入三态幂等`);
    else if (e.state === 'modified') findings.push(`${e.file} 正文与锚记录不符（用户手改）——刷新会跳过并保留改动，--force-cards 才覆盖`);
    else if (e.state === 'unmarked') findings.push(`${e.file} 无 SillySpec 版本标记（用户自有指引；重跑 init 会追加受管段）`);
  }
  if (!r.outdated) {
    return { ...dim, pass: true, severity: CHECK_SEVERITY.PASSED, findings: [`指引版本与当前 CLI 一致（v${getVersion()}）${findings.length > 0 ? '；' + findings.join('；') : ''}`] };
  }
  dim.safe_actions.push({ action: 'sillyspec init --refresh-instructions（全入口刷新：AGENTS.md 节级合并 / CLAUDE.md 旧完整态自动迁移为指针 / skills / 命令卡；同目录自动备份；仓特定节与手改保留；不触发安装副作用；加 --prune-retired 清理退役件）', risk: 'low' });
  dim.findings = findings;
  return { ...dim, pass: false, severity: CHECK_SEVERITY.WARNING };
}

/**
 * worktree 健康（FR-02）：复用 WorktreeManager.doctor()（薄适配不重复探测——设计审查附加
 * gap 修正）+ sillyspec/* 残留分支对账（vs changes/ 活跃目录）。锚定主仓根
 * .sillyspec/.runtime/worktrees（worktree.js:24——勿用 runtimeRoot，平台模式分离只影响
 * execute-runs 族）。
 */
// ── 2026-11-09-archive-landing-visibility FR-02：归档提交残留（半归档半态）──────────
// 动机（multi-agent-platform 仓 2026-11-09 三变更实证）：flow done 归档子步把归档件
// 补暂存后由 agent 手工提交（设计内交接，共享仓竞态 + hook 纪律）——交接被漏时归档件
// 滞留共享暂存区（pull/清理/index 手术可丢），且 flow done 输出已翻篇无从发现。本检查
// 只读兜底：暂存区条目（src/dst 任一侧）落在 changes/<名>/ 或 changes/archive/<名>/
// 且该变更未落 HEAD 树 → WARNING + 修复命令。复用 archiveLandedInHeadTree 判定；
// 含他人半归档残留（complete-handlers othersResidual 只在归档时刻可见，此处常驻可见）。
export function detectArchiveCommitResidue(cwd) {
  const base = { name: 'archive_commit_residue', label: '归档提交残留（staged 未落库）', safe_actions: [] }
  try {
    // 非 git 仓显式判定（gitQuiet 失败不抛错而是空返回，靠 catch 抓不到非仓态）。
    const insideRepo = String(gitQuiet(cwd, ['rev-parse', '--is-inside-work-tree']) || '').trim()
    if (insideRepo !== 'true') {
      return { ...base, findings: ['非 git 仓（或 git 不可用）——skipped'], pass: true, severity: null, skipped: true }
    }
    const stagedRaw = String(gitQuiet(cwd, ['diff', '--cached', '--name-status']) || '')
    if (!stagedRaw.trim()) {
      return { ...base, findings: ['暂存区无归档相关条目'], pass: true, severity: CHECK_SEVERITY.PASSED }
    }
    const headTreeFiles = String(gitQuiet(cwd, ['ls-tree', '-r', '--name-only', 'HEAD']) || '')
    const owners = new Set()
    // 解析口径对齐 resolveArchiveCommitPathspecs（--name-status：R 行 src<TAB>dst
    // 两格、A/M/D 单格——TAB 分隔逐格取，勿用 porcelain 的 ' -> ' 形态）。
    // 只认**归档侧**条目（archive/<名>/）：仅活跃侧 changes/<名>/ 的暂存是进行中
    // 工作的常态，不算半归档（评审 F1：混收会把「从未归档的活跃变更」误报成
    // 归档残留且修复命令含不存在的 archive 侧 pathspec）。
    for (const line of stagedRaw.split('\n')) {
      if (!line.trim()) continue
      for (const cell of line.split('\t').slice(1)) {
        const raw = cell.trim().replace(/^"|"$/g, '')
        if (!raw) continue
        const m = /^\.sillyspec\/changes\/archive\/([^/]+)\//.exec(raw)
        if (m && m[1] !== 'archive') owners.add(m[1])
      }
    }
    const residue = []
    for (const owner of owners) {
      if (!archiveLandedInHeadTree({ headTreeFiles, changeName: owner })) residue.push(owner)
    }
    if (residue.length === 0) {
      return { ...base, findings: ['暂存区归档相关条目均已落 HEAD（无半归档残留）'], pass: true, severity: CHECK_SEVERITY.PASSED }
    }
    const findings = residue.map((owner) =>
      `半归档残留：变更 ${owner} 的归档条目已进暂存区但 HEAD 树无 archive/${owner}/——pull/清理/index 手术会丢归档件`,
    )
    base.safe_actions.push({
      action: residue.map((owner) =>
        `git commit -m "chore(archive): ${owner} 归档留档" -- .sillyspec/changes/${owner} .sillyspec/changes/archive/${owner}`,
      ).join(' ; '),
      risk: 'low',
    })
    return { ...base, findings, pass: false, severity: CHECK_SEVERITY.WARNING }
  } catch (e) {
    return { ...base, findings: [`探测降级（git 不可用或非仓库：${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

// ── 2026-11-27-changes-dir-platform-default FR-04：doc_tracking 迁移指引（advisory）─────────
// 存量入库仓（HEAD 树含 .sillyspec/changes/）升级后 doc_tracking 缺省=platform（不入库）——
// epilogue 形态翻转、归档件不再自动暂存。依赖「🚨+commit 命令」做归档提交的存量仓需要显式
// 声明 repo 才保持原行为——本检查只读提示该迁移点（R-01 缓解通道），不阻断。
export function detectDocTrackingMigration(cwd) {
  const base = { name: 'doc_tracking_migration', label: '变更文档跟踪策略迁移指引', safe_actions: [] }
  try {
    const insideRepo = String(gitQuiet(cwd, ['rev-parse', '--is-inside-work-tree']) || '').trim()
    if (insideRepo !== 'true') {
      return { ...base, findings: ['非 git 仓（或 git 不可用）——skipped'], pass: true, severity: null, skipped: true }
    }
    const cfg = readDocTrackingFromRepo(cwd)
    if (cfg.explicit) {
      return { ...base, findings: [`已显式声明 changes.doc_tracking=${cfg.value}（行为按声明生效）`], pass: true, severity: CHECK_SEVERITY.PASSED }
    }
    const headTree = String(gitQuiet(cwd, ['ls-tree', '-r', '--name-only', 'HEAD']) || '')
    const hasLegacy = headTree.split('\n').some((l) => l.trim().replace(/\\/g, '/').startsWith('.sillyspec/changes/'))
    if (!hasLegacy) {
      return { ...base, findings: ['HEAD 树无 .sillyspec/changes/ 存量——新默认（platform 不入库）即正确形态'], pass: true, severity: CHECK_SEVERITY.PASSED }
    }
    return {
      ...base,
      findings: [
        `HEAD 树含 .sillyspec/changes/ 存量（${cfg.value === DOC_TRACKING_DEFAULT ? '缺省' : `当前生效 ${cfg.value}`}）且 changes.doc_tracking 未显式声明——缺省 platform=变更文档不入库（收口不再提示归档提交命令、归档件不自动暂存）。若想保持「文档随提交入库」原行为，请在 .sillyspec/local.yaml 显式声明 changes.doc_tracking: repo`,
      ],
      pass: true,
      severity: CHECK_SEVERITY.PASSED,
      safe_actions: [{ action: `在 .sillyspec/local.yaml 末尾追加两行（收口评审 P2：echo \\n 跨 shell 不解释，给编辑指引不给命令——跨平台）：「changes:」与「  doc_tracking: repo」——存量入库仓保持原行为`, risk: 'low' }],
    }
  } catch (e) {
    return { ...base, findings: [`探测降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

export function detectWorktreeHealth(cwd) {
  const base = { name: 'worktree_health', label: 'worktree 隔离健康', safe_actions: [] }
  try {
    const { WorktreeManager } = require_wtm()
    const wm = new WorktreeManager(cwd)
    const r = wm.doctor(cwd)
    const findings = []
    for (const iss of r.issues || []) findings.push(`worktree: ${typeof iss === 'string' ? iss : JSON.stringify(iss)}`)
    // 残留分支对账（sillyspec/* vs 活跃变更目录）
    try {
      const branches = gitQuiet(cwd, ['branch', '--list', 'sillyspec/*']) || ''
      const activeDirs = new Set()
      // 活跃变更目录锚定主仓根（审查 B-01：worktree 内 cwd/.sillyspec/changes 只含 archive——
      // 活跃变更不入 git；git common-dir 反推主仓根，失败回退 cwd）
      let mainRoot = cwd
      try {
        const commonDir = gitQuiet(cwd, ['rev-parse', '--git-common-dir'])
        if (commonDir) mainRoot = resolve(dirname(resolve(cwd, String(commonDir).trim())))
      } catch { /* 回退 cwd */ }
      const changesDir = join(mainRoot, '.sillyspec', 'changes')
      if (existsSync(changesDir)) {
        for (const d of readdirSync(changesDir)) {
          if (!d.startsWith('archive')) activeDirs.add(d)
        }
      }
      for (const line of branches.split('\n')) {
        // 剥 */+ 两前缀（审查 B-01：+ 是 worktree checkout 中标记，未剥致分支名与删除命令双重语法坏）
        const b = line.trim().replace(/^[*+][ ]*/, '').replace(/^sillyspec\//, '')
        if (b && !activeDirs.has(b)) findings.push(`残留分支 sillyspec/${b}（变更已归档/删除）——git branch -d sillyspec/${b} 或 sillyspec worktree cleanup`)
      }
    } catch { /* 分支读失败跳过该子项 */ }
    return findings.length === 0
      ? { ...base, findings: ['worktree 与会话目录健康'], pass: true, severity: CHECK_SEVERITY.PASSED }
      : { ...base, findings, pass: false, severity: CHECK_SEVERITY.WARNING }
  } catch (e) {
    return { ...base, findings: [`探测降级（git 不可用或非仓库：${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

/**
 * 跨仓 worktree 注册健康（坑 cross-wt-ghost-metadata 缺口③，fire-equipment 2026-10-10 实证）：
 * 跨仓仓 .git/worktrees/ 里「目录已删、注册残留」的幽灵注册对 cleanup/归档链天然隐身
 * （meta.json 随目录同亡，主仓侧任何清单都寻址不到）——从 local.yaml repos 注册表各仓的
 * 注册面反扫是唯一可见面。只读 fail-soft：无 local.yaml / 无 repos 段 / git 不可达 →
 * skipped 注记不判红（可选能力缺失不是病）；发现幽灵 → WARNING + doctor 动作指引。
 */
export function detectCrossWorktreeHealth(cwd) {
  const base = { name: 'cross_worktree_health', label: '跨仓 worktree 注册健康', safe_actions: [] }
  try {
    if (!existsSync(join(cwd, '.sillyspec', 'local.yaml'))) {
      return { ...base, findings: ['无 local.yaml（无跨仓注册表）——skipped'], pass: true, severity: null, skipped: true }
    }
    const { scanCrossWorktreeGhosts } = require_wtc()
    const scan = scanCrossWorktreeGhosts(cwd)
    if (scan.repos.length === 0) {
      return { ...base, findings: ['local.yaml 无 repos: 段（无跨仓仓）——skipped'], pass: true, severity: null, skipped: true }
    }
    const findings = [`已扫 ${scan.repos.length} 个跨仓仓注册面（worktree list 对照实体目录）`]
    for (const g of scan.ghosts) {
      findings.push(
        `跨仓 ${g.repoKey} 幽灵 worktree 注册：${g.worktreePath}（目录不存在${g.locked ? `；条目 locked——prune 静默跳过，需先 git -C ${g.repoRoot} worktree unlock ${g.worktreePath}` : ''}）`,
      )
    }
    for (const e of scan.errors) findings.push(`跨仓 ${e.repoKey} 注册面不可达：${e.error}`)
    if (scan.ghosts.length > 0) {
      base.safe_actions.push({ action: 'sillyspec doctor --prune-cross-worktrees（默认 dry-run 预览，--confirm 执行 prune；locked 条目需先手动 unlock）', risk: 'low' })
      return { ...base, findings, pass: false, severity: CHECK_SEVERITY.WARNING }
    }
    if (scan.errors.length > 0) return { ...base, findings, pass: false, severity: CHECK_SEVERITY.WARNING }
    return { ...base, findings, pass: true, severity: CHECK_SEVERITY.PASSED }
  } catch (e) {
    return { ...base, findings: [`探测降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

/**
 * 构建环境（FR-02）：node 版本 vs package.json engines.node（^/>=/= 前缀简化比较，
 * 复杂区间 unknown 不判红）+ 包管理器存在性。无 package.json → skipped 注记。
 */
export function detectBuildEnv(cwd) {
  const base = { name: 'build_env', label: '构建环境', safe_actions: [] }
  try {
    const pkgPath = join(cwd, 'package.json')
    if (!existsSync(pkgPath)) return { ...base, findings: ['无 package.json（非 Node 项目）——skipped'], pass: true, severity: null, skipped: true }
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    const findings = []
    const want = pkg.engines && pkg.engines.node
    if (want) {
      const cur = process.version.replace(/^v/, '')
      const m = String(want).match(/^(\^|>=|=)?\s*(\d+)\.?(\d+)?\.?(\d+)?/)
      if (m) {
        const [_, op, a, b, c] = m
        const w = [Number(a), Number(b || 0), Number(c || 0)]
        const cu = cur.split('.').map(Number)
        const ge = cu[0] > w[0] || (cu[0] === w[0] && (cu[1] > w[1] || (cu[1] === w[1] && cu[2] >= w[2])))
        const ok = op === '^' ? (cu[0] === w[0] && ge) : ge
        if (!ok) findings.push(`node ${process.version} 不满足 engines.node ${want}`)
      } else {
        findings.push(`engines.node 区间复杂（${want}）——unknown 不判红`)
      }
    }
    // 包管理器
    const pm = (pkg.packageManager || '').split('@')[0]
      || (existsSync(join(cwd, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(join(cwd, 'yarn.lock')) ? 'yarn' : 'npm')
    findings.push(`node ${process.version} / 包管理器 ${pm}${pkg.packageManager ? `（packageManager 锁定）` : '（lockfile 推断）'}`)
    return findings.some(f => f.includes('不满足'))
      ? { ...base, findings, pass: false, severity: CHECK_SEVERITY.WARNING }
      : { ...base, findings, pass: true, severity: CHECK_SEVERITY.PASSED }
  } catch (e) {
    return { ...base, findings: [`探测降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

/**
 * MCP 端点配置在场性（FR-02）：项目级 .mcp.json / .cursor/mcp.json 查 Context7/grep.app
 * 键——零网络请求。无配置 → skipped 注记（不判红——MCP 是可选增强）。
 */
export function detectMcpEndpoints(cwd) {
  const base = { name: 'mcp_endpoints', label: 'MCP 端点配置', safe_actions: [] }
  try {
    const candidates = [join(cwd, '.mcp.json'), join(cwd, '.cursor', 'mcp.json')]
    const found = candidates.find(p => existsSync(p))
    if (!found) return { ...base, findings: ['无项目级 MCP 配置（.mcp.json/.cursor/mcp.json）——可选增强，skipped'], pass: true, severity: null, skipped: true }
    const text = readFileSync(found, 'utf8')
    const findings = [`配置文件：${relative(cwd, found)}`]
    for (const key of ['context7', 'grep.app', 'grepapp']) {
      if (text.toLowerCase().includes(key)) findings.push(`${key} 端点已配置 ✅`)
    }
    return { ...base, findings, pass: true, severity: CHECK_SEVERITY.PASSED }
  } catch (e) {
    return { ...base, findings: [`探测降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

/**
 * 模块文档健康（2026-09-09-doctor-noai 审查 B-02 补维，FR-01 step1 承诺）：
 * _module-map.yaml 的 needs_review=true 清单（卡缺失/精确校验归 modules rebuild/status）。
 * 只读 fail-soft。
 */
export function detectModuleDocHealth(cwd) {
  const base = { name: 'module_doc_health', label: '模块文档健康', safe_actions: [] }
  try {
    let mapText = null
    const docsDir = join(cwd, '.sillyspec', 'docs')
    if (existsSync(docsDir)) {
      for (const d of readdirSync(docsDir)) {
        const cand = join(docsDir, d, 'modules', '_module-map.yaml')
        if (existsSync(cand)) { mapText = readFileSync(cand, 'utf8'); break }
      }
    }
    if (!mapText) return { ...base, findings: ['无 _module-map.yaml（未 scan）——skipped'], pass: true, severity: null, skipped: true }
    const findings = []
    // needs_review 清单（模块块内 needs_review: true）
    // \\w 是「字面反斜杠+w」——永不分割，整文件当一块只查首个模块（ql-20260911-029）
    const blocks = mapText.split(/\n(?=  \w)/)
    for (const blk of blocks) {
      const idM = blk.match(/^  ([\w.-]+):/)
      if (idM && /needs_review:\s*true/.test(blk)) {
        const reasons = (blk.match(/review_reasons:\s*\[([^\]]*)\]/) || [])[1] || ''
        findings.push(`${idM[1]} needs_review=true${reasons ? `（${reasons.trim()}）` : ''}——按卡指引复核`)
      }
    }
    return findings.length === 0
      ? { ...base, findings: ['模块卡 needs_review 清零'], pass: true, severity: CHECK_SEVERITY.PASSED }
      : { ...base, findings, pass: false, severity: CHECK_SEVERITY.WARNING }
  } catch (e) {
    return { ...base, findings: [`探测降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

/**
 * 决策版本漂移（审查 B-02 补维）：knowledge/decisions/ 条目计数 + 提示精确复核链归属
 * （behind 精确计算归 verify evidence-auto / docs-check 决策规则族——此处只做在场概览）。
 * 只读 fail-soft。
 */
export function detectDecisionDrift(cwd) {
  const base = { name: 'decision_drift', label: '决策版本漂移', safe_actions: [] }
  try {
    const decDir = join(cwd, '.sillyspec', 'knowledge', 'decisions')
    if (!existsSync(decDir)) return { ...base, findings: ['无 knowledge/decisions/——skipped'], pass: true, severity: null, skipped: true }
    let count = 0
    for (const f of readdirSync(decDir)) {
      if (!f.endsWith('.md')) continue
      // 双形态计数（2026-10-14-decision-global-id-epoch）：局部 D-011@v1 与全局 D-<域>-042@v1；
      // 旧正则 @\d+ 漏 @v 前缀恒零——随本单修正
      count += (readFileSync(join(decDir, f), 'utf8').match(new RegExp(buildDecisionSectionRegex().source, 'gm')) || []).length // 双形态尾段 + 结束边界（knowledge-id 单一源；哈希尾条目不再隐身）
    }
    return { ...base, findings: [`decisions 库 ${count} 条（behind 精确复核在 verify evidence-auto 与 docs-check 决策规则族）`], pass: true, severity: CHECK_SEVERITY.PASSED }
  } catch (e) {
    return { ...base, findings: [`探测降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

/**
 * apply-manifest 漂移检测（task-03 / FR-04 / D-005@v1，2026-09-14-apply-conflict-hardening）。
 *
 * 背景：apply 落地的交付文件可被并行会话的工作区级 git 操作（restore/clean 类）冲掉
 * （troubleshooting §64），apply 成功尾声由 writeApplyManifest 落 apply-manifest.json
 * 指纹（文件→sha256），本检查消费该指纹做 apply 后丢失/篡改检测。
 *
 * 扫描面（R-03 对齐）：活跃 changes/<变更目录>/apply-manifest.json ∪ 归档
 * changes/archive/<变更目录>/apply-manifest.json 两目录 glob 统一收集（目录移动即换
 * 扫描桶，manifest 自身 change
 * 字段仅作显示名），按 appliedAt 降序取前 5。
 *
 * 哈希口径（design 接口定义定案）：manifest 的 sha256 = staged blob 内容（LF 规范态）。
 * staged 态 = git show :<path> 内容直接 sha256（与写侧天然同基）；worktree 态 =
 * readFile 后 CRLF→LF 归一（latin1 往返保字节）再算——防 autocrlf=true 工作区 CRLF
 * 与 blob LF 恒异误报。git blob hash 是 sha1，与指纹 sha256 异构不可直比，故两态均
 * 自算内容 sha256。approx:true 条目（写侧 staged 不可用、指纹取自磁盘的 fail-open 面）
 * 跳过 staged 比对——指纹基不是 staged，比了必然误报。
 *
 * 三分支判定（advisory / WARNING，不阻断 doctor 既有退出码语义）：
 *   ①worktree≠manifest → 落盘面漂移（丢失/被改）；②staged≠manifest → 暂存面漂移
 *   （index 被动过）；③盘上与暂存区皆无 → 丢失。
 * 单文件/单 manifest 异常 fail-open 跳过（坏一个文件不炸整个 doctor）；无 manifest
 * 零告警（skipped）；doctor 只读不写。
 */
function detectApplyManifestDrift(cwd, specDir) {
  const base = { name: 'apply_manifest_drift', label: 'apply 交付指纹漂移', safe_actions: [] }
  try {
    if (!specDir) {
      return { ...base, findings: ['无权威 spec 目录，跳过 apply 指纹面——skipped'], pass: true, severity: null, skipped: true }
    }
    // 两桶 glob 收集：活跃 changes/ + 归档 changes/archive/
    const manifests = []
    let malformed = 0
    const buckets = [join(specDir, 'changes')]
    for (const bucket of buckets) {
      if (!existsSync(bucket)) continue
      // 归档桶（R-03：归档后补 apply 的 manifest 写在 archive/ 下，一并入扫描面）
      const scanDirs = [{ dir: bucket, skip: 'archive' }]
      const archiveDir = join(bucket, 'archive')
      if (existsSync(archiveDir)) scanDirs.push({ dir: archiveDir, skip: null })
      for (const { dir, skip } of scanDirs) {
        let entries
        try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
        for (const e of entries) {
          if (!e.isDirectory() || (skip && e.name === skip)) continue
          const manifestPath = join(dir, e.name, 'apply-manifest.json')
          if (!existsSync(manifestPath)) continue
          try {
            const m = JSON.parse(readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''))
            if (!m || !Array.isArray(m.files)) { malformed++; continue }
            manifests.push({ dirName: e.name, change: typeof m.change === 'string' && m.change ? m.change : e.name, appliedAt: m.appliedAt, files: m.files })
          } catch { malformed++; continue } // 单 manifest 坏（JSON/形状）→ fail-open 跳过
        }
      }
    }
    if (manifests.length === 0) {
      const findings = ['无 apply-manifest.json（无 apply 指纹面）——skipped']
      if (malformed > 0) findings.push(`${malformed} 份 manifest 不可解析已跳过`)
      return { ...base, findings, pass: true, severity: null, skipped: true }
    }
    // appliedAt 降序取前 5（最新 apply 优先；不可解析时间戳沉底）
    manifests.sort((a, b) => (Date.parse(b.appliedAt) || 0) - (Date.parse(a.appliedAt) || 0))
    const scanned = manifests.slice(0, 5)
    const findings = []
    let checked = 0
    // ── staged 态批量预取（2026-10-21-protocol-tax task-07 / FR-07）──
    // 旧实现逐文件 `git show :<path>`（最近 5 份 manifest × 全部文件逐个 spawn，Windows 税
    // 可观）；单次 `git cat-file --batch` 按输入序回流等价替换。miss=null=未暂存，与旧
    // gitQuiet null 同语义；整批失败空表全 miss（不洗白：暂存面查不到就当未暂存处理）。
    const stagedEntries = []
    for (const m of scanned) {
      for (const ent of m.files) {
        if (ent && typeof ent.path === 'string' && typeof ent.sha256 === 'string') stagedEntries.push(ent)
      }
    }
    const stagedMap = batchStageBlobSha256(cwd, stagedEntries.map((e) => e.path))
    for (const m of scanned) {
      for (const ent of m.files) {
        if (!ent || typeof ent.path !== 'string' || typeof ent.sha256 !== 'string') continue // 坏条目跳过
        checked++
        const short = (h) => (h || '').slice(0, 8)
        // worktree 态：readFile 后 CRLF→LF 归一（latin1 往返保字节，防 autocrlf 误报）
        let worktreeHash = null
        try {
          const raw = readFileSync(join(cwd, ent.path))
          worktreeHash = createHash('sha256')
            .update(Buffer.from(raw.toString('latin1').replace(/\r\n/g, '\n'), 'latin1'))
            .digest('hex')
        } catch { /* 盘上无 → 丢失分支候选 */ }
        // staged 态：查批量预取表（task-07；staged blob 即 LF 规范态，与写侧同基）
        const stagedHash = stagedMap.get(ent.path) ?? null
        const tag = `${m.change}×${ent.path}`
        if (worktreeHash === null && stagedHash === null) {
          findings.push(`${tag} 丢失（盘上与暂存区皆无；期望 ${short(ent.sha256)}）`)
          continue
        }
        if (worktreeHash !== null && worktreeHash !== ent.sha256) {
          findings.push(`${tag} 落盘面漂移（期望 ${short(ent.sha256)} 实际 ${short(worktreeHash)}）`)
        }
        if (!ent.approx && stagedHash !== null && stagedHash !== ent.sha256) {
          findings.push(`${tag} 暂存面漂移（期望 ${short(ent.sha256)} 实际 ${short(stagedHash)}）`)
        }
      }
    }
    if (malformed > 0) findings.push(`${malformed} 份 manifest 不可解析已跳过`)
    if (findings.length === 0) {
      return { ...base, findings: [`apply 指纹面一致（最近 ${scanned.length} 份 manifest × ${checked} 文件零漂移）`], pass: true, severity: CHECK_SEVERITY.PASSED }
    }
    return {
      ...base,
      findings,
      pass: false,
      severity: CHECK_SEVERITY.WARNING,
      safe_actions: [{
        dimension: 'apply_manifest_drift',
        action: 'inspect_drifted_files',
        risk: 'manual_edit',
        rationale: 'apply 落地文件与指纹不符（丢失/被改/暂存区被动过）',
        next_step: '对照 worktree（唯一可信源）逐文件判定直拷/手并，落地后立即 git add -- <files> 提交锁定',
      }],
    }
  } catch (e) {
    return { ...base, findings: [`探测降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

// ══ 2026-09-15-tax-governance（task-02）：自维护税面 self_maintenance_tax（FR-03）══

/** 税重阈值：单变更累计 total ≥3 记 WARNING（X-07 刻意拉状态——税重提示本就该拉状态） */
const TAX_HEAVY_TOTAL = 3;
/** 聚合窗口：近 90 天（archivedAt 口径；无 archivedAt = 变更未归档、摩擦是当前进行时，计入窗口） */
const TAX_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;
/** 近窗口聚合展示条数 */
const TAX_TOP_N = 5;
/** 类型→中文标签（与 friction-tally.js FRICTION_LABELS 同枚举同序，此处本地复制不动其文件） */
const TAX_TYPE_LABELS = [['gate_rollback', 'gate 回滚'], ['verify_run_failed', '验证失败'], ['review_rejected', '审查打回']];

/**
 * 自维护税面（FR-03，只读）：「哪个变更税重」从回忆变成可查数据。
 *   ① 活跃变更非零 tally 列示（runtimeRoot 下 friction-tally-*.json——archive 收尾 consume 清零
 *      后仍非零 = 有未消费的进行中摩擦）：纯信息不拉状态；
 *   ② 台账聚合（friction-ledger.json）：近 90 天 total top5 + 累计总量：纯信息不拉状态；
 *   ③ 仅单变更 total≥3 记 WARNING（X-07 刻意——detail 注明评估机制群简化/退役）；
 *   ④ 台账缺失渲染「无台账数据（首次归档后生成）」不告警。
 * severity 语义（Grill X-07）：聚合/列示 detail 走 pass:true，只有税重 WARNING 会拉低
 * overall_status（formatDoctorJson 按 severity 计 warning）。runtimeRoot 与写入侧同源走
 * resolveRuntimeRoot（X-08 平台模式防分裂，pointer.runtimeRoot 优先、同 gcUnstampedExecuteRuns
 * 的 existsSync 前置门）。探测只读、全程 fail-soft 降级 skipped。
 */
export function detectSelfMaintenanceTax(cwd, authoritySpecDir) {
  const base = { name: 'self_maintenance_tax', label: '自维护税面（摩擦信号台账）', safe_actions: [] };
  try {
    const pointer = resolvePointer(cwd);
    const runtimeRoot = resolveRuntimeRoot(
      { runtimeRoot: pointer.present && pointer.runtimeRoot && existsSync(pointer.runtimeRoot) ? pointer.runtimeRoot : null },
      authoritySpecDir || join(cwd, '.sillyspec'),
    );
    const findings = [];
    const warnings = [];

    // ① 活跃非零 tally 列示（events:{type:{count,lastAt}}，X-10 结构）
    // 2026-10-18 布局分层：tally 落 state/；根目录扫描保留旧布局兜底（入口迁移收敛后恒空）
    try {
      const tallyDirs = [join(runtimeRoot, 'state'), runtimeRoot]
      for (const tallyDir of tallyDirs) {
      for (const f of (() => { try { return readdirSync(tallyDir) } catch { return [] } })()) {
        const m = f.match(/^friction-tally-(.+)\.json$/);
        if (!m) continue;
        let tally = null;
        try { tally = JSON.parse(readFileSync(join(tallyDir, f), 'utf8')); } catch { continue; }
        const events = tally && typeof tally === 'object' && tally.events && typeof tally.events === 'object' && !Array.isArray(tally.events) ? tally.events : {};
        const segs = [];
        let total = 0;
        let lastAt = '';
        for (const [type, label] of TAX_TYPE_LABELS) {
          const n = Number(events[type] && events[type].count);
          if (!Number.isFinite(n) || n <= 0) continue;
          segs.push(`${label} ${n}`);
          total += n;
          const la = events[type] && typeof events[type].lastAt === 'string' ? events[type].lastAt : '';
          if (la > lastAt) lastAt = la;
        }
        if (total <= 0) continue;
        findings.push(`活跃摩擦：${m[1]}（${segs.join('、')}${lastAt ? `，最近 ${lastAt}` : ''}）`);
        if (total >= TAX_HEAVY_TOTAL) warnings.push(`税重——评估该机制群简化/退役（对照其 decisions 退役判据）：${m[1]}（活跃 total ${total}）`);
      }
      }
    } catch { /* runtimeRoot 不可读 → 无活跃数据，不误报 */ }

    // ② 台账聚合（近 90 天 top5 + 累计总量）；④ 缺失渲染提示不告警
    const ledger = readFrictionLedger(runtimeRoot);
    if (ledger.length === 0) {
      findings.push('无台账数据（首次归档后生成）');
    } else {
      const grandTotal = ledger.reduce((s, e) => s + (Number.isFinite(Number(e.total)) ? Number(e.total) : 0), 0);
      findings.push(`台账累计：${ledger.length} 个变更 / 总摩擦 ${grandTotal} 次`);
      const now = Date.now();
      const recent = ledger.filter((e) => {
        if (typeof e.archivedAt !== 'string' || !e.archivedAt) return true; // 未归档 = 当前进行时
        const t = Date.parse(e.archivedAt);
        return Number.isFinite(t) && now - t <= TAX_WINDOW_MS;
      });
      if (recent.length === 0) {
        findings.push('近 90 天无台账条目');
      } else {
        const top = [...recent]
          .sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0))
          .slice(0, TAX_TOP_N)
          .map((e) => `${e.change}(${Number(e.total) || 0})`);
        findings.push(`近 90 天税重 top${top.length}：${top.join('、')}`);
      }
      for (const e of ledger) {
        if ((Number(e.total) || 0) >= TAX_HEAVY_TOTAL) {
          warnings.push(`税重——评估该机制群简化/退役（对照其 decisions 退役判据）：${e.change}（total ${Number(e.total) || 0}）`);
        }
      }
    }

    if (warnings.length > 0) {
      return { ...base, findings: [...warnings, ...findings], pass: false, severity: CHECK_SEVERITY.WARNING };
    }
    return { ...base, findings, pass: true, severity: CHECK_SEVERITY.PASSED };
  } catch (e) {
    return { ...base, findings: [`探测降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true };
  }
}

/**
 * D14 归档完整性重扫（archive_integrity，2026-09-17 OpenSpec validate --archived 对标）。
 *
 * 为什么需要：归档前的完成门禁很严（review.json 驱动勾选 / Wave 断言 / verify 对账），
 * 但目录搬进 changes/archive/ 后**没有任何机制回头看**——手工挪目录绕流程的自愈只在
 * 下次 CLI 触碰时生效，归档后手改 tasks.md / 删 plan.md 无人发现。本维度补事后重扫：
 *   ① 任务 checkbox 全勾（tasks.md 优先，回退 plan.md——读侧兼容同 D5/progress 口径；
 *      归档后 runtime 工件已 prune，review.json 不可用，checkbox 是归档目录里唯一持久的完成面）
 *   ② plan.md 在场（archive 自愈 findAlreadyArchivedDir 的基准文件）
 *   ③ 注册表文件存在但读不了 → finding（OpenSpec #205 教训：读不了 ≠ 没任务，
 *      检查不许在什么都没看的情况下静默通过）
 * 语义：WARNING advisory 不阻断、只读无修复（钩子/门禁挂载是后续独立策略裁决）；
 * 无 archive 目录 / 无 task 行 → pass（无任务视为完备，同 OpenSpec "nothing to complete"）。
 */
export function detectArchiveIntegrity(cwd, authoritySpecDir) {
  const base = { name: 'archive_integrity', label: '归档完整性重扫', safe_actions: [] };
  if (!authoritySpecDir) {
    return { ...base, pass: true, severity: null, findings: ['无权威 specDir，跳过'] };
  }
  const archiveDir = join(authoritySpecDir, 'changes', 'archive');
  if (!existsSync(archiveDir)) {
    return { ...base, pass: true, severity: null, findings: ['无 changes/archive 目录（未归档/新仓），跳过'] };
  }
  let entries;
  try {
    entries = readdirSync(archiveDir, { withFileTypes: true });
  } catch (e) {
    return { ...base, pass: false, severity: CHECK_SEVERITY.WARNING, findings: [`changes/archive 目录不可读（${e?.message || e}）——人工排查，不静默跳过`] };
  }
  const names = entries
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name)
    .sort();
  if (names.length === 0) {
    return { ...base, pass: true, severity: null, findings: ['changes/archive 为空（无已归档变更）'], archive_count: 0, offenders: [] };
  }
  // 幽灵复活检测（坑 archived-change-resurrect-by-merge，2026-10-10 实证：远端 merge 把
  // 已归档变更的旧四件套带回活跃路径，run <stage> 自动注册幽灵行并推上平台）：活跃目录与
  // 归档同名并存 = 高危形态。doctor 只报不治（勿建议 align——会给幽灵补 execute 戳）。
  const activeChangesDir = join(authoritySpecDir, 'changes');
  const resurrected = names.filter((name) => existsSync(join(activeChangesDir, name)));
  if (resurrected.length > 0) {
    return {
      ...base,
      pass: false,
      severity: CHECK_SEVERITY.FAILED,
      findings: [
        `活跃目录与归档同名并存（${resurrected.length} 个）：${resurrected.join('、')}——疑似 merge 带回的幽灵复活（run 命令已拒绝对其注册）`,
        '处置（先递归 diff 活跃 vs 归档确认归档侧为超集零信息损失）：认归档则 git rm -r 活跃目录提交；确要重开则换新变更名',
        '勿用 --align-execute-progress（会给幽灵目录补 execute 戳）',
      ],
      archive_count: names.length,
      resurrected,
      offenders: [],
    };
  }
  const offenders = [];
  // ── 锚点批量预检（2026-10-21-protocol-tax task-07 / FR-07）──
  // 旧实现主循环内逐 SHA 起 `git cat-file -e`（消费仓 681 归档 × ≤2 SHA × Windows 单 spawn
  // ~130ms ≈ 25s+，doctor 实测 41.8s 的 70% 在此）。改为循环前收集全量 40-hex SHA、单次
  // `git cat-file --batch-check` 判存，主循环 anchorOk 查表。等价性：missing/探针失败 =
  // 旧 safeGit error → 均按不可解析=悬空同向 fail；change-patch.json 缺失/不可解析 →
  // 两版同样不计锚点欠账（主循环 catch 语义原样）。
  const anchorShas = new Set();
  for (const name of names) {
    try {
      const cpMetaPre = JSON.parse(readFileSync(join(archiveDir, name, 'change-patch.json'), 'utf8'));
      for (const sha of [cpMetaPre?.head, cpMetaPre?.baseline]) {
        if (sha && /^[0-9a-f]{40}$/i.test(String(sha))) anchorShas.add(String(sha).toLowerCase());
      }
    } catch { /* change-patch.json 缺失/不可解析：主循环既有语义不变（不计锚点欠账） */ }
  }
  const anchorExists = batchCatFileExists(cwd, [...anchorShas]);
  // FR 索引面（D14 第四检查数据源，循环外一次扫描复用；fr/ 不存在=仓未启用，全跳不误报）
  const frKnowledgeRoot = join(authoritySpecDir, 'knowledge');
  const frEnabled = existsSync(join(frKnowledgeRoot, 'fr'));
  const frEntries = frEnabled ? scanFrIndex(frKnowledgeRoot) : [];
  for (const name of names) {
    const dir = join(archiveDir, name);
    const reasons = [];
    // ② plan.md 在场性——thin 协议归档豁免（2026-10-09-archive-integrity-thin-aware）：
    //    flow-state.yaml 在场 = flow 轻量道归档，plan.md 非其契约面（厚道 plan 阶段产物）；
    //    2026-09-29 thin-default 后轻量道成默认路径，一刀切要求 plan.md 把 172 份正常 thin 归档
    //    全判欠账（检查模型漂移，非真欠账）。任务未勾检查不豁免——thin 也要全勾。
    const isThinArchive = existsSync(join(dir, 'flow-state.yaml'));
    // thin 勾选契约 epoch（2026-10-09-archive-integrity-thin-aware）：2026-10-07-thin-tasks-v3 起
    // tasks.md checkbox 才是进度状态机/完成契约；此前 thin 归档的 tasks.md 是机器占位稿（0 勾为
    // 当时常态，完成证据=flow done 六子步——change.patch/verify-result 在场性），勾选检查豁免。
    // 实证：2026-09-25 thin 试验批 17 份 + 09-22/24/27/10-03 共 36 份 0-N 勾归档全属此形态。
    const THIN_TASKS_EPOCH = '2026-10-07';
    const isPreEpochThin = isThinArchive && String(name) < THIN_TASKS_EPOCH;
    const planPath = join(dir, 'plan.md');
    const hasPlan = existsSync(planPath);
    if (!hasPlan && !isThinArchive) reasons.push('plan.md 缺失（归档自愈基准文件）');
    // ①③ 任务注册表：tasks.md 优先回退 plan.md；存在但不可读必须显式报（区分「缺席」与「读不了」）。
    // 2026-08-20-task-truth-unify 之前的旧归档完成态勾在 plan.md（tasks.md 是留给后人的未勾任务清单）——
    // tasks.md 有 checkbox 行但 0 勾、而 plan.md 有 ≥1 勾时，完成证据在 plan.md，切 plan.md 为完成源
    // （真实仓首扫实证：2026-05-31-sqlite-migration tasks 0/15 + plan 15/15，43 份 offenders 大半为此误报）。
    const tasksPath = join(dir, 'tasks.md');
    const readRegistry = (p) => {
      const content = readFileSync(p, 'utf8');
      // 与 progress.js readPlanCheckboxStatus 同正则（task- 前缀锚定，x/X 计勾）
      const re = /^\s*[-*]\s+\[([ xX])\]\s+task-\d+/gm;
      let t = 0;
      let c = 0;
      let m;
      while ((m = re.exec(content)) !== null) {
        t++;
        if (m[1] !== ' ') c++;
      }
      return { total: t, checked: c };
    };
    const regPath = existsSync(tasksPath) ? tasksPath : hasPlan ? planPath : null;
    if (regPath && !isPreEpochThin) {
      // ^ pre-epoch thin 跳过勾选检查（占位稿形态，见 THIN_TASKS_EPOCH 注释）；
      //   注册表「存在但不可读」显式报的语义对 pre-epoch thin 同样不适用（其不可读非欠账面）
      try {
        let stat = readRegistry(regPath);
        if (regPath === tasksPath && stat.total > 0 && stat.checked === 0 && hasPlan) {
          try {
            const planStat = readRegistry(planPath);
            if (planStat.total > 0 && planStat.checked > 0) stat = planStat;
          } catch { /* plan.md 不可读 → 维持 tasks.md 0 勾口径（本就报未勾） */ }
        }
        if (stat.total > 0 && stat.checked < stat.total) {
          reasons.push(`${stat.total - stat.checked} 个任务未勾（${stat.checked}/${stat.total}）`);
        }
      } catch (e) {
        reasons.push(`任务注册表不可读（${relative(archiveDir, regPath)}：${e?.code || e?.message || e}）`);
      }
    }
    // ── ④ FR 索引在场与取代完整（2026-09-18-fr-index-l1 L1，D-007：epoch 分界第四检查）──
    // 豁免面：fr/ 目录不存在（仓未启用索引，全跳）；无日期前缀/epoch 前归档（存量不回填）；
    // quick-* 与无 requirements.md（quick/scale:small 无索引义务）。违者并入 offenders（豁免走既有账本）。
    if (frEnabled) {
      const dm = name.match(/^(\d{4}-\d{2}-\d{2})-/);
      if (dm && dm[1] >= FR_INDEX_EPOCH && existsSync(join(dir, 'requirements.md'))) {
        if (!frEntries.some((e) => e.change === name)) {
          reasons.push('FR 索引缺失（epoch 后归档应有索引条目——归档时 indexRequirements 未落，查 archive 步降级日志）');
        } else {
          try {
            const reqParsed = parseChangeRequirements(dir);
            const refIds = new Set();
            for (const fr of reqParsed.frs) for (const r of fr.supersedes) refIds.add(r);
            for (const refId of refIds) {
              if (!frEntries.some((e) => e.id === refId && e.supersededBy)) {
                reasons.push(`承接未翻取代（${refId} 被引用但索引中未标 superseded）`);
              }
            }
          } catch { /* requirements 解析失败归任务注册表口径，此处不重复报 */ }
        }
      }
    }
    // ── ⑤ 收口留痕锚点悬空（2026-10-12-close-trace-freeze-integrity FR-03）：worktree 内收口的
    // change-patch.json 记 worktree 本地 SHA，apply 重放回主仓后原对象清理——baseline/head 悬空、
    // git diff 不可解析、归档溯源死链（multi-agent-platform ws-ref 五变更取证）。doctor 只报不治
    // （safe_actions 指路），修复入口 sillyspec patch-reanchor --change <名>（幂等）。
    const cpJsonPath = join(dir, 'change-patch.json');
    if (existsSync(cpJsonPath)) {
      try {
        const cpMeta = JSON.parse(readFileSync(cpJsonPath, 'utf8'));
        const anchorOk = (sha) => {
          if (!sha || !/^[0-9a-f]{40}$/i.test(String(sha))) return !sha; // 空锚不算悬空（无 git 基线形态）
          return anchorExists.get(String(sha).toLowerCase()) === true; // 查批量预检表（task-07/FR-07）
        };
        const headDangling = !anchorOk(cpMeta.head);
        const baseDangling = !anchorOk(cpMeta.baseline);
        if (headDangling || baseDangling) {
          reasons.push(`change-patch.json 锚点悬空（${[headDangling ? 'head' : null, baseDangling ? 'baseline' : null].filter(Boolean).join('/')} 在主仓不可解析——worktree 收口后未回写；修复：sillyspec patch-reanchor --change ${name}）`);
        }
      } catch { /* change-patch.json 不可解析不计锚点欠账（归档核心件检查另有面） */ }
    }
    if (reasons.length > 0) offenders.push({ name, reasons });
  }

  // 豁免账本（2026-09-17 收尾裁决）：老归档历史形态（早于 plan.md 流程的手工归档/远古命名）逐份豁免——
  // 照 docs-check skip 清单先例（39 处历史快照冻结），不伪造 plan.md 篡改历史；账本外继续亮红；
  // 纪律：新欠账禁止入账（入账须变更流程裁决）；账本解析失败按无豁免 fail-safe。
  const exemptPath = join(authoritySpecDir, 'archive-integrity-exempt.yaml');
  let exemptNames = new Set();
  const exemptNotes = [];
  if (existsSync(exemptPath)) {
    try {
      const doc = jsYaml.load(readFileSync(exemptPath, 'utf8'));
      const entries = Array.isArray(doc && doc.entries) ? doc.entries : [];
      exemptNames = new Set(entries.filter((e) => e && typeof e.name === 'string').map((e) => e.name));
    } catch (e) {
      exemptNotes.push(`豁免账本解析失败（${e?.message || e}）——按无豁免处理，红灯保持`);
    }
  }
  const exempted = offenders.filter((o) => exemptNames.has(o.name));
  const effective = offenders.filter((o) => !exemptNames.has(o.name));
  const staleExemptions = [...exemptNames].filter((n) => !offenders.some((o) => o.name === n));
  if (exempted.length > 0) {
    exemptNotes.push(`${exempted.length} 份豁免在案（历史形态，账本 archive-integrity-exempt.yaml）`);
  }
  if (staleExemptions.length > 0) {
    exemptNotes.push(`${staleExemptions.length} 条豁免已失效（对应归档不再欠账）可清理：${staleExemptions.slice(0, 5).join(', ')}${staleExemptions.length > 5 ? ' …' : ''}`);
  }

  if (effective.length === 0) {
    const findings = [`${names.length} 份归档完整（任务全勾 + plan.md 在场${exempted.length > 0 ? `，另有 ${exempted.length} 份豁免在案` : ''}）`];
    findings.push(...exemptNotes);
    return {
      ...base,
      pass: true,
      severity: null,
      findings,
      archive_count: names.length,
      offenders: [],
      exempted_count: exempted.length,
      stale_exemptions: staleExemptions,
    };
  }
  const findings = effective.slice(0, 10).map((o) => `${o.name}：${o.reasons.join('；')}`);
  if (effective.length > 10) findings.push(`…还有 ${effective.length - 10} 份`);
  findings.push(...exemptNotes);
  findings.push('语义：归档=全勾终态；未勾/缺文件多为归档后手改或手工搬目录绕流程——git log 定位改动来源，doctor 只读不自动修');
  return {
    ...base,
    pass: false,
    severity: CHECK_SEVERITY.WARNING,
    findings,
    safe_actions: [{ dimension: 'archive_integrity', action: 'manual_inspect', risk: 'manual_edit', rationale: '归档完整性破损', next_step: '逐份核对 offenders：git log --follow .sillyspec/changes/archive/<name>/tasks.md 定位改动者与意图，确属历史遗留走变更流程裁决入豁免账本（新欠账禁止入账），勿改语义' }],
    archive_count: names.length,
    offenders: effective,
    exempted_count: exempted.length,
    stale_exemptions: staleExemptions,
  };
}

// ── 影子对照维度（2026-09-18-ceremony-risk-pricing task-06 / FR-04 / R-04 / R-06 / D-007@v1）──

/**
 * 轻仪影子期对照（ceremony_shadow）：读 stage-reviews-shadow/ 对照账，输出轻/重 catch 差异
 * 报告（影子重仪式抓到、主线轻仪没抓到的问题清单）+ 转正判据计数——N/10 轻档对照样本且
 * （漏检=0 ∨ 漏检均 advisory 级（checklist result=gap；result=fail 为非 advisory））→ 达标。
 *
 * 语义（降级先例对齐 detectLifecycleDocStaleness）：
 *   - 无影子数据（账不存在 / 零条目零 skip）→ pass + 跳过注记，不误报；
 *   - local.yaml ceremony.shadow: off → 已转正，pass + 终态统计（转正后不再报缺口）；
 *   - 影子期 on：达标 → pass +「可转正」提示；未达标 → pass:false + WARNING（advisory 公示
 *     缺口——影子链路只记账不阻断，本维度同样不进任何 gate / verify / archive 判定面）。
 * R-04 公示：findings 明示影子期 token 不降反升属「花钱买标定」+ local.yaml 开关位置 + 判据。
 * 转正动作本身是人工置 ceremony.shadow: off——CLI 只出判据不出手（safe_actions 只描述）。
 */
function detectCeremonyShadowComparison(cwd, authoritySpecDir) {
  const base = { name: 'ceremony_shadow', label: '影子对照', safe_actions: [] };
  try {
    const pointer = resolvePointer(cwd);
    const runtimeRoot = resolveRuntimeRoot(
      { runtimeRoot: pointer.present && pointer.runtimeRoot && existsSync(pointer.runtimeRoot) ? pointer.runtimeRoot : null },
      authoritySpecDir || join(cwd, '.sillyspec'),
    );
    const ledger = readShadowLedger(runtimeRoot);
    const entries = Array.isArray(ledger.entries) ? ledger.entries : [];
    const skips = Array.isArray(ledger.skips) ? ledger.skips : [];
    if (entries.length === 0 && skips.length === 0) {
      return { ...base, pass: true, severity: null, findings: [`无影子对照数据（${SHADOW_NAMESPACE_DIR}/ 未开账——影子期未跑或已转正），跳过`] };
    }
    // 开关面（R-04 公示位置；读取容错对齐 readCeremonyLocalConfig 口径——本维度同步，内联读）
    let shadowOn = true;
    try {
      const lp = join(cwd, '.sillyspec', 'local.yaml');
      if (existsSync(lp)) {
        const doc = jsYaml.load(readFileSync(lp, 'utf8'));
        if (doc && typeof doc === 'object' && doc.ceremony && typeof doc.ceremony === 'object' && typeof doc.ceremony.shadow === 'boolean') {
          shadowOn = doc.ceremony.shadow;
        }
      }
    } catch { /* 开关读取失败按缺省 on */ }

    const completed = entries.filter((e) => e && e.state === 'completed');
    const inFlight = entries.filter((e) => e && e.state === 'in-flight');
    const dead = entries.filter((e) => e && (e.state === 'failed' || e.state === 'abandoned' || e.state === 'bad-review'));

    // catch 差异聚合：漏检 = 影子抓到而主线轻仪没抓到（result=fail → 非 advisory 级；gap → advisory 级）
    const missed = [];
    for (const e of completed) {
      for (const m of (e.diff && Array.isArray(e.diff.missedByLight) ? e.diff.missedByLight : [])) {
        missed.push({ change: e.change, stage: e.stage, item: m.item, result: m.result, note: m.note });
      }
    }
    const nonAdvisory = missed.filter((m) => m.result === 'fail');
    const verdictDelta = completed.filter((e) => e.diff && e.diff.verdictDelta);

    const findings = [];
    // ① catch 差异报告（影子抓到主线没抓到的问题列表）
    if (missed.length > 0) {
      for (const m of missed.slice(0, 5)) {
        findings.push(`影子抓到主线漏检（${m.change}/${m.stage}）：[${m.result}] ${String(m.item).slice(0, 100)}${m.note ? `——${String(m.note).slice(0, 60)}` : ''}`);
      }
      if (missed.length > 5) findings.push(`…还有 ${missed.length - 5} 项漏检（明细见 ${SHADOW_NAMESPACE_DIR}/shadow-ledger.json）`);
    } else if (completed.length > 0) {
      findings.push(`已完成 ${completed.length} 例轻/重对照，零漏检——轻仪 catch 面与重仪式一致`);
    }
    if (verdictDelta.length > 0) findings.push(`verdict 对照：${verdictDelta.length}/${completed.length} 例主线轻仪通过而影子重仪式判 fail`);
    if (inFlight.length > 0) findings.push(`在途影子派发 ${inFlight.length} 条（回收走 dispatchShadowReview mode='status'——影子结论不进任何主线判定）`);
    if (dead.length > 0) findings.push(`失败/未回收影子派发 ${dead.length} 条（fire-and-forget 记账，不补派不阻断）`);
    if (skips.length > 0) {
      const lastSkip = skips[skips.length - 1];
      findings.push(`跳过留痕 ${skips.length} 条（档位非轻档/开关 off/平台通道不可用——最近一条：${lastSkip && lastSkip.reason ? String(lastSkip.reason).slice(0, 80) : '未知原因'}）`);
    }

    const N = completed.length;
    const target = SHADOW_PROMOTION_SAMPLE_TARGET;
    // ② 转正判据（计数逻辑非文案——acceptance：N≥10 且漏检=0 ∨ 漏检均 advisory 级）
    const promotable = N >= target && nonAdvisory.length === 0;

    if (!shadowOn) {
      findings.push(`ceremony.shadow: off——轻仪已转正（影子对照账保留供审计：N=${N}，累计漏检 ${missed.length} 项）`);
      return { ...base, pass: true, severity: CHECK_SEVERITY.PASSED, findings };
    }

    findings.push(`转正进度：${N}/${target} 轻档对照样本，漏检 ${missed.length} 项（非 advisory 级 ${nonAdvisory.length} 项）——判据：N≥${target} 且漏检=0 或漏检均 advisory 级（checklist result=gap）`);
    // ③ R-04 token 面注记（影子期开销公示，防困惑）
    findings.push('影子期 token 不降反升属「花钱买标定」（重仪式后台并行跑攒对照证据）——开关 local.yaml ceremony.shadow（当前 on），转正由人工置 off，CLI 只出判据不出手');

    if (N === 0) {
      findings.push('尚无完成对照——转正判据未开始累计（在途/失败条目不计入 N）');
      return { ...base, pass: false, severity: CHECK_SEVERITY.WARNING, findings };
    }
    if (promotable) {
      findings.push(`影子期达标可转正：N=${N}≥${target} 且漏检均为 advisory 级（或零漏检）——可人工置 local.yaml ceremony.shadow: off`);
      return {
        ...base, pass: true, severity: CHECK_SEVERITY.PASSED, findings,
        safe_actions: [{ dimension: 'ceremony_shadow', action: 'promote_light_ceremony', risk: 'manual_edit', rationale: '影子期达标，轻仪可转正', next_step: '人工编辑 .sillyspec/local.yaml 置 ceremony.shadow: off（CLI 只出判据不出手）' }],
      };
    }
    const gaps = [];
    if (N < target) gaps.push(`还差 ${target - N} 个轻档对照样本`);
    if (nonAdvisory.length > 0) gaps.push(`${nonAdvisory.length} 项非 advisory 级（fail）漏检待补救核对`);
    findings.push(`转正判据未达标：${gaps.join('；')}`);
    return {
      ...base, pass: false, severity: CHECK_SEVERITY.WARNING, findings,
      safe_actions: [{ dimension: 'ceremony_shadow', action: 'review_missed_findings', risk: 'advisory', rationale: '影子抓到主线漏检项——影子结论不阻断，人工裁决是否主线补救', next_step: `核对 ${SHADOW_NAMESPACE_DIR}/shadow-ledger.json 漏检明细（非 advisory 级项优先）` }],
    };
  } catch (e) {
    return { ...base, findings: [`探测降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true };
  }
}

/**
 * renderDoctorSummary（FR-01，全新输出契约——2026-09-09-doctor-noai）：逐维
 * ✅/⚠️/❌ + label + findings 首行 + safe_actions 提示行。顶层非 --json 命令与
 * _cliAction 步共用。
 */
export function renderDoctorSummary(diagnostics) {
  const L = ['🩺 SillySpec 项目自检诊断', '']
  for (const d of (diagnostics.dimensions || [])) {
    if (!d || !d.name) continue
    const icon = d.pass === false && d.severity === CHECK_SEVERITY.FAILED ? '❌' : d.pass === false ? '⚠️' : '✅'
    L.push(`${icon} ${d.label || d.name}`)
    for (const f of (d.findings || []).slice(0, 3)) L.push(`   · ${f}`)
    if ((d.findings || []).length > 3) L.push(`   · …还有 ${d.findings.length - 3} 条`)
    // 2026-11-30-doctor-safe-actions：字符串条目兜底（与 formatDoctorJson 同口径）
    for (const raw of (d.safe_actions || []).slice(0, 2)) {
      const a = typeof raw === 'string' ? { action: raw } : raw
      L.push(`   🔧 ${a.action}：${a.next_step || a.rationale || ''}`)
    }
  }
  L.push('')
  return L.join('\n')
}

// worktree.js 延迟引用（防环：worktree 不 import doctor-diagnostics）
import * as _wtm from './worktree.js'
function require_wtm() { return _wtm }

// worktree-cross.js 延迟引用（防环同上：跨仓 worktree 模块不感知 doctor）
import * as _wtc from './worktree-cross.js'
function require_wtc() { return _wtc }

/**
 * 门禁快照泄漏探测（task-04，2026-09-24-gate-snapshot-lifecycle / FR-03 / D-007@v1）：
 * 账本内「守卫通过 ∧ 超 TTL（env/24h 单源）∧ pid 明确死」的条目即失活残留——门禁快照
 * （%TEMP%/sillyspec-gate-*）在进程被杀/Windows 删除失败时必然泄漏且此前零可见面。
 * 只读：只报不修（零修复），warning 级不阻断（doctor --json 的 overall_status 与退出码
 * 沿用现行全局口径）。runtimeRoot 缺失/账本损坏→ok（fail-open 零误报）。
 */
export function detectGateSnapshotLeak({ runtimeRoot = null, now = Date.now(), staleHours, isProcessAlive } = {}) {
  if (!runtimeRoot) {
    return { name: 'gate_snapshot_leak', label: '门禁快照泄漏', pass: true, severity: null, findings: [], safe_actions: [] }
  }
  let leaked = []
  try {
    const { stale } = selectStaleSnapshots(readGateSnapshotLedger(runtimeRoot), { now, staleHours, isProcessAlive })
    leaked = stale.map((e) => ({ root: e.snapshotRoot, ageHours: Math.max(0, Math.round((now - e.createdAt) / 3600000)) }))
  } catch { leaked = [] }
  return {
    name: 'gate_snapshot_leak',
    label: '门禁快照泄漏',
    pass: leaked.length === 0,
    severity: leaked.length > 0 ? CHECK_SEVERITY.WARNING : null,
    findings: leaked.length > 0
      ? leaked.map((x) => `残留快照 ${x.root}（账龄约 ${x.ageHours}h，超 TTL 且登记进程已失活——下个门禁建快照时自动回收，也可 rm -rf 后 git worktree prune）`)
      : [],
    safe_actions: [],
  }
}

export async function runDoctorDiagnostics({ cwd }) {
  const pointer = resolvePointer(cwd);
  const multiDb = detectMultiDb(cwd, pointer);
  const pointerHealth = detectPointerHealth(pointer, cwd);
  const changesSplit = detectChangesSplit(cwd, pointer);
  const retiredVerify = detectRetiredVerifyInFlight(pointer, multiDb);
  const changeDb = detectChangeDbConsistency(cwd, pointer, multiDb);

  // 权威 specDir（用于 D5 execute-progress-plan-mismatch 读 plan.md）
  const authoritySpecDir =
    pointer.present && pointer.specRoot && existsSync(pointer.specRoot)
      ? pointer.specRoot
      : existsSync(join(cwd, '.sillyspec'))
        ? join(cwd, '.sillyspec')
        : null;
  const authDb = (multiDb.dbs || []).find((d) => d.role === DB_ROLE.AUTHORITY);
  const executeMismatch = detectExecuteProgressPlanMismatch(authoritySpecDir, authDb);
  const docBloat = detectDocBloat(authoritySpecDir);
  // 常驻注入面体积预算（2026-11-04-doctor-injection-budget，WARN 只读可观测）
  const injectionBudget = detectInjectionBudget(cwd);
  // 指引版本新鲜度（2026-12-24-agent-instructions-refresh）：AGENTS.md/CLAUDE.md 落后于 CLI 版本 → WARN + 刷新命令
  const instructionFreshness = detectInstructionFreshness(cwd);
  const repoNativeChain = detectRepoNativeChain(cwd, pointer);
  // P2-2-②：file-lifecycle 文档欠账（git behind 事实计算，治「改了生命周期代码忘同步文档」）
  const lifecycleDoc = detectLifecycleDocStaleness(cwd);

  const worktreeHealth = detectWorktreeHealth(cwd)
  const crossWorktreeHealth = detectCrossWorktreeHealth(cwd)
  const buildEnv = detectBuildEnv(cwd)
  const mcpEndpoints = detectMcpEndpoints(cwd)
  // task-03（2026-09-14-apply-conflict-hardening）：apply-manifest 漂移（advisory，
  // 扫描面走权威 specDir 定位链，git/文件内容比对走 cwd 主仓面）
  const applyManifestDrift = detectApplyManifestDrift(cwd, authoritySpecDir)
  // task-02（2026-09-15-tax-governance）：自维护税面（活跃 tally 列示 + 台账聚合 + 税重阈值，只读）
  const selfMaintenanceTax = detectSelfMaintenanceTax(cwd, authoritySpecDir)
  // D14（2026-09-17 archive-rescan，OpenSpec validate --archived 对标）：归档完整性事后重扫（只读 WARNING）
  const archiveIntegrity = detectArchiveIntegrity(cwd, authoritySpecDir)
  // task-06（2026-09-18-ceremony-risk-pricing / FR-04 / R-04）：影子对照——轻/重 catch 差异报告 +
  // 转正判据计数（纯增量挂载，只读不阻断；无影子数据跳过不误报）
  const ceremonyShadow = detectCeremonyShadowComparison(cwd, authoritySpecDir)
  // task-04（2026-09-24-gate-snapshot-lifecycle / FR-03 / D-007@v1）：门禁快照泄漏
  // （%TEMP%/sillyspec-gate-* 崩溃残留——warning 级只读可见面；阈值与 create 前扫共用
  // env SILLYSPEC_GATE_SNAPSHOT_STALE_HOURS/24h 单源，顶层 doctor 无 --stale-hours 参数面）。
  // runtimeRoot 与 quick/verify 落账本处同源：平台指针 runtimeRoot 优先（否则 specBase/.runtime），
  // 否则平台模式下账本写别处、doctor 恒读空（独立审查 P1-3）
  let gateLeakRuntimeRoot = null
  try {
    gateLeakRuntimeRoot = resolveRuntimeRoot(
      { runtimeRoot: pointer.present && pointer.runtimeRoot && existsSync(pointer.runtimeRoot) ? pointer.runtimeRoot : null },
      authoritySpecDir || join(cwd, '.sillyspec'),
    )
  } catch { gateLeakRuntimeRoot = null }
  const gateSnapshotLeak = detectGateSnapshotLeak({ runtimeRoot: gateLeakRuntimeRoot })
  const knowledgeGraphIntegrity = detectKnowledgeGraphIntegrity(cwd, authoritySpecDir || join(cwd, '.sillyspec'))
  // 2026-12-14-sillyspec-c1-c3-knowledge task-06：知识库全局号撞号检出（只读 WARNING；修复归 knowledge renumber --duplicates）
  const knowledgeDuplicateIds = detectKnowledgeDuplicateIds(cwd, authoritySpecDir || join(cwd, '.sillyspec'))
  // 2026-12-14-sillyspec-c1-c3-knowledge task-05：merge driver 注册三查（规则在场 / driver 已注册 / 路径一致）
  const mergeDriverRegistered = detectMergeDriverRegistered(cwd)
  // FR-07（2026-10-21-p0-p1-hardening / dsh z2 实证）：local.yaml 完整性——此前 doctor 对
  // mojibake 坏文件完全失明（agent 手改炸文件后 doctor 报一堆别项零提示，等用户人工恢复 2h13m）
  const localYamlIntegrity = detectLocalYamlIntegrity(cwd);
  // 2026-11-09-archive-landing-visibility FR-02：归档提交残留（只读 WARNING）
  const archiveCommitResidue = detectArchiveCommitResidue(cwd)
  // 2026-11-27-changes-dir-platform-default FR-04：存量仓 doc_tracking 迁移指引（advisory）
  const docTrackingMigration = detectDocTrackingMigration(cwd)
  const dimensions = [multiDb, pointerHealth, changesSplit, retiredVerify, changeDb, executeMismatch, docBloat, injectionBudget, instructionFreshness, repoNativeChain, lifecycleDoc, worktreeHealth, crossWorktreeHealth, buildEnv, mcpEndpoints, applyManifestDrift, selfMaintenanceTax, archiveIntegrity, ceremonyShadow, gateSnapshotLeak, knowledgeGraphIntegrity, knowledgeDuplicateIds, mergeDriverRegistered, localYamlIntegrity, archiveCommitResidue, docTrackingMigration];

  return {
    dimensions,
    pointer_summary: pointer.present
      ? { present: true, specRoot: pointer.specRoot, corrupted: !!pointer.corrupted, savedAt: pointer.savedAt }
      : { present: false },
    dbs_summary: multiDb.dbs,
    authoritySpecDir,
  };
}

// ── D8 file-lifecycle 文档欠账（P2-2-②，2026-09-02 跨 agent 工单）──────────────────

/** 生命周期敏感路径（CLAUDE.md「文件生命周期文档同步」界定的触及面） */
const LIFECYCLE_DOC_REL = 'docs/sillyspec/file-lifecycle.md';
const LIFECYCLE_SENSITIVE_PATHS = ['src/stages/', 'src/run.js', 'src/run/', 'src/progress.js', 'src/progress/', 'src/db.js'];

/**
 * file-lifecycle.md 是否落后于生命周期代码改动（git 提交时间事实比较，只读）。
 * 与 docs-debt（模块卡 behind 计算）同哲学：CLI 算事实、WARNING 提示不阻断——把 CLAUDE.md
 * 的「更新检查清单」从人工 checklist 变 doctor 自动卡点（agent 忘同步 → 体检可见）。
 * 降级语义：文档不存在 / 非 git 仓 / git 失败 → pass: true + findings 注记（不误报）。
 */
function detectLifecycleDocStaleness(cwd) {
  const base = { name: 'lifecycle_doc_staleness', label: '生命周期文档同步', safe_actions: [] };
  const docAbs = join(cwd, LIFECYCLE_DOC_REL);
  if (!existsSync(docAbs)) {
    return { ...base, pass: true, severity: null, findings: [`未找到 ${LIFECYCLE_DOC_REL}（本仓无生命周期总文档，跳过）`] };
  }
  // 文档最后提交时间（untracked = 从未提交 → 直接提示）
  const docLog = safeGit(cwd, ['log', '-1', '--format=%ct', '--', LIFECYCLE_DOC_REL]);
  if (!docLog.value) {
    return {
      ...base,
      pass: false,
      severity: CHECK_SEVERITY.WARNING,
      findings: [`${LIFECYCLE_DOC_REL} 存在但从未提交（untracked）——首次提交后本检查生效`],
    };
  }
  const docTs = Number(docLog.value);
  if (!Number.isFinite(docTs)) {
    return { ...base, pass: true, severity: null, findings: ['文档时间戳不可解析，跳过（不误报）'] };
  }
  // 生命周期代码侧最新提交（取各敏感路径 max %ct；任一路径 untracked 新文件不在 log 里，
  // git 不可见性注记——工作树未提交改动本就不该由 doctor 报，提交后自然可见）。
  // 批 E-②：单次多 pathspec git log 取 max（原逐路径 6 个串行子进程，Windows ~0.4-1s）；
  // 仅当检出「文档落后」需要归因到具体路径时，才退回逐路径解析（罕见告警路径）。
  let srcTs = 0;
  let srcPath = null;
  const combined = safeGit(cwd, ['log', '-1', '--format=%ct', '--', ...LIFECYCLE_SENSITIVE_PATHS]);
  srcTs = Number(combined.value);
  if (!Number.isFinite(srcTs) || srcTs <= 0) srcTs = 0;
  if (docTs < srcTs) {
    // 归因：找 ts === srcTs 的路径（等不到就取最大有限值兜底）
    let bestTs = 0
    for (const p of LIFECYCLE_SENSITIVE_PATHS) {
      const r = safeGit(cwd, ['log', '-1', '--format=%ct', '--', p]);
      const ts = Number(r.value);
      if (!Number.isFinite(ts)) continue;
      if (ts === srcTs) { srcPath = p; break; }
      if (ts > bestTs) { bestTs = ts; srcPath = p; }
    }
  }
  if (srcTs === 0) {
    return { ...base, pass: true, severity: null, findings: ['生命周期代码无提交历史，跳过'] };
  }
  if (docTs < srcTs) {
    const days = Math.floor((srcTs - docTs) / 86400);
    return {
      ...base,
      pass: false,
      severity: CHECK_SEVERITY.WARNING,
      findings: [
        `${LIFECYCLE_DOC_REL} 落后生命周期代码改动（最新代码提交 ${srcPath}，文档已落后 ${days} 天）——` +
        `请按 CLAUDE.md「文件生命周期文档同步」检查清单核对并更新文档 + updated_at 时间戳`,
      ],
      safe_actions: [{ dimension: 'lifecycle_doc_staleness', action: 'sync_file_lifecycle_doc', risk: 'manual_edit', rationale: '文档落后于生命周期代码', next_step: `按 CLAUDE.md 检查清单更新 ${LIFECYCLE_DOC_REL} 与头部 updated_at` }],
    };
  }
  return { ...base, pass: true, severity: null, findings: ['file-lifecycle.md 与生命周期代码改动时间线一致'] };
}

/**
 * 转结构化 JSON（sillyspec doctor --json 输出 + 落盘格式）。
 * severity 口径对齐 scan-postcheck：CHECK_SEVERITY.FAILED → 'critical'。
 */
export function formatDoctorJson(result, meta = {}) {
  const dims = result.dimensions;
  const critical = dims.filter((d) => d.severity === CHECK_SEVERITY.FAILED).length;
  const warning = dims.filter((d) => d.severity === CHECK_SEVERITY.WARNING).length;
  const overallStatus = critical > 0 ? 'failed' : warning > 0 ? 'warning' : 'pass';

  const safeActions = [];
  for (const d of dims) {
    // 2026-11-30-doctor-safe-actions：字符串条目兜底包成对象（防展开成字符索引）
    for (const a of d.safe_actions || []) safeActions.push({ dimension: d.name, ...(typeof a === 'string' ? { action: a } : a) });
  }

  return {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    tool: 'sillyspec-doctor',
    overall_status: overallStatus,
    summary: { critical, warning, total_dimensions: dims.length },
    ...(meta.source_root ? { source_root: meta.source_root } : {}),
    ...(result.authoritySpecDir ? { authority_spec_dir: result.authoritySpecDir } : {}),
    pointer: result.pointer_summary,
    dbs: result.dbs_summary.map((d) => ({
      kind: d.kind,
      role: d.role,
      path: d.path,
      size: d.size,
      mtime: d.mtime,
      change_count: d.change_count,
      last_active: d.last_active,
    })),
    dimensions: dims.map((d) => {
      const out = {
        name: d.name,
        label: d.label,
        pass: d.pass,
        severity: d.severity === CHECK_SEVERITY.FAILED ? 'critical' : d.severity,
        evidence: (d.findings || []).join('; '),
      };
      if (d.name === 'changes_split') {
        out.local_count = d.local.length;
        out.platform_count = d.platform.length;
        out.local_only_count = (d.local_only || []).length;
        out.platform_only_count = (d.platform_only || []).length;
        out.intersection_count = (d.intersection || []).length;
        out.local_only_sample = (d.local_only || []).slice(0, 8);
        out.platform_only_sample = (d.platform_only || []).slice(0, 8);
      }
      return out;
    }),
    safe_actions: safeActions,
  };
}

/**
 * 落盘到 <authoritySpecDir>/.runtime/doctor-diagnosis.json（对齐 scan-postcheck.writeStructuredResult）。
 */
export function writeDoctorDiagnosis(json, specDir) {
  if (!specDir) return null;
  try {
    const runtimeDir = join(specDir, '.runtime');
    mkdirSync(runtimeDir, { recursive: true });
    const outPath = runtimeTempPath(runtimeDir, 'doctor-diagnosis.json');
    writeFileSync(outPath, JSON.stringify(json, null, 2) + '\n');
    return outPath;
  } catch (e) {
    console.warn(`⚠️ doctor-diagnosis.json 写入失败: ${e.message}`);
    return null;
  }
}

// ── 执行流：安全清理 + 取证 dump ───────────────────────────────────────
//
// 让 doctor --json 输出的 safe_actions 真正可执行。安全约束不变：
// cleanup 只删 0 字节空占位（probeDb 判定 empty_remnant），绝不碰有内容的 db；
// dump 纯只读。destructive 操作必须 --confirm。

/**
 * 清理 0 字节空占位 db（历史遗留）。默认 dry-run，--confirm 才真删。
 * 只删 size===0 的文件；有内容的 db 一律不动。
 */
export async function cleanupRemnantDbs({ cwd, confirm = false }) {
  const pointer = resolvePointer(cwd);
  const localSpec = join(cwd, '.sillyspec');
  const candidates = [
    join(localSpec, 'sillyspec.db'),
    join(localSpec, '.runtime', 'sillyspec.db'),
  ];
  if (pointer.specRoot) {
    candidates.push(join(pointer.specRoot, '.runtime', 'sillyspec.db'));
    candidates.push(join(pointer.specRoot, 'sillyspec.db'));
  }
  const remnants = [];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      const st = statSync(p);
      if (st.size === 0) remnants.push({ path: p, size: 0, mtime: st.mtime.toISOString() });
    } catch { /* stat 失败跳过 */ }
  }
  const deleted = [];
  const errors = [];
  if (confirm) {
    for (const r of remnants) {
      try {
        unlinkSync(r.path);
        deleted.push(r.path);
      } catch (e) {
        errors.push({ path: r.path, error: e.message });
      }
    }
  }
  return {
    action: confirm ? 'deleted' : 'dry_run',
    would_delete: remnants,
    deleted,
    errors,
    count: remnants.length,
  };
}

/**
 * 把任意 db 文件的内容 dump 成 JSON（schema_version + 全量 changes + stages）。
 * 落盘到 <authoritySpecDir>/.runtime/doctor-dumps/dump-<ts>.json。纯只读。
 */
export async function dumpDb({ dbPath, cwd }) {
  const pointer = resolvePointer(cwd);
  const authoritySpecDir = (pointer.present && pointer.specRoot && existsSync(pointer.specRoot))
    ? pointer.specRoot
    : (existsSync(join(cwd, '.sillyspec')) ? join(cwd, '.sillyspec') : null);
  if (!existsSync(dbPath)) {
    return { ok: false, error: `db 文件不存在: ${dbPath}`, path: dbPath };
  }
  const st = statSync(dbPath);
  const meta = { path: dbPath, size: st.size, mtime: st.mtime.toISOString(), dumped_at: new Date().toISOString() };
  if (st.size === 0) {
    return writeDump({ ok: true, meta, note: '0 字节文件，无表数据', changes: [], stages: [] }, authoritySpecDir);
  }
  let db = null;
  try {
    db = openDatabase(dbPath, { readOnly: true });
    const rows = (sql) => {
      try { return db.prepare(sql).all(); } catch { return []; }
    };
    const sv = rows('SELECT schema_version FROM project LIMIT 1');
    const schemaVersion = sv.length ? sv[0].schema_version : null;
    const changes = rows('SELECT name, current_stage, status, created_at, last_active FROM changes ORDER BY last_active DESC')
      .map((r) => ({ name: r.name, current_stage: r.current_stage, status: r.status, created_at: r.created_at, last_active: r.last_active }));
    const stages = rows(`SELECT c.name, s.stage, s.status, s.started_at, s.completed_at FROM stages s JOIN changes c ON s.change_id = c.id WHERE (s.authority = 'cli' OR s.authority IS NULL) ORDER BY c.name, s.stage`)
      .map((r) => ({ change: r.name, stage: r.stage, status: r.status, started_at: r.started_at, completed_at: r.completed_at }));
    return writeDump({ ok: true, meta, schema_version: schemaVersion, changes, stages }, authoritySpecDir);
  } catch (e) {
    return writeDump({ ok: false, meta, error: `读取失败: ${e.message}` }, authoritySpecDir);
  } finally {
    if (db) { try { db.close(); } catch { /* noop */ } }
  }
}

function writeDump(result, authoritySpecDir) {
  if (!authoritySpecDir) return result; // 无处落盘也把内容返回给调用方
  try {
    const outDir = join(authoritySpecDir, '.runtime', 'doctor-dumps');
    mkdirSync(outDir, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const outPath = join(outDir, `dump-${ts}.json`);
    writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n');
    return { ...result, written_to: outPath };
  } catch (e) {
    return { ...result, dump_write_error: e.message };
  }
}


/**
 * SS-2（2026-08-20）：归档幽灵行——db active 但 changes/ 无同名目录的记录。
 * SS-2b（2026-08-20）：扩空壳目录——db active + 目录存在但 0 文件 + last_active 超
 * 7 天（GHOST_EMPTY_DIR_STALE_MS）。两者都是 quick 收尾注销缺陷（工具侧已修）在
 * 历史会话中累积的僵尸 active 行，污染 listChanges/progress show 的「活跃变更」
 * 列表；旧 doctor 只 WARNING 不给动作（stage-machine 提示「可用 doctor 清理」却清不掉）。
 *
 * 安全设计：
 * - 仅把 changes.status 从 active 改为 archived（对齐 change-registry 归档语义，
 *   状态可逆：手工改回 status='active' 即恢复，不删任何行）。
 * - 默认 dry-run 只列名单；加 confirm 才写。
 * - 空壳目录归档时同时移除空目录（删前复查仍为 0 文件，复查非空整条放过）；
 *   有内容的目录一律不动。孤儿目录（有目录无行）不自动删，留给人工归位。
 */
export async function cleanupGhostChanges({ cwd, specDir = null, confirm = false }) {
  const pointer = resolvePointer(cwd);
  const localSpec = join(cwd, '.sillyspec');
  const candidates = [
    join(localSpec, '.runtime', 'sillyspec.db'),
    join(localSpec, 'sillyspec.db'),
  ];
  if (pointer.specRoot) {
    candidates.unshift(
      join(pointer.specRoot, '.runtime', 'sillyspec.db'),
      join(pointer.specRoot, 'sillyspec.db'),
    );
  }
  let dbPath = null;
  for (const p of candidates) {
    try {
      if (existsSync(p) && statSync(p).size > 0) { dbPath = p; break; }
    } catch { /* stat 失败跳过 */ }
  }
  if (!dbPath) {
    return { action: 'skipped', reason: '未找到非空 sillyspec.db', ghosts: [], archived: [], errors: [], count: 0 };
  }
  const authoritySpecRoot = (pointer.present && pointer.specRoot && existsSync(pointer.specRoot))
    ? pointer.specRoot
    : localSpec;
  const changesDir = join(authoritySpecRoot, 'changes');
  let dirNames = [];
  try {
    dirNames = readdirSync(changesDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== 'archive')
      .map((e) => e.name);
  } catch { /* 目录缺失 → 全部 active 都是幽灵 */ }
  const dirSet = new Set(dirNames);

  let db = null;
  const archived = [];
  const finalized = [];
  const errors = [];
  const skippedNonEmpty = [];
  const removedDirs = [];
  try {
    db = openDatabase(dbPath, { readOnly: !confirm });
    // last_active 与 name 一起取：空壳判定需要时间门槛（见 isStaleLastActive）。
    const activeRows = db.prepare("SELECT name, last_active FROM changes WHERE status='active'").all();
    // 有意不排除 quick 会话行（与 D4 ghost 判定不对称是设计，2026-09-07 quick-inflight-ghost
    // -misjudge 文档明示）：quick 按设计无 changes/ 目录，D4/overview 豁免其 ghost 误报；
    // 而本函数是「QUICKLOG 已完成但 DB 行仍 active」收尾中断形态的兜底归档出口，保留归档
    // 能力。归档仅翻 status（可逆），进行中 quick 被误归档时其 --done 收尾链不受影响。
    const ghosts = activeRows.filter((r) => !dirSet.has(r.name)).map((r) => r.name);
    const emptyShells = activeRows
      .filter((r) => dirSet.has(r.name) && isStaleLastActive(r.last_active) && dirHasNoFiles(join(changesDir, r.name)))
      .map((r) => r.name);
    if (confirm) {
      const now = new Date().toISOString();
      const stmt = db.prepare("UPDATE changes SET status = 'archived', last_active = ? WHERE name = ? AND status = 'active'");
      // 终态一致化（坑 manual-archive-desync-status-only，2026-08-21 实证）：手动搬目录到 archive/
      // 绕过标准归档的变更在此被当幽灵归档——只翻 status 会留「已归档 + current_stage 停留 +
      // 归档 0/5」的矛盾终态，平台渲染成「进度丢失」。有 archive/ 实体证据的幽灵同步收尾
      // archive 阶段（current_stage/stages/steps）；目录真丢失（无实体证据）保持 status-only
      //（收尾=宣称归档完成属伪造，保持可逆的原语义）。步骤名取 stageRegistry 单一真相。
      const { stageRegistry } = await import('./stages/index.js').catch(() => ({ stageRegistry: null }));
      const archiveStepNames = Array.isArray(stageRegistry?.archive?.steps)
        ? stageRegistry.archive.steps.map(s => s.name) : [];
      const archiveDir = join(changesDir, 'archive');
      const finalizeTerminal = (name) => {
        if (archiveStepNames.length === 0) return false;
        try {
          const row = db.prepare('SELECT id FROM changes WHERE name = ?').get(name);
          if (!row) return false;
          db.prepare("UPDATE changes SET current_stage = 'archive' WHERE id = ?").run(row.id);
          db.prepare(
            `INSERT INTO stages (change_id, stage, status, started_at, completed_at)
             VALUES (?, 'archive', 'completed', ?, ?)
             ON CONFLICT(change_id, stage) DO UPDATE SET status = 'completed', completed_at = excluded.completed_at`
          ).run(row.id, now, now);
          const stageRow = db.prepare('SELECT id FROM stages WHERE change_id = ? AND stage = ?').get(row.id, 'archive');
          if (!stageRow) return false;
          db.prepare('UPDATE steps SET status = ?, completed_at = ? WHERE stage_id = ?').run('completed', now, stageRow.id);
          const existing = new Set(
            db.prepare('SELECT name FROM steps WHERE stage_id = ?').all(stageRow.id).map(r => r.name)
          );
          let order = existing.size;
          const ins = db.prepare(
            `INSERT INTO steps (stage_id, name, status, completed_at, ordering) VALUES (?, ?, 'completed', ?, ?)`
          );
          for (const sn of archiveStepNames) {
            if (!existing.has(sn)) ins.run(stageRow.id, sn, now, order++)
          }
          return true;
        } catch { return false }
      };
      for (const n of ghosts) {
        try {
          stmt.run(now, n);
          // 手动归档证据：changes/archive/ 下有该变更目录 → 一并收尾终态
          const archivedEvidence = (() => {
            try {
              if (!existsSync(archiveDir)) return false;
              return readdirSync(archiveDir).some(e => e === n && existsSync(join(archiveDir, e, 'plan.md')))
                || readdirSync(archiveDir).some(e => e.startsWith(n) && existsSync(join(archiveDir, e, 'plan.md')));
            } catch { return false }
          })();
          if (archivedEvidence && finalizeTerminal(n)) {
            finalized.push(n);
          }
          archived.push(n);
        } catch (e) {
          errors.push({ name: n, error: e.message });
        }
      }
      for (const n of emptyShells) {
        // 删目录前复查非空：dry-run 与 --confirm 之间并发会话可能已往空目录写入首份产物
        //（如 brainstorm 落 proposal.md）。复查非空 → 整条放过（行也不归档），宁漏勿杀。
        const dirPath = join(changesDir, n);
        if (!dirHasNoFiles(dirPath)) {
          skippedNonEmpty.push(n);
          continue;
        }
        try {
          stmt.run(now, n);
          rmSync(dirPath, { recursive: true, force: true });
          removedDirs.push(n);
          archived.push(n);
        } catch (e) {
          errors.push({ name: n, error: e.message });
        }
      }
    }
    const activeAfter = confirm ? pluckAll(db, "SELECT name FROM changes WHERE status='active'") : null;
    return {
      action: confirm ? 'archived' : 'dry_run',
      db_path: dbPath,
      changes_dir: changesDir,
      ghosts: confirm ? archived : ghosts,
      empty_shells: confirm ? removedDirs : emptyShells,
      skipped_nonempty: skippedNonEmpty,
      removed_dirs: removedDirs,
      archived,
      finalized, // 手动归档型幽灵已同步收尾 archive 阶段终态（坑 manual-archive-desync-status-only）
      errors,
      count: ghosts.length + emptyShells.length,
      active_after: activeAfter,
    };
  } catch (e) {
    return { action: 'error', reason: e.message, ghosts: [], archived: [], errors: [{ error: e.message }], count: 0 };
  } finally {
    if (db) { try { db.close(); } catch { /* 忽略关闭失败 */ } }
  }
}

// ── 存量无戳 execute-runs 清扫（doctor --gc-unstamped-runs）────────────────

const TASK_ID_RE = /\btask-(\d+)\b/gi
const CHANGE_PATH_RE = /(?:^|\/)changes\/([^/]+)\//
const TASK_DIR_RE = /^task-(\d+)$/i

function normTaskId(digits) {
  return `task-${String(digits).padStart(2, '0')}`
}

function parseTaskIdsFromText(text) {
  const ids = new Set()
  if (!text) return ids
  const re = new RegExp(TASK_ID_RE.source, TASK_ID_RE.flags)
  for (const m of String(text).matchAll(re)) ids.add(normTaskId(m[1]))
  return ids
}

function setEq(a, b) {
  if (a.size !== b.size) return false
  for (const x of a) if (!b.has(x)) return false
  return true
}

function isSubset(small, big) {
  for (const x of small) if (!big.has(x)) return false
  return true
}

function listDirNames(dir) {
  if (!dir || !existsSync(dir)) return []
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
  } catch {
    return []
  }
}

function loadTasksMd(changeDir) {
  const p = join(changeDir, 'tasks.md')
  if (!existsSync(p)) return new Set()
  try {
    return parseTaskIdsFromText(readFileSync(p, 'utf8'))
  } catch {
    return new Set()
  }
}

/**
 * 扫一个 execute-run 目录：戳 / reviewedFiles 路径首段 / task-NN 目录名。
 * reviewedFiles 取全部条目（不只 [0]），路径段精确相等——login 不命中 2026-08-01-login。
 */
function inspectExecuteRun(runDir) {
  const stampFile = join(runDir, 'change')
  let stamp = ''
  if (existsSync(stampFile)) {
    try { stamp = readFileSync(stampFile, 'utf8').trim() } catch { /* 读失败当无戳 */ }
  }
  const pathOwners = new Set()
  const taskIds = new Set()
  const tasksDir = join(runDir, 'tasks')
  if (existsSync(tasksDir)) {
    let entries = []
    try { entries = readdirSync(tasksDir, { withFileTypes: true }) } catch { entries = [] }
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const tm = e.name.match(TASK_DIR_RE)
      if (tm) taskIds.add(normTaskId(tm[1]))
      const rjPath = join(tasksDir, e.name, 'review.json')
      if (!existsSync(rjPath)) continue
      try {
        const rj = JSON.parse(readFileSync(rjPath, 'utf8'))
        const files = Array.isArray(rj.reviewedFiles) ? rj.reviewedFiles : []
        for (const f of files) {
          const m = String(f || '').replace(/\\/g, '/').match(CHANGE_PATH_RE)
          if (m) pathOwners.add(m[1])
        }
      } catch { /* 坏 JSON 不据此猜归属 */ }
    }
  }
  return { hasStamp: stamp.length > 0, stamp, pathOwners, taskIds }
}

/**
 * 无戳 run 的归属判定。禁 mtime。命中活跃变更一律 skip。
 *
 * 1. reviewedFiles 路径 `changes/<name>/` 首段精确命中：
 *    - ∩ active → matches_active
 *    - ∩ archive 多个 → ambiguous_archive
 *    - ∩ archive 恰好 1：若 tasks.md 有任务且 run 有多余 task-NN → tasks_md_mismatch；否则 via path
 * 2. 无路径（或路径名既不在 active 也不在 archive）：
 *    - taskIds 空 → no_attribution
 *    - 与恰好一个归档 tasks.md **集合全等**且无 active 全等 → via tasks_md
 *      （子集太弱：task-01 几乎每个变更都有）
 */
function classifyUnstampedRun(inspected, { active, archive, archiveTasks, activeTasks }) {
  const pathActive = [...inspected.pathOwners].filter((n) => active.has(n))
  if (pathActive.length) {
    return { skip: true, reason: 'matches_active' }
  }
  const pathArchived = [...inspected.pathOwners].filter((n) => archive.has(n))
  if (pathArchived.length > 1) {
    return { skip: true, reason: 'ambiguous_archive' }
  }
  if (pathArchived.length === 1) {
    const owner = pathArchived[0]
    const mdTasks = archiveTasks.get(owner) || new Set()
    if (mdTasks.size > 0 && inspected.taskIds.size > 0 && !isSubset(inspected.taskIds, mdTasks)) {
      return { skip: true, reason: 'tasks_md_mismatch', owner }
    }
    return { delete: true, owner, via: 'path' }
  }

  if (inspected.taskIds.size === 0) {
    return { skip: true, reason: 'no_attribution' }
  }
  const activeEquals = [...active].filter((n) => setEq(inspected.taskIds, activeTasks.get(n) || new Set()))
  if (activeEquals.length) {
    return { skip: true, reason: 'matches_active' }
  }
  const archivedEquals = [...archive].filter((n) => setEq(inspected.taskIds, archiveTasks.get(n) || new Set()))
  if (archivedEquals.length === 1) {
    return { delete: true, owner: archivedEquals[0], via: 'tasks_md' }
  }
  if (archivedEquals.length > 1) {
    return { skip: true, reason: 'ambiguous_archive' }
  }
  return { skip: true, reason: 'no_attribution' }
}

/**
 * 存量无戳 execute-runs 一次性清扫（ql-20260908-006-5f04）。
 *
 * 不进 archive 热路径：pruneArchivedChangeRuntime 故意不猜无戳 run（禁 mtime）。
 * 本函数是 doctor 旁路，对齐 --cleanup-ghosts：默认 dry-run，--confirm 才 rmSync。
 * 只处理 execute-runs/<runId>/（有 change 戳的留给归档精确回收；stage-reviews / verify-runs 本轮不动）。
 *
 * @param {{ cwd: string, specDir?: string|null, confirm?: boolean }} opts
 */
export async function gcUnstampedExecuteRuns({ cwd, specDir = null, confirm = false }) {
  const pointer = resolvePointer(cwd)
  const localSpec = specDir && existsSync(specDir) ? specDir : join(cwd, '.sillyspec')
  const authoritySpecRoot = (pointer.present && pointer.specRoot && existsSync(pointer.specRoot))
    ? pointer.specRoot
    : localSpec
  const runtimeRoot = (pointer.runtimeRoot && existsSync(pointer.runtimeRoot))
    ? pointer.runtimeRoot
    : join(authoritySpecRoot, '.runtime')
  const execDir = join(runtimeRoot, 'execute-runs')
  if (!existsSync(execDir)) {
    return {
      action: 'skipped',
      reason: '未找到 execute-runs 目录',
      runtime_root: runtimeRoot,
      candidates: [],
      skipped: [],
      errors: [],
      count: 0,
    }
  }

  const activeNames = listChanges(authoritySpecRoot)
  const archiveNames = listDirNames(join(authoritySpecRoot, 'changes', 'archive'))
    .filter((n) => n !== 'archive')
  const active = new Set(activeNames)
  const archive = new Set(archiveNames)
  const archiveTasks = new Map()
  for (const n of archiveNames) {
    archiveTasks.set(n, loadTasksMd(join(authoritySpecRoot, 'changes', 'archive', n)))
  }
  const activeTasks = new Map()
  for (const n of activeNames) {
    activeTasks.set(n, loadTasksMd(join(authoritySpecRoot, 'changes', n)))
  }

  const candidates = []
  const skipped = []
  const errors = []
  let entries = []
  try {
    entries = readdirSync(execDir, { withFileTypes: true })
  } catch (e) {
    return {
      action: 'error',
      reason: e.message,
      runtime_root: runtimeRoot,
      candidates: [],
      skipped: [],
      errors: [{ error: e.message }],
      count: 0,
    }
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const runId = entry.name
    const runDir = join(execDir, runId)
    let inspected
    try {
      inspected = inspectExecuteRun(runDir)
    } catch (e) {
      errors.push({ runId, error: e.message })
      continue
    }
    if (inspected.hasStamp) {
      skipped.push({ runId, reason: 'has_stamp' })
      continue
    }
    const verdict = classifyUnstampedRun(inspected, { active, archive, archiveTasks, activeTasks })
    if (verdict.skip) {
      skipped.push({ runId, reason: verdict.reason, owner: verdict.owner || null })
      continue
    }
    candidates.push({ runId, owner: verdict.owner, via: verdict.via })
  }

  const removed = []
  if (confirm) {
    for (const c of candidates) {
      try {
        rmSync(join(execDir, c.runId), { recursive: true, force: true })
        removed.push(c.runId)
      } catch (e) {
        errors.push({ runId: c.runId, error: e.message })
      }
    }
  }

  return {
    action: confirm ? 'deleted' : 'dry_run',
    runtime_root: runtimeRoot,
    candidates,
    skipped,
    errors,
    removed: confirm ? removed : [],
    count: candidates.length,
  }
}

// ══ 2026-10-08-knowledge-graph（task-05，FR-03）：知识图完整性面 knowledge_graph_integrity ══
// 六检查项（design §4）：graph-dangling-route / graph-doc-dangling-ref / graph-dangling-anchor /
// graph-orphan-entry / graph-module-doc-gap / graph-changelog-dangling——全 warning 不阻断
// （沿 apply_manifest_drift advisory 先例）。图=解析时内存派生（D-003：不落盘不刷新）。
// 悬空目标可能活在跨仓（local.yaml repos 注册的其他仓）——聚合计数+样本，不逐条刷屏。
export function detectKnowledgeGraphIntegrity(cwd, specDir) {
  const base = { name: 'knowledge_graph_integrity', label: '知识图完整性', safe_actions: [] }
  try {
    if (!specDir || !existsSync(join(specDir, 'knowledge'))) {
      return { ...base, findings: ['无 knowledge/ 目录——skipped'], pass: true, severity: null, skipped: true }
    }
    // 动态 import 防加载面放大（doctor 主路径不触发图构建成本）
    const { graphOrphans, graphDangling, buildKnowledgeGraph } = requireKnowledgeGraph()
    const graph = buildKnowledgeGraph(specDir)
    const findings = []
    const sample = (arr, n = 3) => arr.slice(0, n).map(String)

    // ① route 悬空（弱边）：INDEX 路由行指向不存在锚点——条目节点存在性由建图保证，
    //    此处查目标手册文件本体（file 属性）是否在场
    const routeTargets = new Set()
    for (const e of (graph.byEdgeType.get('route') || [])) routeTargets.add(graph.nodes.get(e.t)?.attrs?.file || '')
    const danglingRoute = [...routeTargets].filter((f) => f && !existsSync(join(specDir, 'knowledge', f)))
    if (danglingRoute.length > 0) findings.push(`graph-dangling-route：${danglingRoute.length} 条 INDEX 路由指向不存在文件（${sample(danglingRoute).join('、')}）`)

    // ②③ 引用/锚点悬空（中/强边）：文件系统存在性（跨仓目标聚合计数不展开）
    const dangling = graphDangling(graph)
    // 跨仓分流（2026-10-09-graph-docrefs-noise）：crossRepo 目标活在独立仓（backend/frontend 等），
    // 计数注记不点名；本仓悬空点名样本。文档引用面的裸名短引用与跨仓引用在 graphDangling 已豁免。
    const byStrength = { strong: [], medium: [], weak: [] }
    let crossRepoCount = 0
    for (const d of dangling) {
      if (d.crossRepo) { crossRepoCount++; continue }
      byStrength[d.strength]?.push(`${d.edge.type}→${d.missing}`)
    }
    if (byStrength.strong.length > 0) findings.push(`graph-dangling-anchor：${byStrength.strong.length} 条强边锚点指向本仓不存在文件${crossRepoCount > 0 ? `（另有 ${crossRepoCount} 条跨仓目标不点名——平台代码在独立仓）` : ''}（样本 ${sample(byStrength.strong).join('、')}）`)
    if (byStrength.medium.length > 0) findings.push(`graph-doc-dangling-ref：${byStrength.medium.length} 条文档引用悬空（样本 ${sample(byStrength.medium).join('、')}）`)

    // ④ 孤儿条目
    const orphans = graphOrphans(graph)
    if (orphans.length > 0) findings.push(`graph-orphan-entry：${orphans.length} 个零关联节点（样本 ${sample(orphans.map((o) => o.node.label)).join('、')}）`)

    // ⑤ 模块文档缺口 / ⑥ changelog 行悬空：单一源判定（2026-10-08-graph-summary-consistency）
    // ——graphModuleDocGaps/graphChangelogDanglings 只在 knowledge-graph.js 定义，summary 四计数
    // 消费同一函数（口径一处定义两处消费，doctor↔summary 交叉断言钉死，防手抄副本漂移）
    const { graphModuleDocGaps, graphChangelogDanglings } = requireKnowledgeGraph()
    const docGap = graphModuleDocGaps(graph)
    if (docGap.length > 0) findings.push(`graph-module-doc-gap：${docGap.length} 个模块缺卡片或 changelog（样本 ${sample(docGap.map((n) => n.id.replace(/^module:/, ''))).join('、')}）`)

    const chlogDangling = graphChangelogDanglings(graph)
    if (chlogDangling.length > 0) findings.push(`graph-changelog-dangling：${chlogDangling.length} 条 changelog 行指向不存在变更/ql（样本 ${sample(chlogDangling).join('、')}）`)

    if (findings.length === 0) {
      return { ...base, findings: [`图完整性六检查通过（${graph.stats.nodeCount} 节点 / ${graph.stats.edgeCount} 边）`], pass: true, severity: null }
    }
    return { ...base, findings, pass: false, severity: CHECK_SEVERITY.WARNING }
  } catch (e) {
    return { ...base, findings: [`图构建降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

/**
 * 知识库全局号撞号检出（2026-12-14-sillyspec-c1-c3-knowledge task-06；D-004 / D-011@v4 / D-013@v2）。
 * 单一源 = decision-renumber.findDuplicateGlobalIds（与 `knowledge validate` / `knowledge renumber --duplicates`
 * 同口径）：同全局号（数字尾 / 哈希尾）不同变更 = 重复组（WARNING，N 方按变更名字典序全量标注）；
 * identity_drift（同变更同局部号对应多个全局号——存量幂等键漏洞）与 same_change_conflicts 只报不红；
 * legacy 局部号跨域合法共存不入。只读 WARNING，修复归 `knowledge renumber --duplicates`（人工触发）。
 */
/**
 * merge driver 注册三查（2026-12-14-sillyspec-c1-c3-knowledge task-05 / D-003 / D-009）：
 * attributesOk（.gitattributes 四规则在场）/ configOk（三条 merge.<名>.driver 已注册）/
 * pathOk（注册 bin 路径与当前 CLI 一致）；未注册或路径过期给 `sillyspec setup` 修复指引。
 * attributesOk 只查规则在场、不查 knowledge 目录是否被 git 跟踪（盲区 #3 接受）。
 */
export function detectMergeDriverRegistered(cwd) {
  const base = {
    name: 'merge_driver_registered',
    label: '知识库 merge driver 注册',
    safe_actions: [{ dimension: 'merge_driver_registered', action: 'run_setup', risk: 'safe', rationale: 'setup 幂等写入 .gitattributes 规则与本地 git config driver 命令串' }],
  }
  try {
    const repoRoot = cwd ? gitQuiet(cwd, ['rev-parse', '--show-toplevel']) : null
    if (!repoRoot) return { ...base, findings: ['非 git 仓库——merge driver 状态跳过'], pass: true, severity: null, skipped: true }
    // 未启用知识库面的仓（无 .sillyspec/knowledge、无 merge=sillyspec-* 规则、无 driver 配置）跳过不告警——
    // 否则全新/临时仓 doctor --json 恒因本维度 WARNING 退出 1，破坏既有「干净仓 doctor exit 0」契约。
    const hasKnowledge = existsSync(join(repoRoot, '.sillyspec', 'knowledge'))
    let hasAttrRule = false
    try {
      const ap = join(repoRoot, '.gitattributes')
      hasAttrRule = existsSync(ap) && readFileSync(ap, 'utf8').includes('merge=sillyspec-')
    } catch {}
    const hasDriverCfg = MERGE_DRIVER_CONFIGS.some((cfg) => gitQuiet(repoRoot, ['config', '--local', '--get', `merge.${cfg.name}.driver`]) != null)
    if (!hasKnowledge && !hasAttrRule && !hasDriverCfg) {
      return { ...base, findings: ['未启用知识库 merge driver（无 knowledge/、无 merge=sillyspec-* 规则、无 driver 配置）——跳过'], pass: true, severity: null, skipped: true }
    }
    const st = checkMergeDriverStatus({ repoRoot })
    if (st.attributesOk && st.configOk && st.pathOk) {
      return { ...base, findings: [`三态正常：.gitattributes 四规则在场 / 3 条 driver 已注册 / bin 路径一致（${st.expectedBin}）`], pass: true, severity: null }
    }
    const findings = []
    if (!st.attributesOk) findings.push(`attributes_missing: .gitattributes 缺 ${st.missingRules.length} 条规则（${st.missingRules.join(' ; ')}）——运行 sillyspec setup 修复`)
    if (!st.configOk) findings.push(`config_missing: 未注册 ${st.missingConfigs.join(' / ')}——运行 sillyspec setup 修复`)
    if (st.stalePath) findings.push(`path_stale: 已注册 driver 的 bin 路径与当前 CLI 不一致（期望 ${st.expectedBin}）——运行 sillyspec setup 刷新路径`)
    return { ...base, findings, pass: false, severity: CHECK_SEVERITY.WARNING }
  } catch (e) {
    return { ...base, findings: [`merge driver 状态检测降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

export function detectKnowledgeDuplicateIds(cwd, specDir) {
  const base = { name: 'knowledge_duplicate_ids', label: '知识库全局号撞号', safe_actions: ['sillyspec knowledge validate --json --spec-dir .sillyspec', 'sillyspec knowledge renumber --duplicates（dry-run 计划，人工确认后 --apply）'] }
  try {
    if (!specDir || !existsSync(join(specDir, 'knowledge'))) {
      return { ...base, findings: ['无 knowledge/ 目录——skipped'], pass: true, severity: null, skipped: true }
    }
    const { findDuplicateGlobalIds } = _kgRequire('./decision-renumber.js')
    const r = findDuplicateGlobalIds({ knowledgeRoot: join(specDir, 'knowledge') })
    const findings = []
    for (const g of r.duplicates) {
      const n = g.sections.length
      findings.push(`${g.kind} ${g.number}${g.version ? `@v${g.version}` : ''}：${n} 方撞号${n >= 3 ? '（N 方）' : ''}——${g.sections.map((s) => `${s.change || '（无变更）'}@${s.files.join('+')}`).join(' / ')}${g.crossedWithDrift ? '；crossed_with_drift（与 identity_drift 交叉，renumber 整组 manual）' : ''}${g.refs.length ? `；引用 ${g.refs.length} 处` : ''}`)
    }
    if (r.sameChangeConflicts.length > 0) findings.push(`same_change_conflicts：${r.sameChangeConflicts.length} 组同变更同号@版本内容不一致（fanout 副本漂移 / 自相矛盾，只报不修）`)
    if (r.identityDrift.length > 0) findings.push(`identity_drift：${r.identityDrift.length} 组同变更同局部号对应多个全局号（存量幂等按标题判定漏洞，只报不修）`)
    if (r.duplicates.length === 0) {
      return { ...base, findings: findings.length ? findings : ['无全局号撞号（legacy 局部号共存不计）'], pass: true, severity: findings.length ? null : null }
    }
    return { ...base, findings, pass: false, severity: CHECK_SEVERITY.WARNING }
  } catch (e) {
    return { ...base, findings: [`撞号检出降级（${e?.message || e}）——skipped`], pass: true, severity: null, skipped: true }
  }
}

// ESM 同步 require 桥：doctor 主体是同步管线，图模块按需加载（失败走上方 catch 的 skipped 分支）
import { createRequire as _kgCreateRequire } from 'module'
const _kgRequire = _kgCreateRequire(import.meta.url)
function requireKnowledgeGraph() {
  return _kgRequire('./knowledge-graph.js')
}
