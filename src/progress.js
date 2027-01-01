/**
 * SillySpec ProgressManager — 进度恢复管理
 *
 * 纯 Node.js，无外部依赖。支持多变更并行。
 *
 * 存储结构：
 *   .sillyspec/.runtime/sillyspec.db          — SQLite 数据库（权威状态源，含全局状态/项目名/活跃变更）
 *
 * 历史迁移：v1/v2 使用 progress.json 文件，v3 已全部迁移至 SQLite。
 * worktree-guard hook 直读 sillyspec.db，不再有 gate-status.json 缓存双源（task-10 废除）。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, appendFileSync, copyFileSync, readdirSync, statSync, realpathSync, lstatSync, readlinkSync } from 'fs';
import { RUNTIME_TEMP_DIRNAME, runtimeTempPath } from './runtime-paths.js'
import { timedSync } from './timing.js';
import { join, basename, dirname, resolve, sep } from 'path';
import { tmpdir, hostname } from 'os';
import { writeAtomicSync } from './fs-atomic.js';
import { DB } from './db.js';
import { openDatabase } from './db-engine.js';
import { checkExecuteCodeEvidence } from './stage-contract.js';
import { ConsistencyDoctor } from './progress/consistency-doctor.js';
import { ChangeRegistry } from './progress/change-registry.js';
import { StepStore } from './progress/step-store.js';
import { StageMachine } from './progress/stage-machine.js';
import { stageRegistry } from './stages/index.js';
import { STAGE_ORDER, MAIN_FLOW_ORDER, VALID_STAGES, STAGE_LABELS, SPEC_DIR_NAME, CURRENT_VERSION, emptyStage } from './progress/shared.js';
// 2026-10-13-thin-sync-stage：叶子模块（无内部依赖），同步投影读 thin 出身用——
// 叶子化避免本文件为读一个状态文件拉入 flow 协议整条依赖链（评审 P3 勘误：
// flow.js 静态 import 闭包实测不达本文件，非循环依赖问题）。
import { readFlowState } from './flow-state.js';
// resolveSpecDir 单一真相源在 src/run/shared.js（含 home 拒绝守卫，坑 cwd-correction-home-collision
// 根治：home 下 .sillyspec 恒不命中，防 smoke/临时目录污染自我延续）。此处 re-export 保持
// 既有 import 路径兼容；run/shared.js 对 progress.js 只有动态 import，无静态循环。
import { resolveSpecDir, checkPlatformManaged, PLATFORM_MANAGED_FILENAME, isSelfReferentialSpecRoot, isTempResidueSpecRoot } from './run/shared.js';
export { resolveSpecDir };

// 默认规范目录名（相对于 cwd）
// SPEC_DIR_NAME → ./progress/shared.js（W6 Step9d）
const RUNTIME_SUBDIR = '.runtime';

// import() 的 pre-import 快照保留份数。这类快照只服务「刚 pull 完发现平台盖错、要退回
// pull 前」这一个场景，最新一份即可覆盖；越旧的快照 schema 可能已 bump，恢复价值随时间衰减。
// 可用 SILLYSPEC_PREIMPORT_BAK_KEEP 覆盖（灾难排查期想多留几份时）。
const PRE_IMPORT_BAK_KEEP_DEFAULT = 1;
const PRE_IMPORT_BAK_RE = /^sillyspec\.db\.pre-import-.*\.bak$/;

/**
 * 向上查找含 .sillyspec 目录的祖先目录——实现已收敛至 src/run/shared.js（单一真相源，
 * 含 home 拒绝守卫），此处 re-export。见顶部 import 说明。
 */

/**
 * 修订号 CAS 条件未命中哨兵（2026-12-28-mm-t2-progress-cas T2 / D-004@v1）：
 * writeWithRevision / _writeImpl 条件分支里 `UPDATE ... WHERE revision = ?` 命中 0 行时抛出，
 * 令 runTransaction 整笔 ROLLBACK（子表 stages/steps/approvals/batch 一行不写）；外层捕获后
 * 转成冲突结果对象（ok:false / reason:'revision_conflict' / expectedRevision / currentRevision），
 * 不向调用方抛错。「缺行」不走哨兵（入口先判定，返回 reason:'missing_row'）。
 */
class CasRevisionConflictError extends Error {
  constructor(expectedRevision) {
    super(`revision_conflict（expected ${expectedRevision}）`);
    this.name = 'CasRevisionConflictError';
    this.code = 'CAS_REVISION_CONFLICT';
    this.expectedRevision = expectedRevision;
  }
}

/**
 * 平台指针不可达错误。pointer 存在但失效时抛出，阻止静默回退到本地孤儿 db。
 * 逃生口：显式 --spec-dir 绕过 pointer 校验。
 */
export class PointerUnreachableError extends Error {
  constructor({ pointerPath, specRoot, reason, hint }) {
    super(
      `平台指针不可用：${reason}\n` +
      `  pointer: ${pointerPath}\n` +
      `  specRoot: ${specRoot || '(缺失)'}\n` +
      `修复：${hint}`
    );
    this.name = 'PointerUnreachableError';
    this.pointerPath = pointerPath;
    this.specRoot = specRoot || null;
  }
}

/**
 * 平台接管声明生效错误（指针缺失但声明存在）。fail-closed 入口一：
 * 防指针被 cleanup/STALE 清理或项目挪动后裸调静默建本地进度库（状态分裂根因）。
 *
 * ⚠️ 不覆写 this.name（保持父类的 'PointerUnreachableError'）——CLI 顶层 catch 按
 * err?.name === 'PointerUnreachableError' 严格字符串匹配（index.js），子类改名会
 * 落通用错误分支打 stack noise。靠 message 首行"平台接管声明生效"区分场景。
 */
export class PlatformManagedError extends PointerUnreachableError {
  constructor({ declarationPath, specRoot }) {
    super({
      pointerPath: declarationPath,
      specRoot,
      reason: `平台接管声明生效——本项目已由平台托管，但恢复指针缺失（可能被 platform pointer --cleanup 清理或项目目录被移动），拒绝静默回退本地模式`,
      hint: `① 重跑平台 scan/init（带 --spec-root）重建指针；② 确认不再使用平台：sillyspec platform disconnect（删除接管声明）；③ 显式 --spec-dir <路径> 临时指定目录`,
    });
    this.declarationPath = declarationPath;
  }
}

/**
 * 跨仓 spec 根守卫错误（2026-12-01-knowledge-backflow-guard FR-02 / D-001@v1，
 * supersede 2026-11-04-junction-guard-rename-content D-001@v1「只告警不阻断」）。
 * pointer 解析出的 specRoot 与 cwd 分属不同 git 仓 = workspace junction/指针错绑
 * （2026-11-02～11-04 跨工作区污染事故实证：daemon 分身清理后把 specs/<wsId> 还原到
 * 错仓，平台仓 agent 会话的写面全部落进 sillyspec 仓——warn 级告警对 agent 会话无效，
 * agent 不会停下来人工裁决）。fail-closed 入口三：拒绝把进度/知识写进他仓。
 * 逃生阀：env SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT=1（临时跨仓只读诉求）→ 降回 warn 放行。
 *
 * ⚠️ 不覆写 this.name（同 PlatformManagedError）——CLI 顶层 catch 按 name 严格匹配渲染。
 */
class CrossRepoSpecRootError extends PointerUnreachableError {
  constructor({ pointerPath, specRoot, cwdRoot, specRootGit, hint }) {
    super({
      pointerPath,
      specRoot,
      reason: `平台 spec 根与当前目录分属不同 git 仓——workspace junction/指针疑似错绑（跨工作区污染事故形态），拒绝写入他仓\n` +
        `  cwd 仓：${cwdRoot}\n` +
        `  specRoot 仓：${specRootGit}`,
      hint,
    });
    this.cwdRoot = cwdRoot;
    this.specRootGit = specRootGit;
  }
}

/** 逃生阀真值判定：SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT ∈ {1,true,yes}（大小写不敏感）。 */
export function crossRepoEscapeHatchOn(env = process.env) {
  const v = String(env.SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT ?? '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

// ── 会话标识三级解析（2026-09-14-change-ownership-guards task-02，FR-01 / D-001@v1）──
// 优先级：--session flag > env SILLYSPEC_SESSION_ID > quick 场景 changeName（quick-<8hex>，
// 既有 sessionId 机制——guard 按 change 名落盘天然跨进程）> anon@<hostname> 机器级降级。
// 降级时打一次性教学 warning：指引 export SILLYSPEC_SESSION_ID=<唯一标识> 或 --session，
// 明示无标识时同机并行不设防（R-01 明示局限，防线=显式标识铁律+归档收口+--takeover 摩擦）。
// 「一次性」双层降频：进程内 memo（同进程多次解析只报一次）+ 跨进程 marker 文件窗口
// （warnSelfRefPointerOnce 同款模式；CLI 每次调用即新进程，纯进程 memo 会退化成每命令必报）。
const ANON_SESSION_WARN_MARKER = 'anon-session-warn.json';
const ANON_SESSION_WARN_WINDOW_MS = 24 * 60 * 60 * 1000; // 教学指引 24h 窗口（非告警，不设短窗）
const QUICK_SID_PATTERN_FOR_IDENTITY = /^quick-[0-9a-f]{8}$/;
let _anonSessionWarnedThisProcess = false;

/**
 * 解析本会话的所有权标识（纯函数 + 降级侧的一次性教学 warn）。
 * @param {{ flagSession?: string|null, quickChangeName?: string|null, cwd?: string|null, warn?: boolean }} [opts]
 *   - flagSession：--session flag 值（最高优先级；空串/空白视为未提供）
 *   - quickChangeName：quick 场景的 changeName（匹配 quick-<8hex> 才启用第三级）
 *   - cwd：教学 warning marker 落盘根（不提供则跳过跨进程降频，仅进程内 memo）
 *   - warn：false 关闭教学 warning（机器消费路径）
 * @returns {{session: string, source: 'flag'|'env'|'quick-session'|'anon-host'}}
 */
export function resolveSessionIdentity({ flagSession = null, quickChangeName = null, cwd = null, warn = true } = {}) {
  const flag = typeof flagSession === 'string' ? flagSession.trim() : '';
  if (flag) return { session: flag, source: 'flag' };
  const env = typeof process.env.SILLYSPEC_SESSION_ID === 'string' ? process.env.SILLYSPEC_SESSION_ID.trim() : '';
  if (env) return { session: env, source: 'env' };
  if (quickChangeName && QUICK_SID_PATTERN_FOR_IDENTITY.test(quickChangeName)) {
    return { session: quickChangeName, source: 'quick-session' };
  }
  const session = `anon@${hostname()}`;
  if (warn && !_anonSessionWarnedThisProcess) {
    let suppressed = false;
    if (cwd) {
      try {
        const markerDir = join(cwd, SPEC_DIR_NAME, RUNTIME_SUBDIR);
        mkdirSync(markerDir, { recursive: true });
        const markerPath = runtimeTempPath(markerDir, ANON_SESSION_WARN_MARKER);
        const now = Date.now();
        try {
          const m = JSON.parse(readFileSync(markerPath, 'utf8'));
          if (m && Number.isFinite(m.at) && now - m.at < ANON_SESSION_WARN_WINDOW_MS) suppressed = true;
        } catch { /* 无 marker / 损坏 → 首报 */ }
        if (!suppressed) writeFileSync(markerPath, JSON.stringify({ at: now }) + '\n');
      } catch { /* marker 落盘失败 → 照常 warn（降频是优化不是语义） */ }
    }
    if (!suppressed) {
      _anonSessionWarnedThisProcess = true;
      console.warn(`⚠️ 未显式配置会话标识，所有权护栏已降级为机器级标识 ${session}（只拦他机，同机并行会话不设防）`);
      console.warn(`   指引：会话启动时 export SILLYSPEC_SESSION_ID=<唯一标识>（如 agent 名+任务名），或在接管类命令上带 --session <唯一标识>（三级解析最高优先级）`);
      console.warn(`   （24 小时内不重复提示）`);
    }
  }
  return { session, source: 'anon-host' };
}

/**
 * 平台感知的 specDir 解析（fail-closed，所有 CLI 子命令统一入口）。
 *
 * 优先级：显式 --spec-dir > pointer.specRoot（可达）> resolveSpecDir(cwd)。
 *
 * fail-closed 语义（修复"状态穿越"定时炸弹）：
 *   一旦项目进入过平台模式（pointer 文件存在），pointer 失效（specRoot 不可达 /
 *   损坏 / 缺字段）不再静默回退到本地——否则会读到切平台前的过期本地 db。
 *   此时抛 PointerUnreachableError，由 CLI 顶层捕获并打印修复引导。
 *
 *   无 pointer = 纯本地项目（从未平台 scan），正常走本地解析，不受影响。
 */
/** 向上找 .git 所在目录（无 git 返回 null）——跨仓错绑告警的比对原语。 */
function gitRootOf(startPath) {
  let cur = resolve(startPath)
  for (;;) {
    if (existsSync(join(cur, '.git'))) return cur
    const parent = dirname(cur)
    if (parent === cur) return null
    cur = parent
  }
}

/** 跨仓错绑守卫（2026-11-04-junction-guard-rename-content FR-01 告警 → 2026-12-01-knowledge-
 *  backflow-guard FR-02 升级默认阻断）：cwd 与解析出的 specRoot 分属不同 git 仓 = workspace
 *  junction/指针错绑形态（2026-11-02～11-04 跨工作区污染事故：平台 workspace junction 指向
 *  sillyspec 仓，CLI 忠实跟随仅 warn，平台仓 agent 会话照跑，sillyspec 内容经平台 token
 *  推进平台 workspace）。双侧都有 .git 才比对（裸快照目录不误报）。
 *  处置：默认抛 CrossRepoSpecRootError fail-closed（warn 的消费者是 agent 会话，agent 不会
 *  停下裁决）；逃生阀 env SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT 真值时降回 11-04 版 warn
 *  放行（临时跨仓只读诉求，文案逐字保留）。 */
export function guardCrossRepoSpecRoot(cwd, specRoot, pointerPath) {
  let cwdRoot = null
  let specRootGit = null
  // realpath 坍缩（2026-12-01 E2E 实证）：runCommand 恢复链回填的 specRoot 是 daemon junction
  // 路径（~/.sillyhub/daemon/specs/<wsId>），gitRootOf 沿该路径向上不穿透 junction 永远找不到
  // .git → specRootGit 恒 null → 守卫静默放行。函数内自做 realpath（resolvePlatformSpecDir
  // 调用点已坍缩则幂等；失败回退原值，保守不干预）。
  try {
    const canonical = realpathSync(specRoot)
    if (canonical) specRoot = canonical
  } catch { /* realpath 失败 → 原值 */ }
  try { cwdRoot = gitRootOf(cwd) } catch { /* 比对失败静默（守卫 fail-open） */ }
  try { specRootGit = gitRootOf(specRoot) } catch { /* 同上 */ }
  if (!cwdRoot || !specRootGit || cwdRoot === specRootGit) return
  if (crossRepoEscapeHatchOn()) {
    console.warn(
      `⚠️ 平台 spec 根与当前目录分属不同 git 仓——workspace junction/指针疑似错绑（跨工作区污染事故形态）。\n` +
      `   cwd 仓：${cwdRoot}\n` +
      `   specRoot 仓：${specRootGit}\n` +
      `   检查 ${pointerPath} 的 specRoot 与 ~/.sillyhub/daemon/specs/ 下对应 workspace 的 junction 绑定；或 sillyspec platform pointer --cleanup 后重扫。命令继续执行，请人工裁决。`
    )
    return
  }
  throw new CrossRepoSpecRootError({
    pointerPath,
    specRoot,
    cwdRoot,
    specRootGit,
    hint: [
      `① 核对 ~/.sillyhub/daemon/specs/ 下对应 workspace 的 junction 绑定是否指向本仓（错绑形态）`,
      `② sillyspec platform pointer --cleanup 删除 ${pointerPath} 后重扫`,
      `③ 确需临时跨仓操作（只读查询他仓快照）：SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT=1 降为告警放行`,
    ].join('\n   '),
  })
}

export function resolvePlatformSpecDir(cwd, explicitSpecDir = null) {
  if (explicitSpecDir) return resolve(explicitSpecDir);
  const pointerPath = join(resolve(cwd), '.sillyspec-platform.json');
  if (!existsSync(pointerPath)) {
    // 指针缺失：查平台接管声明（fail-closed 入口一）。声明存在 = 项目进过平台模式，
    // 指针丢失不该静默当纯本地项目处理（会建本地进度库 → 状态分裂）。
    const decl = checkPlatformManaged(cwd);
    if (decl) {
      // temp 残留降级（2026-09-08 temp 投毒治理）：声明 specRoot 在系统 temp 且 cwd 不在
      // temp → 可证伪的测试/联调残留（真实平台 spec 根永不在 temp），与指针路径的 temp
      // 警告（下方 resolvedTmp 分支）及自指声明降级（run/command.js 恢复链）同类。warn +
      // 自动清理声明后按本地模式继续——不清理则每次命令重复 warn，且 disconnect 会连带
      // 清 local.yaml platform 段误伤真实平台连接，不适合作为残留清理手段。
      // 删除失败仍按本地继续（best effort；下次命令重复 warn 提示手动清理）。
      if (isTempResidueSpecRoot(cwd, decl.specRoot)) {
        const declarationPath = join(resolve(cwd), PLATFORM_MANAGED_FILENAME);
        console.warn(`⚠️ 检测到 temp 残留平台接管声明（specRoot 指向系统 temp 目录：${decl.specRoot}，测试/联调投毒特征），已自动清理并按本地模式运行: ${declarationPath}`);
        try { unlinkSync(declarationPath) } catch { /* best effort */ }
        return resolveSpecDir(cwd);
      }
      throw new PlatformManagedError({
        declarationPath: join(resolve(cwd), PLATFORM_MANAGED_FILENAME),
        specRoot: decl.specRoot,
      });
    }
    return resolveSpecDir(cwd);
  }
  // pointer 存在 = 进过平台模式，严格校验，不静默回退
  let ptr;
  try {
    ptr = JSON.parse(readFileSync(pointerPath, 'utf8'));
  } catch (e) {
    throw new PointerUnreachableError({
      pointerPath,
      specRoot: null,
      reason: `pointer 文件损坏（${e.message}）`,
      hint: `sillyspec platform pointer --cleanup 删除后重跑平台 scan`,
    });
  }
  if (!ptr.specRoot) {
    throw new PointerUnreachableError({
      pointerPath,
      specRoot: null,
      reason: 'pointer 缺少 specRoot 字段',
      hint: `sillyspec platform pointer --cleanup 删除后重跑平台 scan`,
    });
  }
  if (!existsSync(ptr.specRoot)) {
    // 悬空 junction 专项诊断（坑 2026-11-10-worktree-remove-dangling-spec-junction）：
    // daemon spec junction 在 worktree 拆除后悬空（existsSync 对悬空链判 miss）——原提示
    // 「daemon 未起？」误导排查方向，且悬空前的静默空读窗曾致「未找到进度数据=全部收口」误判。
    try {
      const lst = lstatSync(ptr.specRoot)
      if (lst.isSymbolicLink()) {
        const danglingTarget = readlinkSync(ptr.specRoot)
        const repoSpec = join(dirname(pointerPath), '.sillyspec')
        throw new PointerUnreachableError({
          pointerPath,
          specRoot: ptr.specRoot,
          reason: `pointer.specRoot 是悬空链接（目标不存在：${danglingTarget}${danglingTarget.includes('.worktrees') ? '——worktree 拆除后 daemon spec junction 未还原' : ''}）`,
          hint: [
            `修复（约 1 分钟）：`,
            `  ①删除悬空链接：rm "${ptr.specRoot}"（对 junction 安全，只删链接不删目标）`,
            `  ②重指主仓：${process.platform === 'win32' ? `cmd /c mklink /J "${ptr.specRoot}" "${repoSpec}"` : `ln -s "${repoSpec}" "${ptr.specRoot}"`}${existsSync(repoSpec) ? '' : `（注意：${repoSpec} 不在场，先核对仓库根）`}`,
            `  ③重跑本命令，并用 sillyspec status 核对活跃变更列表非空（意外为空=仍悬空）`,
          ].join('\n'),
        })
      }
    } catch (e) {
      if (e instanceof PointerUnreachableError) throw e
      /* 非 symlink 形态 / lstat 失败 → 走通用提示 */
    }
    throw new PointerUnreachableError({
      pointerPath,
      specRoot: ptr.specRoot,
      reason: 'pointer.specRoot 路径不存在（daemon 未起？已迁移？）',
      hint: `启动 SillyHub daemon；或 sillyspec doctor --json 诊断；或显式 --spec-dir <本地路径> 临时走本地`,
    })
  }
  // 驾驭：pointer 指向 OS temp 目录几乎肯定是陈旧测试/CI 残留（合法项目不会把 specRoot 放 temp）。
  // 历史：npm test 等会写 pointer 到 Temp/spec-dir-test-*，不清理则污染真实环境，所有命令静默落错库。
  // 非阻断警告：让 agent 知道当前解析到的 specDir 可疑，而非静默写到死库。
  const resolvedTmp = resolve(tmpdir());
  if (resolve(ptr.specRoot) === resolvedTmp || resolve(ptr.specRoot).startsWith(resolvedTmp + sep)) {
    console.warn(
      `⚠️  平台 pointer 的 specRoot 指向系统 temp 目录：${ptr.specRoot}\n` +
      `   这通常是陈旧的测试/CI 残留，命令会写进这个可疑库而非你当前项目。\n` +
      `   修复：sillyspec platform pointer --cleanup（删除 ${pointerPath}），或删除该 pointer 文件后回到项目目录重跑。`
    );
  }
  // junction 规范化（2026-09-10 驾驭小结第五批①，用户实锤「design-init/endpoints 落盘路径
  // 偶发锚到 daemon junction 副本」）：daemon 写入的 pointer specRoot 可能是通向真实 spec 根的
  // junction/symlink 路径——经 junction 读写与真实路径同文件（无害）但路径呈现与比对漂移、
  // junction 随 daemon 生命周期可能蒸发。realpath 坍缩为真实路径（失败回退原值，保守不干预）。
  let resolvedSpecRoot = ptr.specRoot
  try {
    const canonical = realpathSync(ptr.specRoot)
    if (canonical && canonical !== ptr.specRoot) resolvedSpecRoot = canonical
  } catch { /* realpath 失败（权限/竞态删除）→ 原值（上方已过存在性检查） */ }
  guardCrossRepoSpecRoot(cwd, resolvedSpecRoot, pointerPath)
  return resolvedSpecRoot;
}

/**
 * resolvePlatformSpecDir 的 platformOpts 版本：除 specRoot 外连 runtimeRoot 一起恢复。
 *
 * 供 register-stage-review / backfill-reviews 等需要拼 runtime 路径（marker、stage-reviews、
 * execute-runs）的顶层子命令使用——此前这些 case 只认显式 --spec-dir，平台模式（指针存在）
 * 下 specRoot 缺失 → 下游回退 join(cwd,'.sillyspec')，在项目本地找 design.md 报「主审查文档
 * 不存在」，逼 agent 手算 docHash 兜底（2026-08-26 实证）。
 *
 * 语义（与 resolvePlatformSpecDir / runCommand 恢复链对齐）：
 *   - 显式 --spec-dir：{ specRoot: resolve(显式), runtimeRoot: null }（runtimeRoot 走
 *     resolveRuntimeRoot 默认 specRoot/.runtime）；
 *   - 无指针：调一次 resolvePlatformSpecDir 保留接管声明 fail-closed（声明存在 →
 *     PlatformManagedError 上抛），随后返回 null = 纯本地，调用方 platformOpts 保持空；
 *   - 有指针：specRoot 经 resolvePlatformSpecDir 全量校验（损坏/缺字段/不可达 →
 *     PointerUnreachableError 上抛），另读指针 runtimeRoot；自指回环（repo-native junction）
 *     忽略指针返回 null（对齐 run/command.js:326 恢复链免疫）。
 *
 * @param {string} cwd 项目根
 * @param {string|null} [explicitSpecDir] 显式 --spec-dir
 * @returns {{ specRoot: string, runtimeRoot: string|null } | null} null = 纯本地（不设 specRoot）
 */
export function resolvePlatformOpts(cwd, explicitSpecDir = null) {
  if (explicitSpecDir) return { specRoot: resolve(explicitSpecDir), runtimeRoot: null }
  const pointerPath = join(resolve(cwd), '.sillyspec-platform.json')
  const hasPointer = existsSync(pointerPath)
  // 无指针也先过 resolvePlatformSpecDir：接管声明存在时它负责 fail-closed 上抛
  const specRoot = resolvePlatformSpecDir(cwd, null)
  if (!hasPointer) return null
  if (isSelfReferentialSpecRoot(cwd, specRoot)) return null
  let runtimeRoot = null
  try {
    runtimeRoot = JSON.parse(readFileSync(pointerPath, 'utf8')).runtimeRoot || null
  } catch { /* specRoot 校验已在 resolvePlatformSpecDir 内做过，此处仅补读字段 */
  }
  return { specRoot, runtimeRoot }
}

const CHANGES_SUBDIR = 'changes';
// CURRENT_VERSION → ./progress/shared.js（W6 Step9d）
// VALID_STAGES → ./progress/shared.js（W6 Step9c）
// VALID_STATUSES → ./progress/step-store.js（updateStep 专用，本地化）


// ── ProgressManager ──

/**
 * 预览进度读出口（2026-09-23-watcher-preview-progress task-03 / FR-04）：
 * 读 watcher 预览行（authority='watcher'，读侧保险丝之外的显式出口）+ evidence 解析。
 * 纯只读短连接；库缺失/变更未注册/异常 → { exists:false, stages:[] }（fail-open）。
 */
export function readPreviewProgress(specDir, changeName) {
  if (!specDir || !changeName) return { exists: false, stages: [] }
  let db = null
  try {
    db = openDatabase(join(specDir, '.runtime', 'sillyspec.db'), { readOnly: true })
    const changeRow = db.prepare('SELECT id FROM changes WHERE name = ?').get(changeName)
    if (!changeRow) return { exists: false, stages: [] }
    const rows = db.prepare(
      "SELECT stage, status, started_at, preview_evidence FROM stages WHERE change_id = ? AND authority = 'watcher' ORDER BY stage"
    ).all(changeRow.id)
    return {
      exists: true,
      stages: rows.map((r) => {
        let evidence = null
        try { evidence = r.preview_evidence ? JSON.parse(r.preview_evidence) : null } catch { evidence = null }
        return { stage: r.stage, status: r.status, startedAt: r.started_at, evidence }
      }),
    }
  } catch {
    return { exists: false, stages: [] }
  } finally {
    if (db) { try { db.close() } catch { /* 只读关闭失败不放大 */ } }
  }
}

export class ProgressManager {
  /** 模块级 DB 连接池：Map<dbPath, DB>（SEC-09/PERF-10，见 _ensureDB 注释） */
  static _dbPool = new Map();

  /**
   * @param {object} [opts]
   * @param {string} [opts.specDir] - 规范目录绝对路径（默认 cwd/.sillyspec）
   */
  constructor(opts = {}) {
    this._customSpecDir = opts.specDir || null;
    this._consistency = new ConsistencyDoctor(this);
    this._changeRegistry = new ChangeRegistry(this);
    this._stepStore = new StepStore(this);
    this._stageMachine = new StageMachine(this);
    // 2026-12-28-mm-t2-progress-cas T2：本实例自写修订号镜像（同命令续锚用，见 _noteOwnRevision）
    this._ownRevisions = new Map();
  }

  /**
   * 记录本实例自己写入后观察到的修订号（2026-12-28-mm-t2-progress-cas T2 同命令续锚规则）：
   * 同一命令内散落写点（updateChangeMeta / unregisterChange / _touchLocalModified 等直接 SQL
   * 写）经本实例落盘后记下新 revision，completeStep 的 CAS 锚据此续用；别的进程/别的 pm
   * 实例的写入不会更新本镜像——外部推进仍会被 CAS 拒绝察觉。
   */
  _noteOwnRevision(changeName, revision) {
    if (changeName && Number.isFinite(revision)) this._ownRevisions.set(changeName, revision);
  }

  /** 读本实例最近一次自写后观察到的修订号（无记录 → null） */
  getOwnRevision(changeName) {
    return this._ownRevisions && this._ownRevisions.has(changeName) ? this._ownRevisions.get(changeName) : null;
  }

  // ── 路径工具 ──

  /** 获取 specDir（优先自定义，否则向上查找含 .sillyspec 的目录，fallback 到 cwd/.sillyspec） */
  _getSpecDir(cwd) {
    if (this._customSpecDir) return this._customSpecDir;
    // specDir 对给定 cwd 在进程生命周期内不变（.sillyspec 目录不会被移动），
    // 按 cwd 缓存，避免每次路径解析都向上 existsSync 遍历目录树（热路径）。
    if (!this._specDirCache) this._specDirCache = new Map();
    const cached = this._specDirCache.get(cwd);
    if (cached) return cached;
    const resolved = resolveSpecDir(cwd);
    this._specDirCache.set(cwd, resolved);
    return resolved;
  }

  _runtimePath(cwd, ...parts) {
    return join(this._getSpecDir(cwd), RUNTIME_SUBDIR, ...parts);
  }

  _changePath(cwd, changeName, ...parts) {
    return join(this._getSpecDir(cwd), CHANGES_SUBDIR, changeName, ...parts);
  }

  _ensureRuntimeDir(cwd) {
    const runtimeDir = this._runtimePath(cwd);
    if (!existsSync(runtimeDir)) {
      mkdirSync(runtimeDir, { recursive: true });
      for (const d of ['artifacts', 'history', 'logs', 'templates', 'state', 'temp']) {
        mkdirSync(join(runtimeDir, d), { recursive: true });
      }
    }
  }

  /**
   * 懒初始化 DB 连接，缓存在实例上（better-sqlite3 同步 API，init 无 async）。
   *
   * SEC-09/PERF-10（2026-08-20 体检）：连接额外进模块级 Map<dbPath, DB> 单例——
   * 一条平台命令此前会 new 多个 ProgressManager（triggerPull / sync / import 各建），
   * 同一 sillyspec.db 被 open 3-5 次，每次重跑 PRAGMA + schema 探测，且多连接
   * 提升 SQLITE_BUSY 概率、Windows 残留句柄影响文件替换。CLI 短进程生命周期内
   * dbPath 不变，进程退出由 OS 回收句柄（node:sqlite 无显式泄漏）；进程内共享
   * 单连接后 WAL 写竞争面反而缩小。
   */
  _ensureDB(cwd) {
    if (!this._db) {
      const dbPath = this._runtimePath(cwd, 'sillyspec.db');
      let db = ProgressManager._dbPool.get(dbPath);
      if (!db) {
        db = new DB(dbPath);
        db.init();
        ProgressManager._dbPool.set(dbPath, db);
      }
      this._db = db;
    }
    return this._db;
  }

  _ensureChangeDir(cwd, changeName) {
    const dir = this._changePath(cwd, changeName);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    return dir;
  }

  // ── 全局状态 ──

  readGlobal(cwd) {
    // SQL: SELECT FROM project + changes
    const db = this._ensureDB(cwd);
    const sqlDb = db.getDb();

    // 读取 project 行（id=1）
    const row = sqlDb.prepare('SELECT name, schema_version FROM project WHERE id = 1').get();
    if (row === undefined) return null;
    const { name, schema_version: schemaVersion } = row;

    // 读取 active 变更列表
    const changeRows = sqlDb.prepare("SELECT name FROM changes WHERE status = 'active' ORDER BY name").all();
    const activeChanges = changeRows.map(r => r.name);

    return {
      _version: schemaVersion,
      project: name,
      activeChanges,
    };
  }

  // ── 变更级别状态 ──

  /**
   * 读取指定变更的 progress（SQL 版）
   * @param {string} cwd
   * @param {string|null} changeName - 变更名，null 时尝试自动检测
   * @returns {object|null} 与 SQLite 查询结果一致的 JS 对象
   */
  read(cwd, changeName = null) {
    // 自动检测变更名（listChanges 已在 task-08 同步化，此处直接拿到活跃变更数组）
    if (!changeName) {
      const changes = this.listChanges(cwd);
      if (changes.length === 1) {
        changeName = changes[0];
      } else {
        // 多个或零个活跃变更，无法确定
        return null;
      }
    }

    const db = this._ensureDB(cwd);
    const sqlDb = db.getDb();

    // 2026-12-28-mm-t2-progress-cas T2（D-004@v1）：整段读包进读事务——6 段 SELECT 共享同一
    // 一致性快照（此前无事务包裹，并发写窗口内可读到撕裂快照），并在同快照内取 changes.revision。
    return db.transaction(() => {
    // 1. 从 changes 表获取基本信息（含变更级修订号 revision——CAS 版本锚，独立于 stages.revision）
    const changeRow = sqlDb.prepare('SELECT id, name, current_stage, no_worktree, last_active, revision FROM changes WHERE name = ?').get(changeName);
    if (changeRow === undefined) return null;
    const { id: changeId, name: cName, current_stage: currentStage, no_worktree: noWorktree, last_active: lastActive, revision: changeRevision } = changeRow;

    // 2. 从 stages 表获取所有阶段（含 revision 列）
    const stageRows = sqlDb.prepare(`SELECT id, stage, status, started_at, completed_at, revision, reopened_from_step, reopened_at, stale_reason, reopen_head FROM stages WHERE change_id = ? AND (authority = 'cli' OR authority IS NULL) ORDER BY id`).all(changeId);
    const stageMap = {};
    const stageIds = [];
    for (const row of stageRows) {
      const { id: sId, stage, status, started_at: startedAt, completed_at: completedAt, revision, reopened_from_step: reopenedFromStep, reopened_at: reopenedAt, stale_reason: staleReason, reopen_head: reopenHead } = row;
      stageMap[stage] = { _dbId: sId, status, startedAt, completedAt,
        ...(revision != null ? { revision } : {}),
        ...(reopenedFromStep ? { reopenedFromStep } : {}),
        ...(reopenedAt ? { reopenedAt } : {}),
        ...(staleReason ? { staleReason } : {}),
        ...(reopenHead ? { reopenHead } : {}),
      };
      stageIds.push(sId);
    }

    // 3. 从 steps 表获取所有步骤
    const stepsByStage = {};
    if (stageIds.length > 0) {
      const placeholders = stageIds.map(() => '?').join(',');
      const stepRows = sqlDb.prepare(
        `SELECT stage_id, name, status, output, completed_at, ordering, wait_reason, wait_options, wait_answer, waited_at, wait_answers, wait_round, max_wait_rounds FROM steps WHERE stage_id IN (${placeholders}) AND (authority = 'cli' OR authority IS NULL) ORDER BY stage_id, ordering`
      ).all(...stageIds);
      // 按阶段分组步骤
      for (const row of stepRows) {
        const { stage_id: stageId, name, status, output, completed_at: completedAt, wait_reason: waitReason, wait_options: waitOptions, wait_answer: waitAnswer, waited_at: waitedAt, wait_answers: waitAnswersJson, wait_round: waitRound, max_wait_rounds: maxWaitRounds } = row;
        if (!stepsByStage[stageId]) stepsByStage[stageId] = [];
        let waitAnswers = null;
        if (waitAnswersJson) {
          try { waitAnswers = JSON.parse(waitAnswersJson); } catch (e) { console.warn(`[progress] waitAnswers JSON 损坏，已跳过: ${e.message}`); }
        }
        stepsByStage[stageId].push({
          name, status, output, completedAt,
          ...(waitReason ? { waitReason } : {}),
          ...(waitOptions ? { waitOptions } : {}),
          ...(waitAnswer ? { waitAnswer } : {}),
          ...(waitedAt ? { waitedAt } : {}),
          ...(waitAnswers ? { waitAnswers } : {}),
          ...(waitRound != null ? { waitRound } : {}),
          ...(maxWaitRounds != null ? { maxWaitRounds } : {}),
        });
      }
    }

    // 4. 从 batch_progress 表获取批量进度
    const batchRow = sqlDb.prepare('SELECT total, completed, failed, skipped FROM batch_progress WHERE change_id = ?').get(changeId);
    let batchProgress = undefined;
    if (batchRow !== undefined) {
      const { total, completed, failed, skipped } = batchRow;
      batchProgress = { total, completed, failed, skipped };
    }

    // 5. 获取项目名
    const projectRow = sqlDb.prepare('SELECT name FROM project WHERE id = 1').get();
    const projectName = projectRow !== undefined ? projectRow.name : '';

    // 6. 组装为兼容对象
    const stages = {};
    // 先填充所有 VALID_STAGES
    for (const s of VALID_STAGES) {
      stages[s] = emptyStage();
    }
    // 用 DB 数据覆盖
    for (const [stage, info] of Object.entries(stageMap)) {
      const steps = (stepsByStage[info._dbId] || []).map(s => ({
        name: s.name,
        status: s.status,
        output: s.output,
        completedAt: s.completedAt,
        ...(s.waitReason ? { waitReason: s.waitReason } : {}),
        ...(s.waitOptions ? { waitOptions: s.waitOptions } : {}),
        ...(s.waitAnswer ? { waitAnswer: s.waitAnswer } : {}),
        ...(s.waitedAt ? { waitedAt: s.waitedAt } : {}),
        ...(s.waitAnswers ? { waitAnswers: s.waitAnswers } : {}),
        ...(s.waitRound != null ? { waitRound: s.waitRound } : {}),
        ...(s.maxWaitRounds != null ? { maxWaitRounds: s.maxWaitRounds } : {}),
      }));
      stages[stage] = {
        status: info.status,
        steps,
        startedAt: info.startedAt,
        completedAt: info.completedAt,
        // Revision v1 fields
        ...(info.revision ? { revision: info.revision } : {}),
        ...(info.reopenedFromStep ? { reopenedFromStep: info.reopenedFromStep } : {}),
        ...(info.reopenedAt ? { reopenedAt: info.reopenedAt } : {}),
        ...(info.staleReason ? { staleReason: info.staleReason } : {}),
        // Reopen 轮次锚（2026-12-15-autotick-change-attribution D-003@v1）：stages.reopen_head 列
        ...(info.reopenHead ? { reopenHead: info.reopenHead } : {}),
      };
    }

    const result = {
      // 版本单一源（2026-09-27-change-birth-stage-brainstorm 收敛）：此前是字面量 6，
      // v7 bump（watcher-preview-progress）漏改此处成「四处一致」之外的第五处漂移。
      _version: CURRENT_VERSION,
      project: projectName,
      currentChange: cName,
      currentStage: currentStage || '',
      lastActive: lastActive || null,
      // 变更级修订号（与上方 stages/steps/approvals 同一读事务快照；向后兼容：既有调用方忽略未知字段）
      revision: Number.isFinite(changeRevision) ? changeRevision : 0,
      stages,
    };

    // noWorktree
    if (noWorktree) result.noWorktree = true;

    // batchProgress（仅在 DB 中有记录时才包含）
    if (batchProgress) result.batchProgress = batchProgress;

    return result;
    });
  }

  /**
   * 读进度数据 + 修订号（同一一致性快照）——CAS 调用的入口读。
   * 三态可区分（D-006@v1）：
   *   - 缺行（变更不存在）→ null
   *   - DB 读失败（异常）→ 抛错（fail-closed，调用方不得伪造版本 0 继续）
   *   - 无版本存量（旧库迁移后 revision=0）→ { progress, revision: 0 }
   * @param {string} cwd
   * @param {string} changeName
   * @returns {{ progress: object, revision: number } | null}
   */
  readWithRevision(cwd, changeName) {
    if (!changeName) return null;
    const progress = this.read(cwd, changeName);
    if (!progress) return null;
    return { progress, revision: Number.isFinite(progress.revision) ? progress.revision : 0 };
  }

  /**
   * 同步专用六表完整序列化（design §8/B1，task-02 / D-005@v2 / FR-07）。
   * 与 read()（聚合视图，不读 approvals 且 changes 只投影五列）不同，本方法输出真正六表投影，
   * 作为同步载体（ProgressManager.import() 的逆运算，task-03）。
   *
   * 输出契约（字段名 = DB 列名 snake_case，import 直接对列写回，round-trip 无映射损耗）：
   *   project        { name, schema_version }                                        —— 全局单行稳定字段（id/created_at/updated_at 本地元数据不同步）
   *   changes        [{ name, current_stage, status, last_active,
   *                      last_synced_platform_ts, last_local_modified_ts, owner_session }] —— 只投影流程进度列
   *                     + 所有权列 owner_session（v6，2026-09-14-change-ownership-guards D-005@v1；
   *                     NULL=无主随 payload 带出，平台消费端不强制）；
   *                     排除 isolation_* 系列 与 platform_* 系列（platform_change_id/workspace_id/last_sync/sync_enabled）
   *                     以及 created_at（本地强相关，不同步，B2）
   *   stages         [{ change_name, stage, status, started_at, completed_at,
   *                      revision, reopened_from_step, reopened_at, stale_reason }]   —— 用 change_name+stage 替代 id 外键
   *   steps          [{ change_name, stage, name, status, output, completed_at, ordering,
   *                      wait_reason, wait_options, wait_answer, waited_at, wait_answers,
   *                      wait_round, max_wait_rounds }]                               —— wait_options/wait_answers 透传 DB JSON 字符串
   *   batch_progress [{ change_name, total, completed, failed, skipped }]
   *   approvals      [{ change_name, status, requested_at, approved_by, approved_at, rejection_reason }]
   * 可空列归一为 null（非 undefined，保证 JSON 往返键稳定）；不含 user/base_ts/pushed_at（D-015，sync.js 放 HTTP header）。
   *
   * @param {string} cwd
   * @param {string|null} [changeName] - 空时单活跃变更自动推导（对齐 read()）；多/零活跃返回 null
   * @returns {object|null} 六键同步 JSON；change 不存在或无法推导返回 null
   */
  serializeForSync(cwd, changeName = null) {
    // 自动检测变更名（与 read() 同口径）：单活跃变更推导，多/零无法确定返回 null
    if (!changeName) {
      const changes = this.listChanges(cwd);
      if (changes.length === 1) {
        changeName = changes[0];
      } else {
        return null;
      }
    }

    const db = this._ensureDB(cwd);
    const sqlDb = db.getDb();

    // 1. changes 行（投影流程进度列 + name 标识 + 所有权列 owner_session）
    const changeRow = sqlDb.prepare(
      `SELECT id, name, current_stage, status, last_active, last_synced_platform_ts, last_local_modified_ts, owner_session, title
       FROM changes WHERE name = ?`
    ).get(changeName);
    if (changeRow === undefined) return null;
    const changeId = changeRow.id;
    const changeProj = {
      name: changeRow.name,
      current_stage: changeRow.current_stage,
      status: changeRow.status,
      last_active: changeRow.last_active,
      last_synced_platform_ts: changeRow.last_synced_platform_ts ?? null,
      last_local_modified_ts: changeRow.last_local_modified_ts ?? null,
      owner_session: changeRow.owner_session ?? null,
      // title 一并上行（用户需求 2026-09-29：变更标题为中文概括 ≤50 字）——平台
      // _ensure_change_row 占位与既有行收养均消费 changes[].title；此前 SELECT 漏列
      // → 上行恒无标题，平台只能落 change_key（「英文 key」病灶的同步链一侧）。
      title: changeRow.title ?? null,
    };
    // thin 出身上行投影（2026-10-13-thin-sync-stage）：tier=thin 且行 status=active 时
    // current_stage 上报 'thin'——平台 StageEnum.THIN / 列表「轻量」徽章与筛选 / ingest
    // 双守卫均按该值消费；本地行出生恒 'brainstorm'（thin 不走阶段机），照抄上行会让
    // 平台读侧 is_thin 判定三分支全不命中（实证：进行中轻量变更无徽章）。仅覆写载荷，
    // 本地 DB 行不动；归档（status=archived，行已翻 'archive'）与升厚（tier=thick）不
    // 覆写；flow-state 缺失/损坏 readFlowState→null 按行值上行（fail-open 现状行为）。
    const flowStateForSync = (() => {
      try { return readFlowState(this._changePath(cwd, changeName)); } catch { return null; }
    })();
    if (changeRow.status === 'active' && flowStateForSync?.tier === 'thin') {
      changeProj.current_stage = 'thin';
    }
    // 2026-12-29-minimum-sufficient-routing task-05（FR-06 / D-009@v1）：选道投影旁读 flow-state
    // （与 tier 旁读同路径、只增字段不改不删；服务本地消费面）。无 flow-state / 无 routing 块
    // fail-soft：routing=null / mode=null / escalate_reasons=[]，不抛错。
    const routingRawSync =
      flowStateForSync && flowStateForSync.routing && typeof flowStateForSync.routing === 'object'
        ? flowStateForSync.routing
        : null;
    const escalateReasonsSync = Array.isArray(flowStateForSync?.risk_recheck?.escalate_reasons)
      ? flowStateForSync.risk_recheck.escalate_reasons.map((r) => String(r))
      : [];
    changeProj.routing = routingRawSync
      ? {
          decided_by: routingRawSync.decided_by ?? null,
          selected: routingRawSync.selected ?? null,
          basis: routingRawSync.basis ?? null,
        }
      : null;
    changeProj.mode = typeof flowStateForSync?.mode === 'string' ? flowStateForSync.mode : null;
    changeProj.escalate_reasons = escalateReasonsSync;

    // 2. project 全局单行（只投影稳定字段 name/schema_version；created_at/updated_at 是本地库元数据，
    //    同步无意义且破坏 round-trip 跨库等值——与 changes 排除 created_at 同理，B2）
    const projectRow = sqlDb.prepare(
      'SELECT name, schema_version FROM project WHERE id = 1'
    ).get();

    // 3. stages（该 change 下，用 change_name+stage 表达外键）
    const stageRows = sqlDb.prepare(
      // 权威视图渲染（D-007 钉，2026-09-23-watcher-preview-progress task-05）：被 watcher 认领的行
      // 在平台载荷里按其 CLI 已知态（pending/未起止）投影——载荷与无预览的干净态逐字节一致，
      // 不因预览认领缺行（隔离钉 T1 实证：纯过滤会整行剔除该阶段）。
      `SELECT id, stage,
         CASE WHEN authority = 'watcher' THEN 'pending' ELSE status END AS status,
         CASE WHEN authority = 'watcher' THEN NULL ELSE started_at END AS started_at,
         CASE WHEN authority = 'watcher' THEN NULL ELSE completed_at END AS completed_at,
         revision, reopened_from_step, reopened_at, stale_reason
       FROM stages WHERE change_id = ? ORDER BY id`
    ).all(changeId);
    const stageJson = stageRows.map(r => ({
      change_name: changeRow.name,
      stage: r.stage,
      status: r.status,
      started_at: r.started_at ?? null,
      completed_at: r.completed_at ?? null,
      revision: r.revision ?? null,
      reopened_from_step: r.reopened_from_step ?? null,
      reopened_at: r.reopened_at ?? null,
      stale_reason: r.stale_reason ?? null,
    }));

    // 4. steps（stage_id IN；用 change_name+stage 关联回 stage）
    const stageIds = stageRows.map(r => r.id);
    const stageIdToName = new Map(stageRows.map(r => [r.id, r.stage]));
    let stepJson = [];
    if (stageIds.length > 0) {
      const placeholders = stageIds.map(() => '?').join(',');
      const stepRows = sqlDb.prepare(
        `SELECT stage_id, name, status, output, completed_at, ordering, wait_reason, wait_options,
                wait_answer, waited_at, wait_answers, wait_round, max_wait_rounds
         FROM steps WHERE stage_id IN (${placeholders}) AND (authority = 'cli' OR authority IS NULL) ORDER BY stage_id, ordering`
      ).all(...stageIds);
      stepJson = stepRows.map(r => ({
        change_name: changeRow.name,
        stage: stageIdToName.get(r.stage_id),
        name: r.name,
        status: r.status,
        output: r.output ?? null,
        completed_at: r.completed_at ?? null,
        ordering: r.ordering ?? null,
        wait_reason: r.wait_reason ?? null,
        wait_options: r.wait_options ?? null,
        wait_answer: r.wait_answer ?? null,
        waited_at: r.waited_at ?? null,
        wait_answers: r.wait_answers ?? null,
        wait_round: r.wait_round ?? null,
        max_wait_rounds: r.max_wait_rounds ?? null,
      }));
      // 2026-12-29-minimum-sufficient-routing final6（D-027@v1）：交付边界专属确认的 waiting 步骤
      // 附带 wait_confirm（questionId/kind/revision/digest，旁读 delivery-boundary.json 的
      // pendingQuestion，绑定 stageName/stepName 一致）——平台据它把 dialog 渲染为结构化确认卡片
      // 并让 daemon 本地核验（禁止靠 waitOptions 里的机器 token 字串猜）。旁读 fail-soft。
      try {
        const _bpPath = join(this._changePath(cwd, changeName), 'delivery-boundary.json');
        if (existsSync(_bpPath)) {
          const _led = JSON.parse(readFileSync(_bpPath, 'utf8'));
          const _pq = _led && _led.pendingQuestion;
          if (_pq && typeof _pq.questionId === 'string' && Number.isInteger(_pq.revision) && typeof _pq.digest === 'string'
            && typeof _pq.stageName === 'string' && typeof _pq.stepName === 'string') {
            for (const s of stepJson) {
              if (s.status === 'waiting' && s.stage === _pq.stageName && s.name === _pq.stepName) {
                s.wait_confirm = { questionId: _pq.questionId, kind: _pq.kind, revision: _pq.revision, digest: _pq.digest };
              }
            }
          }
        }
      } catch { /* 旁读 fail-soft：不阻断同步上行 */ }
    }

    // 5. batch_progress（无行则空数组，import 侧幂等）
    const batchRow = sqlDb.prepare(
      'SELECT total, completed, failed, skipped FROM batch_progress WHERE change_id = ?'
    ).get(changeId);
    const batchJson = batchRow !== undefined ? [{
      change_name: changeRow.name,
      total: batchRow.total,
      completed: batchRow.completed,
      failed: batchRow.failed,
      skipped: batchRow.skipped,
    }] : [];

    // 6. approvals（read() 不读此表，serializeForSync 补齐；无行则空数组）
    const approvalRow = sqlDb.prepare(
      'SELECT status, requested_at, approved_by, approved_at, rejection_reason FROM approvals WHERE change_id = ?'
    ).get(changeId);
    const approvalJson = approvalRow !== undefined ? [{
      change_name: changeRow.name,
      status: approvalRow.status,
      requested_at: approvalRow.requested_at ?? null,
      approved_by: approvalRow.approved_by ?? null,
      approved_at: approvalRow.approved_at ?? null,
      rejection_reason: approvalRow.rejection_reason ?? null,
    }] : [];

    return {
      project: projectRow || null,
      changes: [changeProj],
      stages: stageJson,
      steps: stepJson,
      batch_progress: batchJson,
      approvals: approvalJson,
    };
  }

  /**
   * serializeForSync 的逆运算：把平台权威 JSON 原子写回本地 DB 的该 change 行（design §8/B1，task-03 / D-005@v2 / D-011 / FR-07）。
   * ⚠️ 必须保护真实资产：import 前对 DB 做【独立】snapshot `.runtime/sillyspec.db.pre-import-<ts>.bak`，
   *   不抢 _openWithFallback 的 `${dbPath}.bak`（gap5/R-08）；任何失败本地进度库不损坏。
   *
   * 语义：
   * - 单个 DB.transaction() 包裹，原子重建 stages/steps/batch_progress/approvals 四表（任一失败整体回滚）
   * - changes 行用 UPDATE 选择投影列（current_stage/status/last_active/last_synced_platform_ts/last_local_modified_ts
   *   + owner_session 容错回写——payload 含该列才写），
   *   保留 isolation_* / platform_* / created_at（本地强相关状态不被覆盖，B2；change 不存在时 INSERT 兜底平台新增）
   * - import 后 last_synced_platform_ts 与 last_local_modified_ts 均置为 progressObj.pushed_at（D-013 例外：
   *   不更新 now()——否则 now()>base_ts 下次 pull 误判冲突；pushed_at 由 sync.js pull() 从响应 header attach）
   * - 本地确定性操作，失败 throw 中文（非 sync 类 Best Effort，CONVENTIONS #4）
   *
   * @param {string} cwd
   * @param {object} progressObj - serializeForSync 输出 + sync.js 附加的 pushed_at
   * @param {string|null} [changeName] - 空则从 progressObj.changes[0].name 推导
   * @returns {ImportResult} { ok:true, imported:changeName, reason?, bakPath }
   */
  import(cwd, progressObj, changeName = null) {
    if (!progressObj || typeof progressObj !== 'object') {
      throw new Error('import 参数无效：progressObj 必须是 serializeForSync() 输出的六表 JSON 对象');
    }

    const cn = changeName || (progressObj.changes && progressObj.changes[0] && progressObj.changes[0].name);
    if (!cn) {
      throw new Error('import 缺少 changeName：无法定位目标 change（progressObj.changes[0].name 为空）');
    }

    // ⚠️ 必须保护真实资产：独立 .bak snapshot（前缀 pre-import- 区分于主 .bak 备份机制）
    const dbPath = this._runtimePath(cwd, 'sillyspec.db');
    if (!existsSync(dbPath)) {
      throw new Error(`本地进度库不存在，无法 import：${dbPath}`);
    }
    const bakTs = new Date().toISOString().replace(/[:.]/g, '-');
    const bakPath = this._runtimePath(cwd, RUNTIME_TEMP_DIRNAME, `sillyspec.db.pre-import-${bakTs}.bak`);
    try { mkdirSync(dirname(bakPath), { recursive: true }); } catch { /* import 主流程 fail-open */ }
    // 体检 BUG-18：WAL 模式下最近已提交事务可能仍在 -wal 侧车，直接 copy 主库文件会拿到
    // 缺尾部提交的快照（恢复时静默回退进度）。先尽力 checkpoint(TRUNCATE) 把 WAL 合并回主库；
    // 他进程持连接致 checkpoint 不完全时，把 -wal 侧车一并备份，恢复侧才有完整提交
    try {
      this._ensureDB(cwd).getDb().exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch { /* best-effort：失败退化为连 -wal 一起备份 */ }
    copyFileSync(dbPath, bakPath);
    const walSidecar = `${dbPath}-wal`;
    if (existsSync(walSidecar)) {
      try { copyFileSync(walSidecar, `${bakPath}-wal`); } catch { /* 侧车消失=已 checkpoint，无碍 */ }
    }
    // 写完即回收旧快照：每次 pull / resolve --take-platform 都新增一份全库快照，无上限时
    // 按同步次数无限累积（实证单仓 292 份 / 317MB）。裁剪放在写入侧而非独立 GC 命令——
    // 靠人工记得跑 GC 等于没有回收。fail-open：卫生动作不能阻断 import 主流程。
    try {
      this._pruneImportBaks(cwd, bakPath);
    } catch (e) {
      console.warn(`⚠️  pre-import 快照裁剪失败（不阻断 import）: ${e.message}`);
    }

    const pushedAt = progressObj.pushed_at ?? null;
    const now = new Date().toISOString();

    try {
      const db = this._ensureDB(cwd);
      db.transaction(() => {
        const sqlDb = db.getDb();

        // 1. changes 行：INSERT OR IGNORE 兜底平台新增 change；UPDATE 只覆盖投影列（保留本地隔离/平台/created_at 列）
        sqlDb.prepare(
          `INSERT OR IGNORE INTO changes (name, current_stage, status, created_at, last_active)
           VALUES (?, '', 'active', ?, ?)`
        ).run(cn, now, now);
        const ch = progressObj.changes && progressObj.changes[0];
        sqlDb.prepare(
          `UPDATE changes SET
             current_stage = ?, status = ?, last_active = ?,
             last_synced_platform_ts = ?, last_local_modified_ts = ?,
             revision = COALESCE(revision, 0) + 1
           WHERE name = ?`
        ).run(
          ch && ch.current_stage != null ? ch.current_stage : '',
          ch && ch.status != null ? ch.status : 'active',
          ch && ch.last_active != null ? ch.last_active : now,
          pushedAt, pushedAt, cn
        );
        // owner_session 回写容错（v6，2026-09-14-change-ownership-guards task-01）：payload 含
        // 该列（非 null）才写——他端旧版本快照无此列 → 跳过不报错，且本地已有 owner 不被置空
        // （平台权威态随 payload 往返；serializeForSync↔import 互逆在非 null 值上成立）。
        if (ch && ch.owner_session != null) {
          sqlDb.prepare('UPDATE changes SET owner_session = ? WHERE name = ?').run(ch.owner_session, cn);
        }
        const changeRow = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(cn);
        const changeId = changeRow.id;

        // 2. project 行：幂等确保存在（不覆盖已有全局行，round-trip 等值不受影响；仅补缺失）
        const projExists = sqlDb.prepare('SELECT id FROM project WHERE id = 1').get();
        if (projExists === undefined) {
          const pj = progressObj.project || {};
          sqlDb.prepare(
            `INSERT INTO project (id, name, schema_version, created_at, updated_at)
             VALUES (1, ?, ?, ?, ?)`
          ).run(pj.name != null ? pj.name : 'project', pj.schema_version != null ? pj.schema_version : CURRENT_VERSION, now, now);
        }

        // 3. 重建 stages + steps：DELETE stages（ON DELETE CASCADE 级联删 steps），按 JSON 重建
        sqlDb.prepare('DELETE FROM stages WHERE change_id = ?').run(changeId);
        const stageToId = new Map();
        for (const s of (progressObj.stages || [])) {
          if (!s || !s.stage) continue;
          sqlDb.prepare(
            `INSERT INTO stages (change_id, stage, status, started_at, completed_at, revision, reopened_from_step, reopened_at, stale_reason)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(changeId, s.stage, s.status != null ? s.status : 'pending', s.started_at ?? null, s.completed_at ?? null,
            s.revision != null ? s.revision : 0, s.reopened_from_step ?? null, s.reopened_at ?? null, s.stale_reason ?? null);
          const row = sqlDb.prepare('SELECT id FROM stages WHERE change_id = ? AND stage = ?').get(changeId, s.stage);
          stageToId.set(s.stage, row.id);
        }
        for (const st of (progressObj.steps || [])) {
          if (!st || !st.name) continue;
          const stageId = stageToId.get(st.stage);
          if (stageId === undefined) continue; // 孤儿 step（stage 不在 JSON）跳过，不破坏完整性
          sqlDb.prepare(
            `INSERT INTO steps (stage_id, name, status, output, completed_at, ordering, wait_reason, wait_options, wait_answer, waited_at, wait_answers, wait_round, max_wait_rounds)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(stageId, st.name, st.status != null ? st.status : 'pending', st.output ?? null, st.completed_at ?? null,
            st.ordering != null ? st.ordering : 0, st.wait_reason ?? null, st.wait_options ?? null, st.wait_answer ?? null,
            st.waited_at ?? null, st.wait_answers ?? null, st.wait_round ?? null, st.max_wait_rounds ?? null);
        }

        // 4. 重建 batch_progress（DELETE 再插，无行则清空）
        sqlDb.prepare('DELETE FROM batch_progress WHERE change_id = ?').run(changeId);
        const bp = progressObj.batch_progress && progressObj.batch_progress[0];
        if (bp) {
          sqlDb.prepare(
            `INSERT INTO batch_progress (change_id, total, completed, failed, skipped)
             VALUES (?, ?, ?, ?, ?)`
          ).run(changeId, bp.total != null ? bp.total : 0, bp.completed != null ? bp.completed : 0,
            bp.failed != null ? bp.failed : 0, bp.skipped != null ? bp.skipped : 0);
        }

        // 5. 重建 approvals（DELETE 再插，无行则清空）
        sqlDb.prepare('DELETE FROM approvals WHERE change_id = ?').run(changeId);
        const ap = progressObj.approvals && progressObj.approvals[0];
        if (ap) {
          sqlDb.prepare(
            `INSERT INTO approvals (change_id, status, requested_at, approved_by, approved_at, rejection_reason)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(changeId, ap.status != null ? ap.status : 'not_required', ap.requested_at ?? null, ap.approved_by ?? null,
            ap.approved_at ?? null, ap.rejection_reason ?? null);
        }
      });
    } catch (e) {
      // 事务失败自动回滚（DB 未变），.bak 保留可恢复；fail-loud 中文
      throw new Error(`import 失败，本地进度库已回滚（snapshot: ${bakPath}）：${e.message}`);
    }
    // 同命令续锚：import 无条件推进修订号后记下本实例写后值（失败不影响 import 结果）
    try { this._noteOwnRevision(cn, this._readRevisionOrNull(this._ensureDB(cwd).getDb(), cn)); } catch { /* 镜像失败不阻断 */ }

    return { ok: true, imported: cn, reason: undefined, bakPath };
  }

  /**
   * 滚动裁剪 .runtime/ 下的 pre-import 快照，只留最新 N 份（含各自 -wal 侧车）。
   *
   * 排序依据：文件名内嵌 ISO 时间戳（冒号/点已替换为 '-'，见 import() 的 bakTs），
   * 定宽且无进位歧义，字典序 == 时间序，无需 statSync（mtime 会被 copy/同步工具改写）。
   *
   * @param {string} cwd
   * @param {string|null} keepPath - 本次刚写的快照路径，绝不裁（并发 import 互删护栏）
   * @returns {number} 实际删除的快照份数
   */
  _pruneImportBaks(cwd, keepPath) {
    let keep = Number(process.env.SILLYSPEC_PREIMPORT_BAK_KEEP);
    if (!Number.isInteger(keep) || keep < 1) keep = PRE_IMPORT_BAK_KEEP_DEFAULT;

    // 快照 2026-10-18 起落 temp/；根目录扫描保留旧布局兜底（迁移幂等收敛后清零）。
    // 契约：根 runtime 目录缺失仍如实抛 ENOENT（fail-loud 不静默假成功）；temp/ 是可选
    // 层（迁移前不存在），缺失按空集处理。
    const rootDir = this._runtimePath(cwd)
    const scanDirs = [this._runtimePath(cwd, RUNTIME_TEMP_DIRNAME), rootDir]
    const baks = [...new Set([
      ...(() => { try { return readdirSync(scanDirs[0]) } catch { return [] } })(),
      ...readdirSync(rootDir),
    ])].filter(f => PRE_IMPORT_BAK_RE.test(f)).sort();
    const keepName = keepPath ? basename(keepPath) : null;
    const doomed = baks.slice(0, Math.max(0, baks.length - keep)).filter(f => f !== keepName);

    let removed = 0;
    for (const f of doomed) {
      // 单份删除失败（他进程持句柄 / 权限）不连坐其余份：跳过即可，下次 import 再收。
      const fDir = scanDirs.find(d => { try { return existsSync(join(d, f)) } catch { return false } }) || scanDirs[0]
      try { unlinkSync(join(fDir, f)); } catch { continue; }
      removed++;
      const wal = join(fDir, `${f}-wal`);
      if (existsSync(wal)) {
        try { unlinkSync(wal); } catch { /* 侧车残留无害：不参与恢复链，下次裁剪再收 */ }
      }
    }
    return removed;
  }

  /**
   * 本地脏度标记（D-013 / task-04）：写入路径末尾更新 changes.last_local_modified_ts。
   * 在写方法的事务内调用则属于该事务（原子，失败整体回滚）；import 是例外不调本方法
   * （import 自己把 last_local_modified_ts 置为 pushed_at，表示本地=平台干净）。
   * @param {string} cwd
   * @param {string} changeName
   * @param {string} [ts] - 复用调用方事务内的时间戳，保证与本次写入同时刻
   */
  _touchLocalModified(cwd, changeName, ts = null) {
    if (!changeName) return;
    const db = this._ensureDB(cwd);
    const stamp = ts || new Date().toISOString();
    // 2026-12-28-mm-t2-progress-cas T2：标记本地脏度同时推进变更级修订号（同事务内原子——
    // 调用方均在各自事务内调本方法），使在途 CAS 察觉该写。
    db.getDb().prepare('UPDATE changes SET last_local_modified_ts = ?, revision = COALESCE(revision, 0) + 1 WHERE name = ?').run(stamp, changeName);
    // 同命令续锚：记下本实例写后修订号（读回同一连接未提交态）
    const revRow = db.getDb().prepare('SELECT COALESCE(revision, 0) AS revision FROM changes WHERE name = ?').get(changeName);
    if (revRow) this._noteOwnRevision(changeName, Number(revRow.revision));
  }

  /**
   * 写入指定变更的 progress
   * @param {string} cwd
   * @param {object} data
   * @param {string|null} changeName - 从 data.currentChange 推导，或显式传入
   *
   * 持锁窗口评估（task-05 / R-08）：本方法采用全量 UPSERT——无条件 UPDATE changes 行 +
   * 遍历所有 stages（每 stage UPSERT stages 行 + 每 step 先 DELETE 再 INSERT 全量 + 末尾
   * DELETE data 中不存在的多余 step）。评估过改"只写 diff（仅写变更过的 change/stage/step 行）"
   * 以缩小事务持锁窗口、降低 BUSY 概率，结论：保持现状（全量 UPSERT）。
   * 理由：
   *   1. steps 表无 UNIQUE 约束（见循环内 DELETE-then-INSERT 注释），diff 写需先读现状再逐条
   *      比较，复杂度高易错，易引入孤儿/缺失步骤破坏 FK 级联语义（design §3/§8）；
   *   2. busy_timeout=5000 + DB 层 SQLITE_BUSY 应用层有限重试（见 db.js transaction）已兜底
   *      并发冲突，全量 UPSERT 的持锁窗口在此兜底下不是瓶颈；
   *   3. 单进程内调用串行（design §9），事务窗口短（毫秒级），全量写正确性远高于 diff 的边际收益。
   * 结论：全量 UPSERT 的简单正确性 > 持锁窗口优化的边际收益，不强行改 diff。
   */
  /** .bak 快照节流间隔（坑2②）：5 分钟——损坏回退最坏丢 5 分钟进度，换取每次写零额外负担 */
  static SNAPSHOT_INTERVAL_MS = 5 * 60_000;

  _maybeSnapshotBak(cwd) {
    try {
      const dbPath = this._runtimePath(cwd, 'sillyspec.db');
      // 2026-10-18 布局分层：可删备份归 temp/（db.js _openWithFallback 双路径回读）
      const bakPath = runtimeTempPath(dirname(dbPath), 'sillyspec.db.bak');
      const st = existsSync(bakPath) ? statSync(bakPath) : null;
      if (st && Date.now() - st.mtimeMs < ProgressManager.SNAPSHOT_INTERVAL_MS) return;
      const tmpPath = bakPath + '.tmp';
      try { unlinkSync(tmpPath) } catch { /* 不存在即无事 */ }
      this._ensureDB(cwd).getDb().exec(`VACUUM INTO '${tmpPath.replace(/'/g, "''")}'`);
      renameSync(tmpPath, bakPath);
    } catch { /* best-effort：快照失败只损失恢复源新鲜度，不影响写入主流程 */ }
  }

  _write(cwd, data, changeName = null, opts = undefined) {
    return timedSync('state-write', () => this._writeImpl(cwd, data, changeName, opts))
  }

  /**
   * 中央 CAS 写门（2026-12-28-mm-t2-progress-cas T2 / D-004@v1 / D-008@v1）：
   * 同一短事务内「按预期修订号条件更新 changes.revision + 调 mutateFn 写子表」——
   * 未命中整笔 ROLLBACK，子表（stages/steps/approvals/batch）一行不写。
   *
   *   writeWithRevision(cwd, changeName, expectedRevision, mutateFn)
   *     -> { ok: true, revision: number }                         // 本次事务确认的新修订号
   *      | { ok: false, reason: 'revision_conflict', expectedRevision, currentRevision }
   *      | { ok: false, reason: 'missing_row' }
   *
   * - 条件更新：`UPDATE changes SET revision = COALESCE(revision, 0) + 1, last_active = ?
   *   WHERE name = ? AND COALESCE(revision, 0) = ?`（COALESCE 兜底历史 NULL 行，D-006 口径按 0 计）。
   * - 缺行 → `missing_row`（新建走 changes.name 唯一约束判冲突，D-006）；读失败/异常 → 上抛 fail-closed。
   * - mutateFn(sqlDb, changeId)：同步 SQL 写子表（事务内只准同步 SQL——长测试/评审/网络/备份在事务外，D-007）。
   * - expectedRevision 传 null（无锚）时按无条件推进（同 _write 无条件分支）。
   */
  writeWithRevision(cwd, changeName, expectedRevision, mutateFn) {
    if (!changeName) return { ok: false, reason: 'missing_row' };
    const expected = expectedRevision == null ? null : Number(expectedRevision);
    const db = this._ensureDB(cwd);
    const sqlDb = db.getDb();
    try {
      return db.transaction(() => {
        // 1. 缺行判定（先于条件更新：缺行 ≠ 版本冲突）
        const row = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(changeName);
        if (row === undefined) return { ok: false, reason: 'missing_row' };
        // 2. 条件/无条件推进修订号（同一 UPDATE 完成 CAS 比较与写入）
        const now = new Date().toISOString();
        const info = expected == null
          ? sqlDb.prepare('UPDATE changes SET revision = COALESCE(revision, 0) + 1, last_active = ? WHERE name = ?')
            .run(now, changeName)
          : sqlDb.prepare('UPDATE changes SET revision = COALESCE(revision, 0) + 1, last_active = ? WHERE name = ? AND COALESCE(revision, 0) = ?')
            .run(now, changeName, expected);
        // 3. 未命中 → 抛哨兵令整笔 ROLLBACK（子表零写入）
        if (info.changes === 0) throw new CasRevisionConflictError(expected);
        // 4. 命中后才调 mutateFn 写子表（同步 SQL；抛错同样整笔回滚）
        if (typeof mutateFn === 'function') mutateFn(sqlDb, row.id);
        // 5. 返回本事务确认的新修订号（同事务内读回，不被外部掺入）
        const after = sqlDb.prepare('SELECT COALESCE(revision, 0) AS revision FROM changes WHERE name = ?').get(changeName);
        this._noteOwnRevision(changeName, Number(after.revision));
        return { ok: true, revision: Number(after.revision) };
      });
    } catch (e) {
      if (e && e.code === 'CAS_REVISION_CONFLICT') {
        return { ok: false, reason: 'revision_conflict', expectedRevision: expected, currentRevision: this._readRevisionOrNull(sqlDb, changeName) };
      }
      throw e; // 读/写失败 fail-closed：不伪造版本继续（D-006）
    }
  }

  /** 读变更当前修订号（读失败/缺行 → null，仅供冲突证据回填用） */
  _readRevisionOrNull(sqlDb, changeName) {
    try {
      const row = sqlDb.prepare('SELECT COALESCE(revision, 0) AS revision FROM changes WHERE name = ?').get(changeName);
      return row === undefined ? null : Number(row.revision);
    } catch {
      return null;
    }
  }

  /**
   * 读 changes.last_local_modified_ts（乐观写 CAS 的版本锚）。缺行/异常 → null。
   * 2026-11-30-complete-write-cas：CLI 长门（实测/评审分钟级）窗口内并行会话推进的检测依据。
   */
  readChangeModifiedTs(cwd, changeName) {
    try {
      if (!changeName) return null
      const row = this._ensureDB(cwd).getDb()
        .prepare('SELECT last_local_modified_ts FROM changes WHERE name = ?').get(changeName)
      return row ? (row.last_local_modified_ts ?? null) : null
    } catch { return null }
  }

  /**
   * 乐观写——CAS 兼容包装（2026-12-28-mm-t2-progress-cas T2 / D-011@v1 淘汰「时间戳当锚」）：
   * 转调 _write 的条件分支（`{ expectedRevision }`），不再在事务外重读 last_local_modified_ts
   * 比较（那留出「比较通过后、事务开始前」被并行写入的窗口）。
   *   - expectedRevision == null（无锚）→ 无条件写（同 _write 无条件分支）
   *   - 命中   → { ok:true, revision, ts }（ts = 写后 last_local_modified_ts，兼容旧调用方字段）
   *   - 未命中 → 同一冲突对象 { ok:false, reason, expectedRevision, currentRevision }（不抛错）
   */
  _writeOptimistic(cwd, data, changeName, expectedRevision) {
    const cn = changeName || data.currentChange
    const opts = expectedRevision == null ? undefined : { expectedRevision: Number(expectedRevision) }
    const r = this._write(cwd, data, cn, opts)
    if (!r || !r.ok) {
      return {
        ok: false,
        reason: (r && r.reason) || 'revision_conflict',
        expectedRevision: (r && r.expectedRevision) !== undefined ? r.expectedRevision : (expectedRevision == null ? null : Number(expectedRevision)),
        currentRevision: (r && r.currentRevision) !== undefined ? r.currentRevision : null,
      }
    }
    return { ok: true, revision: r.revision, ts: this.readChangeModifiedTs(cwd, cn) }
  }

  _writeImpl(cwd, data, changeName = null, opts = undefined) {
    const cn = changeName || data.currentChange;
    if (!cn) {
      console.warn('⚠️  _write: 无变更名，跳过写入');
      return { ok: false, reason: 'missing_row' };
    }
    // 2026-12-28-mm-t2-progress-cas T2（D-004@v1）：条件分支——opts.expectedRevision 给出时
    // 在同一事务内按预期修订号条件更新；未命中整笔 ROLLBACK 并返回冲突对象（不抛错）。
    // 无 opts → 无条件 revision = COALESCE(revision, 0) + 1（既有全部 _write 调用自动推进修订号）。
    const expectedRevision = opts && opts.expectedRevision != null ? Number(opts.expectedRevision) : null;

    // 坑 platform-sync-progress-rollback-and-db-corruption 坑2②（2026-09-08 实证）：并发写
    // 把主库打成 0 字节时 .bak 全空——fail-loud 有其设计正当性但无恢复出路，只能删库重放。
    // 定期 .bak 快照（5 分钟龄控）让 db.js _openWithFallback 的既有回退链获得新鲜恢复源：
    // 损坏最坏回退到 ≤5min 前的进度，而不是从零重放。VACUUM INTO 产出一致性快照（对 WAL
    // 并发写安全；比裸 copyFileSync 正确），best-effort 失败不影响写入主流程。
    this._maybeSnapshotBak(cwd);

    const db = this._ensureDB(cwd);
    try {
      return db.transaction(() => {
      const sqlDb = db.getDb();
      // 1. 更新 changes 表（last_local_modified_ts 脏度：D-013 / task-04；修订号同句推进）
      const now = new Date().toISOString();
      const noWorktree = data.noWorktree ? 1 : 0;
      if (expectedRevision != null) {
        // 1a. 缺行判定（缺行 ≠ 版本冲突）→ missing_row，子表一行不写
        const exists = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(cn);
        if (exists === undefined) return { ok: false, reason: 'missing_row' };
        const cond = sqlDb.prepare(
          'UPDATE changes SET current_stage = ?, last_active = ?, no_worktree = ?, last_local_modified_ts = ?, revision = COALESCE(revision, 0) + 1 WHERE name = ? AND COALESCE(revision, 0) = ?'
        ).run(data.currentStage || '', now, noWorktree, now, cn, expectedRevision);
        // 条件未命中 → 抛哨兵令整笔 ROLLBACK（不写子表），外层捕获转冲突对象
        if (cond.changes === 0) throw new CasRevisionConflictError(expectedRevision);
      } else {
        sqlDb.prepare(
          'UPDATE changes SET current_stage = ?, last_active = ?, no_worktree = ?, last_local_modified_ts = ?, revision = COALESCE(revision, 0) + 1 WHERE name = ?'
        ).run(data.currentStage || '', now, noWorktree, now, cn);
      }

      // 2. 获取 change_id 与写后修订号（成功分支都返回 { ok:true, revision }）
      const changeRow = sqlDb.prepare('SELECT id, COALESCE(revision, 0) AS revision FROM changes WHERE name = ?').get(cn);
      if (changeRow === undefined) return { ok: false, reason: 'missing_row' };
      const changeId = changeRow.id;
      const newRevision = Number(changeRow.revision);

      // 3. 遍历 stages，UPSERT stages 表和 steps 表
      if (data.stages && typeof data.stages === 'object') {
        for (const [stageName, stageData] of Object.entries(data.stages)) {
          // UPSERT stages 行（含 revision / reopen_head 列——后者 2026-12-15-autotick-change-attribution
          // D-003@v1：reopen 轮次锚跨进程持久化；直接覆盖写，reset 整体替换 stageData 时随之清空）
          sqlDb.prepare(
            `INSERT INTO stages (change_id, stage, status, started_at, completed_at, revision, reopened_from_step, reopened_at, stale_reason, authority, reopen_head)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'cli', ?)
             ON CONFLICT(change_id, stage) DO UPDATE SET
               status = excluded.status,
               started_at = excluded.started_at,
               completed_at = excluded.completed_at,
               revision = COALESCE(excluded.revision, stages.revision),
               reopened_from_step = excluded.reopened_from_step,
               reopened_at = excluded.reopened_at,
               stale_reason = excluded.stale_reason,
               authority = 'cli',
               reopen_head = excluded.reopen_head`
          ).run(changeId, stageName, stageData.status || 'pending', stageData.startedAt || null, stageData.completedAt || null,
             stageData.revision || 0, stageData.reopenedFromStep || null, stageData.reopenedAt || null, stageData.staleReason || null,
             stageData.reopenHead || null);

          // 获取 stage_id
          const stageRow = sqlDb.prepare('SELECT id FROM stages WHERE change_id = ? AND stage = ?').get(changeId, stageName);
          if (stageRow === undefined) continue;
          const stageId = stageRow.id;

          // 收集 data 中的步骤名
          const stepNames = new Set();
          if (Array.isArray(stageData.steps)) {
            for (let i = 0; i < stageData.steps.length; i++) {
              const step = stageData.steps[i];
              stepNames.add(step.name);
              // UPSERT 步骤（先删再插，steps 表无 UNIQUE 约束）
              sqlDb.prepare('DELETE FROM steps WHERE stage_id = ? AND name = ?').run(stageId, step.name);
              sqlDb.prepare(
                'INSERT INTO steps (stage_id, name, status, output, completed_at, ordering, wait_reason, wait_options, wait_answer, waited_at, wait_answers, wait_round, max_wait_rounds) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
              ).run(stageId, step.name, step.status || 'pending', step.output || null, step.completedAt || null, i,
                  step.waitReason ?? null, Array.isArray(step.waitOptions) ? JSON.stringify(step.waitOptions) : (step.waitOptions ?? null), step.waitAnswer ?? null, step.waitedAt ?? null,
                  Array.isArray(step.waitAnswers) ? JSON.stringify(step.waitAnswers) : null,
                  step.waitRound ?? null, step.maxWaitRounds ?? null);
            }
          }

          // 删除 data 中不存在的多余步骤
          if (stepNames.size > 0) {
            const namePlaceholders = [...stepNames].map(() => '?').join(',');
            sqlDb.prepare(
              `DELETE FROM steps WHERE stage_id = ? AND name NOT IN (${namePlaceholders})`
            ).run(stageId, ...stepNames);
          } else {
            // data 中没有步骤，清空该阶段所有步骤
            sqlDb.prepare('DELETE FROM steps WHERE stage_id = ?').run(stageId);
          }
        }
      }

      // 4. UPSERT batch_progress
      if (data.batchProgress && typeof data.batchProgress === 'object') {
        sqlDb.prepare(
          `INSERT INTO batch_progress (change_id, total, completed, failed, skipped)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(change_id) DO UPDATE SET
             total = excluded.total,
             completed = excluded.completed,
             failed = excluded.failed,
             skipped = excluded.skipped`
        ).run(changeId, data.batchProgress.total || 0, data.batchProgress.completed || 0, data.batchProgress.failed || 0, data.batchProgress.skipped || 0);
      }
      this._noteOwnRevision(cn, newRevision);
      return { ok: true, revision: newRevision };
      });
    } catch (e) {
      if (e && e.code === 'CAS_REVISION_CONFLICT') {
        return { ok: false, reason: 'revision_conflict', expectedRevision, currentRevision: this._readRevisionOrNull(db.getDb(), cn) };
      }
      throw e;
    }
  }

  // ── 变更管理 ──

  listChanges(cwd) { return this._changeRegistry.listChanges(cwd); }
  /** 读变更创建时间（IR 严格模式闸门判别源，2026-09-07-ir-hardening D-001）——只读不抛，缺行/异常 → null */
  getChangeCreatedAt(cwd, changeName) { return this._changeRegistry.getChangeCreatedAt(cwd, changeName); }

  // 单变更阶段查询（quick 轻量归档阶段闸）：无行 null，读失败抛（调用方 fail-closed）
  getChangeStage(cwd, changeName) { return this._changeRegistry.getChangeStage(cwd, changeName); }


  // 最近进度活动时刻只读（D-002@v1 复潮）：quick --done 自动归档闸的时近性信号
  getLatestActivityAt(cwd, changeName) { return this._changeRegistry.getLatestActivityAt(cwd, changeName); }


  registerChange(cwd, changeName, opts) { return this._changeRegistry.registerChange(cwd, changeName, opts); }

  updateChangeIsolation(cwd, changeName, isolation) { return this._changeRegistry.updateChangeIsolation(cwd, changeName, isolation); }

  readChangeIsolation(cwd, changeName) { return this._changeRegistry.readChangeIsolation(cwd, changeName); }

  // syncedTs 透传（ql-20260818-008）：push 成功推进 base_ts，facade 曾丢参致列永不写入
  _updatePlatformLastSync(cwd, changeName, syncedTs = null) { return this._changeRegistry._updatePlatformLastSync(cwd, changeName, syncedTs); }

  _updateApprovalStatus(cwd, changeName, status, reason = null) { return this._changeRegistry._updateApprovalStatus(cwd, changeName, status, reason); }

  renameChange(cwd, oldName, newName) { return this._changeRegistry.renameChange(cwd, oldName, newName); }

  // 删除语义与归档分离（status='deleted'，见 change-registry.deleteChange 注释）
  deleteChange(cwd, changeName) { return this._changeRegistry.deleteChange(cwd, changeName); }

  // opts.archiveStepNames 给定时做归档终态一致化收尾（见 change-registry.unregisterChange 注释，
  // 坑 manual-archive-desync-status-only）；archiveStepNamesForArchive() 取 stageRegistry 单一真相
  //（stages/* 不反向依赖 progress.js，静态 import 无环）。
  unregisterChange(cwd, changeName, opts) { return this._changeRegistry.unregisterChange(cwd, changeName, opts); }

  archiveStepNamesForArchive() {
    if (!this._archiveStepNamesCache) {
      const defs = stageRegistry?.archive?.steps
      this._archiveStepNamesCache = Array.isArray(defs) ? defs.map(s => s.name) : []
    }
    return this._archiveStepNamesCache
  }

  updateChangeMeta(cwd, changeName, meta) { return this._changeRegistry.updateChangeMeta(cwd, changeName, meta); }

  // quick --done 兜底复用启动 ql-ID（坑 platform-takeover-phantom-progress-db 同日变体）
  getQuicklogId(cwd, changeName) { return this._changeRegistry.getQuicklogId(cwd, changeName); }

  // ── change 所有权读写 API（2026-09-14-change-ownership-guards task-01 数据载体，D-001/D-005@v1）──
  // 只铺数据读写；所有权判定/心跳窗口/接管语义（assertChangeOwnership）归 task-02 接线。

  /** 读变更所有者会话标识；无行/未登记/无主 → null */
  getChangeOwner(cwd, changeName) { return this._changeRegistry.getChangeOwner(cwd, changeName); }

  /** 读变更标题（2026-10-06-flow-status-title）：纯读不抛、无 DB 不建库，缺值 → null */
  getChangeTitle(cwd, changeName) { return this._changeRegistry.getChangeTitle(cwd, changeName); }

  /** 认领所有权：首建写 own、已有值不覆盖；返回实际 owner（string|null） */
  claimChangeOwner(cwd, changeName, session) { return this._changeRegistry.claimChangeOwner(cwd, changeName, session); }

  // task-02 接线（FR-01 / D-001@v1）：判定/接管/心跳窗——会话标识三级解析见模块级
  // resolveSessionIdentity；接线点=index.js apply/cleanup/assess 自动 apply（锁内、实际动作前）。

  /**
   * 所有权判定（纯读不写库，详见 change-registry.assertChangeOwnership）：
   * 四分支 self/no-owner/takeover-stale/takeover-forced 放行；他人且活跃窗内 →
   * { allowed:false, action:'blocked-active-owner' }（owner+lastActive+heartbeatMs 供结构化错误）。
   */
  assertChangeOwnership(cwd, changeName, opts) { return this._changeRegistry.assertChangeOwnership(cwd, changeName, opts); }

  /** 强制重写所有者+心跳起算（接管放行后的写库侧；claimChangeOwner 是「已有值不覆盖」守卫版） */
  setChangeOwner(cwd, changeName, session) { return this._changeRegistry.setChangeOwner(cwd, changeName, session); }

  // ── CLI 命令 ──

  init(cwd) {
    this._ensureRuntimeDir(cwd);

    // 初始化 DB（如不存在则创建文件 + 建表）
    const db = this._ensureDB(cwd);
    db.transaction(() => {
      const sqlDb = db.getDb();
      const now = new Date().toISOString();
      const projectName = basename(cwd) || 'project';

      // 检查 project id=1 是否已存在
      const existing = sqlDb.prepare('SELECT id FROM project WHERE id = 1').get();
      if (existing === undefined) {
        sqlDb.prepare(
          `INSERT INTO project (id, name, schema_version, created_at, updated_at)
           VALUES (1, ?, ?, ?, ?)`
        ).run(projectName, CURRENT_VERSION, now, now);
        console.log(`✅ 已创建全局状态文件（SQLite）`);
      } else {
        console.log(`ℹ️  全局状态文件已存在，跳过`);
      }
    });

    // 创建 user-inputs.md
    const inputsPath = this._runtimePath(cwd, 'user-inputs.md');
    if (!existsSync(inputsPath)) {
      writeFileSync(inputsPath, '# 用户输入记录\n\n> 每步完成时由 AI 自动追加，记录用户所有原话。\n\n');
    }

    this._ensureGitignore(cwd);
    return this.readGlobal(cwd);
  }

  /**
   * 初始化指定变更的 progress
   * SQL: INSERT changes + 批量 INSERT stages
   */
  initChange(cwd, changeName, meta = {}) {
    if (!changeName) {
      console.warn('⚠️  initChange: changeName 为空，跳过');
      return null;
    }
    // quick 会话 id（quick-<uuid8>，见 run.js QUICK_SID_RE）只作 progress 的跨进程 session key，
    // 进度存 SQL 不需要实体 change 目录——跳过避免 changes/quick-<uuid>/ 空目录残留。
    // default 兜底 key 同款待遇（坑 default-empty-dir-materialized，2026-09-14 用户反馈）：
    // default 行是辅助阶段（explore 等）无实体产物的进度容器，物化 changes/default/ 空目录
    // 纯污染——next.js 会报「变更目录为空→清理该空目录」误导、resolveChangeNameAuto 的目录
    // 计数被搅动、spec 树上行空目录（本仓实证 changes/default/ 建于 09-11 零文件）。进度真相
    // 在 DB 行；辅助阶段续跑锚定改由 run/command.js 的 default 行阶段亲和解析承担。
    // 注：日期前缀门禁（assertDatedChangeName）只在 CLI 边界强制（run --change / change-rename，
    // 见 run/command.js + index.js）——initChange 是库函数，测试/平台工具合法用任意名建 fixture，
    // 不在此设门（2026-09-11 决策，避免 ~30 处测试 fixture 非日期名被拦）。
    if (!/^quick-[0-9a-f]{8}$/.test(changeName) && changeName !== 'default') {
      this._ensureChangeDir(cwd, changeName);
    }

    const db = this._ensureDB(cwd);
    db.transaction(() => {
      const sqlDb = db.getDb();
      const now = new Date().toISOString();

      // 检查变更是否已存在
      const existing = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(changeName);
      if (existing === undefined) {
        // 插入 changes 行。出生阶段=brainstorm（2026-09-27 用户裁定「起步就是头脑风暴」）：
        // scan 是 auxiliary（shared.js AUXILIARY_STAGES 语义），从未是变更主流程起点；
        // 旧默认 'scan' 让 thin/quick 等不进主流程的变更全生命周期显示「🔍 代码扫描」误导。
        sqlDb.prepare(
          `INSERT INTO changes (name, current_stage, status, created_at, last_active, title, quicklog_id)
           VALUES (?, 'brainstorm', 'active', ?, ?, ?, ?)`
        ).run(changeName, now, now, meta.title || null, meta.quicklogId || null);
      }

      // 获取 change_id
      const changeRow = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(changeName);
      const changeId = changeRow.id;

      // 批量插入所有合法阶段（INSERT OR IGNORE 跳过已存在的）；沿用顶部 import 的 VALID_STAGES 单一源
      for (const stage of VALID_STAGES) {
        sqlDb.prepare(
          `INSERT OR IGNORE INTO stages (change_id, stage, status)
           VALUES (?, ?, 'pending')`
        ).run(changeId, stage);
      }
      // 本地脏度（D-013 / task-04）：新建 change 视为有未同步数据
      this._touchLocalModified(cwd, changeName, now);
    });

    // 不再需要写文件：read() 已改为 SQL
    return this.read(cwd, changeName);
  }

  /**
   * 原子抢占式建变更（2026-10-13-autocreate-atomic-claim，事故 2026-10-13-new-change-e5a27813）。
   *
   * 背景：run brainstorm / run auto 无 --change 的自动建名此前是「listChanges 查零活跃 →
   * initChange 插行」两步——检查与插入非原子，并行进程都能通过检查各建一行（当日
   * daemon-log-config-view 与 new-change-e5a27813 同秒落地实证）。本方法把「零活跃检查 +
   * 建行」收敛为单条 INSERT..SELECT（NOT EXISTS active / NOT EXISTS 同名 双守卫）——
   * SQLite 单语句原子；跨进程 WAL 快照过期（BUSY_SNAPSHOT）由 db.js transaction 的
   * BUSY 整体重跑收敛：重跑后守卫见到先行者已提交的 active 行即拒绝。
   *
   * 与 initChange 的差异（调用方仅 run/command.js 自动建名两处；显式 --change / 平台
   * 工具 / 测试 fixture 继续用 initChange，语义不动）：
   *   - 检查+插行原子化（败者零写入）；
   *   - 目录创建移到抢占成功之后（败者不留 changes/<自动名>/ 空目录）；
   *   - 失败返回原因而非静默创建。
   *
   * @param {string} cwd 项目根
   * @param {string} changeName 变更名（自动名恒为日期前缀名；quick 会话名与 default 不走本方法）
   * @param {{title?: string|null, quicklogId?: string|null}} [meta]
   * @returns {{created: true, progress: object} | {created: false, reason: 'active_exists'|'name_exists', activeChanges?: string[]}}
   */
  initChangeIfNoActive(cwd, changeName, meta = {}) {
    if (!changeName) {
      console.warn('⚠️  initChangeIfNoActive: changeName 为空，跳过');
      return { created: false, reason: 'name_exists' };
    }
    const db = this._ensureDB(cwd);
    let claimed = false;
    db.transaction(() => {
      const sqlDb = db.getDb();
      const now = new Date().toISOString();
      // 单语句原子抢占：守卫与插入同一语句，无跨语句竞态窗口
      const claim = sqlDb.prepare(
        `INSERT INTO changes (name, current_stage, status, created_at, last_active, title, quicklog_id)
         SELECT ?, 'brainstorm', 'active', ?, ?, ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM changes WHERE status = 'active')
           AND NOT EXISTS (SELECT 1 FROM changes WHERE name = ?)`
      ).run(changeName, now, now, meta.title || null, meta.quicklogId || null, changeName);
      claimed = claim.changes === 1;
      if (!claimed) return; // 败者：事务内零后续写入，提交为空事务
      // 抢到后与 initChange 同款收尾（同事务）：种全部合法阶段 + 本地脏度戳
      const changeRow = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(changeName);
      for (const stage of VALID_STAGES) {
        sqlDb.prepare(
          `INSERT OR IGNORE INTO stages (change_id, stage, status)
           VALUES (?, ?, 'pending')`
        ).run(changeRow.id, stage);
      }
      this._touchLocalModified(cwd, changeName, now);
    });
    if (!claimed) {
      const sqlDb = db.getDb();
      const activeChanges = sqlDb.prepare("SELECT name FROM changes WHERE status = 'active'").all().map((r) => r.name);
      const sameName = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(changeName);
      // 判序：同名行存在（任意 status）优先报 name_exists（重名与自动名随机碰撞兜底）；
      // 否则按 active_exists 附清单（调用方走多活跃引导）
      return sameName && !activeChanges.includes(changeName)
        ? { created: false, reason: 'name_exists' }
        : { created: false, reason: 'active_exists', activeChanges };
    }
    // 抢占成功后才建目录（败者零残留）；quick/default 豁免与 initChange 同款（防辅助阶段空目录物化）
    if (!/^quick-[0-9a-f]{8}$/.test(changeName) && changeName !== 'default') {
      this._ensureChangeDir(cwd, changeName);
    }
    return { created: true, progress: this.read(cwd, changeName) };
  }

  setStage(cwd, stage, changeName = null) { return this._stepStore.setStage(cwd, stage, changeName); }

  addStep(cwd, stage, stepName, changeName = null) { return this._stepStore.addStep(cwd, stage, stepName, changeName); }

  updateStep(cwd, stage, stepName, options = {}, changeName = null) { return this._stepStore.updateStep(cwd, stage, stepName, options, changeName); }

  _appendAuditLog(cwd, entry) { return this._consistency._appendAuditLog(cwd, entry); }

  _validateStageArtifacts(cwd, stage, changeName) { return this._stageMachine._validateStageArtifacts(cwd, stage, changeName); }

  completeStage(cwd, stage, changeName = null, opts = {}) { return this._stageMachine.completeStage(cwd, stage, changeName, opts); }
  /** 退役阶段 legacy 盖戳（2026-11-26-verify-stage-retire task-09）：绕过 VALID_STAGES，一次写两态 verify completed + current_stage→archive */
  legacyCompleteRetiredStage(cwd, changeName = null) { return this._stageMachine.legacyCompleteRetiredStage(cwd, changeName); }

  show(cwd, changeName = null, opts = {}) { return this._stageMachine.show(cwd, changeName, opts); }

  // 只读全局总览（show 多变更汇总的机器版，2026-09-02 单一状态源）：纯数据，machine-interface 包装
  overview(cwd) { return this._stageMachine.overview(cwd); }

  _showChange(cwd, changeName) { return this._stageMachine._showChange(cwd, changeName); }

  _getNextSuggestion(data) { return this._stageMachine._getNextSuggestion(data); }

  status(cwd, changeName = null) { return this._stageMachine.status(cwd, changeName); }

  checkConsistency(cwd, changeName = null) { return this._consistency.checkConsistency(cwd, changeName); }

  repairConsistency(cwd, opts = {}) { return this._consistency.repairConsistency(cwd, opts); }

  validate(cwd, changeName = null) { return this._stageMachine.validate(cwd, changeName); }

  reopenStage(cwd, stage, opts = {}) { return this._stageMachine.reopenStage(cwd, stage, opts); }

  _getDownstreamStages(stage) { return this._stageMachine._getDownstreamStages(stage); }

  reset(cwd, stage, changeName = null) { return this._stageMachine.reset(cwd, stage, changeName); }

  // ── 内部辅助 ──

  _readOrInit(cwd, changeName = null) {
    let data = this.read(cwd, changeName);
    if (!data) {
      // 尝试自动检测变更名
      if (!changeName) {
        const changes = this.listChanges(cwd);
        if (changes.length === 1) changeName = changes[0];
      }
      if (changeName) {
        // 确保变更在 DB 中已初始化
        const db = this._ensureDB(cwd);
        db.transaction(() => {
          const sqlDb = db.getDb();
          const now = new Date().toISOString();
          const ins = sqlDb.prepare(
            `INSERT OR IGNORE INTO changes (name, current_stage, status, created_at, last_active) VALUES (?, 'brainstorm', 'active', ?, ?)`
          ).run(changeName, now, now);
          const changeRow = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(changeName);
          if (changeRow !== undefined) {
            const changeId = changeRow.id;
            for (const s of VALID_STAGES) {
              sqlDb.prepare(`INSERT OR IGNORE INTO stages (change_id, stage, status) VALUES (?, ?, 'pending')`).run(changeId, s);
            }
          }
          // 只在真正创建 change 时标脏（D-013/task-04）；读路径（change 已存在）不标，避免 pull 误判本地有未同步改动
          if (ins.changes > 0) this._touchLocalModified(cwd, changeName, now);
        });
        this.registerChange(cwd, changeName);
      }
      if (!data) {
        data = this.read(cwd, changeName);
      }
      if (!data) {
        console.log('❌ 无法确定当前变更，请指定 --change <name>');
        return null;
      }
    }
    return data;
  }

  _requireStage(cwd, stage, changeName = null) {
    if (!VALID_STAGES.includes(stage)) {
      console.log(`❌ 未知阶段: ${stage}，可选: ${VALID_STAGES.join(', ')}`);
      return null;
    }
    const data = this._readOrInit(cwd, changeName);
    if (!data) return null;
    if (!data.stages[stage]) data.stages[stage] = emptyStage();
    return data;
  }

  _timeAgo(dateStr) { return this._stageMachine._timeAgo(dateStr); }

  // ── 批量进度 ──

  updateBatchProgress(cwd, batchData, changeName = null) { return this._stepStore.updateBatchProgress(cwd, batchData, changeName); }

  readBatchProgress(cwd, changeName = null) { return this._stepStore.readBatchProgress(cwd, changeName); }

  _renderBatchProgress(batchProgress) { return this._stepStore._renderBatchProgress(batchProgress); }

  _ensureGitignore(cwd) {
    // 外部 specDir 不需要修改项目 .gitignore
    if (this._customSpecDir) return;
    const gitignorePath = join(cwd, '.gitignore');
    const rule = '.sillyspec/.runtime/';
    if (existsSync(gitignorePath)) {
      const content = readFileSync(gitignorePath, 'utf8');
      if (content.includes(rule)) return;
      // 按既有 EOL 追加（2026-08-21 审查 BUG-9）：CRLF 检出的文件混入 LF 行产生全文件
      // diff 噪声/autocrlf 折腾；写走原子 rename 防并发 init 双跑交错
      const eol = content.includes('\r\n') ? '\r\n' : '\n';
      writeAtomicSync(gitignorePath, content.trimEnd() + eol + rule + eol);
    } else {
      writeAtomicSync(gitignorePath, rule + '\n');
    }
  }

  // ── plan.md 对齐（doctor --align-execute-progress 入口）──

  /**
   * 解析 changeDir/tasks.md（任务注册表唯一真相）的 task checkbox 统计。
   * 2026-08-20-task-truth-unify：源从「plan.md 优先回退 tasks.md」改为 tasks.md 唯一源——
   * 旧顺序下新契约 plan.md（纯 ID 引用行）恒 total=0，doctor --align-execute-progress 会静默失效。
   * tasks.md 缺失时回退 plan.md（旧归档变更兼容读侧，不写侧迁移）。
   * 仅匹配 `- [ ] task-NN` / `- [x] task-NN` 形态的行（task- 前缀锚定，避免误捞非任务项）。
   * @param {string} changeDir - 变更目录绝对路径（含 tasks.md/plan.md）
   * @returns {{ total: number, checked: number }}
   */
  readPlanCheckboxStatus(changeDir) {
    if (!changeDir || typeof changeDir !== 'string') {
      throw new Error('changeDir 不能为空');
    }
    const tasksPath = join(changeDir, 'tasks.md');
    const planPath = join(changeDir, 'plan.md');
    let content = null;
    if (existsSync(tasksPath)) {
      content = readFileSync(tasksPath, 'utf8');
    } else if (existsSync(planPath)) {
      content = readFileSync(planPath, 'utf8');
    } else {
      return { total: 0, checked: 0 };
    }
    // 匹配 `- [ ] task-NN` / `- [x] task-NN`（允许 [x] 大小写、空格弹性、task- 前缀）
    const re = /^\s*[-*]\s+\[([ xX])\]\s+task-\d+/gm;
    let total = 0;
    let checked = 0;
    let m;
    while ((m = re.exec(content)) !== null) {
      total++;
      if (m[1] === 'x' || m[1] === 'X') checked++;
    }
    return { total, checked };
  }

  /**
   * 按 plan.md 声明对齐 execute 阶段派生进度戳。
   * 仅当 plan.md 所有 task checkbox 全勾时，把 execute 阶段所有非 completed step 标 completed，
   * 并显式置 execute stageData.status='completed' + completedAt（绕过 completeStep 推导，D-003@v2）。
   * 不复核代码，信任 plan.md 声明（与 archive 同源，archive 收口门兜底，D-002/D-004）。
   *
   * @param {string} cwd
   * @param {string} changeName
   * @param {string} specBase - platformOpts.specRoot || join(cwd, '.sillyspec')，用于定位 changes 目录
   * @param {object} [opts]
   * @param {boolean} [opts.confirm=false] - 默认 dry-run，仅当 confirm=true 才落盘
   * @returns {{ ok: boolean, aligned: number, skipped: number, planTotal: number, planChecked: number, reason?: string, dryRun?: boolean }}
   */
  alignExecuteToPlan(cwd, changeName, specBase, opts = {}) {
    if (!changeName) throw new Error('changeName 不能为空');
    const { confirm = false } = opts;

    // 1. 读 progress；无 progress / 无 execute 阶段 → 拒绝
    const progress = this.read(cwd, changeName);
    if (!progress || !progress.stages || !progress.stages.execute) {
      return { ok: false, aligned: 0, skipped: 0, planTotal: 0, planChecked: 0, reason: 'execute 阶段无进度数据' };
    }
    const executeStage = progress.stages.execute;
    const steps = Array.isArray(executeStage.steps) ? executeStage.steps : [];
    if (steps.length === 0) {
      return { ok: false, aligned: 0, skipped: 0, planTotal: 0, planChecked: 0, reason: 'execute 阶段无进度数据' };
    }

    // 2. 读 plan.md checkbox；未全勾 → 拒绝（D-002）
    const specRoot = specBase || this._getSpecDir(cwd);
    const changeDir = join(specRoot, CHANGES_SUBDIR, changeName);
    const { total: planTotal, checked: planChecked } = this.readPlanCheckboxStatus(changeDir);
    if (planTotal === 0) {
      return { ok: false, aligned: 0, skipped: 0, planTotal, planChecked, reason: 'plan.md 无 task checkbox（无法判定完成度）' };
    }
    if (planChecked < planTotal) {
      return {
        ok: false,
        aligned: 0,
        skipped: 0,
        planTotal,
        planChecked,
        reason: `plan.md 有未勾选 task（${planChecked}/${planTotal}），拒绝对齐`,
      };
    }

    // 2.5 最低事实核验：plan.md checkbox 可被手动勾选伪造，
    // 对齐前用 git 客观核验是否存在真实代码变更（能确证零变更时才拒绝，
    // unknown 不阻断——worktree 已清理且变更已提交的正常场景无法对账）。
    try {
      const evidence = checkExecuteCodeEvidence(cwd, changeName);
      if (evidence.status === 'unchanged') {
        return {
          ok: false,
          aligned: 0,
          skipped: 0,
          planTotal,
          planChecked,
          reason: `plan.md 全勾但代码零变更（${evidence.detail}），拒绝对齐 — 请先运行 sillyspec doctor --json 诊断`,
        };
      }
    } catch (e) {
      console.warn(`⚠️  代码变更核验异常（不阻断对齐）: ${e.message}`);
    }

    // 3. 全勾：计算将补哪些 step
    const now = new Date().toISOString();
    let aligned = 0;
    let skipped = 0;
    for (const step of steps) {
      if (step.status === 'completed') {
        skipped++;
        continue;
      }
      aligned++;
      if (confirm) {
        step.status = 'completed';
        step.completedAt = now;
      }
    }

    // dry-run：只报告，不落盘
    if (!confirm) {
      return { ok: true, aligned, skipped, planTotal, planChecked, dryRun: true };
    }

    // 4. confirm：显式置 execute stageData.status='completed' + completedAt（D-003@v2，复刻 run.js:2303-2304）
    executeStage.status = 'completed';
    executeStage.completedAt = now;
    progress.currentStage = progress.currentStage || 'execute';
    progress.lastActive = now;
    this._write(cwd, progress, changeName);

    return { ok: true, aligned, skipped, planTotal, planChecked };
  }

  // ── 只读 dump（task-01/02/03：daemon 进度读取）──

  /**
   * dump 输出的时间戳规范化：DB 内部两类形态（步骤推进时 JS Date 变量序列化
   * 的 ISO 形态、部分历史路径写入的 `YYYY/M/D H:mm:ss` 斜杠形态）统一转 ISO。
   * backend pydantic datetime 只吃 ISO（斜杠形态校验失败），斜杠 → new Date
   * 可解析；解析失败原样返回（backend 侧按无效丢弃）。
   */
  _dumpIso(ts) {
    if (!ts) return ts;
    if (typeof ts === 'string' && /^\d{4}-\d{2}-\d{2}/.test(ts)) return ts;
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return ts;
    return d.toISOString();
  }

  /**
   * 只读导出进度数据，供 daemon 通过 `sillyspec progress dump --json` 消费。
   *
   * 纯读路径：打开 DB 只读、读 user-inputs.md、列 artifacts 目录，不写任何状态。
   * 无活跃变更或 DB 不存在时返回 null（不抛异常，daemon 按 null 处理空数据）。
   *
   * 输出字段 snake_case + ISO 时间戳（2026-08-19-runtime-live-daemon-read
   * acceptance review P0 修复）：契约消费端 backend RuntimeProgress pydantic
   * 是 snake_case（current_stage/last_active/started_at/size_bytes），
   * dump 早期误用内部 camelCase；跨端字段名断裂会让 pydantic 静默忽略
   * 未知字段导致前端核心字段全空。
   *
   * @param {string} cwd - specDir（`.sillyspec` 目录），由 CLI 层 --spec-dir 传入
   * @returns {object|null} 结构化进度数据，格式见 design.md §6.2
   */
  dump(cwd) {
    const specRoot = this._getSpecDir(cwd);
    const dbPath = this._runtimePath(cwd, 'sillyspec.db');

    // DB 不存在 → 返回 null（项目未初始化进度）
    if (!existsSync(dbPath)) return null;

    const db = this._ensureDB(cwd);
    const sqlDb = db.getDb();

    // 1. project 行
    const projectRow = sqlDb.prepare('SELECT name FROM project WHERE id = 1').get();
    if (projectRow === undefined) return null;
    const projectName = projectRow.name;

    // 2. 活跃变更（取 last_active 最新的一个）
    // ql-20260821-003：多活跃仓（变更隔离是常态，单仓可同时存在 N 个 active）下
    // 原 ORDER BY name 恒取字典序最前（通常是最老的变更），「当前变更/最后活动」
    // 停留在历史数据。dump 语义是「当前工作流状态」→ 取最近活跃的那个。
    const changeRows = sqlDb.prepare("SELECT id, name, current_stage, last_active FROM changes WHERE status = 'active' ORDER BY last_active DESC").all();
    if (changeRows.length === 0) {
      // 无活跃变更 → 返回仅含 project 的骨架
      return {
        project: projectName,
        current_stage: null,
        current_change: null,
        last_active: null,
        stages: {},
        user_inputs: this._readUserInputs(cwd),
        artifacts: this._listArtifacts(cwd),
      };
    }

    const change = changeRows[0];
    const { id: changeId, name: changeName, current_stage: currentStage, last_active: lastActive } = change;

    // 3. stages
    const stageRows = sqlDb.prepare(
      `SELECT id, stage, status, started_at, completed_at, revision FROM stages WHERE change_id = ? AND (authority = 'cli' OR authority IS NULL) ORDER BY id`
    ).all(changeId);

    const stages = {};
    for (const s of VALID_STAGES) {
      stages[s] = { status: 'pending', steps: [] };
    }
    // PERF-06：一次 IN (...) 批量取全部 steps 再按 stage_id 分组（原逐 stage 查询是 N+1，
    // dump 是 daemon 轮询接口；与 read() :283-287 的批量读法对齐）
    const stepsByStage = new Map();
    if (stageRows.length > 0) {
      const placeholders = stageRows.map(() => '?').join(', ');
      const allStepRows = sqlDb.prepare(
        `SELECT stage_id, name, status, output, completed_at FROM steps WHERE stage_id IN (${placeholders}) AND (authority = 'cli' OR authority IS NULL) ORDER BY stage_id, ordering`
      ).all(...stageRows.map(r => r.id));
      for (const sr of allStepRows) {
        if (!stepsByStage.has(sr.stage_id)) stepsByStage.set(sr.stage_id, []);
        stepsByStage.get(sr.stage_id).push(sr);
      }
    }
    for (const row of stageRows) {
      const stepRows = stepsByStage.get(row.id) || [];
      stages[row.stage] = {
        status: row.status,
        started_at: this._dumpIso(row.started_at) || undefined,
        completed_at: this._dumpIso(row.completed_at) || undefined,
        ...(row.revision ? { revision: row.revision } : {}),
        steps: stepRows.map(sr => ({
          name: sr.name,
          status: sr.status,
          ...(sr.output ? { output: sr.output } : {}),
          ...(sr.completed_at ? { completed_at: this._dumpIso(sr.completed_at) } : {}),
        })),
      };
    }

    return {
      project: projectName,
      current_stage: currentStage || null,
      current_change: changeName,
      last_active: this._dumpIso(lastActive) || null,
      stages,
      user_inputs: this._readUserInputs(cwd),
      artifacts: this._listArtifacts(cwd),
    };
  }

  /** 只读 user-inputs.md 内容（不存在返回 null） */
  _readUserInputs(cwd) {
    const p = this._runtimePath(cwd, 'user-inputs.md');
    if (!existsSync(p)) return null;
    return readFileSync(p, 'utf8');
  }

  /** 列 artifacts 目录（不存在返回空数组） */
  _listArtifacts(cwd) {
    const dir = this._runtimePath(cwd, 'artifacts');
    if (!existsSync(dir)) return [];
    try {
      return readdirSync(dir, { withFileTypes: true })
        .filter(e => e.isFile())
        .map(e => {
          const fullPath = join(dir, e.name);
          const st = statSync(fullPath);
          return {
            filename: e.name,
            size_bytes: st.size,
            last_modified: st.mtime.toISOString(),
          };
        });
    } catch {
      return [];
    }
  }
}
