/**
 * SillySpec WorktreeManager — git worktree 生命周期管理
 *
 * 封装 git worktree 的 create/list/cleanup/getMeta 操作，
 * 为 execute 阶段提供代码隔离环境。
 *
 * worktree 存储目录：.sillyspec/.runtime/worktrees/<change-name>/
 * 分支命名：sillyspec/<change-name>
 */

import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync, lstatSync, readlinkSync, unlinkSync, copyFileSync, mkdtempSync } from 'fs';
import { join, resolve, dirname, relative, isAbsolute, basename } from 'path';
import { tmpdir } from 'os';
import { createHash } from 'crypto';
import { provisionDeps, checkDepsFreshness, detectEditableInstallEscape, sweepForeignNodeModulesJunctions } from './worktree-deps.js';
import { resolveRuntimeRoot } from './run/shared.js';
import { writeAtomicSync } from './fs-atomic.js';
import { openDatabase } from './db-engine.js';
import { git, gitQuiet, unquoteGitPath } from './git-helper.js';
// foreign-declared 零环独立模块（仅依赖 change-list/git-helper/stages/plan-postcheck，
// 链上无回边）——contract-matrix/verify-probes/task-review 等处已有同款 import 先例
import { splitOwnVsForeignDiffFiles, loadOwnDeclaredSet } from './foreign-declared.js';
import { readWorktreePolicy } from './worktree-policy.js';
import { resolveDeliveryRouting, resolveRoutingSpecBase, DELIVERY_LANE } from './worktree-delivery-routing.js';
// 统一交付过滤单源（2026-12-28-mm-t3-worktree-evidence task-03 / D-008@v1）——交付面消费统一，
// 不读 meta.evidenceBase（R-01 结构隔离：本模块绝不 import resolveWorktreeBase 的证据起点分支）
import { classifyDeliverablePath } from './worktree-evidence.js';

// meta.json 会被 hook 进程与其它 CLI 进程并发读取（worktree-guard / getMeta / create 幽灵判定），
// 必须原子写：半截 JSON 会让 getMeta 返回 null → 触发幽灵 worktree 强删（可能丢 gitignored 改动）。
const writeMetaAtomic = (metaPath, meta) => writeAtomicSync(metaPath, JSON.stringify(meta, null, 2) + '\n');

/**
 * 基线改写审计落盘（2026-12-28-mm-t3-worktree-evidence task-02 / D-007@v1）：
 * `<main>/.sillyspec/.runtime/worktree-backups/<change>/.audit.json` 追加式数组
 * （多条 setBase/setEvidenceBase 历史保留；旧对象形态兼容读入）。返回 auditPath。
 */
function appendBaselineAudit(backupDir, entry) {
  const auditPath = join(backupDir, '.audit.json');
  let rows = [];
  try {
    if (existsSync(auditPath)) {
      const parsed = JSON.parse(readFileSync(auditPath, 'utf8'));
      if (Array.isArray(parsed)) rows = parsed;
      else if (parsed && typeof parsed === 'object') rows = [parsed];
    }
  } catch { rows = []; }
  rows.push(entry);
  writeAtomicSync(auditPath, JSON.stringify(rows, null, 2) + '\n');
  return auditPath;
}

const WORKTREES_REL = '.sillyspec/.runtime/worktrees';
const BRANCH_PREFIX = 'sillyspec/';
const META_FILE = 'meta.json';

/**
 * argv 长度分批（审查遗留终批-①；与 worktree-apply.js chunkPaths 同逻辑内联私有版——
 * 那边 import 本文件，反向 import 成环，两处须同步演化）。Windows CreateProcess 命令行
 * 32767 字符上限：数百个长路径全量展开时 spawn 直接失败（hash-object 失败返 null 会让
 * hasUnappliedChanges 全量误判 pending 卡死 cleanup）。保守 8000 字符/批。
 */
function _chunkPathsPrivate(paths, maxChars = 8000) {
  const batches = [[]]
  let len = 0
  for (const p of paths) {
    const l = String(p).length + 1
    if (batches[batches.length - 1].length > 0 && len + l > maxChars) { batches.push([]); len = 0 }
    batches[batches.length - 1].push(p)
    len += l
  }
  return batches
}

/**
 * 交付包含判定（合并感知「未 apply」口径，ql-20260921-009 ②，2026-09-21 batch2 归档实证）。
 *
 * 语义：worktree 交付文件与主仓**当前工作区**内容不等时，做只读三方合并测试——
 * base=交付锚点（baselineCommit||baseHash）版本、ours=主仓工作区内容、theirs=worktree
 * 交付内容；clean 合并且结果 === 主仓工作区内容 ⟺ worktree 的全部改动已被主仓包含
 * （差异全是并行会话在主仓的增量）→ 该文件视为已 apply。实证形态：交付文件经
 * EXCLUDE-DIRTY/MISMATCH 三方合并落地后天然含并行增量，字节等值口径的归档/清理门
 * 恒误拦「未 apply」（分支非 merge 落地时可达性短路也不命中），人工 grep 自证后才
 * 走 --skip-apply/--force 逃生口。
 *
 * 与 worktree-apply.js mergeDirtyOverlapThreeWay 的差异：**只读不写回**（判定专用，
 * 无备份/暂存面）；冲突/取不到 base/异常 fail-safe 不剔（宁误拦不误放）。放本文件
 * 导出供 worktree-apply.js 消费（那边 import 本文件是既有方向，反向会成环——
 * _lsTreeBlobs 注释同款约束）。成本：仅对「内容不等」的残余交付文件逐个一次
 * git merge-file（正常收尾路径 0 个文件触发），生命周期边界点一次性开销。
 *
 * @param {{ projectRoot: string, worktreePath: string, baseRef: string }} ctx
 * @param {string[]} files 待判文件（仓库根相对路径；不可读/base 缺席者自动跳过）
 * @returns {string[]} 判定为「已包含于主仓当前内容」的文件子集（files 原字面）
 */
export function detectDeliverableContained({ projectRoot, worktreePath, baseRef }, files) {
  const contained = []
  if (!Array.isArray(files) || files.length === 0 || !baseRef) return contained
  let tmpDir = null
  try {
    for (const f of files) {
      if (!f || typeof f !== 'string') continue
      try {
        const wtRaw = readFileSync(join(worktreePath, f))
        const mainRaw = readFileSync(join(projectRoot, f))
        if (wtRaw.equals(mainRaw)) { contained.push(f); continue } // 快路径：内容相等天然已含
        const baseRaw = git(projectRoot, ['show', `${baseRef}:${f}`], { encoding: 'buffer', timeout: 15000 })
        if (!tmpDir) tmpDir = mkdtempSync(join(tmpdir(), 'sillyspec-contain-'))
        const p = (tag) => join(tmpDir, `${tag}-${Math.random().toString(36).slice(2, 8)}`)
        const baseP = p('base'); const oursP = p('ours'); const theirsP = p('theirs')
        writeFileSync(baseP, baseRaw); writeFileSync(oursP, mainRaw); writeFileSync(theirsP, wtRaw)
        // merge-file <current=ours(主仓现状)> <base> <other=theirs(worktree 交付)> -p：
        // stdout=合并结果；exit 0=clean。结果===主仓现状 ⟺ 交付 delta 已全在主仓。
        let outBuf, code = 0
        try {
          outBuf = git(projectRoot, ['merge-file', '-p', oursP, baseP, theirsP], { encoding: 'buffer', timeout: 15000 })
        } catch (e) {
          code = (typeof e.status === 'number') ? e.status : -1
          outBuf = (e.stdout instanceof Buffer) ? e.stdout : Buffer.alloc(0)
          if (code < 0) continue // merge-file 不可用 → 保守不剔
        }
        if (code === 0 && outBuf.equals(mainRaw)) contained.push(f)
      } catch { /* 该文件判定不可得 → 保守不剔 */ }
    }
  } finally {
    if (tmpDir) { try { rmSync(tmpDir, { recursive: true, force: true }) } catch {} }
  }
  return contained
}

// ── supplyFiles 生成物供给（坑③ / FR-03 / D-003@v1）──
// .gitignore 生成物（如 src/build-id.ts）不在 git 树也不进 untracked overlay
// （ls-files --others --exclude-standard 尊重 .gitignore），worktree 缺失致构建炸
// Failed to load url——create step 5.9 按 local.yaml worktree.supplyFiles 从主仓复制供给。
const SUPPLY_FILES_MAX = 200;     // R-04 展开上限帽：超出警告并截断（防 dist/** 类误配展开风暴）
const SUPPLY_WALK_MAX_DEPTH = 6;  // glob 枚举递归深度帽（跳过 node_modules/.git 后的务实兜底）

/**
 * supplyFiles glob → 锚定全路径的 RegExp（自实现，零新依赖——D-003@v1）。
 * 分隔符统一 /；正则元字符先转义，再还原通配语义：** → .*（跨层）、* → [^/]*（单层）。
 * @param {string} pattern 相对仓根的 glob（如 src/build-*.ts、dist/** 、gen 目录多层 id.ts）
 * @returns {RegExp} 锚定（^…$）的全路径匹配
 */
function supplyGlobToRegExp(pattern) {
  const norm = String(pattern).replace(/\\/g, '/');
  let re = '^';
  for (let i = 0; i < norm.length; i++) {
    const ch = norm[i];
    if (ch === '*' && norm[i + 1] === '*') { re += '.*'; i++; }
    else if (ch === '*') re += '[^/]*';
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(re + '$');
}

/**
 * 读主仓 .sillyspec/local.yaml 的 worktree.supplyFiles（string[]）。
 * 沿 hooks/worktree-guard.js parseSimpleYaml 同款轻量手写解析（本文件不引新 reader）：
 * 只取这一个白名单键路径（worktree: 段 → supplyFiles: 子键 → 缩进块列表 / inline flow 数组），
 * 其余段一概不碰（无原型污染面）。文件缺失/解析异常/形态不符 → []（供给步空转，fail-open）。
 * @param {string} mainCwd 主仓根
 * @returns {string[]} 供给清单（配置原文，未展开）
 */
function readSupplyFilesConfig(mainCwd) {
  let content;
  try {
    content = readFileSync(join(mainCwd, '.sillyspec', 'local.yaml'), 'utf8');
  } catch {
    return [];
  }
  const items = [];
  const stripQuotes = (v) => (
    v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) ? v.slice(1, -1) : v
  );
  let inWorktree = false;
  let inList = false;
  for (const raw of content.split('\n')) {
    const noComment = raw.replace(/\s+#.*$/, ''); // 尾注释剥离（与 worktree-guard 同口径）
    const trimmed = noComment.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = noComment.length - noComment.trimStart().length;
    if (indent === 0) {
      inWorktree = /^worktree:\s*$/.test(trimmed); // worktree-hook: 等其他段不误入
      inList = false;
      continue;
    }
    if (!inWorktree) continue;
    if (indent === 2) {
      const m = trimmed.match(/^supplyFiles:\s*(.*)$/);
      if (!m) { inList = false; continue; }
      inList = true;
      const rest = m[1].trim();
      if (rest.startsWith('[') && rest.endsWith(']')) {
        // inline flow 数组（supplyFiles: [a, b]）——块列表之外的另一种常见写法，一并兼容
        for (const part of rest.slice(1, -1).split(',')) {
          const v = stripQuotes(part.trim());
          if (v) items.push(v);
        }
      }
      continue;
    }
    if (inList && trimmed.startsWith('- ')) {
      const v = stripQuotes(trimmed.slice(2).trim());
      if (v) items.push(v);
    }
  }
  return items;
}

/**
 * 解除 worktree 内全部 node_modules junction/symlink（根 + meta.depsModules 各子模块）。
 *
 * 坑 ghost-dir-junction-pierce（2026-08-23 实证：worktree apply 后目录残留，人工 rm -rf 经
 * junction 穿透删主仓 node_modules——user-inputs 两次事故实录；npm ci / git worktree remove
 * 同样跟随 junction）。任何删除 worktree 目录的路径（cleanup / create 幽灵强删 / doctor 修复）
 * 必须先解链；此前解链逻辑三处复制粘贴且**不覆盖 modules 子模块 junction**
 * （meta.depsModules 记录的 wt/<module>/node_modules）。
 *
 * lstat/rmdir 失败 fail-loud（D-001@v1：静默跳过解链的后果是穿透删主仓，宁可阻断）。
 *
 * @param {string} worktreePath worktree 根目录
 * @param {object} [meta] 可含 depsModules（[{path}] 子模块清单）；null 时只解根
 * @param {string[]} [details] 可选，记录解链明细（cleanup details 兼容）
 * @returns {number} 实际解除的链接数
 */
export function unlinkNodeModulesLinks(worktreePath, meta = null, details = null) {
  let removed = 0;
  const targets = [join(worktreePath, 'node_modules')];
  for (const m of Array.isArray(meta && meta.depsModules) ? meta.depsModules : []) {
    // 子模块 path 安全校验（与 worktree-deps isSafeModulePath 同口径）：拒绝绝对路径与 .. 段
    if (m && typeof m.path === 'string' && m.path && !isAbsolute(m.path) && !m.path.split(/[\\/]+/).includes('..')) {
      targets.push(join(worktreePath, m.path, 'node_modules'));
    }
  }
  for (const nm of targets) {
    if (!existsSync(nm)) continue;
    let isLink;
    try {
      isLink = lstatSync(nm).isSymbolicLink();
    } catch (e) {
      throw new Error(`worktree node_modules junction 检测失败（疑似 EPERM：杀毒/索引锁 junction），阻断删除以保护主仓 node_modules：${e.message}。请关闭占用进程或手动 rmdir "${nm}" 后重试`);
    }
    if (!isLink) continue;
    try {
      if (process.platform === 'win32') {
        // Windows rmdir 删 junction（reparse point）不跟随目标；execFileSync 数组形式不经 shell
        execFileSync('cmd.exe', ['/c', 'rmdir', nm], { windowsHide: true });
      } else {
        unlinkSync(nm);
      }
      removed++;
      if (details) details.push(`worktree node_modules junction/symlink removed: ${relative(worktreePath, nm) || '(root)'} (protect main checkout)`);
    } catch (e) {
      throw new Error(`worktree node_modules junction 解链失败，阻断删除以保护主仓 node_modules：${e.message}。请手动 rmdir "${nm}" 后重试`);
    }
  }
  return removed;
}

/**
 * 安全删除 worktree 目录：先解链全部 node_modules junction 再 rmSync。
 * 幽灵目录清理（create 强删 / doctor ghost 修复）的统一出口——不再裸 rmSync。
 */
/**
 * 跨仓 worktree 目录判定（坑 cross-worktree-swept-by-main-cleanup，2026-09-12 驾驭第十三批①，
 * 用户实证：跨仓 worktree 被 verify 期间的主仓侧清理面误删，apply 锚点校验连环失败、被迫
 * cherry-pick 重建）：目录内 meta.json 带 isCross:true，或目录名呈 <change>--<repoKey> 跨仓
 * 形态（.runtime/worktrees/ 下主仓 worktree 恒为纯 <change>，双连字符后缀是跨仓专属命名）。
 */
export function isCrossWorktreeDir(worktreePath) {
  try {
    const metaPath = join(worktreePath, 'meta.json')
    if (existsSync(metaPath)) {
      try {
        const m = JSON.parse(readFileSync(metaPath, 'utf8'))
        if (m && m.isCross === true) return true
      } catch { /* 损坏 meta → 落到命名形态判定 */ }
    }
    const base = basename(worktreePath)
    // 主仓 changeName 可含连字符（2026-09-10-x），跨仓后缀是 '--<repoKey>'——要求双连字符
    // 分隔且两侧非空、repoKey 段无路径分隔符
    const m2 = base.match(/^(.+)--([A-Za-z0-9_.\-]+)$/)
    return !!(m2 && m2[1].trim() && m2[2].trim() && !m2[2].includes('/') && !m2[2].includes('\\'))
  } catch {
    return false
  }
}

/**
 * worktree 目录安全删除原语。opts.allowCross（默认 false）：跨仓 worktree（isCross meta/
 * 命名形态）拒绝删除——主仓清理面（cleanup force-remove / doctor ghost / 幽灵清理）不得
 * 波及跨仓 worktree（其注册在跨仓仓 .git，删除权在 cleanupCrossWorktrees 显式路径）。
 */

/**
 * baseline checkpoint 产物防御（坑 baseline-checkpoint-binary-sweep，2026-09-12 驾驭第十五
 * 批②，用户实证：部署 tar.gz（289MB）被 checkpoint 带进分支——FF 合并被迫改 merge commit +
 * 二进制永久入 git）。untracked 收入口对两类产物恒跳过：①已知归档/分发扩展名（tar.gz/zip/
 * whl/exe 等——几乎不可能是源码 WIP）；②单文件超体积帽（缺省 10MB，SILLYSPEC_BASELINE_
 * MAX_FILE_MB 可调）。跳过清单返回调用方点名 + 补 .gitignore 指引（gitignore 缺口的实际代价
 * 由工具兜底提示）。tracked-modified 不走本防御（已在 git 历史里，checkpoint diff 是 git 原生）。
 */
const ARTIFACT_EXT_RE = /\.(?:tar\.gz|tgz|tar|zip|7z|rar|gz|bz2|xz|whl|exe|dll|so|dylib|iso|dmg|pkg|jar|war|apk|ipa)$/i

export function isCheckpointSkippableArtifact(absPath) {
  const rel = String(absPath).split('\\').join('/')
  if (ARTIFACT_EXT_RE.test(rel)) return 'artifact-ext'
  try {
    const maxMB = Number(process.env.SILLYSPEC_BASELINE_MAX_FILE_MB) || 10
    const st = statSync(absPath)
    if (st.isFile() && st.size > maxMB * 1024 * 1024) return 'size-cap'
  } catch { /* stat 失败按不跳过（后续 copy 自会报错） */ }
  return null
}

export function safeRemoveWorktreeDir(worktreePath, meta = null, opts = {}) {
  if (!opts.allowCross && isCrossWorktreeDir(worktreePath)) {
    throw new Error(
      `跨仓 worktree 拒绝删除（主仓清理面守卫，坑 cross-worktree-swept-by-main-cleanup）: ${worktreePath}` +
      `——跨仓 worktree 由 sillyspec worktree cleanup <change>（跨仓一并清理）或 apply no-op 路径管理；主仓侧清理/doctor 扫描不碰它`
    )
  }
  unlinkNodeModulesLinks(worktreePath, meta);
  rmSync(worktreePath, { recursive: true, force: true });
}

// 进程级缓存：cwd → 主仓库根目录。避免每次 new WorktreeManager 都 spawn 一次
// `git rev-parse --git-common-dir`（Windows 上每次 spawn 约 30-100ms，execute 一次命令
// 会 new 多个 WorktreeManager）。git-common-dir 在进程内对同一 cwd 稳定，缓存安全。
const _mainRepoRootByCwd = new Map();

/**
 * 检测当前目录的隔离状态
 * 返回 { inWorktree: boolean, inSubmodule: boolean }
 *
 * 用 git rev-parse --git-dir 和 --git-common-dir 判断：
 * - GIT_DIR != GIT_COMMON 通常是 linked worktree
 * - 但在 git submodule 里也会出现这种情况
 * - 所以必须额外检查 --show-superproject-working-tree 排除 submodule
 */
export function detectIsolation(cwd = process.cwd()) {
  try {
    const gitDir = git(cwd, ['rev-parse', '--git-dir']);
    const gitCommonDir = git(cwd, ['rev-parse', '--git-common-dir']);
    const superProject = gitQuiet(cwd, ['rev-parse', '--show-superproject-working-tree']);

    const inWorktree = gitDir !== gitCommonDir && !superProject;
    const inSubmodule = !!superProject;

    return { inWorktree, inSubmodule, gitDir, gitCommonDir };
  } catch {
    return { inWorktree: false, inSubmodule: false, gitDir: null, gitCommonDir: null };
  }
}

/**
 * 检查 worktree 存储目录是否被 .gitignore 忽略（2026-10-21-p0-p1-hardening FR-06 三态分流）。
 *
 * 三态结局（dsh z2 实证：沙箱下 spawnSync git 抛 EPERM 被旧实现当成「未忽略」误报，阻断
 * worktree 创建 27 分钟并迫使用户提权——git 退出码与探测失败必须分流）：
 *   - { ignored: true }  git 判定已忽略（exit 0）；
 *   - { ignored: false } git 判定确未忽略（check-ignore exit 1）——调用方照旧阻断；
 *   - { ignored: null, probeError } 探测失败（spawn 异常 EPERM/ENOENT/超时等，git 未给出
 *     判定）——立即重试一次仍失败时按「无法证实未忽略」上报，调用方 fail-open 放行+警告。
 * runner 可注入供测试（缺省本模块 git）。
 * @param {string} cwd 项目根目录
 * @param {Function} [runner] 注入式 git 执行器（(cwd, args, opts) => string）
 * @returns {{ ignored: boolean|null, path: string, probeError?: string, retried?: boolean }}
 */
export function checkWorktreeDirIgnored(cwd = process.cwd(), runner = git) {
  const relPath = WORKTREES_REL;
  const attempt = () => {
    try {
      runner(cwd, ['check-ignore', '-q', relPath]);
      return { ignored: true };
    } catch (e) {
      // git 正常判定「未忽略」= exit 1（e.status 数字）——与 spawn 失败（e.status 缺失，
      // e.code=EPERM/ENOENT/ETIMEDOUT 等）分流：前者是判定结果，后者是探测故障。
      if (e && typeof e.status === 'number') return { ignored: false };
      throw e;
    }
  };
  try {
    return { ...attempt(), path: relPath };
  } catch (first) {
    try {
      const r = attempt();
      return { ...r, path: relPath, retried: true };
    } catch (second) {
      const probeError = String((second && (second.code || second.message)) || second).split('\n')[0];
      return { ignored: null, path: relPath, probeError, retried: true };
    }
  }
}

/**
 * 检测 worktree base（主仓库 HEAD）与 origin 默认分支的同步状态（只读：不 ff、不改 HEAD）。
 * 替代旧的 fetch + merge --ff-only：旧逻辑分叉时 ff 失败被静默吞（syncStatus=failed），
 * 成功时 baseHash 锚点又不更新（ff 引入的 main 内容污染 apply patch）。现改为只检测+报告，
 * 不阻断 create，对齐 origin 的动作留给用户/agent。
 *
 * @param {string} cwd 主仓库目录
 * @param {string} baseHash worktree base commit（= 主仓库 HEAD）
 * @returns {{ status: 'up-to-date'|'behind'|'diverged'|'ahead'|'unknown', defaultBranch: string|null, behind: number, ahead: number }}
 */
export function computeBaseSync(cwd, baseHash) {
  const diag = { status: 'unknown', defaultBranch: null, behind: 0, ahead: 0 };
  // 推断默认分支：优先 origin/HEAD 指向的真实分支名（修复旧 339-342 的运算符优先级 bug
  // ——旧代码在 origin/HEAD 存在时恒返回 'main'，丢弃 symbolic-ref 的真实结果）。
  const headRef = gitQuiet(cwd, ['symbolic-ref', 'refs/remotes/origin/HEAD', '--short']);
  let defaultBranch = headRef ? headRef.replace('origin/', '') : null;
  if (!defaultBranch) {
    // fallback：origin/HEAD 未设置时，探测常见默认分支是否存在
    for (const cand of ['main', 'master']) {
      if (gitQuiet(cwd, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${cand}`])) {
        defaultBranch = cand;
        break;
      }
    }
  }
  if (!defaultBranch) return diag; // 无 origin 或推不出默认分支 → unknown
  diag.defaultBranch = defaultBranch;

  // best-effort fetch（只更新 remote-tracking，不改工作区/HEAD/分支；失败静默降级用缓存）
  gitQuiet(cwd, ['fetch', 'origin', '--quiet'], { timeout: 60000 });
  const remoteHead = gitQuiet(cwd, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${defaultBranch}`]);
  if (!baseHash || !remoteHead) return diag;
  if (baseHash === remoteHead) {
    diag.status = 'up-to-date';
    return diag;
  }
  const behind = Number(gitQuiet(cwd, ['rev-list', '--count', `${baseHash}..${remoteHead}`]) || 0);
  const ahead = Number(gitQuiet(cwd, ['rev-list', '--count', `${remoteHead}..${baseHash}`]) || 0);
  diag.behind = behind;
  diag.ahead = ahead;
  diag.status = (behind > 0 && ahead > 0) ? 'diverged' : (behind > 0 ? 'behind' : 'ahead');
  return diag;
}

/**
 * 把 base 同步检测结果打印到 stdout（醒目但不阻断 create）。
 * up-to-date 静默不刷屏；其余给风险等级 + 对齐命令，由用户/agent 决定是否处理。
 */
function printSyncReport(diag, baseHash, changeName) {
  const short = (baseHash || '').slice(0, 8);
  if (diag.status === 'up-to-date') return;
  if (diag.status === 'unknown') {
    console.log(`ℹ️  base 同步检测：无 origin 远端或未设置默认分支，跳过（base ${short}）`);
    return;
  }
  const b = diag.defaultBranch;
  const ch = changeName || '<change>';
  if (diag.status === 'behind') {
    console.log(`⚠️  base 同步检测：落后 origin/${b} ${diag.behind} 个 commit（base ${short}）`);
    console.log(`    apply 时 git --3way 会自动三路合并主干已提交推进；只有同文件同区域重叠才冲突。`);
    console.log(`    建议先对齐以减小冲突面：`);
    console.log(`      git merge --ff-only origin/${b}`);
    console.log(`      sillyspec worktree cleanup ${ch} && sillyspec run execute --change ${ch}`);
    console.log(`    或继续，重叠冲突时用 --merge 兜底（会引入合并提交）。`);
  } else if (diag.status === 'diverged') {
    console.log(`⚠️  base 同步检测：与 origin/${b} 分叉（领先 ${diag.ahead} / 落后 ${diag.behind}，base ${short}）`);
    console.log(`    apply 回 main 大概率冲突。建议先在主仓库对齐（rebase 或 merge origin/${b}），`);
    console.log(`    再 sillyspec worktree cleanup ${ch} + 重跑 execute。`);
  } else {
    // ahead：本地有未 push 的提交，无 apply 冲突风险
    console.log(`ℹ️  base 同步检测：领先 origin/${b} ${diag.ahead} 个 commit（本地有未 push 的提交，无冲突风险）`);
  }
}

/**
 * 集成分支基线漂移只读探测（T2 task-06 / R10-g-T2 / D-014@v1）：
 * `worktree create --base sillyspec/master/<parentId>` 时报告集成分支相对默认分支的 behindMain/diverged。
 * @returns {{ branch:string, defaultBranch:string, behindMain:number, ahead:number, diverged:boolean, tip:string, defaultHead:string }|null}
 */
export function describeIntegrationBranchDrift(cwd, branchName) {
  const tip = gitQuiet(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${branchName}`]);
  if (!tip) return null;
  let defBranch = null;
  for (const cand of ['main', 'master']) {
    if (gitQuiet(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${cand}`])) { defBranch = cand; break; }
  }
  if (!defBranch) {
    const sym = gitQuiet(cwd, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
    if (sym) defBranch = String(sym).replace(/^origin\//, '');
  }
  if (!defBranch) return null;
  const defaultHead = gitQuiet(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${defBranch}`]) || gitQuiet(cwd, ['rev-parse', '--verify', '--quiet', defBranch]);
  if (!defaultHead) return null;
  const behindMain = Number(gitQuiet(cwd, ['rev-list', '--count', `${branchName}..${defBranch}`]) || 0);
  const ahead = Number(gitQuiet(cwd, ['rev-list', '--count', `${defBranch}..${branchName}`]) || 0);
  return { branch: branchName, defaultBranch: defBranch, behindMain, ahead, diverged: behindMain > 0 && ahead > 0, tip, defaultHead };
}

function parseJSON(raw) {
  // BOM 容错（2026-09-08 用户反馈：meta.json 带 UTF-8 BOM 被当损坏 → apply 报
  // 「meta.json 不存在或已损坏」、幽灵判定误清）：Windows 编辑器（记事本/部分 PowerShell
  // 重定向）写 JSON 常带 \uFEFF 前缀，JSON.parse 对首字符 BOM 直接抛。剥掉再 parse。
  const s = typeof raw === 'string' ? raw.replace(/^\uFEFF/, '') : raw
  try { return JSON.parse(s); } catch { return null; }
}

/**
 * 跨平台同步等待（cleanup 重试退避用）
 * 不依赖外部 sleep 命令——Windows cmd.exe 无 sleep；当 Git for Windows 未把 usr/bin 加入
 * PATH 时，execSync('sleep 0.5') 会抛错并从 catch 块冒泡，直接中断整个 cleanup()。
 * 改用 busy-wait 规避，保证 retry 之间真有间隔且不依赖环境。
 */
function sleepMs(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { /* spin */ }
}

export function computeBaselineHash(cwd) {
  // 排除非交付物的元数据/文档 churn，避免多操作者仓库里别人改这些 → 整树 hash 变 → apply 误阻断
  // （execute 自身也会改 .sillyspec/docs.sillyspec，否则每个 execute 收尾都因自身改动 BLOCKED）。
  // 安全：coarse hash 只挡「未提交」dirty（git apply --3way 危险区，实测必拦）；真冲突由
  // applyWorktree step5a(未提交∩changedFiles 精确点名)+step7(--3way 冲突回滚)兜底，
  // 「已提交」推进不再拦（step5b 已放宽交 --3way 自动三路合并），不读这里的 exclude。
  //   - .sillyspec/：brainstorm/plan 蓝图 + runtime 产物
  //   - .claude/：agent 配置/skills/CLAUDE.md（多操作者 agent 指引 churn）
  //   - docs/：文档（非代码交付物）
  //   - CLAUDE.md / AGENTS.md：根 agent 指引（多操作者常改；AGENTS.md 为内容源、CLAUDE.md 为指针）
  // 必须和 applyWorktree step 4.5 (worktree-apply.js) 使用相同的排除规则。
  const exclude = ['--', '.', ':(exclude).sillyspec/', ':(exclude).claude/', ':(exclude)docs/', ':(exclude)CLAUDE.md', ':(exclude)AGENTS.md'];
  const staged = gitQuiet(cwd, ['diff', '--cached', ...exclude], { timeout: 30000 }) || '';
  const unstaged = gitQuiet(cwd, ['diff', ...exclude], { timeout: 30000 }) || '';
  const untracked = gitQuiet(cwd, ['ls-files', '--others', '--exclude-standard', ...exclude], { timeout: 30000 }) || '';
  const raw = `staged:${staged}
unstaged:${unstaged}
untracked:${untracked}`;
  return createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function validateChangeName(changeName) {
  if (!changeName || typeof changeName !== 'string' || changeName.trim() === '') {
    throw new Error('changeName 不能为空');
  }
  const trimmed = changeName.trim();
  // 禁止路径穿越
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    throw new Error(`changeName 不合法: "${changeName}"，不能包含 ..、/ 或 \\`);
  }
  return trimmed;
}

/**
 * in-place 降级的主仓分支切换（2026-11-23-worktree-fallback-consent / FR-02）。
 *
 * 坑 execute-in-place-windows-pitfalls 坑1（2026-07-15 实锤）：旧降级只落 meta 不切分支，
 * 主仓停留在用户当前分支（常为 main/master）直写——本函数把「切到专用分支」变成降级的
 * 机械前置步。仅在 baseHash === 主仓当前 HEAD 时执行（checkout -b 于 HEAD 是内容 no-op，
 * 工作区 dirty 文件与暂存面原样保留）；--base 显式指定且 ≠ HEAD 时跳过（切走会改变工作区
 * 内容语义，交人判断，warn 留痕）。导出供测试直测（同 inferChangeFromWorktreeCwd 先例）。
 *
 * @param {string} cwd 主仓根
 * @param {string} branch 专用分支名（sillyspec/<change>）
 * @param {string} baseHash create 解析出的基线 commit
 * @returns {{ skipped: boolean, created?: boolean }} skipped=true 表示 baseHash 不匹配已跳过
 * @throws {Error} checkout 失败（分支名非法/锁冲突/工作区冲突）——调用方 fail-closed 不落 meta
 */
export function switchMainToWorktreeBranch(cwd, branch, baseHash) {
  const head = gitQuiet(cwd, ['rev-parse', 'HEAD']);
  if (!head || head !== baseHash) return { skipped: true };
  const branchExists = !!gitQuiet(cwd, ['rev-parse', '--verify', `refs/heads/${branch}`]);
  if (branchExists) {
    git(cwd, ['checkout', branch], { timeout: 30000 });
    return { skipped: false, created: false };
  }
  git(cwd, ['checkout', '-b', branch, baseHash], { timeout: 30000 });
  return { skipped: false, created: true };
}

/**
 * 检测 git worktree 是否可用
 * @param {string} cwd
 * @returns {{ supported: boolean, version: string|null, reason?: string }}
 */
function isGitWorktreeSupported(cwd = process.cwd()) {
  try {
    const raw = git(cwd, ['--version']);
    const match = raw.match(/git version (\d+)\.(\d+)/);
    if (!match) return { supported: false, version: raw, reason: 'cannot parse version' };
    const major = parseInt(match[1], 10);
    const minor = parseInt(match[2], 10);
    if (major > 2 || (major === 2 && minor >= 15)) {
      return { supported: true, version: raw };
    }
    return { supported: false, version: raw, reason: 'git version < 2.15' };
  } catch {
    return { supported: false, version: null, reason: 'git not found' };
  }
}

/**
 * 复制单个 untracked 条目到 worktree（baseline overlay 用）。
 *
 * 防御目录：untracked 项若是目录（如 Claude Code agent worktree 隔离目录 .worktrees/<hash>/），
 * readFileSync 会 EISDIR → 整个 overlay fail-fast。目录跳过（overlay 只同步文件层未提交改动，
 * 目录结构由后续文件写入的 mkdirSync 重建）。坑 execute-worktree-overlay-untracked-dir-eisdir。
 *
 * @param {string} src 主仓库源路径
 * @param {string} dst worktree 目标路径
 * @returns {{status:'copied'|'skipped-dir'|'missing'|'error', error?:string}}
 */
export function copyUntrackedEntry(src, dst) {
  if (!existsSync(src)) return { status: 'missing' };
  let st;
  try { st = statSync(src); } catch { return { status: 'missing' }; }
  if (st.isDirectory()) return { status: 'skipped-dir' };
  try {
    mkdirSync(dirname(dst), { recursive: true });
    writeFileSync(dst, readFileSync(src));
    return { status: 'copied' };
  } catch (e) {
    return { status: 'error', error: e.message };
  }
}

/**
 * execute 阶段级核验（防空跑谎报，D-002@v1 / FR-04/05/06）：聚合 review.changedFiles 的交付文件，
 * 逐个核验存在于 worktree 分支 tree 或 worktree 工作区。两处皆无 = 声称实现但从未落盘。
 *
 * - checked:false：worktreePath 不存在或 branch 不存在（git rev-parse --verify <branch> 失败）
 *   → 无法核验（worktree 已丢 / 分支已删），调用方保守提示人工确认。
 * - 逐文件：`git rev-parse --verify --quiet <branch>:<file>` 成功（在分支 tree）或
 *   existsSync(worktreePath/<file>)（在工作区）→ verified；两处皆无 → missing。
 *   tree 探测用 rev-parse --verify --quiet 而非 `git cat-file -e`：语义等价（按 branch tree 解析
 *   blob），但 cat-file 对不存在路径会往 stderr 打 `fatal: path ... does not exist` 噪音
 *   （git-helper gitQuiet 只吞退出码不吞 stderr），--quiet 完全静默。
 *
 * git 调用走项目统一入口 gitQuiet（git-helper.js，数组形式 execFileSync 不经 shell，Windows 安全）。
 * 宽松非阻断：本函数只返回结果不 warn/exit，由调用方决定（design 为 warn 不 exit）。
 *
 * @param {object} p
 * @param {string} p.worktreePath - worktree 根目录（绝对路径，meta.worktreePath）
 * @param {string} p.branch - sillyspec/<change> 分支名（核验 tree）
 * @param {string[]} p.changedFiles - review 声称的交付文件（调用方已过滤主仓 repo、非 .sillyspec）
 * @returns {{ missing: string[], verified: string[], checked: boolean }}
 *   checked=false 表示无法核验（worktree/分支不存在），调用方保守提示人工确认。
 */
export function findMissingDeliverables({ worktreePath, branch, changedFiles }) {
  const files = Array.isArray(changedFiles)
    ? changedFiles.filter(f => typeof f === 'string' && f.trim() !== '')
    : []
  // worktree 目录不存在 → 无法核验（目录已丢，如 apply 后 cleanup / 并行 session 清过）
  if (!worktreePath || !existsSync(worktreePath)) {
    return { missing: [], verified: [], checked: false }
  }
  // branch 不存在（rev-parse --verify 失败）→ 无法核验分支 tree
  if (!branch || !gitQuiet(worktreePath, ['rev-parse', '--verify', '--quiet', branch])) {
    return { missing: [], verified: [], checked: false }
  }
  const missing = []
  const verified = []
  for (const raw of files) {
    // 统一正斜杠：review.json 可能落 Windows 反斜杠路径，rev-parse tree 路径一律 /
    const f = raw.replace(/\\/g, '/')
    const inBranch = gitQuiet(worktreePath, ['rev-parse', '--verify', '--quiet', `${branch}:${f}`]) !== null
    const inWorktree = existsSync(join(worktreePath, f))
    if (inBranch || inWorktree) verified.push(raw)
    else missing.push(raw)
  }
  return { missing, verified, checked: true }
}

export class WorktreeManager {
  constructor({ cwd, worktreeDir } = {}) {
    this.cwd = cwd || process.cwd();

    // worktreeBase 必须固定到主仓库路径，不能跟着 cwd 变化。
    // native-worktree 模式下 cwd 是 worktree 子目录，用 cwd 推导 worktreeBase
    // 会导致 meta 写入 worktree 内部路径，worktree 内再次执行时找不到。
    // 解决：用 git rev-parse --git-common-dir 反推主仓库路径。
    if (worktreeDir) {
      this.worktreeBase = worktreeDir;
    } else {
      this.worktreeBase = resolve(this._resolveMainRepoRoot(), WORKTREES_REL);
    }
  }

  /**
   * 解析当前 git 环境对应的主仓库根目录
   * 在主仓库内执行：返回 cwd 自身
   * 在 linked worktree 内执行：返回 git-common-dir 的父目录（即主仓库 .git 所在地）
   * @private
   */
  _resolveMainRepoRoot() {
    const cached = _mainRepoRootByCwd.get(this.cwd);
    if (cached !== undefined) return cached;

    let root = this.cwd;
    try {
      // git-common-dir 在主仓库内 = <main>/.git，在 linked worktree 内 = <main>/.git（git 共享 .git 目录）。
      // 但 git 可能返回**相对路径**（如 `.git`）。必须相对 this.cwd 绝对化，否则下面的
      // existsSync/statSync 会相对 process.cwd() 解析——当 process.cwd 是另一个 git 仓库
      // （未 chdir 的脚本、或 CLI 在别处跑）时，worktreeBase 会错解析到 process.cwd 仓库，
      // getMeta 读错位置返回 null。resolve() 对绝对参数原样返回、对相对参数相对 this.cwd 解析，两者皆稳。
      const commonDir = gitQuiet(this.cwd, ['rev-parse', '--git-common-dir']);
      if (commonDir) {
        const absCommonDir = resolve(this.cwd, commonDir);
        if (existsSync(absCommonDir) && statSync(absCommonDir).isDirectory()) {
          root = dirname(absCommonDir);
        }
      }
    } catch (e) {
      // 静默 fallback：主仓库内执行或 git 异常
    }
    _mainRepoRootByCwd.set(this.cwd, root);
    return root;
  }

  /**
   * 获取 worktree 目录绝对路径
   * @param {string} changeName
   * @returns {string}
   */
  getWorktreePath(changeName) {
    return resolve(this.worktreeBase, changeName);
  }

  /**
   * ql-20260915-003 修复①（坑 junction-foreign-ownership，2026-09-15 用户实证：主仓
   * frontend/node_modules 内 junction 指向历史 worktree 的 .pnpm——跨会话 node_modules
   * 污染）：清扫主仓 node_modules（根 + local.yaml modules 子模块）内指向 worktrees 区的
   * 外来 junction/symlink。正确链接方向只有 wt/node_modules → main；main 侧指向 worktrees
   * 区的反向链接一律是 install 兜底/包管理器穿透写坏的污染，发现即清 + warn。
   *
   * 挂点：create 依赖供给前（5.7b，防新供给经污染链接写坏）与 cleanup（把本 worktree 可能
   * 遗留的反向链接一并清）。清扫失败 fail-open 不阻断主流程（治理动作非卡点）。
   *
   * @param {string} label 调用场景（warn/details 文案用）
   * @param {string[]|null} [details] 可选，cleanup details 兼容
   * @returns {{ foreign: Array, removed: Array, failed: Array }} sweep 结果（异常时空集）
   */
  _sweepMainForeignJunctionLinks(label, details = null) {
    try {
      const mainRoot = this._resolveMainRepoRoot();
      const sweep = sweepForeignNodeModulesJunctions(mainRoot, {
        worktreesRoot: this.worktreeBase,
        specBase: join(mainRoot, '.sillyspec'),
      });
      if (sweep.removed.length > 0) {
        console.warn(`⚠️ 检测到主仓 node_modules 内指向历史 worktree 的外来 junction，已移除 ${sweep.removed.length} 个（坑 junction-foreign-ownership，${label}）`);
        for (const r of sweep.removed) console.warn(`   ${r.link} → ${r.target}`);
        if (details) details.push(`foreign junctions swept (${label}): ${sweep.removed.length}`);
      }
      if (sweep.failed.length > 0) {
        console.warn(`⚠️ 主仓 node_modules 外来 junction 清理未全成（${sweep.failed.length} 个失败，可重跑 sillyspec worktree doctor 或手工 rmdir）: ${sweep.failed.map(f => f.link).join('、')}`);
        if (details) details.push(`foreign junction sweep partial fail (${label}): ${sweep.failed.map(f => f.link).join('; ')}`);
      }
      return sweep;
    } catch (e) {
      // fail-open：清扫自身异常不阻断 create/cleanup 主流程
      console.warn(`⚠️ 主仓 node_modules 外来 junction 清扫跳过（${e && e.message ? e.message : e}）`);
      return { foreign: [], removed: [], failed: [] };
    }
  }

  /**
   * 读取 worktree 元数据
   * @param {string} changeName
   * @returns {object|null} meta.json 内容，不存在或损坏返回 null
   */
  getMeta(changeName) {
    const name = validateChangeName(changeName);
    const metaPath = join(this.getWorktreePath(name), META_FILE);
    if (!existsSync(metaPath)) return null;
    return parseJSON(readFileSync(metaPath, 'utf8'));
  }

  /**
   * 基线改写操作者解析（operator 缺省：显式值 → git config user.name → 环境用户名 → 'unknown'）
   * @private
   */
  _resolveBaselineOperator(operator) {
    const explicit = typeof operator === 'string' ? operator.trim() : '';
    if (explicit) return explicit;
    const fromGit = gitQuiet(this.cwd, ['config', 'user.name']);
    if (fromGit && String(fromGit).trim()) return String(fromGit).trim();
    const envUser = process.env.USER || process.env.USERNAME || process.env.LOGNAME || '';
    return String(envUser || '').trim() || 'unknown';
  }

  /**
   * 基线改写写前归属校验（他会话活跃变更拒绝，与 cleanup/apply 同源护栏
   * ProgressManager.assertChangeOwnership）。进度库不存在 → 无 owner 记录（no-owner 放行）；
   * 进度库存在但判定失败 → fail-closed 拒改。动态 import progress.js（静态 import 成环）。
   * @private
   */
  async _assertMetaWriteOwnership(changeName, session = null) {
    const mainRoot = this._resolveMainRepoRoot();
    const specBase = join(mainRoot, '.sillyspec');
    const dbPath = join(specBase, '.runtime', 'sillyspec.db');
    if (!existsSync(dbPath)) return;
    let own = null;
    try {
      const { ProgressManager, resolveSessionIdentity } = await import('./progress.js');
      const pm = new ProgressManager({ specDir: specBase });
      const selfSession = resolveSessionIdentity({ flagSession: session, cwd: this.cwd, warn: false }).session;
      own = pm.assertChangeOwnership(this.cwd, changeName, { selfSession, nowMs: Date.now() });
    } catch (e) {
      throw new Error(`变更归属校验失败（${e && e.message ? e.message : e}）——fail-closed 拒改`);
    }
    if (!own.allowed) {
      throw new Error(`变更 ${changeName} 正被其他会话持有（owner: ${own.owner}，最后活跃: ${own.lastActive || '未知'}，活跃窗口 ${Math.round(own.heartbeatMs / 60000)} 分钟）——拒绝了本次基线改写（等对方会话收尾后重试）`);
    }
  }

  /**
   * setBase / setEvidenceBase 写前校验链公共件（2026-12-28-mm-t3-worktree-evidence task-02 /
   * FR-02 / D-007@v1）。顺序：reason 必填 → 目标 worktree 存在且 meta 可读 → 变更归属
   * （他会话活跃变更拒绝）→ worktree 实际 HEAD 与 meta 记录一致（漂移拒改）→ rev 可解析为
   * commit → rev 是 worktree 分支 HEAD 祖先（分支缺失/非祖先/探测失败 fail-closed 拒改）。
   * @private
   */
  async _prepareBaselineWrite(changeName, rev, { reason, operator, session = null, flag = '--set-base' } = {}) {
    const name = validateChangeName(changeName);
    const usage = `sillyspec worktree meta ${name} ${flag} <rev> --reason "<理由>" [--operator <操作者>]`;
    const why = typeof reason === 'string' ? reason.trim() : '';
    if (!why) throw new Error(`${flag} 需要理由（reason 必填）：${usage}`);
    const meta = this.getMeta(name);
    if (!meta) throw new Error(`未找到 worktree meta: ${name}（可能未创建或已被清理）`);
    const wtPath = meta.worktreePath || this.getWorktreePath(name);
    if (!wtPath || !existsSync(wtPath)) {
      throw new Error(`worktree 目录不存在: ${wtPath || '(未设置)'}（${flag} 拒改，fail-closed）；用法：${usage}`);
    }
    await this._assertMetaWriteOwnership(name, session);
    // 实际 HEAD 校验：HEAD 须等于 meta 记录之一（actualBaseHash 或分支 tip），否则视为基线漂移
    const headRaw = gitQuiet(wtPath, ['rev-parse', '--verify', 'HEAD^{commit}']);
    const headSha = headRaw ? String(headRaw).trim() : '';
    if (!/^[0-9a-f]{40}$/i.test(headSha)) {
      throw new Error(`${flag} 探测失败：worktree ${wtPath} 的 HEAD 不可解析（fail-closed 拒改）；用法：${usage}`);
    }
    if (!meta.branch || typeof meta.branch !== 'string') {
      throw new Error(`${flag} 拒改：meta.branch 缺失，无法校验分支祖先（fail-closed）；重建 worktree 后重试（${usage}）`);
    }
    const tipRaw = gitQuiet(this.cwd, ['rev-parse', '--verify', `${meta.branch}^{commit}`]);
    const branchTip = tipRaw ? String(tipRaw).trim() : '';
    if (!/^[0-9a-f]{40}$/i.test(branchTip)) {
      throw new Error(`${flag} 探测失败：worktree 分支 ${meta.branch} 不可解析（fail-closed 拒改）；用法：${usage}`);
    }
    const recorded = [meta.actualBaseHash, branchTip].map((s) => String(s || '').trim()).filter(Boolean);
    if (!recorded.includes(headSha)) {
      throw new Error(`${flag} 拒改：worktree 实际 HEAD ${headSha.slice(0, 10)} 与 meta 记录（actualBaseHash=${String(meta.actualBaseHash || '(缺)').slice(0, 10)} / 分支 ${meta.branch}=${branchTip.slice(0, 10)}）不一致——基线漂移（fail-closed）；用法：${usage}`);
    }
    const target = String(rev || '').trim();
    if (!target) throw new Error(`${flag} 缺参数：${usage}`);
    const sha = gitQuiet(this.cwd, ['rev-parse', '--verify', `${target}^{commit}`]);
    const newBase = sha ? String(sha).trim() : '';
    if (!/^[0-9a-f]{40}$/i.test(newBase)) {
      throw new Error(`${flag} 不可解析为提交：${target}（在主仓 ${this.cwd}）`);
    }
    if (newBase !== branchTip) {
      let isAncestor = false;
      try { git(this.cwd, ['merge-base', '--is-ancestor', newBase, branchTip], { timeout: 30000 }); isAncestor = true } catch { isAncestor = false }
      if (!isAncestor) {
        throw new Error(`${flag} ${target}（${newBase.slice(0, 10)}）不是 worktree 分支 ${meta.branch} HEAD 的祖先——基线=变更起点必须先于分支内容（code-first 回退到首个实现提交的父提交）`);
      }
    }
    const metaPath = join(wtPath, META_FILE);
    // 备份外移到工作树外：<main>/.sillyspec/.runtime/worktree-backups/<change>/（旧实现在 worktree 内
    // 写 meta.json.bak-set-base-*，会被交付/状态面当未跟踪文件泄漏；D-007@v1）
    const backupDir = join(dirname(this.worktreeBase), 'worktree-backups', name);
    mkdirSync(backupDir, { recursive: true });
    return {
      name, meta, metaPath, wtPath, newBase, branchTip, backupDir,
      reason: why, operator: this._resolveBaselineOperator(operator), at: new Date().toISOString(),
      usage,
    };
  }

  /**
   * 显式改写 worktree 基线锚点（坑 2026-11-23-worktree-basehash-codefirst-evidence-false-negative
   * 建议③）。code-first 场景（实现先落 main 再启动 run execute）baseHash 记的是「execute 启动
   * 时刻」而非「变更起点」——gate execute 的 evidence 检查假阴性（base..head 零差异被拦）。
   * 本方法把 baseHash 与 actualBaseHash 一起改到指定提交，替代手改 meta.json 的规避。
   * 写前校验（task-02 / FR-02 / D-007@v1）：reason 必填 → 目标树与 meta → 变更归属（他会话
   * 活跃拒绝）→ 实际 HEAD 与 meta 记录一致（漂移拒改）→ rev 可解析且是分支 HEAD 祖先
   * （分支缺失/非祖先/探测失败 fail-closed）；备份落工作树外并留 baseSetAudit 审计。
   * @param {string} changeName
   * @param {string} rev 待设基线（commit-ish，建议=首个实现提交的父提交）
   * @param {{ reason: string, operator?: string, session?: string|null }} opts reason 必填
   * @returns {Promise<{ baseHash: string, previousBaseHash: string, backupPath: string, auditPath: string }>}
   * @throws {Error} reason 缺失 / meta 不存在 / 归属拒绝 / HEAD 漂移 / rev 不可解析 / 非祖先
   */
  async setBase(changeName, rev, { reason, operator, session = null } = {}) {
    const ctx = await this._prepareBaselineWrite(changeName, rev, { reason, operator, session, flag: '--set-base' });
    const { meta, metaPath, newBase, backupDir, reason: why, operator: op, at } = ctx;
    const stamp = at.replace(/[:.]/g, '-');
    const backupPath = join(backupDir, `meta.json.bak-set-base-${stamp}`);
    copyFileSync(metaPath, backupPath);
    const previousBaseHash = String(meta.baseHash || '');
    const entry = { previous: previousBaseHash, next: newBase, operator: op, reason: why, at };
    const auditPath = appendBaselineAudit(backupDir, { ...entry, kind: 'base' });
    meta.baseHash = newBase;
    meta.actualBaseHash = newBase;
    meta.baseHashRewrittenAt = at;
    meta.baseSetAudit = [...(Array.isArray(meta.baseSetAudit) ? meta.baseSetAudit : []), entry];
    writeMetaAtomic(metaPath, meta);
    return { baseHash: newBase, previousBaseHash, backupPath, auditPath };
  }

  /**
   * 设置「证据起点」（evidenceBase）——与交付基线（baseHash/actualBaseHash/baselineCommit）
   * 结构分离（D-006@v1）：复用 setBase 同套写前校验链，只写 meta.evidenceBase 与
   * evidenceBaseAudit，不动 baseHash/actualBaseHash/baselineCommit；仅白名单消费者
   * （EVIDENCE_CONSUMERS，经 resolveWorktreeBase 授权）可读，apply/cleanup 绝不读它。
   * @param {string} changeName
   * @param {string} rev 待设证据起点（commit-ish）
   * @param {{ reason: string, operator?: string, session?: string|null }} opts reason 必填
   * @returns {Promise<{ evidenceBase: string, previousEvidenceBase: string|null, backupPath: string, auditPath: string }>}
   */
  async setEvidenceBase(changeName, rev, { reason, operator, session = null } = {}) {
    const ctx = await this._prepareBaselineWrite(changeName, rev, { reason, operator, session, flag: '--set-evidence-base' });
    const { meta, metaPath, newBase, backupDir, reason: why, operator: op, at } = ctx;
    const stamp = at.replace(/[:.]/g, '-');
    const backupPath = join(backupDir, `meta.json.bak-set-evidence-base-${stamp}`);
    copyFileSync(metaPath, backupPath);
    const previousEvidenceBase = typeof meta.evidenceBase === 'string' ? meta.evidenceBase : null;
    const entry = { previous: previousEvidenceBase || '', next: newBase, operator: op, reason: why, at };
    const auditPath = appendBaselineAudit(backupDir, { ...entry, kind: 'evidenceBase' });
    meta.evidenceBase = newBase;
    meta.evidenceBaseAudit = [...(Array.isArray(meta.evidenceBaseAudit) ? meta.evidenceBaseAudit : []), entry];
    writeMetaAtomic(metaPath, meta);
    return { evidenceBase: newBase, previousEvidenceBase, backupPath, auditPath };
  }

  /**
   * sync-base（T2 2026-12-16-sillyspec-worktree-target-branch task-05 / D-006@v1 / 父包 D-026@v1 / D-017@v1）：
   * 把集成分支增量 merge 进下游子包树并刷新基线。
   * 前置：① meta.baselineCommit === null（clean baseline；非 null 拒绝并提示重建树，D-026@v1）；
   *       ② from 以 sillyspec/master/ 开头并命中父包 master-branch.json 的 branches[].name 记录。
   * 树内 git merge <from> → 冲突 fail-closed 保留现场（不自动 abort）返回 conflicts[]；
   * 成功 → 更新 meta baseBranch/baseHash/actualBaseHash 为集成分支 tip、写 syncedFrom{branch,tip,at}（每次覆盖最新）、
   * 返回 { merged: true, conflicts: [], syncedFrom, codeAvailable: true }（code-available 事实）。
   * @param {string} changeName
   * @param {{ from: string, specBase?: string }} opts
   * @returns {{ merged: boolean, conflicts: string[], syncedFrom?: {branch:string,tip:string,at:string}, codeAvailable?: boolean, error?: string }}
   */
  syncBase(changeName, { from, specBase = null, repoKey = null, expectTip = null } = {}) {
    const err = (code, message) => { const e = new Error(message); e.code = code; return e; };
    const name = validateChangeName(changeName);
    if (!from || typeof from !== 'string' || !from.startsWith('sillyspec/master/')) {
      throw err('sync_base_from_invalid', `sync-base 需要 --from <集成分支>（必须以 sillyspec/master/ 开头）：${from ?? '(缺失)'}`);
    }
    const meta = this.getMeta(name);
    if (!meta) throw err('sync_base_meta_missing', `未找到 worktree meta: ${name}（可能未创建或已被清理）`);
    if (meta.baselineCommit !== null) {
      throw err('sync_base_not_clean_baseline', `sync-base 前置不满足：meta.baselineCommit 须为 null（clean baseline，D-026@v1），当前=${meta.baselineCommit ?? '(缺省)'}——请重建树（worktree cleanup 后重新建树）`);
    }
    const mainRoot = this._resolveMainRepoRoot();
    const sb = specBase || join(mainRoot, '.sillyspec');
    const parentId = from.slice('sillyspec/master/'.length).split('/')[0];
    const ledgerPath = join(sb, 'changes', parentId, 'master-branch.json');
    let ledger = null;
    try { ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')); } catch { ledger = null; }
    const matches = ledger && Array.isArray(ledger.branches) ? ledger.branches.filter((b) => b && b.name === from && (!repoKey || b.repo === repoKey)) : [];
    if (matches.length > 1) {
      throw err('repo_ambiguous_for_branch', `sync-base --from ${from} 命中多仓记录（候选 repo=${matches.map((b) => b.repo).join(', ')}）——请显式传 --repo <key>`);
    }
    const rec = matches[0] || null;
    if (!rec) {
      throw err('sync_base_from_not_in_ledger', `sync-base --from 未命中账本：${ledgerPath} 的 branches[] 无 name=${from}${repoKey ? ` repo=${repoKey}` : ''} 记录（先 master branch create --change ${parentId}）`);
    }
    const wtPath = meta.worktreePath || this.getWorktreePath(name);
    if (!wtPath || !existsSync(wtPath)) throw err('sync_base_worktree_missing', `worktree 目录不存在：${wtPath || '(未设置)'}（可能已被清理）`);
    let tip = gitQuiet(mainRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${from}`]);
    if (!tip) throw err('sync_base_branch_missing', `集成分支不存在：${from}（账本有记录但分支缺失——不自动重建）`);
    if (expectTip !== null && expectTip !== undefined && String(expectTip) !== '') {
      if (String(tip) !== String(expectTip)) {
        const e = err('precondition_tip_mismatch', `sync-base 前置条件未满足：集成分支 tip ${tip} ≠ 预期 ${expectTip}`);
        e.expected = expectTip; e.actual = tip;
        throw e;
      }
    }
    // 树内 merge（冲突 fail-closed 保留现场：不自动 abort、不吞错）
    let mergeFailed = null;
    try {
      execFileSync('git', ['-C', wtPath, 'merge', '--no-edit', from], { encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      mergeFailed = e;
    }
    const unmergedRaw = gitQuiet(wtPath, ['diff', '--name-only', '--diff-filter=U']) || '';
    const conflicts = [...new Set(unmergedRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))];
    if (conflicts.length > 0 || mergeFailed) {
      const msg = mergeFailed ? ((mergeFailed.stderr ? String(mergeFailed.stderr) : '') || mergeFailed.message || 'git merge 失败').trim().slice(0, 2000) : '';
      return { merged: false, conflicts, ...(msg ? { error: msg } : {}) };
    }
    // 成功：基线推进到集成分支 tip + 记 syncedFrom（每次覆盖最新）
    const newHead = gitQuiet(wtPath, ['rev-parse', 'HEAD']) || tip;
    const syncedFrom = { branch: from, tip, at: new Date().toISOString() };
    const metaPath = join(wtPath, META_FILE);
    const next = { ...meta, baseBranch: from, baseHash: tip, actualBaseHash: newHead, syncedFrom };
    writeMetaAtomic(metaPath, next);
    return { merged: true, conflicts: [], syncedFrom, codeAvailable: true };
  }

  /**
   * 确保 worktree 存在（幂等入口，2026-10-21-brainstorm-proto-worktree）
   * 头脑风暴原型协议的复用语义收敛点：变更 key 已出后可先 create（或 native 复用），
   * 后续 run execute 再走本入口——meta 已登记即复用，不重建不重新 overlay。
   * 与 ensureCrossWorktrees 同款「命中即复用」可测先例。
   * 返回完整 meta 透传（调用方如 ensureDepsFreshness 会整包 spread 写回，瘦身返回会丢字段）。
   * @param {string} changeName - 变更名
   * @param {{ base?: string, adoptBranch?: boolean }} opts - 同 create
   * @returns {{ ...meta, existing: boolean }} 完整 meta + existing 标志（未登记走 create 时为 create 返回值）
   * @throws {Error} create 失败时原样上抛（git 不可用、changeName 为空等）
   */
  ensure(changeName, opts = {}) {
    const existing = this.getMeta(changeName);
    if (existing) return { ...existing, existing: true };
    return { ...this.create(changeName, opts), existing: false };
  }

  /**
   * 创建 worktree
   * @param {string} changeName - 变更名
   * @param {{ base?: string, adoptBranch?: boolean, allowInPlace?: boolean }} opts - base: 基础分支，默认当前 HEAD；
   *   allowInPlace: worktree add 失败时显式同意降级 in-place（2026-11-23-worktree-fallback-consent；
   *   与 local.yaml worktree.fallback: allow 同效，flag > policy > fail-closed 缺省）
   * @returns {{ branch: string, worktreePath: string, baseHash: string }}
   * @throws {Error} worktree 已存在、git 不可用、changeName 为空、worktree add 失败且未显式同意降级
   */
  create(changeName, { base, adoptBranch = false, allowInPlace = false, cleanBaseline = false } = {}) {
    const name = validateChangeName(changeName);
    if (cleanBaseline && adoptBranch) {
      throw new Error('--clean-baseline 与 --adopt-branch 互斥：clean baseline 不携带既有分支存量内容，不能收编既有分支');
    }
    const worktreePath = this.getWorktreePath(name);
    const branch = BRANCH_PREFIX + name;

    // 0. 检测当前环境隔离状态（submodule guard）
    const isolation = detectIsolation(this.cwd);
    if (isolation.inSubmodule) {
      throw new Error(
        '当前目录在 git submodule 内，SillySpec worktree 不支持在 submodule 中创建。' +
        '\n请在主仓库根目录执行 execute。'
      );
    }
    if (isolation.inWorktree) {
      // 已在 linked worktree 中，复用当前目录作为 worktree 路径
      console.log(`ℹ️  已在 linked worktree 中（git-dir: ${isolation.gitDir}），复用当前隔离环境。`);

      // 幂等守卫：meta 已存在时不重新 overlay baseline
      const existingMeta = this.getMeta(name)
      if (existingMeta) {
        return { branch: existingMeta.branch, worktreePath: existingMeta.worktreePath, baseHash: existingMeta.baseHash, mode: existingMeta.mode }
      }

      // meta 不存在但已在 worktree 内：可能是 meta 被损坏/误删。
      // 绝对禁止 overlay baseline（source === target 会冲突），
      // 只恢复 meta 引用，不触碰文件系统。
      return this._recoverNativeWorktreeMeta(name, {
        worktreePath: this.cwd,
        branch: gitQuiet(this.cwd, ['symbolic-ref', '--short', 'HEAD']) || 'detached',
      });
    }

    // 1. 检查 worktree 目录是否被 gitignore（三态：已忽略放行 / 确未忽略阻断 / 探测失败
    //    fail-open 放行+警告——FR-06 / dsh z2 实证 EPERM 误报「未忽略」阻断创建 27 分钟）
    const ignoreStatus = checkWorktreeDirIgnored(this.cwd);
    if (ignoreStatus.ignored === false) {
      throw new Error(
        `worktree 存储目录 ${ignoreStatus.path} 未被 .gitignore 忽略，` +
        `创建 worktree 可能导致内容被误提交。\n` +
        `请先在 .gitignore 中添加: ${ignoreStatus.path}/\n` +
        `或运行 sillyspec doctor 检查修复。`
      );
    }
    if (ignoreStatus.ignored === null) {
      console.warn(
        `⚠️ worktrees gitignore 探测失败（${ignoreStatus.probeError}${ignoreStatus.retried ? '，已重试 1 次仍失败' : ''}——沙箱/杀软拦 git 子进程常见）——无法证实「未忽略」，按已忽略继续（不阻断创建）。` +
        `人工复核：git check-ignore -q ${ignoreStatus.path}（exit 0=已忽略）；若确实未忽略请补 .gitignore: ${ignoreStatus.path}/`
      );
    }

    // 2. 检查 worktree 是否已存在
    if (existsSync(worktreePath)) {
      // 目录在但 meta.json 不存在（幽灵状态）—— 删之前必须确认无未提交改动，
      // 否则会丢失 execute 期间未 commit 的代码（不可恢复，3.22.4 修复）。
      if (!this.getMeta(name)) {
        let uncommitted = '';
        try { uncommitted = git(worktreePath, ['status', '--porcelain'], { timeout: 30000 }) } catch {}
        if (uncommitted.trim()) {
          throw new Error(
            `检测到幽灵 worktree（无 meta.json）但含未提交改动，拒绝自动清理（防丢代码）。\n` +
            `  目录：${worktreePath}\n` +
            `  请先检查/commit/备份该目录，再手动清理：sillyspec worktree cleanup ${name} --force\n` +
            `  （未提交文件数：${uncommitted.trim().split('\n').length}）`
          );
        }
        console.log(`⚠️  检测到幽灵 worktree 目录（无 meta.json，无未提交改动），自动清理...`);
        // 安全删除（坑 ghost-dir-junction-pierce）：git status 拦不住 junction（gitignored 的
        // node_modules 不进 status，junction 目标内容更非「未提交改动」），裸 rmSync/人工 rm -rf
        // 会穿透 junction 删主仓 node_modules——先解链再删。
        try { safeRemoveWorktreeDir(worktreePath); } catch (unlinkErr) {
          throw new Error(`幽灵 worktree 安全清理失败（已阻断，主仓 node_modules 未受影响）：${unlinkErr.message}`)
        }
        // 同步清理 git worktree 注册（git 内部状态），否则后续 worktree add 会因「已注册」失败。
        // 不再盲删同名分支（坑 worktree-user-branch-conflict，2026-08-24 用户反馈五期①：该分支
        // 可能是用户有意创建的，无凭据区分遗留 vs 自建——统一交由下方分支决策菜单处置）。
        try { gitQuiet(this.cwd, ['worktree', 'prune'], { timeout: 30000 }); } catch {}
      } else {
        throw new Error(`worktree already exists: ${name}. Run cleanup first.`);
      }
    }

    // 2. 检查分支是否已存在（坑 worktree-user-branch-conflict，2026-08-24 用户反馈五期①：
    // 「用户要求在指定分支上做」时既有同名分支让 execute 直接死锁，旧报错只说 Run cleanup
    // first、修复建议无条件推荐删分支——用户自建分支被引导误删。现给决策菜单；--adopt-branch
    // 显式收编：检出该分支为 worktree 工作分支，分支现状作 baseline，仅后续新改动计入交付。
    // worktree.policy.adopt_branch（R16 减负批次 2026-09-24）：选择记忆——显式 flag 缺席时
    // policy=true 等效常备 --adopt-branch（adoption 留痕同款），消「同一冲突每次重拦重问」。
    const branchExists = !!gitQuiet(this.cwd, ['rev-parse', '--verify', `refs/heads/${branch}`]);
    let adoptedBranch = false;
    let adoptViaPolicy = false;
    if (branchExists && !adoptBranch) {
      // cleanBaseline（D-010@v1）：clean 路径屏蔽 worktree.policy.adopt_branch——不自动收编既有分支
      const policy = cleanBaseline ? null : readWorktreePolicy(this.cwd);
      if (policy && policy.adoptBranch) {
        adoptBranch = true;
        adoptViaPolicy = true;
        console.log(`📌 worktree.policy.adopt_branch=true：分支 ${branch} 已存在，自动收编（等效 --adopt-branch，local.yaml 选择记忆）`);
      } else {
        const adoptHint = cleanBaseline
          ? `  ② clean baseline 不可 --adopt-branch（二者互斥）；确认遗留分支作废后 git branch -D ${branch} 再重跑；\n`
          : `  ② 该分支是你有意让本变更在其上做的（用户指定分支）：sillyspec run execute --change ${name} --adopt-branch\n` +
            `     —— 收编为 worktree 工作分支，分支既有内容计入 baseline（仅后续新改动算交付 diff）；\n` +
            `     （每次都选②可在 local.yaml 配 worktree.policy.adopt_branch: true 记忆该选择）\n`;
        throw new Error(
          `分支已存在：${branch}（worktree create 需新建同名分支，直接冲突）。按实际情况三选一：\n` +
          `  ① 本变更的遗留分支（上次 execute 残留、内容已落地或作废）：确认后 git branch -D ${branch} 再重跑；\n` +
          adoptHint +
          `  ③ 换变更名重跑。`
        );
      }
    }

    // 3. 解析 base 分支
    let baseBranch = base;
    let baseHash;
    if (baseBranch) {
      baseHash = git(this.cwd, ['rev-parse', baseBranch]);
    } else {
      // 默认用当前 HEAD
      baseBranch = gitQuiet(this.cwd, ['symbolic-ref', '--short', 'HEAD']) || git(this.cwd, ['rev-parse', 'HEAD']);
      baseHash = git(this.cwd, ['rev-parse', 'HEAD']);
    }

    // 4. 创建 worktree 根目录
    if (!existsSync(this.worktreeBase)) {
      mkdirSync(this.worktreeBase, { recursive: true });
    }

    // 4.5 Windows 长路径支持：archive/ 下嵌套的 .runtime/artifacts 超长文件名（>260 字符）
    // 会让 worktree add 的 checkout 报 "Filename too long" 失败 → 降级 in-place 且主工作区
    // 未切分支，直接写代码污染 main（见缺陷 execute-in-place-windows-pitfalls 坑1）。
    // core.longpaths=true 让 git 用 \\?\ 前缀绕过 MAX_PATH，幂等、Windows 推荐、低风险，失败不阻断。
    if (process.platform === 'win32') {
      try { gitQuiet(this.cwd, ['config', 'core.longpaths', 'true']); } catch {}
    }

    // 5. 创建 worktree（含版本检测 + sandbox fallback）
    try {
      if (branchExists && adoptBranch) {
        // --adopt-branch 收编（坑 worktree-user-branch-conflict）：检出既有分支为工作分支（不 -b），
        // 分支当前 HEAD 作 baseHash——分支存量内容归 baseline，仅子代理新改动计入交付 diff
        // （与 dirty baseline overlay 同哲学）。baseBranch 仍记主仓侧锚（sync 诊断用）。
        git(this.cwd, ['worktree', 'add', worktreePath, branch], { timeout: 120000 });
        baseHash = git(this.cwd, ['rev-parse', branch]);
        adoptedBranch = true;
        console.log(`📌 已收编既有分支 ${branch} 为 worktree 工作分支（--adopt-branch）：baseline = 分支 HEAD ${String(baseHash).slice(0, 8)}，分支既有内容不计交付 diff`);
      } else {
        git(this.cwd, ['worktree', 'add', worktreePath, '-b', branch, baseHash], { timeout: 120000 });
      }
    } catch (e) {
      const check = isGitWorktreeSupported(this.cwd);
      if (!check.supported) {
        throw new Error(`git worktree add 失败: ${e.stderr || e.message}\n\n${check.reason ? `原因: ${check.reason}` : ''}\n建议: 升级 git 到 >= 2.15；或运行 \`sillyspec worktree doctor --fix\` 检查 worktree 状态。`);
      }
      // 体检 BUG-16 并发竞态防御：多 agent 同时首建同名 change 时，败者的 add 失败可能只是
      // 「赢家刚建成目录/分支」。此时降级 in-place 会造成一个 worktree + 一个 in-place 的
      // 分裂状态（两 agent 各写各的基线）——先重查，并发赢家已建成则按 already exists 抛错。
      // adopt 路径排除「分支存在性」判据（坑 adopt-branch-misreport-race）：分支既存是 adopt 的
      // 前置条件（498 行已验证），此处 rev-parse 恒真——不排除时「分支已被其他 worktree 检出 /
      // checkout 冲突 / 超时」等任何失败都被误报成「并发创建，另一进程已抢先建成」，
      // 把用户指向完全错误的处置方向（Run cleanup first）。adopt 下仅目录存在性可作竞态判据。
      const isAdoptPath = branchExists && adoptBranch;
      if (existsSync(worktreePath) || (!isAdoptPath && gitQuiet(this.cwd, ['rev-parse', '--verify', `refs/heads/${branch}`]))) {
        throw new Error(`worktree already exists: ${name}（并发创建，另一进程已抢先建成，本进程不降级 in-place）. Run cleanup first.`);
      }
      // 降级同意门（2026-11-23-worktree-fallback-consent / FR-01）：fail-closed 缺省——worktree
      // add 失败不再静默降级 in-place。历史实证（2026-07-15 execute-in-place-windows-pitfalls
      // 坑1，全历史唯一实锤）：降级后主仓停在用户当前分支直写 + worktree-guard 对 in-place meta
      // 整树放行 = 主分支零拦截污染。同意出口：opts.allowInPlace（run execute --allow-in-place）
      // 或 local.yaml worktree.fallback: allow（readWorktreePolicy）——flag > policy > 缺省。
      // 归因不再硬编码猜测（旧文案「可能是沙箱权限限制」从未被任何真实事件证实），一律引用真实 stderr。
      const fallbackPolicy = readWorktreePolicy(this.cwd);
      const consent = allowInPlace === true || fallbackPolicy.fallback === 'allow';
      if (!consent) {
        throw new Error(
          `git worktree add 失败（不降级 in-place——主仓直写需显式同意）: ${e.stderr || e.message}\n` +
          `处置（按实际情况三选一后重跑）：\n` +
          `  1. worktree 状态异常：sillyspec worktree doctor --fix（分支删除有 review 锚点保护，不会误删在用分支）\n` +
          `  2. 同名遗留分支：确认作废后 git branch -D ${branch}；用户有意在该分支上做时用 --adopt-branch 收编\n` +
          `  3. 确认接受主仓直写风险后显式同意降级：sillyspec run execute --change ${name} --allow-in-place` +
          `（降级将 checkout 专用分支 ${branch} 后在主仓工作区直写），或 local.yaml 配 worktree.fallback: allow 常备同意`
        );
      }
      // 显式同意降级（FR-02）：先 checkout 专用分支、成功后才落 meta——meta 是 guard 的授权
      // 凭证，凭证不得先于隔离态成立（meta 先落而 checkout 失败会留下「guard 全放行 + 用户
      // 分支被占」的坑1 最坏组合）。checkout 失败 fail-closed 抛错、meta 未落盘。
      console.warn(`⚠️  git worktree add 失败，已按显式同意降级为 in-place 模式: ${e.stderr || e.message}`);
      let switchResult;
      try {
        switchResult = switchMainToWorktreeBranch(this.cwd, branch, baseHash);
      } catch (switchErr) {
        throw new Error(
          `in-place 降级 checkout 专用分支 ${branch} 失败（fail-closed，meta 未落盘）: ` +
          `${String((switchErr && (switchErr.stderr || switchErr.message)) || switchErr).split('\n')[0].trim()}`
        );
      }
      if (switchResult.skipped) {
        console.warn(`⚠️  baseHash ≠ 主仓当前 HEAD（--base 显式指定），跳过自动 checkout——主仓停留在当前分支，注意交付落点与回滚面`);
      } else if (switchResult.created) {
        console.log(`📌 主仓已 checkout 新建专用分支 ${branch}（in-place 显式降级；坑 execute-in-place-windows-pitfalls 坑1：不再停在用户当前分支直写）`);
      } else {
        console.log(`📌 主仓已 checkout 既有专用分支 ${branch}（in-place 显式降级）`);
      }
      return this._createInPlaceMeta(name, {
        worktreePath: this.cwd,
        branch,
        baseBranch,
        baseHash,
        mode: 'in-place-fallback',
        explicit: true,
        fallbackReason: String(e.stderr || e.message).split('\n')[0].trim(),
      });
    }

    // 5.4b 立即写占位 meta（防 create 中断导致幽灵 worktree：目录在 + meta 没 →
    // 下次 create 误判幽灵强删）。后续 fetch/overlay/provision 步骤若抛错，占位
    // meta 让 getMeta 返回非 null，下次 create 走 "already exists" 分支（保护
    // worktree 内任何已写入的内容，不触发幽灵清理）。最终完整 meta 在 step 6 覆盖。
    try {
      const placeholderMeta = {
        name_zh: 'worktree 元数据',
      changeName: name,
        branch,
        baseBranch,
        baseHash,
        worktreePath,
        mode: 'worktree',
        createdAt: new Date().toISOString(),
        provisioning: true,
      };
      writeMetaAtomic(join(worktreePath, META_FILE), placeholderMeta);
    } catch (e) {
      // 占位 meta 是「防 create 中断 → 幽灵强删」的守卫。写失败不能静默：否则中断后
      // getMeta 仍返回 null，下次 create 会把含 gitignored 改动的 worktree 当幽灵删掉。
      console.warn(`⚠️  占位 meta 写入失败: ${e.message}（若 create 中断，下次可能误判幽灵 worktree）`);
    }

    // 5.5 base 同步检测（只读：不 ff、不改 HEAD；best-effort fetch 失败降级用缓存）。
    // 旧逻辑 fetch + merge --ff-only：分叉时 ff 失败被静默吞（syncStatus=failed），成功时
    // baseHash 锚点又不更新（ff 引入的 main 内容污染 apply patch）。现改为只检测 + 报告，
    // 不阻断 create，对齐 origin 的动作留给用户/agent。
    const syncDiagnostic = computeBaseSync(this.cwd, baseHash);
    printSyncReport(syncDiagnostic, baseHash, name);
    // T2 task-06（R10-g-T2）：集成分支基线漂移提示（只读，不自动 ff）
    if (typeof baseBranch === 'string' && baseBranch.startsWith('sillyspec/master/')) {
      const drift = describeIntegrationBranchDrift(this.cwd, baseBranch);
      if (drift && (drift.behindMain > 0 || drift.diverged)) {
        console.warn(`⚠️  集成分支基线漂移：${drift.branch} 落后 ${drift.defaultBranch} ${drift.behindMain} 个 commit${drift.diverged ? '（已分叉）' : ''}——由编排层/主会话执行 sillyspec master branch sync-main --change <父包> 后再 sync-base（只读提示，不自动 ff）`);
      } else if (drift) {
        console.log(`ℹ️  集成分支基线：${drift.branch} 与 ${drift.defaultBranch} 同步（behindMain=0 diverged=false）`);
      }
    }

    // 5.6 Dirty baseline overlay：将主工作区未提交变更同步到 worktree
    // （传变更名启用并行会话声明隔离——他者在途文件不进本变更 baseline，D-001@v1）
    // cleanBaseline（D-010@v1）：跳过 overlay——baselineCommit=null / baselineFiles=[] / baselineHash=null
    const baselineResult = cleanBaseline
      ? { files: [], ownDeclaredFiles: [], baselineHash: null }
      : this._overlayBaseline(this.cwd, worktreePath, name);
    const ownDeclaredFiles = baselineResult.ownDeclaredFiles || [];
    // meta/提交信息里的 baselineFiles = 主仓并行在途清单（本变更声明文件不混入，见 _overlayBaseline 尾注）
    const baselineFiles = baselineResult.files.filter((f) => !ownDeclaredFiles.includes(f));
    const baselineHash = baselineResult.baselineHash;

    // 5.7 创建 baseline checkpoint（有 dirty baseline 时才创建）
    let baselineCommit = null;
    if (adoptedBranch) baselineCommit = baseHash; // adopt：分支 HEAD 恒作交付 diff 锚（无 dirty overlay 也要锚定）
    if (baselineResult.files.length > 0) {
      baselineCommit = this._createBaselineCheckpoint(worktreePath, name, baselineFiles, ownDeclaredFiles);
    }

    // 5.8 依赖供给（change 2026-06-28-worktree-deps-provision）
    // baseline overlay 后让 worktree 立即可构建/测试；失败不阻断 create，只记 meta。
    // 5.7b ql-20260915-003 修复①（坑 junction-foreign-ownership）：依赖供给前清扫主仓
    // node_modules 内指向历史 worktree 的外来 junction（反向链接污染，install 兜底穿透
    // 写坏的源头）——发现即清 + warn，防新供给再经污染链接写坏主仓依赖。
    this._sweepMainForeignJunctionLinks('worktree create');
    let deps = {};
    try {
      deps = provisionDeps(worktreePath, this.cwd, { specBase: join(this.cwd, '.sillyspec') }) || {};
    } catch (e) {
      deps = { depsStatus: 'failed', depsError: `provisionDeps crashed: ${e.message}` };
    }

    // 5.9 生成物供给（坑③ / FR-03 / D-003@v1）：.gitignore 生成物不在 git 树也不进 untracked
    // overlay（ls-files --exclude-standard 遵循 .gitignore），worktree 缺失致构建炸
    // Failed to load url——按 local.yaml worktree.supplyFiles 从主仓复制供给，实供清单记
    // meta.supplyFiles。未配置时供给步空转零行为变化；供给物天然不进 assess/apply 面。
    let suppliedFiles = [];
    try {
      suppliedFiles = this._supplyGeneratedFiles(worktreePath);
    } catch (e) {
      // fail-open：供给步整体异常只警告，绝不阻断 create（R-04 约束）
      console.warn(`⚠️ worktree supplyFiles 供给步异常（fail-open 不阻断 create）：${e.message}`);
    }

    // 6. 写入 meta.json
    const meta = {
      name_zh: 'worktree 元数据',
      changeName: name,
      branch,
      baseBranch,
      baseHash,
      actualBaseHash: gitQuiet(worktreePath, ['rev-parse', 'HEAD']) || baseHash,
      createdAt: new Date().toISOString(),
      worktreePath,
      mode: 'worktree',
      baselineFiles,
      baselineCommit,
      baselineHash,
      syncDiagnostic,
      depsStatus: deps.depsStatus,
      depsMethod: deps.depsMethod || null,
      depsSource: deps.depsSource || null,
      depsLockHash: deps.depsLockHash || null,
      depsCheckedAt: deps.depsCheckedAt || null,
      ...(deps.depsError ? { depsError: deps.depsError } : {}),
      // 5.9 实供清单（纯记录面，doctor/审计可读；空供给省略字段——存量 meta 缺省兼容）
      ...(suppliedFiles.length > 0 ? { supplyFiles: suppliedFiles } : {}),
      ...(adoptedBranch ? { adoptedBranch: true } : {}),
      ...(adoptViaPolicy ? { adoptViaPolicy: true } : {}),
    };

    const metaPath = join(worktreePath, META_FILE);
    writeMetaAtomic(metaPath, meta);

    return { branch, worktreePath, baseHash, mode: meta.mode, syncDiagnostic, ...(adoptedBranch ? { adoptedBranch: true } : {}), ...(adoptViaPolicy ? { adoptViaPolicy: true } : {}) };
  }

  /**
   * native-worktree 模式下恢复 meta 引用
   * 当 meta.json 被损坏/误删时，只重建 meta 文件，不触碰文件系统（不 overlay）
   * @private
   */
  _recoverNativeWorktreeMeta(name, { worktreePath, branch }) {
    const baseHash = gitQuiet(worktreePath, ['rev-parse', 'HEAD']) || null
    const meta = {
      name_zh: 'worktree 元数据',
      changeName: name,
      branch: branch || BRANCH_PREFIX + name,
      baseBranch: branch,
      baseHash,
      actualBaseHash: baseHash,
      createdAt: new Date().toISOString(),
      worktreePath,
      mode: 'native-worktree',
      baselineFiles: [],
      baselineCommit: null,
      baselineHash: null,
      recoveredAt: new Date().toISOString(),
      recoveryNote: 'meta was missing in native-worktree; recovered without baseline overlay',
    }
    if (!existsSync(this.worktreeBase)) mkdirSync(this.worktreeBase, { recursive: true })
    const metaDir = join(this.worktreeBase, name)
    if (!existsSync(metaDir)) mkdirSync(metaDir, { recursive: true })
    writeMetaAtomic(join(metaDir, META_FILE), meta)
    console.log(`🔗 native-worktree meta 已恢复: ${metaDir}/meta.json`)
    return { branch: meta.branch, worktreePath, baseHash, mode: meta.mode }
  }

  /**
   * 创建 in-place 模式的 meta.json（降级路径）
   * 不创建 git worktree，直接在当前目录记录 baseline 并写入 meta
   * @param {object} [extra] 显式降级留痕字段（2026-11-23-worktree-fallback-consent / FR-02）：
   *   explicit=true（显式同意标记——worktree-guard 以此区分授权降级与遗留自动降级 meta）与
   *   fallbackReason（worktree add 的原始错误首行）。旧调用不传则不落字段（meta 形态同旧）。
   * @private
   */
  _createInPlaceMeta(name, { worktreePath, branch, baseBranch, baseHash, mode, explicit, fallbackReason } = {}) {
    // 幂等守卫：meta 已存在时不重新创建（避免 overlay baseline 和已有改动冲突）
    const existingMeta = this.getMeta(name)
    if (existingMeta) {
      return { branch: existingMeta.branch, worktreePath: existingMeta.worktreePath, baseHash: existingMeta.baseHash, mode: existingMeta.mode }
    }

    // 供给 deps（与 native worktree 路径一致）。in-place-fallback 模式漏写 depsStatus 会致
    // enforceDepsGate（run.js）把 undefined 当 unknown 阻断 execute --done，死锁无法推进。
    // 见 docs/sillyspec/execute-inplace-deps-gate.md（2026-07-08 发现）。
    let deps = {}
    try {
      deps = provisionDeps(worktreePath, this.cwd, { specBase: join(this.cwd, '.sillyspec') }) || {}
    } catch (e) {
      deps = { depsStatus: 'failed', depsError: `provisionDeps crashed: ${e.message}` }
    }

    // 硬规则：禁止 self-overlay（source 和 target 相同时 overlay 必然冲突）
    const resolvedSource = resolve(this.cwd)
    const resolvedTarget = resolve(worktreePath)
    if (resolvedSource === resolvedTarget) {
      console.warn('⚠️  跳过 baseline overlay：当前目录与目标目录相同（native-worktree 或 in-place 模式）')
      // 写 meta 但不 overlay
      baseBranch = baseBranch || gitQuiet(this.cwd, ['symbolic-ref', '--short', 'HEAD']) || gitQuiet(this.cwd, ['rev-parse', 'HEAD'])
      baseHash = baseHash || git(this.cwd, ['rev-parse', 'HEAD'])
      const meta = {
        name_zh: 'worktree 元数据',
      changeName: name,
        branch: branch || BRANCH_PREFIX + name,
        baseBranch,
        baseHash,
        actualBaseHash: gitQuiet(worktreePath, ['rev-parse', 'HEAD']) || baseHash,
        createdAt: new Date().toISOString(),
        worktreePath,
        mode: mode || 'in-place-fallback',
        ...(explicit === true ? { explicit: true } : {}),
        ...(fallbackReason ? { fallbackReason } : {}),
        baselineFiles: [],
        baselineCommit: null,
        baselineHash: null,
        ...deps,
      }
      if (!existsSync(this.worktreeBase)) mkdirSync(this.worktreeBase, { recursive: true })
      const metaDir = join(this.worktreeBase, name)
      if (!existsSync(metaDir)) mkdirSync(metaDir, { recursive: true })
      writeMetaAtomic(join(metaDir, META_FILE), meta)
      return { branch: meta.branch, worktreePath, baseHash, mode: meta.mode }
    }

    // 解析 base
    if (!baseHash) {
      baseBranch = baseBranch || gitQuiet(this.cwd, ['symbolic-ref', '--short', 'HEAD']) || gitQuiet(this.cwd, ['rev-parse', 'HEAD']);
      baseHash = git(this.cwd, ['rev-parse', 'HEAD']);
    }

    const baselineResult = this._overlayBaseline(this.cwd, this.cwd, name);
    const baselineFiles = baselineResult.files;
    const baselineHash = baselineResult.baselineHash;

    let baselineCommit = null;
    if (baselineFiles.length > 0) {
      baselineCommit = this._createBaselineCheckpoint(this.cwd, name, baselineFiles);
    }

    const meta = {
      name_zh: 'worktree 元数据',
      changeName: name,
      branch: branch || BRANCH_PREFIX + name,
      baseBranch,
      baseHash,
      actualBaseHash: gitQuiet(worktreePath, ['rev-parse', 'HEAD']) || baseHash,
      createdAt: new Date().toISOString(),
      worktreePath,
      mode: mode || 'in-place-fallback',
      ...(explicit === true ? { explicit: true } : {}),
      ...(fallbackReason ? { fallbackReason } : {}),
      baselineFiles,
      baselineCommit,
      baselineHash,
      ...deps,
    };

    // in-place 模式下 meta 写入 worktreeBase（避免污染主工作区）
    if (!existsSync(this.worktreeBase)) {
      mkdirSync(this.worktreeBase, { recursive: true });
    }
    const metaPath = join(this.worktreeBase, name, META_FILE);
    const metaDir = join(this.worktreeBase, name);
    if (!existsSync(metaDir)) {
      mkdirSync(metaDir, { recursive: true });
    }
    writeMetaAtomic(metaPath, meta);

    return { branch: meta.branch, worktreePath, baseHash, mode: meta.mode };
  }

  /**
   * 生成物供给步（create step 5.9，坑③ / FR-03 / D-003@v1）。
   *
   * 读主仓 local.yaml 的 worktree.supplyFiles（string[]，精确路径 + glob * 单层 / ** 多层，
   * 相对仓根），主仓侧展开枚举后逐文件复制进 worktree（mkdir 父目录 + copyFileSync）。
   * 约束：
   * - 未配置 / 零匹配：完全静默空转（零行为变化）；glob 零命中按缺失警告（不阻断）。
   * - 展开上限帽 SUPPLY_FILES_MAX=200：超出警告并截断（R-04，防 dist/** 误配展开风暴）。
   * - 单文件复制异常：warn 后继续，绝不阻断 create（fail-open，不回滚已复制文件）。
   * - 目标已存在且内容不同：警告后覆盖（baseline overlay / 已检出版本可能已在场）。
   * - 枚举跳过 node_modules/.git，递归深度帽 SUPPLY_WALK_MAX_DEPTH=6；匹配源只列文件
   *   （statSync 跟随 junction/symlink，与供给语义一致）。
   * - 供给物是 gitignore 物，天然不进 assess/apply 面（ls-files --exclude-standard），无需过滤。
   *
   * @private
   * @param {string} worktreePath worktree 根目录（源恒为主仓 this.cwd）
   * @returns {string[]} 实供清单（POSIX 相对路径，写入 meta.supplyFiles）
   */
  _supplyGeneratedFiles(worktreePath) {
    const patterns = readSupplyFilesConfig(this.cwd);
    if (!Array.isArray(patterns) || patterns.length === 0) return [];
    const mainCwd = this.cwd;
    const matches = []; // 展开命中（去重后，跨配置项合并）
    const missing = []; // 精确路径缺失 / glob 零命中 / 越界形态
    const seen = new Set();
    for (const raw of patterns) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const pattern = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '');
      // 越界形态（绝对路径 / 盘符 / .. 段）不供给——供给面必须落在主仓根内
      if (!pattern || pattern.startsWith('/') || /^[a-zA-Z]:/.test(pattern) || pattern.split('/').includes('..')) {
        missing.push(pattern || JSON.stringify(raw));
        continue;
      }
      if (!pattern.includes('*')) {
        // 精确路径：直接查主仓存在性（只列文件）
        let isFile = false;
        try { isFile = statSync(join(mainCwd, pattern)).isFile(); } catch {}
        if (isFile) {
          if (!seen.has(pattern)) { seen.add(pattern); matches.push(pattern); }
        } else {
          missing.push(pattern);
        }
        continue;
      }
      // glob：静态前缀（首个含 * 段之前）作枚举根，正则锚定全路径匹配。
      // 深度帽：** 限静态根下 SUPPLY_WALK_MAX_DEPTH 层；纯 * 模式路径段数固定，超段即停。
      const segs = pattern.split('/');
      let baseLen = 0;
      while (baseLen < segs.length && !segs[baseLen].includes('*')) baseLen++;
      const baseRel = segs.slice(0, baseLen).join('/');
      const re = supplyGlobToRegExp(pattern);
      const depthCap = pattern.includes('**') ? baseLen + SUPPLY_WALK_MAX_DEPTH : segs.length;
      const found = [];
      const walk = (absDir, relDir, segCount) => {
        if (segCount >= depthCap) return;
        let entries;
        try { entries = readdirSync(absDir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
          if (e.name === 'node_modules' || e.name === '.git') continue;
          const rel = relDir ? `${relDir}/${e.name}` : e.name;
          if (e.isDirectory()) {
            walk(join(absDir, e.name), rel, segCount + 1);
            continue;
          }
          let isFile = false;
          try { isFile = statSync(join(absDir, e.name)).isFile(); } catch {}
          if (isFile && re.test(rel)) found.push(rel);
        }
      };
      walk(join(mainCwd, baseRel), baseRel, baseLen);
      if (found.length === 0) {
        missing.push(pattern); // glob 零命中同缺失口径（GWT-2）
        continue;
      }
      for (const rel of found) {
        if (!seen.has(rel)) { seen.add(rel); matches.push(rel); }
      }
    }
    if (missing.length > 0) {
      console.warn(`⚠️ worktree supplyFiles 主仓侧未命中 ${missing.length} 项（不阻断 create，按需核对清单）：${missing.join('、')}`);
    }
    // R-04 展开上限帽：排序保截断稳定可复现
    matches.sort();
    const capped = matches.slice(0, SUPPLY_FILES_MAX);
    if (matches.length > SUPPLY_FILES_MAX) {
      console.warn(`⚠️ worktree supplyFiles 展开命中 ${matches.length} 文件超上限 ${SUPPLY_FILES_MAX}，已截断只供给前 ${SUPPLY_FILES_MAX}（检查 glob 是否误配，如 dist/** 全量展开）`);
    }
    const supplied = [];
    for (const rel of capped) {
      const srcAbs = join(mainCwd, rel);
      const dstAbs = join(worktreePath, rel);
      try {
        if (existsSync(dstAbs)) {
          // 目标已存在且内容不同 → 警告后覆盖（内容比对失败不拦复制）
          try {
            if (!readFileSync(dstAbs).equals(readFileSync(srcAbs))) {
              console.warn(`⚠️ worktree supplyFiles 覆盖 worktree 内已存在且内容不同的文件：${rel}`);
            }
          } catch {}
        }
        mkdirSync(dirname(dstAbs), { recursive: true });
        copyFileSync(srcAbs, dstAbs);
        supplied.push(rel);
      } catch (e) {
        // fail-open：单文件复制异常 warn 继续，不回滚已复制文件（R-04 约束）
        console.warn(`⚠️ worktree supplyFiles 复制失败（跳过继续）：${rel} — ${e.message}`);
      }
    }
    return supplied;
  }

  /**
   * 构建 isolation 信息对象，用于写入 sillyspec.db（_writeIsolationToDB，isolation_status 列）
   * @param {string} changeName
   * @returns {{ status: string, mode: string, path: string } | null}
   */
  getIsolationInfo(changeName) {
    const meta = this.getMeta(changeName);
    if (!meta) return null;

    const mode = meta.mode || 'worktree';
    const statusMap = {
      'worktree': 'verified',
      'native-worktree': 'verified',
      'in-place-fallback': 'degraded',
    };

    return {
      status: statusMap[mode] || 'verified',
      mode,
      path: meta.worktreePath,
      branch: meta.branch,
    };
  }

  /**
   * 获取 worktree 的运行模式
   * @param {string} changeName
   * @returns {'worktree'|'native-worktree'|'in-place-fallback'|null}
   */
  getMode(changeName) {
    const meta = this.getMeta(changeName);
    return meta?.mode || null;
  }

  /**
   * 列出所有活跃 worktree
   * @returns {Array<{ changeName: string, branch: string, baseHash: string, createdAt: string, worktreePath: string }>}
   */
  list() {
    const results = [];
    if (!existsSync(this.worktreeBase)) return results;

    const entries = readdirSync(this.worktreeBase, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const metaPath = join(this.worktreeBase, entry.name, META_FILE);
      if (!existsSync(metaPath)) continue;
      const meta = parseJSON(readFileSync(metaPath, 'utf8'));
      if (!meta) continue;
      results.push({
        // 缺字段 meta 读侧归一化（2026-10-05-wt-list-resilience）：注册表目录名恒由
        // create() 以 validateChangeName 过的变更名创建，是缺 changeName 件（e2e/旧版
        // 写入形态残留）的权威事实；branch 缺失展示 '-'。消费端（CLI list 渲染的
        // i.changeName.length、doctor 孤儿匹配的 metaNames）都要求 string。
        changeName: typeof meta.changeName === 'string' && meta.changeName ? meta.changeName : entry.name,
        branch: typeof meta.branch === 'string' && meta.branch ? meta.branch : '-',
        baseHash: meta.baseHash,
        baseBranch: meta.baseBranch,
        createdAt: meta.createdAt,
        worktreePath: meta.worktreePath,
        mode: meta.mode || 'worktree',
      });
    }

    return results;
  }

  /**
   * 清理 worktree（仅限 SillySpec 创建的临时 worktree）
   * 幂等：重复调用不报错。
   * 三重清理：git worktree 注册 + worktree 目录 + meta 目录。
   * @param {string} changeName
   * @param {{ force?: boolean, maxRetries?: number }} opts
   * @returns {{ result: 'blocked'|'cleaned'|'force-cleaned'|'skipped'|'kept'|'partial', mode: string|null, details: string[], residual: string[] }}
   *   result 取值：blocked=有未落主仓交付变更，fail-closed 拒绝清理（需 force 绕过，D-001@v1）；
   *   cleaned=git remove 成功；force-cleaned=git remove 失败但 fallback 清理完成；
   *   partial=有残留（目录/meta/git 注册未清）；skipped=无需清理；kept=native-worktree 保留。
   *   residual：未清干净的路径/引用列表（空数组表示干净）。
   */
  /**
   * fail-closed：清理删分支前的审计引用校验（2026-08-18，两例实录：execute --done 批量完成 /
   * worktree apply 后自动 cleanup 均无条件删分支 ref，task commit 变 dangling）。
   * apply 只复制文件内容不携带 commit（主仓重 commit 后 hash 不同），分支 ref 一删，
   * task review.json 的 base/head 引用即悬空（gc 后真丢，git diff base..head 无法复核）。
   * 有引用 → cleanup 保留分支并提示手动删；校验自身异常也按"有引用"处理（宁保留勿误删）。
   * @private
   * @param {string} branch - 待删分支名
   * @returns {string[]} 引用该分支 commit 的 review.json 路径列表（空 = 无引用，删分支安全）
   */
  _branchReviewReferences(branch) {
    const runsDir = join(this.cwd, '.sillyspec', '.runtime', 'execute-runs');
    if (!existsSync(runsDir)) return [];
    // 终批-②：先收 review.json 里出现的候选 hash（少量），再逐个精确校验「是分支祖先或自身」
    // ——旧实现整分支 rev-list 进 Set（大历史仓 10 万 commit 每次 cleanup/doctor 可观内存与
    // 时间，而判定只用到 review 引用过的那几个 hash）。
    const candidates = new Map(); // hash → 引用它的 review.json 路径数组
    const visit = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, entry.name);
        if (entry.isDirectory()) visit(p);
        else if (entry.name === 'review.json') {
          try {
            const r = JSON.parse(readFileSync(p, 'utf8'));
            for (const key of ['base', 'head']) {
              const h = typeof r[key] === 'string' ? r[key].trim() : '';
              if (h) {
                if (!candidates.has(h)) candidates.set(h, []);
                candidates.get(h).push(p);
              }
            }
          } catch { /* review.json 损坏不参与判定 */ }
        }
      }
    };
    visit(runsDir);
    if (candidates.size === 0) return [];
    const refs = [];
    // 双探针（2026-10-05-branch-ref-anchor-scope）：worktree 分支自带全部主仓历史，单探针
    // 「hash 是分支祖先或自身」会把旧 review.json 对历史主仓 commit 的引用全部误中（实证：
    // 56 个无关历史引用触发锚定打 tag）。锚定只护「分支独有」commit——删分支 ref 后真正会
    // 悬空的只有 baseline checkpoint/task commit；主仓 HEAD 可达的历史 commit 恒可达，不计入。
    // 探针二对象显式主仓根（_resolveMainRepoRoot）——native-worktree 复用路径下 cwd 是
    // worktree、其 HEAD 即分支自身，按 cwd 探会「永不锚定」fail-open。
    const mainRoot = this._resolveMainRepoRoot();
    // ── 锚集批量化（2026-10-21-protocol-tax task-07 / FR-07）──
    // 锚定判定 =「可达自 branch」∧「不可达自主仓 HEAD」，数学上等价于 hash ∈
    // rev-list(branch --not mainHEAD)（分支独有集，sillyspec/* 变更分支恒小）。旧实现逐
    // hash 双 merge-base 探针（Windows spawn 贵，doctor 实测 8.2s/21%）；两 spawn 等价替换。
    // 等价性：is-ancestor(hash,branch) ⟺ hash ∈ rev-list(branch)；探针二排除语义 ⟺ --not。
    // 任一 spawn 失败（null）→ anchorSet 置空回退旧逐对探针，fail-closed 语义原样保留。
    let anchorSet = null;
    try {
      const mainHead = gitQuiet(mainRoot, ['rev-parse', 'HEAD']);
      if (mainHead) {
        const unique = gitQuiet(this.cwd, ['rev-list', branch, '--not', mainHead]);
        if (unique !== null) anchorSet = new Set(unique ? unique.split('\n').filter(Boolean) : []);
      }
    } catch { /* 回退逐对探针 */ }
    for (const [hash, paths] of candidates) {
      if (anchorSet) {
        // 查锚集：在分支独有集内 → 锚定；否则不计入（含未知/畸形 hash——非真实对象无可
        // 悬空链，同旧探针一 null→continue 语义）
        if (anchorSet.has(hash)) refs.push(...paths);
        continue;
      }
      // 探针一（语义不变，批量化失败回退路径）：merge-base --is-ancestor 祖先或自身 → exit 0 输出空串（gitQuiet
      // 返回 ''≠null）；非祖先 → exit 1 → null；未知/畸形 hash → 报错非零 → null（不在分支
      // 内，语义正确——非真实对象无可悬空链）
      if (gitQuiet(this.cwd, ['merge-base', '--is-ancestor', hash, branch]) === null) continue;
      // 探针二（新增）：主仓 HEAD 祖先或自身 → ''≠null → 不计入（删分支后仍可达）；探针失败
      // （null）按「不在主仓可达」处理即计入——fail-closed 宁误锚不误删
      if (gitQuiet(mainRoot, ['merge-base', '--is-ancestor', hash, 'HEAD']) !== null) continue;
      refs.push(...paths);
    }
    return [...new Set(refs)];
  }

  /**
   * 清理前打捞 spec 流程产物（坑 worktree-spec-artifact-misplace，2026-08-24 用户实证）。
   *
   * 子代理 cwd=worktree 时会把流程产物（verify-result.md / module-impact.md / 任务卡 / 模块文档）
   * 写进 worktree 内的 .sillyspec——而 apply 的 filterDeliverableFiles 把 .sillyspec/changes/ 排除在
   * 交付外（spec 文档不进代码 patch），cleanup 删除 worktree 这些产物即蒸发、主仓流程看不到。
   * 删除前扫 worktree 内两棵子树做最后打捞：
   *   changes/<name>/** → 三态判定（坑 archive-resurrect，2026-10-10 下游实证
   *                      2026-10-09-attachment-inline-reference 残留 13 文件：归档把 changes/<name>/
   *                      整体 rename 进 changes/archive/ 后，原路径缺失被误判 worktree 独有，旧快照
   *                      整批复制回原路径复活已归档目录）：
   *                      · 原路径同名存在 → 内容不同仅列清单 warn 不覆盖（主仓版本可能是更新的）
   *                      · 原路径缺、changes/archive/<name>/ 有副本 → 判归档搬运，跳过不复制
   *                        （不复活原路径、不覆盖 archive 权威副本）
   *                      · 原路径与 archive 均缺 → 真 worktree 独有照捞：归档态捞进
   *                        changes/archive/<name>/（原路径已注销禁止重建），未归档态捞回原路径
   *   docs/**           → 主仓缺失则 copy 回（模块文档卡片；同名差异不提示——tracked checkout 副本常态；
   *                      docs 不参与归档搬运，无三态）
   * 只扫本变更子树（其它 change 的副本文件不越权搬运）。异常只 warn 不阻断清理。
   * @private
   */
  _salvageSpecArtifacts(name, worktreePath, details) {
    try {
      const mainSpec = join(this._resolveMainRepoRoot(), '.sillyspec');
      const wtSpec = join(worktreePath, '.sillyspec');
      if (!existsSync(wtSpec)) return;
      if (resolve(wtSpec) === resolve(mainSpec)) return; // in-place：同一目录，无需打捞
      const salvaged = [];
      const conflicts = [];
      const archivedSkipped = [];
      const salvagedIntoArchive = [];
      const archivedBase = join('changes', 'archive', name);
      const archivedBaseExists = existsSync(join(mainSpec, archivedBase));
      const salvageTree = (subDir, reportConflict, trackArchive) => {
        const srcRoot = join(wtSpec, subDir);
        if (!existsSync(srcRoot)) return;
        const walk = (dir) => {
          for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const src = join(dir, entry.name);
            if (entry.isDirectory()) { walk(src); continue; }
            if (!entry.isFile()) continue;
            const rel = relative(wtSpec, src);
            const rest = relative(srcRoot, src);
            const dst = join(mainSpec, rel);
            const archivedDst = trackArchive ? join(mainSpec, archivedBase, rest) : null;
            try {
              if (existsSync(dst)) {
                if (reportConflict && readFileSync(src, 'utf8') !== readFileSync(dst, 'utf8')) {
                  conflicts.push(rel);
                }
              } else if (archivedDst && existsSync(archivedDst)) {
                archivedSkipped.push(rest);
              } else if (archivedDst && archivedBaseExists) {
                mkdirSync(dirname(archivedDst), { recursive: true });
                copyFileSync(src, archivedDst);
                salvagedIntoArchive.push(rest);
              } else {
                mkdirSync(dirname(dst), { recursive: true });
                copyFileSync(src, dst);
                salvaged.push(rel);
              }
            } catch { /* 单文件失败不拖垮整体打捞 */ }
          }
        };
        walk(srcRoot);
      };
      salvageTree(join('changes', name), true, true);
      salvageTree('docs', false, false);
      if (salvaged.length > 0) {
        console.warn(`⚠️ worktree 清理前打捞：${salvaged.length} 个 spec 流程产物只存在于 worktree 副本，已复制回主仓（apply 不搬运 .sillyspec/changes，不捞即随清理蒸发）：`);
        for (const f of salvaged.slice(0, 20)) console.warn(`   ${join(mainSpec, f)}`);
        if (salvaged.length > 20) console.warn(`   …等共 ${salvaged.length} 个`);
        details.push(`salvaged ${salvaged.length} spec artifacts to main repo`);
      }
      if (salvagedIntoArchive.length > 0) {
        console.warn(`⚠️ worktree 清理前打捞：${salvagedIntoArchive.length} 个真独有产物（原路径与归档副本均缺）已捞进归档副本（变更已归档，原路径不重建）：`);
        for (const f of salvagedIntoArchive.slice(0, 20)) console.warn(`   ${join(mainSpec, archivedBase, f)}`);
        if (salvagedIntoArchive.length > 20) console.warn(`   …等共 ${salvagedIntoArchive.length} 个`);
        details.push(`salvaged ${salvagedIntoArchive.length} spec artifacts into archive copy`);
      }
      if (archivedSkipped.length > 0) {
        console.warn(`⏭️ worktree 清理前打捞：${archivedSkipped.length} 个流程产物判定为归档搬运（主仓 changes/${name}/ 原路径不存在、changes/archive/${name}/ 已有副本），跳过不复制——防复活已归档目录：`);
        for (const f of archivedSkipped.slice(0, 20)) console.warn(`   ${join(mainSpec, archivedBase, f)}`);
        if (archivedSkipped.length > 20) console.warn(`   …等共 ${archivedSkipped.length} 个`);
        details.push(`skipped ${archivedSkipped.length} archived-moved spec artifacts (resurrect guard: changes/${name}/ not rebuilt)`);
      }
      if (conflicts.length > 0) {
        console.warn(`⚠️ worktree 与主仓存在同名但内容不同的流程产物（不覆盖，请人工确认是否需要合并）：`);
        for (const f of conflicts.slice(0, 20)) console.warn(`   ${join(mainSpec, f)}`);
        if (conflicts.length > 20) console.warn(`   …等共 ${conflicts.length} 个`);
        details.push(`conflicting spec artifacts: ${conflicts.length}`);
      }
    } catch (e) {
      console.warn(`⚠️ spec 产物打捞跳过（不阻断清理）: ${e?.message || e}`);
    }
  }

  /**
   * ql-20260915-003 修复②（坑 cleanup-meta-fallback，2026-09-15 用户实证：cleanup 报
   * 「mode: null 跳过清理」但 worktree 目录实际创建过——meta 在 apply 后丢失 + cwd/specRoot
   * 漂移让 getWorktreePath 解析到别处时，meta/worktreePath/metaDir 三缺被误判「什么都不
   * 存在」早退）：meta 缺失时的 worktree 残留兜底探测。两路探针（异常一律 fail-open 视为
   * 未命中）：
   *   (a) `git worktree list --porcelain` 中分支 refs/heads/sillyspec/<name> 的注册路径——
   *       git 注册是权威口径，不受本进程 worktreeBase 解析漂移影响；目录在不在都算命中
   *       （注册残留本身就该 prune，目录在则连目录一起清）
   *   (b) resolveRuntimeRoot 口径（cwd/.sillyspec 为 localSpecBase）下 worktrees/<name>
   *       目录存在性——平台 runtimeRoot / cwd 漂移时的第二解析口径
   * 全不命中 → hit:null + candidates（三路探针描述，供 CLI 诊断式跳过输出）。
   * @param {string} name changeName（已过 validateChangeName）
   * @returns {{ hit: { path: string, via: string }|null, candidates: string[] }}
   */
  _probeWorktreeRemnants(name) {
    const stdPath = this.getWorktreePath(name);
    const candidates = [`meta/目录探针（getWorktreePath 口径）: ${stdPath} 不存在`];
    try {
      const out = gitQuiet(this.cwd, ['worktree', 'list', '--porcelain'], { timeout: 30000 });
      const wantBranch = `branch refs/heads/${BRANCH_PREFIX}${name}`;
      let curPath = null;
      let regHit = null;
      for (const line of String(out || '').split('\n')) {
        if (line.startsWith('worktree ')) curPath = line.slice('worktree '.length).trim();
        else if (curPath && line.trim() === wantBranch) { regHit = curPath; break; }
      }
      if (regHit) {
        candidates.push(`git 分支探针: 分支 ${BRANCH_PREFIX}${name} 注册于 ${regHit} —— 命中`);
        return { hit: { path: regHit, via: `git worktree list 分支 ${BRANCH_PREFIX}${name} 注册路径` }, candidates };
      }
      candidates.push(`git 分支探针: git worktree list 无分支 ${BRANCH_PREFIX}${name} 注册`);
    } catch {
      candidates.push(`git 分支探针: git worktree list 失败（fail-open 视为未命中）`);
    }
    try {
      const alt = join(resolveRuntimeRoot(null, join(this.cwd, '.sillyspec')), 'worktrees', name);
      if (existsSync(alt)) {
        candidates.push(`runtimeRoot 口径目录探针: ${alt} 存在 —— 命中`);
        return { hit: { path: alt, via: `resolveRuntimeRoot 口径目录 ${alt}` }, candidates };
      }
      candidates.push(`runtimeRoot 口径目录探针: ${alt} 不存在`);
    } catch {
      candidates.push('runtimeRoot 口径目录探针: 解析失败（fail-open 视为未命中）');
    }
    return { hit: null, candidates };
  }

  /**
   * git worktree list --porcelain 的全部注册路径（主工作树含在内——调用方按需排除）。
   * 2026-11-30-worktree-cleanup-main-guard：cleanup fallback 硬删的放行依据之一。
   * @private
   * @returns {string[]}
   */
  _registeredWorktreePaths() {
    try {
      const out = gitQuiet(this.cwd, ['worktree', 'list', '--porcelain'], { timeout: 30000 });
      const paths = [];
      for (const line of String(out || '').split('\n')) {
        if (line.startsWith('worktree ')) paths.push(line.slice('worktree '.length).trim());
      }
      return paths;
    } catch {
      return [];
    }
  }

  cleanup(changeName, { force = false, maxRetries = 3 } = {}) {
    const name = validateChangeName(changeName);
    const meta = this.getMeta(name);
    let worktreePath = this.getWorktreePath(name);
    const metaDir = join(this.worktreeBase, name);
    const details = [];

    // 幂等：什么都不存在 → 直接跳过。
    // ql-20260915-003 修复②（坑 cleanup-meta-fallback）：meta 缺失时不轻信「三缺 = 什么都不
    // 存在」——先跑 _probeWorktreeRemnants 兜底（git 注册路径 + resolveRuntimeRoot 口径目录），
    // 任一命中 → 不走早退，按命中路径继续清理（mode 推断 'worktree'，details 记兜底依据）；
    // 全不命中才跳过，跳过结果带 probePaths 探针清单（CLI 诊断式输出 + doctor 指引）。
    if (!meta && !existsSync(worktreePath) && !existsSync(metaDir)) {
      const probes = this._probeWorktreeRemnants(name);
      if (probes.hit) {
        worktreePath = probes.hit.path;
        const note = `meta 缺失，目录/分支探测兜底（命中：${probes.hit.via}）`;
        details.push(note);
        console.warn(`⚠️ ${note}`);
      } else {
        return { result: 'skipped', mode: null, details, probePaths: probes.candidates };
      }
    }

    // 主仓根硬守卫（2026-11-30-worktree-cleanup-main-guard）：meta 缺失时的分支探测可能命中
    // 「主仓根自己检出 sillyspec/<name>」（in-place 降级的常态：首次归档清了 meta、branch -D
    // 因分支被检出静默失败，主仓仍停在该分支）。不先排除主仓根，mode 会退化为 'worktree'，
    // git worktree remove 对主工作树必败后 fallback rmSync 直删主仓（归档自愈路径 force 直达）。
    const toPosixNorm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    const isMainRootPath = toPosixNorm(resolve(worktreePath)) === toPosixNorm(resolve(this._resolveMainRepoRoot()));
    if (isMainRootPath) {
      details.push('主仓根路径守卫：worktreePath 解析到主仓根（疑似 in-place 残留），按 in-place 处理——只清 meta，不删目录/分支');
    }

    const mode = isMainRootPath ? 'in-place-fallback' : (meta?.mode || 'worktree');
    // in-place 模式：worktreePath === 主工作区，绝对禁止删除目录本身，但 meta 目录仍应清理
    // （否则永久残留）。native-worktree：外部隔离环境，整体跳过。
    const isInPlace = mode === 'in-place-fallback';

    // 安全检查：native-worktree 是外部隔离环境，非 force 不碰
    if (!force && mode === 'native-worktree') {
      return { result: 'kept', mode, details: ['native-worktree: 外部隔离环境，跳过清理'], residual: [] };
    }

    // fail-closed 保护（D-001@v1）：junction 解链与 git worktree remove --force 之前，检查未落主仓交付变更。
    // 清理即蒸发：worktree 有未 commit / 未 apply 到主仓 HEAD 的交付文件，拒绝清理，需显式 --force 绕过。
    // hasUnappliedChanges 判定 main HEAD（byte-identical），git apply --3way 不 commit → apply 后仍判 true，
    // 故 apply 后自动 cleanup 与 execute reset 显式传 force:true 绕过（D-006）。in-place / native-worktree
    // 由 hasUnappliedChanges 内部返回 hasChanges:false，自然跳过保护，零回归。
    if (!force) {
      const check = this.hasUnappliedChanges(name);
      if (check.hasChanges) {
        // 交付路径分流（2026-12-18-master-worktree-delivery-routing task-08 / D-004@v1）：MASTER 受管子包未集成到集成分支时
        // 「先 apply」指路目标分支预检/正式交付（不是普通 apply——守卫会拒），且不出「请先落地 worktree apply」误导文案。
        const _managed = this._managedChildCleanupHint(name);
        if (_managed) {
          console.error(`🚫 worktree cleanup 拒绝：${_managed}`);
          for (const f of check.changedFiles) console.error(`   ${f}`);
          console.error('   受管子包未集成前禁止清理（显式人工决策用 cleanup --force，会留痕 warning）。');
          return { result: 'blocked', mode, details: [...details, 'blocked: managed child not integrated'], residual: [] };
        }
        // ql-20260915-003 修复② 配套：no-meta fail-closed 拦截时 changedFiles 为空，裸报
        // 「0 个交付变更」让人误解——0 文件时改报无法判定的原因（保守保留语义不变）。
        console.error(check.changedFiles.length > 0
          ? `🚫 worktree cleanup 拒绝：${check.changedFiles.length} 个交付变更未落地主工作区 HEAD，清理会丢失代码。`
          : `🚫 worktree cleanup 拒绝：无法判定交付是否已全部落地（${check.reason || 'meta 缺失，保守保留'}），保守不清理。`);
        for (const f of check.changedFiles) console.error(`   ${f}`);
        console.error('   请先落地（sillyspec worktree apply <name>）或 commit 到分支，或显式 --force 强制清理。');
        return { result: 'blocked', mode, details: [...details, 'blocked: uncommitted deliverable changes'], residual: [] };
      }
    } else {
      // --force 显式人工授权保留（D-004@v1）：受管子包未集成时留痕 warning（不阻断）
      const _managedForce = this._managedChildCleanupHint(name);
      if (_managedForce) { console.warn(`⚠️  --force 清理受管子包：${_managedForce}`); details.push('force-cleaned managed child: not integrated (explicit)') }
    }

    const branch = (meta && meta.branch) || BRANCH_PREFIX + name;

    // 打捞 spec 流程产物（坑 worktree-spec-artifact-misplace，2026-08-24 用户实证）：必须在任何
    // 删除动作之前。in-place（worktree 即主工作区）与 native-worktree（外部隔离环境）跳过。
    if (!isInPlace && mode !== 'native-worktree' && existsSync(worktreePath)) {
      this._salvageSpecArtifacts(name, worktreePath, details);
    }

    // Windows 保护：先解链接 worktree 内全部 node_modules junction（根 + modules 子模块，
    // 坑 ghost-dir-junction-pierce：子模块 junction 此前不覆盖——npm ci / rm -rf / git worktree
    // remove 跟随任一 junction 都会穿透删主仓对应 node_modules）。
    if (!isInPlace && existsSync(worktreePath)) {
      unlinkNodeModulesLinks(worktreePath, meta, details)
    }

    // ql-20260915-003 修复①（坑 junction-foreign-ownership）：cleanup 时同款清扫主仓
    // node_modules——把本 worktree（及其他历史 worktree）可能遗留的反向链接一并清，
    // 否则污染 junction 永久滞留主仓，直到下次人工 --force 重装依赖才发现。
    this._sweepMainForeignJunctionLinks('worktree cleanup', details);

    // 1. git worktree remove（带 retry）—— in-place 跳过：无 git worktree 注册，且 worktreePath 即主工作区
    let gitRemoveOk = false;
    if (!isInPlace && existsSync(worktreePath)) {
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          git(this.cwd, ['worktree', 'remove', worktreePath, '--force'], { timeout: 60000 });
          gitRemoveOk = true;
          details.push(`git worktree remove succeeded (attempt ${attempt})`);
          break;
        } catch (e) {
          details.push(`git worktree remove attempt ${attempt}/${maxRetries} failed: ${e.message}`);
          if (attempt < maxRetries) {
            // 短暂等待后重试（跨平台 busy-wait，见 sleepMs）
            sleepMs(500);
          }
        }
      }
    }

    // 2. fallback: 确保 worktree 目录已删除（in-place 跳过——worktreePath 是主工作区）
    if (!isInPlace && existsSync(worktreePath)) {
      // 范围守卫（2026-11-30-worktree-cleanup-main-guard）：meta/探测漂移可能指向主仓根或
      // worktreeBase 之外的任意目录；fallback 硬删只允许 worktreeBase 子树或 git 注册的
      // 非主 worktree，其余宁留不删（残留由下次 doctor/人工处置）。
      const target = resolve(worktreePath);
      const relToBase = relative(resolve(this.worktreeBase), target);
      const inBase = relToBase !== '' && !relToBase.startsWith('..') && !isAbsolute(relToBase);
      const registered = this._registeredWorktreePaths().some((p) => toPosixNorm(resolve(p)) === toPosixNorm(target));
      if (inBase || (registered && !isMainRootPath)) {
        try {
          rmSync(worktreePath, { recursive: true, force: true });
          details.push('worktree directory force-removed (fallback)');
        } catch (e) {
          details.push(`worktree directory force-remove failed: ${e.message}`);
        }
      } else {
        details.push(`fallback rmSync 跳过：${target} 不在 worktreeBase 之下且非 git 注册的非主 worktree`);
      }
    }

    // 3. git worktree prune（清理 git 内部注册信息）
    try {
      gitQuiet(this.cwd, ['worktree', 'prune'], { timeout: 30000 });
    } catch {
      // prune 失败不阻断
    }

    // 4. 删除分支（fail-closed：task review 引用可达性校验。force 也不绕过——force 语义 =
    //    丢弃内容，不含丢弃审计链；确要删用 git branch -D 手动执行）
    //    native-worktree 豁免（坑 worktree-user-branch-conflict，2026-08-24）：该模式 meta.branch
    //    记的是用户自己的检出分支（非 sillyspec 所建），force 也不删——只清 sillyspec 侧注册。
    if (isMainRootPath) {
      // 主仓根当前检出该分支时 git 会拒绝删除——如实留痕，不再谎报 branch deleted。
      details.push(`branch kept: 主仓根当前检出 ${branch}（删除会失败；切回主线后可 git branch -D ${branch} 手动清理）`);
    } else if (mode === 'native-worktree') {
      details.push(`branch kept: native-worktree 模式的 branch（${branch}）是用户自己的检出分支，不删除`);
    } else
    //    升级（坑 cleanup-branch-review-anchor-tag，2026-08-21 实证）：分支被 review.json 引用
    //    时不再只能手动保留——打 `sillyspec-audit/<branch>` 轻量 tag 锚定分支 tip（ref 前缀独立
    //    于 sillyspec/* 分支族，doctor 孤儿分支扫描不误伤），commit 经 tag 保持可达（gc 安全），
    //    随后正常删分支。tag 创建失败 → 回退保留（宁保留勿丢审计链）。
    try {
      const reviewRefs = this._branchReviewReferences(branch);
      if (reviewRefs.length > 0) {
        const tagName = 'sillyspec-audit/' + branch;
        let tagOk = false;
        try {
          if (!gitQuiet(this.cwd, ['rev-parse', '--verify', '--quiet', `refs/tags/${tagName}`])) {
            git(this.cwd, ['tag', tagName, branch]);
          }
          tagOk = true;
        } catch (e) {
          details.push(`audit tag creation failed: ${e.message}`);
        }
        if (tagOk) {
          gitQuiet(this.cwd, ['branch', '-D', branch]);
          details.push(`branch deleted after anchoring tip to tag ${tagName} (audit 链可达)`);
          console.log(`🔗 审计锚定：${branch} 被 ${reviewRefs.length} 个 task review.json 引用其 commit——已打 tag ${tagName} 锚定（commit 保持可达，gc 安全）并删除分支 ref。`);
          console.log(`   确认不再需要该审计链后可删 tag：git tag -d ${tagName}`);
        } else {
          details.push(`branch kept: ${reviewRefs.length} 个 task review.json 引用分支上的 commit（base/head 审计保护）`);
          console.log(`🔗 分支保留：${branch} 上有 ${reviewRefs.length} 个 task review.json 引用其 commit（apply 只复制文件内容，ref 删除后 base/head 悬空无法复核）。确要删除：git branch -D ${branch}`);
        }
      } else {
        gitQuiet(this.cwd, ['branch', '-D', branch]);
        details.push('branch deleted');
      }
    } catch {
      // 分支可能已被删除（幂等跳过）；引用校验自身异常也归入此分支——不因校验失败而误删
    }

    // 5. 清除 meta 目录（in-place 模式也执行——这是 in-place meta 残留的修复点）
    if (existsSync(metaDir)) {
      try {
        rmSync(metaDir, { recursive: true, force: true });
        details.push('meta directory cleaned');
      } catch (e) {
        details.push(`meta directory cleanup failed: ${e.message}`);
      }
    }

    // 6. 最终验证：确认清理完成（in-place 模式 worktreePath=主工作区，不纳入残留检查）
    const residual = [];
    if (!isInPlace && existsSync(worktreePath)) residual.push(`worktree dir: ${worktreePath}`);
    if (existsSync(metaDir)) residual.push(`meta dir: ${metaDir}`);
    // 斜杠方向归一后比较（体检 BUG-07）：Windows 下 git worktree list 输出正斜杠、
    // worktreePath 是反斜杠，直接 includes 恒 false → 残留场景漏报、cleanup 误报 cleaned
    // （toPosixNorm 已在方法前部定义，主仓根守卫共用同一口径）
    const wtListOut = gitQuiet(this.cwd, ['worktree', 'list'], { timeout: 30000 })
    if (!isInPlace && wtListOut && toPosixNorm(wtListOut).includes(toPosixNorm(worktreePath))) {
      residual.push('git worktree list still references this worktree');
    }
    if (residual.length > 0) {
      details.push(`⚠️ 残留: ${residual.join('; ')}`);
    }

    // result：有残留→partial；in-place（无隔离目录可删，只清了 meta）→cleaned；否则按 git remove 成败
    let result;
    if (residual.length > 0) {
      result = 'partial';
    } else if (isInPlace) {
      result = 'cleaned';
    } else {
      result = gitRemoveOk ? 'cleaned' : 'force-cleaned';
    }
    return { result, mode, details, residual };
  }

  /**
   * worktree 健康检查 + 可选修复
   * 检查项：
   * - git worktree list 中的孤儿条目（目录不存在）
   * - worktree 目录存在但 git 不认识
   * - meta 存在但 worktree 目录不存在
   * - worktree 目录存在但 meta 不存在（幽灵目录）
   * - SillySpec 分支残留（sillyspec/* 但无对应 meta）
   * - 超过指定小时的过期 worktree
   *
   * @param {{ fix?: boolean, staleHours?: number }} opts
   * @returns {{ issues: Array<{ type: string, name: string, detail: string, fixable: boolean }>, fixed: string[], unfixable: string[] }}
   */
  /**
   * doctor --fix 的依赖重供给：先解 worktree/node_modules junction（保护主仓 node_modules），
   * 再 provisionDeps(force:true) 强制走 install 分支重装。
   *
   * Windows 保护（与 cleanup 722-743 同源坑）：不解链直接 install 会经 junction 误改主仓
   * node_modules 内容。in-place-fallback 无独立 node_modules（worktreePath 即主仓），跳过解链，
   * 仅 install。force=true 绕过 provisionDeps 的 lockfile 一致快路径，确保真重装而非幂等 linked。
   *
   * @param {string} name - changeName
   * @param {string} wtPath - worktree 根目录（meta.worktreePath）
   * @returns {{ ok: boolean, msg: string }}
   */
  _doctorReprovision(name, wtPath, opts = {}) {
    try {
      const meta = this.getMeta(name) || {};
      const isInPlace = meta.mode === 'in-place-fallback';
      // 先解 junction（非 in-place）：统一走共享解链（坑 ghost-dir-junction-pierce：覆盖根 +
      // depsModules 子模块；lstat/rmdir 失败 fail-loud，D-001@v1 / review-2026-08-09 #4——
      // 静默跳过解链会让 install 经 junction 误改主仓 node_modules）
      if (!isInPlace && existsSync(wtPath)) {
        unlinkNodeModulesLinks(wtPath, meta)
      }
      // 触发分流（坑 doctor-reprovision-junction-missing，2026-08-22 实证：junction 未建的
      // missing/failed 场景被 force install 强制重装——install 静默失败面大且慢；lockfile 一致时
      // 重建 junction 才是对症动作。opts.relinkFirst（missing/failed 触发）→ 非 force 跑：解链后
      // node_modules 不存在，tryLink 直接重建；lockfile 漂移自动落 install。stale/main-drift 维持
      // force 重装（依赖确实变了）。
      const deps = provisionDeps(wtPath, this.cwd, {
        specBase: join(this.cwd, '.sillyspec'),
        force: !opts.relinkFirst,
      }) || {};
      const metaPath = join(this.getWorktreePath(name), META_FILE);
      // 错误保真（坑 doctor-reprovision-error-erased，2026-08-23 实证：provisionDeps 的子模块
      // 后验证/mismatch 摘要追加 depsError 但不降级 depsStatus——原「depsStatus!=='failed' 即删
      // depsError」把失败证据从 meta 抹掉，msg 也不含 → doctor 报 re-provisioned 成功而子模块
      // 实际无链接无提示）。三改：①本次供给全量干净（无 depsError 且非 failed）才清旧值；
      // ②msg 拼上 depsError；③failed/有错误 → ok:false 落 unfixable（原无条件 ok:true 把失败
      // 也进 fixed 数组，CLI 打 ✅ 误导「已修好」）。
      const hasDepError = deps.depsStatus === 'failed' || !!deps.depsError;
      const merged = { ...meta, ...deps };
      if (!hasDepError) { delete merged.depsError; delete merged.depsFailedAt; }
      writeMetaAtomic(metaPath, merged);
      const msg = `re-provisioned ${name}: depsStatus=${deps.depsStatus}` + (deps.depsError ? `；⚠️ ${deps.depsError}` : '');
      return hasDepError ? { ok: false, msg } : { ok: true, msg };
    } catch (e) {
      return { ok: false, msg: `re-provision failed for ${name}: ${e.message}` };
    }
  }

  /**
   * worktree 健康检查 + 可选修复
   * 检查项：
   * - git worktree list 中的孤儿条目（目录不存在）
   * - worktree 目录存在但 git 不认识
   * - meta 存在但 worktree 目录不存在
   * - worktree 目录存在但 meta 不存在（幽灵目录）
   * - SillySpec 分支残留（sillyspec/* 但无对应 meta）
   * - 超过指定小时的过期 worktree
   * - deps 依赖状态（failed/missing/stale/main-drift，复用 checkDepsFreshness 统一判定）
   *
   * @param {{ fix?: boolean, staleHours?: number, changeName?: string|null }} opts
   *   - changeName：非 null 时仅扫描该 change（deps/ghost/stale/orphan-git/orphan-branch 全部按 changeName 过滤）；
   *     不传则全量扫（兼容现有行为）。
   * @returns {{ issues: Array<{ type: string, name: string, detail: string, fixable: boolean }>, fixed: string[], unfixable: string[] }}
   */
  async doctor({ fix = false, staleHours = 24, changeName = null } = {}) {
    const issues = [];
    const fixed = [];
    const unfixable = [];

    // 活跃变更注册表（坑 doctor-fix-orphan-branch-parallel-active，2026-08-20 实证）：孤儿分支
    // 判定原只看本地 meta 目录注册表（metaNames），与变更活跃态的权威注册表（进度库 changes 表）
    // 数据源不一致——并行会话的活跃变更（meta 已清/in-place/平台模式 meta 在别处）分支会被全局
    // doctor --fix 误删。删分支前交叉核对：分支名 ∈ 活跃变更 → 保留（fixable:false 提示人工确认）。
    // 先探 DB 文件存在再实例化 ProgressManager（坑7 读路径建库：_ensureDB 不存在会建库污染）。
    // null = 无法核对（读失败 或 无进度库——坑 worktree-user-branch-conflict 2026-08-24 收紧：
    // 无库时无法区分孤儿与用户自建分支，从「照删」改保守保留，git-only 便利让位于不误删）；
    // Set = 进度库可读（空集=无活跃变更，非活跃孤儿仍可删）。
    let activeChanges = null;
    let dbMissing = false;
    // r4 D-022@v1：阶段状态按变更聚合（name → [[stage, status], ...]）供 stale 活跃态全量判定——
    // 此前只认 in-progress，execute --reopen 返修态（revising）/等待/阻塞/失败/待启动一律漏判为可清理；
    // 进度库缺失/不可读 → stale 判定 fail-closed（stale-unknown-active），不再降级为「无 in-progress」。
    let stageRowsByChange = null;
    let progressPm = null;
    const specBaseOfWt = dirname(dirname(this.worktreeBase)); // <specBase>（.runtime/worktrees 上两级）
    try {
      if (existsSync(join(specBaseOfWt, '.runtime', 'sillyspec.db'))) {
        const dbPath = join(specBaseOfWt, '.runtime', 'sillyspec.db');
        const { ProgressManager } = await import('./progress.js');
        progressPm = new ProgressManager({ specDir: specBaseOfWt });
        activeChanges = new Set(progressPm.listChanges(this.cwd));
        try {
          const db = openDatabase(dbPath, { readOnly: true });
          try {
            const rows = db.prepare('SELECT c.name AS name, s.stage AS stage, s.status AS status FROM changes c LEFT JOIN stages s ON s.change_id = c.id').all();
            stageRowsByChange = new Map();
            for (const row of rows) {
              if (row && row.name) {
                if (!stageRowsByChange.has(String(row.name))) stageRowsByChange.set(String(row.name), []);
                stageRowsByChange.get(String(row.name)).push([String(row.stage || '?'), String(row.status || '')]);
              }
            }
          } finally { try { db.close() } catch { /* ignore */ } }
        } catch { /* 阶段行不可读 → 活跃变更一律按活跃处理（fail-closed，见 _classifyStaleWorktree） */ }
      } else {
        activeChanges = null;
        dbMissing = true;
      }
    } catch (e) {
      console.warn(`⚠️ doctor 进度库读取失败，孤儿分支的活跃态交叉核对不可用（保守不自动删）: ${e.message}`);
      activeChanges = null;
    }
    /** 活跃态/所有权/交付面快照读取器（分类与清理前复核共用；每次调用重新读库，不信缓存）。 */
    const readStaleContext = async () => {
      // 清理前复核须重读进度库（分类后现场可能变化）：DB 文件在场才打开，不建库
      let active = activeChanges; let stageRows = stageRowsByChange; let pm = progressPm; let missing = dbMissing; let selfSession = null
      try {
        if (existsSync(join(specBaseOfWt, '.runtime', 'sillyspec.db'))) {
          const { ProgressManager, resolveSessionIdentity } = await import('./progress.js')
          pm = pm || new ProgressManager({ specDir: specBaseOfWt })
          try { selfSession = resolveSessionIdentity({ cwd: this.cwd, warn: false }).session } catch { selfSession = null }
          active = new Set(pm.listChanges(this.cwd))
          const db = openDatabase(join(specBaseOfWt, '.runtime', 'sillyspec.db'), { readOnly: true });
          try {
            const rows = db.prepare('SELECT c.name AS name, s.stage AS stage, s.status AS status FROM changes c LEFT JOIN stages s ON s.change_id = c.id').all();
            stageRows = new Map();
            for (const row of rows) {
              if (row && row.name) {
                if (!stageRows.has(String(row.name))) stageRows.set(String(row.name), []);
                stageRows.get(String(row.name)).push([String(row.stage || '?'), String(row.status || '')]);
              }
            }
          } finally { try { db.close() } catch { /* ignore */ } }
          missing = false
        }
      } catch { /* 重读失败 → 沿用首次快照（首次也不可用时 active=null → fail-closed） */ }
      // r4 独立审查 P3-1：复核时进度库文件已消失 → 无法再证非活跃，显式 fail-closed（stale-unknown-active），不沿用首次快照
      if (!existsSync(join(specBaseOfWt, '.runtime', 'sillyspec.db'))) return { active: null, stageRows: null, pm: null, missing: true, selfSession: null }
      return { active, stageRows, pm, missing, selfSession }
    }

    // 1. 列出 git worktree list 中的条目
    let gitWorktreeList = [];
    try {
      const raw = git(this.cwd, ['worktree', 'list', '--porcelain'], { timeout: 30000 });
      const entries = raw.split(/\n\n/).filter(Boolean);
      for (const entry of entries) {
        const lines = entry.split('\n');
        const wtPath = lines.find(l => l.startsWith('worktree '))?.replace('worktree ', '');
        // git 2.20+ porcelain 在目录缺失时输出 `missing` 行；作为 existsSync 的权威交叉验证
        const missing = lines.some(l => l === 'missing');
        if (wtPath && wtPath !== this.cwd) { // 排除主工作区
          gitWorktreeList.push({ path: wtPath, missing, raw: entry });
        }
      }
    } catch {
      // git worktree 不可用，跳过
    }

    // 2. 列出 SillySpec meta 条目
    const metaEntries = this.list();
    const metaNames = new Set(metaEntries.map(m => m.changeName));

    // 3. 检查 git worktree list 中的孤儿条目
    // ⚠️ 只在 git 自己标记 missing 时自动 prune。目录不可见但 git 未标记 missing 的
    // 情况（平台模式/容器路径不一致、符号链接、Windows 路径格式、旧 git 无 missing 标记）
    // 只告警不自动 prune —— existsSync 在这些场景会误判，自动 prune 会杀死实际在用的
    // worktree（sillyspec-worktree-platform-mode-bug）。git 内部状态是 worktree 生命周期的
    // 权威来源，用它做 prune 前提可杜绝误杀。
    for (const wt of gitWorktreeList) {
      if (!existsSync(wt.path)) {
        const name = this._pathToChangeName(wt.path);
        if (changeName && name !== changeName) continue; // --change 过滤：仅扫指定 change
        if (wt.missing === true) {
          // git 明确标记目录缺失（git 2.20+）→ 真 orphan，prune 安全
          issues.push({ type: 'orphan-git-entry', name: name || wt.path, detail: `git worktree 标记 missing: ${wt.path}`, fixable: true });
          if (fix) {
            try { gitQuiet(this.cwd, ['worktree', 'prune'], { timeout: 30000 }); fixed.push(`pruned orphan: ${wt.path}`); } catch { unfixable.push(`prune failed for: ${wt.path}`); }
          }
        } else {
          // 目录不可见但 git 未标记 missing → 可能 existsSync 误判，保守不自动 prune
          issues.push({ type: 'orphan-git-entry', name: name || wt.path,
            detail: `git worktree 引用 ${wt.path} 目录不可见但 git 未标记 missing——可能路径/权限导致误判，未自动 prune（避免误杀在用的 worktree）。确认废弃后手动: git worktree prune`,
            fixable: false });
        }
      }
    }

    // 4. 扫描 worktreeBase 目录，检查幽灵目录和孤儿 meta
    if (existsSync(this.worktreeBase)) {
      const entries = readdirSync(this.worktreeBase, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const name = entry.name;
        if (changeName && name !== changeName) continue; // --change 过滤：仅扫指定 change
        const dirPath = join(this.worktreeBase, name);
        const hasMeta = existsSync(join(dirPath, META_FILE));
        const meta = hasMeta ? this.getMeta(name) : null;

        // deps 依赖状态检查（change 2026-06-28-worktree-deps-provision / 2026-08-05-tooling-feedback-fixes）
        // 复用 checkDepsFreshness（H1，worktree-deps.js），优先级 failed→missing→stale→main-drift→fresh。
        // 放宽原 909 in-place-fallback 守卫：in-place 也跑（main-drift/stale/failed 对它同样有意义，
        // 真 in-place 的 wtPath===主仓→wtHash===mainHash→不会误报 main-drift，仅 failed/stale 有意义）。
        // fix 时 _doctorReprovision 自行判断是否解链（in-place 不解链，仅 install）。
        // 归档态前置闸（坑 doctor-reprovision-archived-change，2026-08-21 实证：已归档变更的
        // worktree 被 doctor 当活跃任务 re-provision——给死目录装依赖）。归档判定（changes/archive/
        // 实体 或 进度库 status='archived'）命中 → 跳过供给，fix 时走 cleanup（其内建
        // hasUnappliedChanges 护栏仍在，未落仓内容照样拒删）。
        if (meta && meta.worktreePath && existsSync(meta.worktreePath)) {
          const isArchivedChange = existsSync(join(this.cwd, '.sillyspec', 'changes', 'archive', name))
            || this._isChangeArchivedInDb(name);
          if (isArchivedChange) {
            issues.push({ type: 'worktree-archived-change', name, fixable: meta.mode !== 'native-worktree',
              detail: `变更 ${name} 已归档但 worktree 残留——不供给依赖（死目录），建议清理（cleanup 内建未落仓护栏）` });
            if (fix && meta.mode !== 'native-worktree') {
              try {
                const r = this.cleanup(name);
                if (r.result === 'cleaned' || r.result === 'force-cleaned') {
                  fixed.push(`cleaned archived-change worktree: ${name}`);
                } else if (r.result === 'blocked') {
                  unfixable.push(`cleanup blocked (archived change 有未落仓内容): ${name} — 先 apply/commit 再清`);
                } else {
                  unfixable.push(`cleanup skipped (archived change): ${name}`);
                }
              } catch { unfixable.push(`cleanup failed (archived change): ${name}`); }
            }
          } else {
          const wtPath = meta.worktreePath;
          const fresh = checkDepsFreshness(meta, wtPath, this.cwd);
          const issueTypeByStatus = {
            failed: 'deps-failed',
            missing: 'deps-missing',
            stale: 'deps-stale',
            'main-drift': 'deps-main-drift',
          };
          const issueType = issueTypeByStatus[fresh.status] || null;
          if (issueType) {
            issues.push({ type: issueType, name, detail: fresh.detail, fixable: true });
            if (fix) {
              // relinkFirst：missing/failed 多为 junction 丢失/上次供给失败——link 优先重建；
              // stale/main-drift 是依赖真变了——force 重装
              const r = this._doctorReprovision(name, wtPath, { relinkFirst: issueType === 'deps-missing' || issueType === 'deps-failed' });
              (r.ok ? fixed : unfixable).push(r.msg);
            }
          }
          // editable install 越界检查（坑 worktree-editable-install-escape，2026-08-25 实证
          // gen:types 坑）：worktree venv 的 editable install 指向 worktree 外（主仓）时，
          // gen:types/后端命令/pytest 静默加载旧代码零报错——此前靠模块文档人工记忆，内建检查化。
          // fixable:false（重装决策留给用户：uv sync / pip install -e . 需按项目方式选）。
          try {
            const escapes = detectEditableInstallEscape(wtPath);
            if (escapes.length > 0) {
              issues.push({ type: 'editable-install-escape', name, fixable: false,
                detail: `worktree venv 含 ${escapes.length} 个 editable install 指向 worktree 外（${escapes.slice(0, 5).map(e => `${e.pkg}→${e.target}`).join(', ')}${escapes.length > 5 ? ' 等' : ''}）——生成链/后端命令会静默加载 worktree 外旧代码。轻量出口：跑生成链前设 PYTHONPATH=<worktree>/<项目源码根>（PYTHONPATH 优先于 .pth）；彻底修复：worktree 内重装（uv sync / uv pip install -e .）` });
            }
          } catch { /* 探测失败不阻断 doctor */ }
          }
        }

        // meta 存在但 worktree 目录不存在
        if (meta && meta.worktreePath && !existsSync(meta.worktreePath)) {
          issues.push({ type: 'meta-no-dir', name, detail: `meta 存在但 worktree 目录不存在: ${meta.worktreePath}`, fixable: true });
          if (fix) {
            try { rmSync(dirPath, { recursive: true, force: true }); fixed.push(`cleaned orphan meta: ${name}`); } catch { unfixable.push(`cleanup failed for: ${name}`); }
          }
        }

        // worktree 目录存在但 meta 不存在（幽灵目录）
        if (!hasMeta && existsSync(dirPath)) {
          // 可能是 in-place 模式的 meta-only 目录，或者真正的幽灵
          const files = readdirSync(dirPath);
          if (files.length === 0 || (files.length === 1 && files[0] === META_FILE)) {
            issues.push({ type: 'ghost-dir', name, detail: `空目录/幽灵目录: ${dirPath}`, fixable: true });
            if (fix) {
              // 安全删除（坑 ghost-dir-junction-pierce）：统一先解 node_modules junction 再删
              try { safeRemoveWorktreeDir(dirPath); fixed.push(`removed ghost dir: ${name}`); } catch (e) { unfixable.push(`remove failed for: ${name} (${e.message.slice(0, 120)})`); }
            }
          } else {
            // junction 侦测（坑 ghost-dir-junction-pierce）：无 meta 的含文件目录不自动删（内容
            // 不明，fixable:false 交人工裁决），但必须警示穿透风险 + 给安全手动指引——人工
            // rm -rf（Git Bash coreutils 跟随 junction）会删主仓 node_modules。
            const junctionHits = [];
            for (const cand of [join(dirPath, 'node_modules'), ...files.filter(f => !f.startsWith('.')).slice(0, 20).map(f => join(dirPath, f, 'node_modules'))]) {
              try { if (lstatSync(cand).isSymbolicLink()) junctionHits.push(relative(dirPath, cand) || '(root)') } catch {}
            }
            const junctionNote = junctionHits.length > 0
              ? ` ⚠️ 含 node_modules junction（${junctionHits.join(', ')}）——手动删除前必须先解链（cmd /c rmdir "<目录>\\<相对路径>"），直接 rm -rf 会穿透删除主仓 node_modules；解链后删除目录或跑 sillyspec worktree doctor --fix`
              : '';
            issues.push({ type: 'ghost-dir-with-files', name, detail: `目录存在但无 meta.json: ${dirPath} (含 ${files.length} 文件)${junctionNote}`, fixable: false });
          }
        }

        // 检查过期 worktree（活跃度判定，r4 D-022@v1 全量：stale-active / stale-unknown-active /
        // stale-owned-by-other / stale-delivered-unapplied / stale-dirty / stale-unapplied-commits / stale）
        if (meta && meta.createdAt) {
          const ageMs = Date.now() - new Date(meta.createdAt).getTime();
          const ageHours = ageMs / (1000 * 60 * 60);
          if (ageHours > staleHours) {
            const ctx0 = await readStaleContext();
            const cls = this._classifyStaleWorktree(name, meta, { ...ctx0, staleHours, ageHours, specBase: specBaseOfWt });
            issues.push({ type: cls.type, name, detail: cls.detail, fixable: cls.fixable });
            if (fix && cls.fixable) {
              // 清理前现场复核（r4 D-022@v1）：禁止只依赖创建时间——重新读 meta（含 createdAt 重算阈值、
              // worktreePath/mode/branch 与首次一致性）/目录/git worktree 注册/进度库活跃态/所有权/交付面，
              // 任一变化即放弃清理并留痕；cleanup() 内建 hasUnappliedChanges 护栏为第二道闸。
              // r4 独立审查 P2-1：复核须用 metaNow.createdAt 重算 ageHours（分类后他人 cleanup+create 重建的
              // 同名新树不得被旧快照的创建时间带走）；P3-2：git 注册条目须仍在。
              const metaNow = this.getMeta(name);
              const dirNow = metaNow && metaNow.worktreePath ? existsSync(metaNow.worktreePath) : false;
              let registeredNow = false;
              try {
                // gitHelper 默认 trim：末条目的 branch 行无尾随换行，按行锚定正则匹配（不依赖 \n）
                const listed = String(gitQuiet(this.cwd, ['worktree', 'list', '--porcelain'], { timeout: 30000 }) || '')
                const branchNeedle = String(metaNow.branch || `sillyspec/${name}`).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                registeredNow = new RegExp(`^branch refs/heads/${branchNeedle}$`, 'm').test(listed)
              } catch { registeredNow = false }
              const ageHoursNow = metaNow && metaNow.createdAt ? (Date.now() - new Date(metaNow.createdAt).getTime()) / (1000 * 60 * 60) : NaN;
              const sameIdentity = !!metaNow && !!meta && metaNow.worktreePath === meta.worktreePath && metaNow.mode === meta.mode && metaNow.branch === meta.branch;
              const ctx1 = await readStaleContext();
              const recheck = (!metaNow || !dirNow) ? { type: 'gone', fixable: false } : this._classifyStaleWorktree(name, metaNow, { ...ctx1, staleHours, ageHours: Number.isFinite(ageHoursNow) ? ageHoursNow : ageHours, specBase: specBaseOfWt });
              let why = null;
              if (!metaNow) why = 'meta 已消失';
              else if (!dirNow) why = 'worktree 目录已消失';
              else if (metaNow.mode !== 'in-place-fallback' && !registeredNow) why = 'git worktree 注册条目已不在';
              else if (!sameIdentity) why = 'meta 身份变化（worktreePath/mode/branch）';
              else if (!(ageHoursNow > staleHours)) why = `创建时间已变化（${Number.isFinite(ageHoursNow) ? Math.round(ageHoursNow) : '?'}h ≤ ${staleHours}h）`;
              else if (recheck.type !== 'stale' || !recheck.fixable) why = `现场变化为 ${recheck.type}`;
              if (why) {
                unfixable.push(`cleanup skipped (stale recheck): ${name}（${why}）`);
              } else {
              try {
                const result = this.cleanup(name);
                if (result.result === 'cleaned' || result.result === 'force-cleaned') {
                  fixed.push(`cleaned stale: ${name}`);
                } else if (result.result === 'blocked') {
                  // 交付路径分流（task-08）：受管子包未集成指路目标分支预检，不出普通 apply 误导
                  const _mh = this._managedChildCleanupHint(name);
                  console.error(_mh
                    ? `🚫 拒绝清理过期 worktree ${name}: ${_mh}`
                    : `🚫 拒绝清理过期 worktree ${name}: 有未落主仓交付变更，请先 sillyspec worktree apply ${name} 或 commit 到分支，再重试 doctor --fix`);
                  unfixable.push(_mh ? `cleanup blocked: ${name}（受管子包未集成到集成分支）` : `cleanup blocked: ${name}（有未落主仓交付变更）`);
                } else {
                  unfixable.push(`cleanup skipped: ${name}`);
                }
              } catch { unfixable.push(`cleanup failed: ${name}`); }
              }
            }
          }
        }
      }
    }

    // 5. 检查 SillySpec 分支残留（活跃变更交叉核对，见方法头 activeChanges 注释）
    try {
      // QUAL-01 收口：裸 execFileSync → git-helper git（原调用点未传 timeout，统一入口默认 5s 足够 branch --list）
      const branches = git(this.cwd, ['branch', '--list', `${BRANCH_PREFIX}*`]);
      if (branches) {
        for (const line of branches.split('\n').filter(Boolean)) {
          const branch = line.replace(/^\*?\s+/, '').trim();
          const name = branch.replace(BRANCH_PREFIX, '');
          if (changeName && name !== changeName) continue; // --change 过滤：仅扫指定 change
          if (!metaNames.has(name)) {
            if (activeChanges && activeChanges.has(name)) {
              // 变更仍注册活跃：分支大概率是并行会话在用（或 apply 后被 review 引用审计保护保留）
              // ——数据源不一致的正解是保留 + 人工确认，不是删
              issues.push({ type: 'active-branch', name, fixable: false,
                detail: `分支 ${branch} 无本地 meta，但变更 "${name}" 在进度库仍注册为活跃（并行会话在跑 / meta 已清分支在用）——保留。确认废弃后：先归档/结束该变更，或手动 git branch -D ${branch}` });
              continue;
            }
            if (activeChanges === null) {
              // 无法核对活跃态（读失败 或 无进度库）：保守不自动删（宁可漏删不可误删——
              // 坑 worktree-user-branch-conflict：无库时该分支可能是用户自建的，无凭据区分）
              const why = dbMissing ? '无进度库，无法区分孤儿与用户自建分支' : '进度库不可读，无法交叉核对活跃态'
              issues.push({ type: 'orphan-branch', name, fixable: false,
                detail: `分支疑似残留（无对应 meta，且${why}）: ${branch}——保守不自动删，人工确认后 git branch -D ${branch}` });
              continue;
            }
            // review 锚点复核（坑 worktree-user-branch-conflict）：分支上有 task review base/head
            // 引用的 commit → 审计链在用，不自动删（与 cleanup 的分支删除审计保护同口径）
            let reviewRefs = [];
            try { reviewRefs = this._branchReviewReferences(branch); } catch { reviewRefs = [] }
            if (reviewRefs.length > 0) {
              issues.push({ type: 'orphan-branch', name, fixable: false,
                detail: `分支无对应 meta 但被 ${reviewRefs.length} 个 task review.json 的 base/head 引用（审计锚点）——保留。确要删除：先归档/迁移审计引用，或手动 git branch -D ${branch}` });
              continue;
            }
            issues.push({ type: 'orphan-branch', name, detail: `分支残留（无对应 meta，且非活跃变更）: ${branch}`, fixable: true });
            if (fix) {
              try { gitQuiet(this.cwd, ['branch', '-D', branch]); fixed.push(`deleted orphan branch: ${branch}`); } catch { unfixable.push(`branch delete failed: ${branch}`); }
            }
          }
        }
      }
    } catch {}

    return { issues, fixed, unfixable };
  }

  /**
   * 过期 worktree 活跃度分类（r4 D-022@v1，2026-12-18 P3 联调返修；doctor 的 issues 报告与 --fix
   * 清理前复核共用同一函数，每次调用按传入 ctx 重新读进度库/所有权/交付面，不信创建时间）。
   *
   * 判定序（命中即返回，fixable 一律 false 除末位普通 stale）：
   *   1. native-worktree            → stale（外部环境，不可自动清理）
   *   2. ctx.active === null        → stale-unknown-active（进度库缺失/不可读：无法区分孤儿与在用，
   *                                   与孤儿分支保守口径一致；此前降级为「无 in-progress」仍可清理）
   *   3. 变更 ∈ 活跃注册表 且 任一阶段状态 ∉ {completed}（或阶段行不可读）→ stale-active
   *                                   （in-progress/revising/waiting/pending/blocked/failed/stale 全量；
   *                                   此前只认 in-progress，execute --reopen 返修树被 --fix 误删）
   *   4. 他人活跃所有权（assertChangeOwnership → blocked-active-owner）→ stale-owned-by-other
   *   5. delivered 且父账本无同轮次 integrated → stale-delivered-unapplied
   *   6. 工作区含未提交交付面改动   → stale-dirty
   *   7. hasUnappliedChanges.hasChanges（已提交未落仓 / 判定失败保守）→ stale-unapplied-commits
   *   8. 其余                        → stale（fixable:true，仍受清理前现场复核与 cleanup 护栏约束）
   * @param {string} name 变更名
   * @param {object} meta worktree meta
   * @param {{ active: Set<string>|null, stageRows: Map<string, string[][]>|null, pm: object|null, missing: boolean, staleHours: number, ageHours: number, specBase: string }} ctx
   * @returns {{ type: string, fixable: boolean, detail: string }}
   */
  _classifyStaleWorktree(name, meta, ctx) {
    const age = `worktree 已存在 ${Math.round(ctx.ageHours)} 小时（超过 ${ctx.staleHours}h 阈值）`;
    if (meta.mode === 'native-worktree') {
      return { type: 'stale', fixable: false, detail: `${age}（native-worktree 外部环境，不可自动清理）` };
    }
    if (ctx.active === null || ctx.missing) {
      // 交付路径分流（task-08 / task-12 复核补全）：受管子包未集成时「人工确认后 cleanup」指引会误导——改为指路目标分支交付
      const _mh = this._managedChildCleanupHint(name)
      return { type: 'stale-unknown-active', fixable: false, detail: _mh ? `${age}，且进度库缺失/不可读——${_mh}` : `${age}，且进度库缺失/不可读——无法区分孤儿与在用，保守不自动清理（人工确认后 sillyspec worktree cleanup ${name}）` };
    }
    if (ctx.active.has(name)) {
      const rows = Array.isArray(ctx.stageRows?.get(name)) ? ctx.stageRows.get(name) : null;
      if (!rows || rows.length === 0) {
        return { type: 'stale-active', fixable: false, detail: `${age}，但变更 ${name} 在进度库活跃且阶段状态不可读，判定活跃不自动清理` };
      }
      const live = rows.filter(([, st]) => String(st || '').toLowerCase() !== 'completed');
      if (live.length > 0) {
        return { type: 'stale-active', fixable: false, detail: `${age}，但变更 ${name} 在进度库处于活跃阶段（${live.map(([s, st]) => `${s}=${st}`).join('，')}），判定活跃不自动清理` };
      }
    }
    if (ctx.pm && typeof ctx.pm.assertChangeOwnership === 'function') {
      try {
        const own = ctx.pm.assertChangeOwnership(this.cwd, name, { selfSession: ctx.selfSession || null, nowMs: Date.now() });
        if (!own.allowed && own.action === 'blocked-active-owner') {
          return { type: 'stale-owned-by-other', fixable: false, detail: `${age}，但变更 ${name} 被其他会话持有（owner: ${own.owner}，最后活跃: ${own.lastActive || '未知'}，活跃窗口 ${Math.round(own.heartbeatMs / 60000)} 分钟），不自动清理` };
        }
      } catch { /* 所有权判定不可用 → 不因判定失败放行清理，继续后续交付面判定（由未落仓/脏面兜底） */ }
    }
    try {
      const ownPath = join(ctx.specBase, 'changes', name, 'master-ownership.json');
      if (existsSync(ownPath)) {
        const own = JSON.parse(String(readFileSync(ownPath, 'utf8')).replace(/^﻿/, ''));
        if (own && own.roundState === 'delivered') {
          const mbPath = join(ctx.specBase, 'changes', String(own.parentId || ''), 'master-branch.json');
          let integrated = false;
          if (existsSync(mbPath)) {
            const mbj = JSON.parse(String(readFileSync(mbPath, 'utf8')).replace(/^﻿/, ''));
            integrated = (Array.isArray(mbj?.branches) ? mbj.branches : []).some((b) => Array.isArray(b?.integrated) && b.integrated.some((i) => i && i.childId === own.childId && i.deliveryRoundId === own.deliveryRoundId));
          }
          if (!integrated) {
            return { type: 'stale-delivered-unapplied', fixable: false, detail: `${age}，且受管子包 ${name} 已 delivered 但父账本无同轮次 integrated 记录（未 apply），不可自动清理` };
          }
        }
      }
    } catch { /* 归属/账本不可读 → 继续后续脏面检测（保守） */ }
    let dirty = false;
    let wtStatus = null;
    try {
      wtStatus = gitQuiet(meta.worktreePath, ['status', '--porcelain'], { timeout: 30000 });
      if (typeof wtStatus === 'string') {
        dirty = wtStatus.split('\n').filter(Boolean)
          .map((l) => l.slice(3).split(' -> ').pop())
          .some((f) => f && classifyDeliverablePath(f) === 'deliverable');
      }
    } catch { dirty = true; /* status 失败 → 不判干净（r4：此前不判脏=放行，现保守视为有改动） */ }
    if (typeof wtStatus !== 'string') dirty = true; // gitQuiet 失败返回 null 不抛：状态不可读同样保守视为有改动（r4 独立审查 P3-8）
    if (dirty) {
      return { type: 'stale-dirty', fixable: false, detail: `${age}，且工作区含未提交交付面改动（或状态不可读），不可自动清理` };
    }
    try {
      const unapplied = this.hasUnappliedChanges(name);
      if (unapplied.hasChanges) {
        return { type: 'stale-unapplied-commits', fixable: false, detail: `${age}，且分支含未落主仓/集成分支的提交（${unapplied.reason || 'hasUnappliedChanges'}），不可自动清理` };
      }
    } catch { return { type: 'stale-unapplied-commits', fixable: false, detail: `${age}，且未落仓判定失败（保守视为有未落仓提交），不可自动清理` }; }
    return { type: 'stale', fixable: true, detail: age };
  }

  /**
   * 检查 worktree 是否有尚未落到主工作区的交付变更。
   *
   * 语义：worktree 相对 baseline 的交付变更（tracked + untracked，排除 .sillyspec//meta.json）里，
   * 哪些还没 byte-identical 出现在主工作区 HEAD。全部已在 main HEAD（含 cherry-pick/rebase/merge/apply
   * 落地）→ hasChanges:false（调用方可安全 cleanup）；否则 hasChanges:true（保留 worktree）。
   * 检测失败/拿不准 → 保守 hasChanges:true（防误删未落代码）。
   * @param {string} changeName
   * @returns {{ hasChanges: boolean, changedFiles: string[], reason?: string }}
   */
  /** 受管子包清理提示（2026-12-18-master-worktree-delivery-routing task-08 / D-004@v1）：lane=integration_branch 且未集成 → 指路
   *  目标分支预检/正式交付；defect → 异常文案；ordinary / bootstrap_direct / 已集成 → null（走原文案）。同步纯读，异常回 null。 */
  _managedChildCleanupHint(name) {
    try {
      const specBase = resolveRoutingSpecBase({ cwd: this.cwd });
      const r = resolveDeliveryRouting({ specBase, cwd: this.cwd, changeName: name });
      if (r.lane === DELIVERY_LANE.DEFECT) return `受管关系/交付目标账本异常（${r.defects.join('、')}）——禁止清理，人工核实 master-ownership.json 与父包账本`;
      if (r.lane !== DELIVERY_LANE.INTEGRATION_BRANCH || r.alreadyIntegrated) return null;
      return r.readyForApply
        ? `受管子包 ${r.childId} 尚未集成到 ${r.targetBranch?.name}（轮次 ${r.deliveryRoundId}），禁止清理；先 sillyspec worktree apply ${name} --target-branch ${r.targetBranch.name} --repo ${r.targetBranch.repo} --expect-tip ${r.targetBranch.tip} --expect-round ${r.deliveryRoundId} --check-only --json 预检，通过后正式交付`
        : `受管子包 ${r.childId} 轮次 roundState=${r.roundState ?? 'none'} 未签发/已失效，尚未集成到 ${r.targetBranch?.name || '集成分支'}，禁止清理；先完成 run execute --done 由父包签发轮次`;
    } catch { return null }
  }

  hasUnappliedChanges(changeName) {
    const name = validateChangeName(changeName);
    const meta = this.getMeta(name);
    if (!meta) {
      // meta 缺失（写坏/误删）→ 无法定位与判定交付，与「目录不存在」同款保守保留（对齐 create()
      // 幽灵分支的 fail-closed）。旧版返回 hasChanges:false 使 cleanup 跳过未落仓护栏直接
      // worktree remove --force——可删未提交代码（2026-09-11 审查 P1）
      return { hasChanges: true, changedFiles: [], reason: 'no meta (conservative keep)' };
    }

    const worktreePath = meta.worktreePath;
    if (!worktreePath || !existsSync(worktreePath)) {
      // 目录不存在：无法判定是否有未落代码——分支可能有已 commit 但未 apply 的交付（execute 批量完成
      // cleanup 删分支 ref 盲区，memory execute-batch-cleanup-deletes-branch-recovery）。保守保留
      // （hasChanges:true），防 cleanup 误删分支让 commit 变 dangling。目录真丢时用户 --force 强清。
      return { hasChanges: true, changedFiles: [], reason: 'worktree dir not found (conservative keep)' };
    }

    // in-place 模式没有隔离目录，不算有未 apply 的变更
    if (meta.mode === 'in-place-fallback') {
      return { hasChanges: false, changedFiles: [], reason: 'in-place mode' };
    }
    // native-worktree 是用户外部隔离环境，不纳入"未应用"判定（与 execute 完成路径一致）
    if (meta.mode === 'native-worktree') {
      return { hasChanges: false, changedFiles: [], reason: 'native-worktree (external)' };
    }

    const diffBase = meta.baselineCommit || meta.baseHash;
    if (!diffBase) {
      // 有 meta 但缺 diff 起点：无法判定是否有未落代码，保守保留（防 cleanup 删分支）
      return { hasChanges: true, changedFiles: [], reason: 'no diff base (conservative keep)' };
    }

    const isDeliverable = f => Boolean(f) && classifyDeliverablePath(f) === 'deliverable';
    const isDeliverablePath = isDeliverable;

    // 集成分支已 apply 短路（D-005@v1③）：受管子包 delivered 且父账本 integrated[] 同轮次在场 → 已落地集成分支，可安全回收
    try {
      const specBaseForOwn = dirname(dirname(this.worktreeBase));
      const ownPath = join(specBaseForOwn, 'changes', name, 'master-ownership.json');
      if (existsSync(ownPath)) {
        const own = JSON.parse(String(readFileSync(ownPath, 'utf8')).replace(/^﻿/, ''));
        if (own && own.roundState === 'delivered') {
          const mbPath = join(specBaseForOwn, 'changes', String(own.parentId || ''), 'master-branch.json');
          if (existsSync(mbPath)) {
            const mbj = JSON.parse(String(readFileSync(mbPath, 'utf8')).replace(/^﻿/, ''));
            const hitBranch = (Array.isArray(mbj?.branches) ? mbj.branches : []).find((b) => Array.isArray(b?.integrated) && b.integrated.some((i) => i && i.childId === own.childId && i.deliveryRoundId === own.deliveryRoundId));
            if (hitBranch) {
              return { hasChanges: false, changedFiles: [], reason: `integrated to ${hitBranch.name || `sillyspec/master/${own.parentId}`}` };
            }
          }
        }
      }
    } catch { /* 读失败回落原逐字节/可达性判定（保守保留） */ }

    // 合并可达性短路（坑 cleanup-merged-branch-byte-false-positive，2026-08-23 实证：分支已
    // merge 进主仓后主仓后续提交又改了同一批文件——下方逐字节判定必然不等 → 误报「未落地」
    // 拦 cleanup 要 --force，用户只能 git branch --merged 自证。历史可达性才是「交付已进主仓」
    // 的权威口径：分支 tip 是主仓 HEAD 的祖先 ⟺ diffBase..tip 的全部交付已在主仓历史里，后续
    // 演进不改写这一事实）。四条件全真才短路，任一拿不准（ref 已删/漂移/git 失败）落回原逐字节
    // 逻辑 fail-open，cherry-pick 落地（tip 非祖先）同样走原路径——零回归。
    try {
      const branch = meta.branch;
      if (branch) {
        const tip = gitQuiet(this.cwd, ['rev-parse', '--verify', branch]);
        const wtHead = gitQuiet(worktreePath, ['rev-parse', 'HEAD']);
        // 条件②③：worktree HEAD 就是分支 tip（无漂移/未删），且工作区无未 commit/未 track 的
        // 交付改动（那些不在祖先可达性内，须走逐字节路径逐个核对）
        if (tip && wtHead && tip === wtHead) {
          const wtStatus = gitQuiet(worktreePath, ['status', '--porcelain'], { timeout: 30000 });
          if (wtStatus !== null) {
            const deliverableDirty = wtStatus.split('\n').filter(Boolean)
              .map(l => l.slice(3).split(' -> ').pop())
              .some(isDeliverablePath);
            if (!deliverableDirty) {
              // 条件④：merge-base(branch, HEAD) === tip ⟺ tip 是 HEAD 祖先（不用 --is-ancestor：
              // gitQuiet 把 exit 1「非祖先」与真失败都归 null 无法区分；merge-base 恒 exit 0，
              // 输出等于 tip 即祖先，ref 失败返回 null 自然落回原逻辑）
              const mb = gitQuiet(this.cwd, ['merge-base', branch, 'HEAD']);
              if (mb === tip) {
                return { hasChanges: false, changedFiles: [], reason: `branch fully merged into main HEAD (tip ${tip.slice(0, 8)} is ancestor; post-merge main edits are later history)` };
              }
            }
          }
        }
      }
    } catch { /* 可达性判定异常 → 落回原逐字节逻辑（fail-open） */ }

    try {
      // 1) 候选交付变更（worktree 工作区相对 diffBase）。--no-renames：rename 退化成 D+A，两侧文件都进集
      const trackedRaw = gitQuiet(worktreePath, ['diff', '--no-renames', '--name-only', diffBase], { timeout: 30000 });
      const untrackedRaw = gitQuiet(worktreePath, ['ls-files', '--others', '--exclude-standard'], { timeout: 30000 });
      // git 检测失败（返回 null，如 worktree .git 半坏/目录部分删除）→ 不能当"无改动"，保守保留。
      // 只有 git 成功返回空才判"真无改动"（可安全清理）。
      if (trackedRaw === null || untrackedRaw === null) {
        return { hasChanges: true, changedFiles: [], reason: `git detection failed (conservative keep): tracked=${trackedRaw === null ? 'null' : 'ok'} untracked=${untrackedRaw === null ? 'null' : 'ok'}` };
      }
      const tracked = trackedRaw.split('\n').filter(Boolean).filter(isDeliverable);
      const untracked = untrackedRaw.split('\n').filter(Boolean).filter(isDeliverable);

      if (tracked.length === 0 && untracked.length === 0) {
        return { hasChanges: false, changedFiles: [], reason: 'no changes in worktree' };
      }

      // 2) 候选集中尚未落到主工作区 HEAD 的子集
      const pending = this._changesAlreadyOnMain(worktreePath, tracked, untracked, diffBase);
      // 3) main 工作区副本降噪层（坑 unapplied-false-positive-workspace-copy，2026-08-21 实证：
      // apply 后 main 工作区有逐字节一致副本但未 commit → HEAD-only 判定报「未落仓」虚警拦
      // doctor）。原注释「不查 main 工作区未提交副本（防误删）」的保护意图是内容未落地——
      // 逐字节一致时内容确已落地（删 worktree 无损），仅逐字节不同的才保守保留。
      const pendingAfterWs = pending.filter(f => {
        try {
          const mainCopy = join(this.cwd, f);
          if (!existsSync(mainCopy)) return true; // main 工作区无副本 → 仍算未落仓
          const wtCopy = join(worktreePath, f);
          if (!existsSync(wtCopy)) return true; // worktree 侧是删除态、main 侧却在 → 内容分叉，保留
          const a = readFileSync(wtCopy); const b = readFileSync(mainCopy);
          return !(a.length === b.length && a.equals(b)); // 逐字节一致 → 已落地（剔除）
        } catch { return true }
      })
      if (pendingAfterWs.length === 0) {
        return { hasChanges: false, changedFiles: [], reason: 'all changes already on main (HEAD or identical workspace copy)' };
      }
      return { hasChanges: true, changedFiles: pendingAfterWs };
    } catch (e) {
      // 检测失败时保守处理：视为有变更，保留 worktree
      return { hasChanges: true, changedFiles: [], reason: `check failed: ${e.message}` };
    }
  }

  /**
   * 判定候选变更里哪些还没到主工作区 HEAD。
   * - tracked：`git -C worktree diff --no-renames --name-only <mainHead> -- <files>`，
   *   比较 worktree 工作区（含未提交）vs main HEAD，限定到候选集；空 = 已在 main HEAD。
   * - untracked：worktree `hash-object`（默认带 filter，与 tree blob 同口径）vs main `ls-tree HEAD` blob；
   *   不等 = 该新文件未在 main HEAD。HEAD-only，不查 main 工作区未提交副本（防误删）。
   * 三种 mode 共享主 repo 对象库，mainHead 可在 worktree cwd 解析。
   * @private
   * @param {string} worktreePath
   * @param {string[]} trackedFiles
   * @param {string[]} untrackedFiles
   * @returns {string[]} 尚未落到 main HEAD 的文件
   */
  _changesAlreadyOnMain(worktreePath, trackedFiles, untrackedFiles, diffBase = null) {
    const mainHead = git(this.cwd, ['rev-parse', 'HEAD']); // 失败即抛 → 外层 catch fail-safe
    let pending = [];

    if (trackedFiles.length > 0) {
      const diverged = (gitQuiet(worktreePath,
        ['diff', '--no-renames', '--name-only', mainHead, '--', ...trackedFiles], { timeout: 30000 }) || '')
        .split('\n').filter(Boolean);
      pending.push(...diverged);
    }

    if (untrackedFiles.length > 0) {
      // hash-object 按 argv 顺序逐行输出 blob hash；某文件不存在则整批失败 → 该批各行为空串
      // （视为未应用，保守保留——与旧整命令失败语义一致，只是失败面从全量缩小到单批）。
      // 终批-①：argv 分批（批次间行序拼接保持与 untrackedFiles 的索引对齐）。
      const wtHashes = []
      for (const batch of _chunkPathsPrivate(untrackedFiles)) {
        const out = gitQuiet(worktreePath, ['hash-object', '--', ...batch], { timeout: 30000 }) || ''
        wtHashes.push(...out.split('\n'))
      }
      const mainBlobs = this._lsTreeBlobs(this.cwd, 'HEAD', untrackedFiles);
      for (let i = 0; i < untrackedFiles.length; i++) {
        // wtHashes[i] 缺失（命令失败/行数不齐）→ 视为未应用，保守保留
        if (wtHashes[i] !== (mainBlobs.get(untrackedFiles[i]) ?? null)) {
          pending.push(untrackedFiles[i]);
        }
      }
    }

    pending = [...new Set(pending)];

    // 合并感知包含剔除（ql-20260921-009 ②）：pending 文件（≠主仓 HEAD）与主仓**当前工作区**
    // 内容逐个只读三方合并测试——worktree delta 已全在主仓（差异=并行增量，如三方合并落地后
    // 形态）→ 视为已落地剔除。字节等值口径对该形态恒误拦（2026-09-21 batch2 归档实证），
    // 分支非 merge 落地时上方可达性短路也不命中。冲突/异常 fail-safe 不剔。
    if (diffBase && pending.length > 0) {
      const contained = detectDeliverableContained(
        { projectRoot: this.cwd, worktreePath, baseRef: diffBase },
        pending,
      );
      if (contained.length > 0) {
        const containedSet = new Set(contained);
        pending = pending.filter(f => !containedSet.has(f));
      }
    }

    return pending;
  }

  /**
   * 一次 `git ls-tree <treeish> -- <files>` → Map<path, blobHash>（仅 tree 中存在者）。
   * 与 worktree-apply.js 的 getBlobHashMap 同逻辑；此处内联私有，避免反向 import 循环依赖。
   * @private
   * @param {string} cwd
   * @param {string} treeish
   * @param {string[]} files
   * @returns {Map<string, string>}
   */
  _lsTreeBlobs(cwd, treeish, files) {
    const map = new Map();
    if (!files || files.length === 0) return map; // 空 pathspec 会列整棵树，必须拦
    // 终批-①：argv 分批（worktree-apply.js 的 chunkPaths 同逻辑内联——那边 import 本文件，
    // 反向 import 会成环；两处口径须同步演化）
    for (const batch of _chunkPathsPrivate(files)) {
      const raw = gitQuiet(cwd, ['ls-tree', treeish, '--', ...batch]);
      if (!raw) continue;
      for (const line of raw.split('\n')) {
        if (!line) continue;
        const tab = line.indexOf('\t');
        if (tab === -1) continue;
        const hash = line.slice(0, tab).split(' ')[2]; // "<mode> <type> <hash>"
        if (hash) map.set(line.slice(tab + 1), hash);
      }
    }
    return map;
  }

  /**
   * DB 终态探测（坑 doctor-reprovision-archived-change）：changes 表 status='archived'
   * （归档收尾）或 'deleted'（change-delete 删除，2026-08-30）——两种终态的 worktree 都是
   * 死目录，doctor 一致跳过供给、fix 走 cleanup。
   * 只读直查（node:sqlite）——doctor 是同步方法，惰性动态 import 不可用；DB 不存在/无行/
   * 读失败 → false（保守退回普通 deps 供给路径）。
   * @param {string} name
   * @returns {boolean}
   */
  _isChangeArchivedInDb(name) {
    try {
      const dbPath = join(this.cwd, '.sillyspec', '.runtime', 'sillyspec.db');
      if (!existsSync(dbPath)) return false;
      const db = openDatabase(dbPath, { readOnly: true });
      try {
        const row = db.prepare('SELECT status FROM changes WHERE name = ?').get(name);
        return row?.status === 'archived' || row?.status === 'deleted';
      } finally { try { db.close() } catch {} }
    } catch { return false }
  }

  /**
   * 从 worktree 路径反推 changeName
   * @private
   */
  _pathToChangeName(wtPath) {
    try {
      const resolved = resolve(wtPath);
      const baseResolved = resolve(this.worktreeBase);
      // 用 path.relative 比 startsWith(base + sep) 更稳：
      // - 自动用当前平台分隔符比较（Windows 上 resolve 返回反斜杠，硬编码 '/' 恒 false）
      // - 跨盘符（C: vs D:）时返回绝对路径 → isAbsolute 守卫放行失败兜底 null
      // - 同路径返回 '' → 视作非 changeName
      const rel = relative(baseResolved, resolved);
      if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
        return rel;
      }
    } catch {}
    return null;
  }

  /**
   * 将主工作区未提交变更同步到 worktree（dirty baseline overlay）
   * 覆盖 staged + unstaged 的文件变更，以及 untracked 文件。
   * 使用 git diff + git apply 确保正确处理删除/rename/binary。
   *
   * .sillyspec/ 隔离（坑 baseline-overlay-cross-change-contamination，2026-08-21 实证）：
   * overlay 原样全量吸收主仓未提交改动——多变更并行时其他变更的 spec 文档
   * （changes/<他变更>/、ROADMAP.md、quicklog 等 39 个文件实测）被 checkpoint 进本变更
   * baseline，apply 回 main 即随本变更交付，需人工隔离。spec 文档不参与 worktree 内
   * 构建/测试（execute 的 spec 读写经 specDriftAnchor 锚回主仓），排除零功能损失；
   * 排除清单显式打印保持可见（哪些跨变更文件被隔离、去哪了）。
   *
   * 并行会话声明隔离（坑 execute-baseline-overlay-carries-broken-parallel-wip，D-001@v1）：
   * changeName 非空时，他者**显式声明**（他 quick 会话 guard.allowedFiles / 他变更 design
   * §6，own 优先）的在途文件三道剔除——staged/unstaged patch 道 :(exclude) pathspec 收窄
   * （worktree 保持基线 HEAD 版本）、untracked 道不复制；隔离清单（文件←归属者）显式打印
   * 一行。oracle 异常 fail-open 退回现状全量 overlay，绝不让 create 抛错。
   * @param {string} mainCwd - 主工作区路径
   * @param {string} worktreePath - worktree 路径
   * @param {string} [changeName] - 本变更名；缺省/空串不切分（存量两参直调路径零回归）
   * @returns {Array<string>} overlay 的文件列表
   */
  _overlayBaseline(mainCwd, worktreePath, changeName = null) {
    const files = [];
    const errors = [];
    // git pathspec 排除（execFileSync 数组传参不经 shell，字面安全）：.sillyspec/ 整目录
    const EXCLUDE_PATHSPEC = ':(exclude).sillyspec';
    const collectExcluded = (raw, excluded) => {
      for (const f of raw.split('\n').filter(Boolean)) {
        const norm = f.replace(/\\/g, '/')
        if (norm === '.sillyspec' || norm.startsWith('.sillyspec/')) excluded.push(f)
      }
    }
    // quotepath 归一：diff --name-only / ls-files 输出的非 ASCII 路径带双引号包裹，
    // 与声明集比对、生成 pathspec 排除串前先按 unquoteGitPath 口径剥引号再反斜杠→正斜杠
    const normalizeGitPath = (raw) => {
      let p = raw;
      if (p.length >= 2 && p.startsWith('"') && p.endsWith('"')) p = unquoteGitPath(p.slice(1, -1));
      return p.replace(/\\/g, '/');
    }
    const isSpecPath = (n) => n === '.sillyspec' || n.startsWith('.sillyspec/');
    // 他者声明文件的每道切分（staged/unstaged/untracked 各调一次，非逐文件）：
    // 对该道全量输出的非 .sillyspec 集跑 own/foreign oracle，foreign → pathspec 排除串 +
    // Map（路径→owners[]）+ 隔离明细；oracle 抛错 fail-open 退回该道全量（不阻断 create）
    const foreignIsolated = []; // 「文件←归属者」明细（三道汇总，尾部去重打印）
    const splitForeignLane = (rawAll) => {
      const excludeSpecs = [];
      const foreignSet = new Map();
      if (!changeName) return { excludeSpecs, foreignSet };
      try {
        const candidates = rawAll.split('\n').filter(Boolean).map(normalizeGitPath).filter(n => !isSpecPath(n));
        if (candidates.length === 0) return { excludeSpecs, foreignSet };
        const { foreign } = splitOwnVsForeignDiffFiles(mainCwd, changeName, candidates);
        for (const e of foreign) {
          foreignSet.set(e.file, e.owners);
          // 剥引号后的实际路径入 pathspec（git() 数组传参字面安全，与 :(exclude).sillyspec 同机制）
          excludeSpecs.push(':(exclude)' + e.file);
          foreignIsolated.push(`${e.file}←${e.owners.join(',')}`);
        }
      } catch (e) {
        console.warn(`⚠️ baseline overlay 并行会话声明切分失败（${e.message}），本道退回全量 overlay`);
      }
      return { excludeSpecs, foreignSet };
    }

    try {
      const excludedSpecFiles = [];
      // staged 变更（pathspec 排除 .sillyspec/——跨变更 spec 文档不进 baseline；
      // 他者声明文件切分后一并排除，--name-only 与 --binary 两组 diff 命令同步收窄，
      // files 清单只收 own——staged 输出即已剔除 foreign 的剩余部分）
      const stagedAll = gitQuiet(mainCwd, ['diff', '--cached', '--name-only'], { timeout: 30000 }) || ''
      collectExcluded(stagedAll, excludedSpecFiles)
      const stagedForeign = splitForeignLane(stagedAll)
      const stagedPathspec = ['--', '.', EXCLUDE_PATHSPEC, ...stagedForeign.excludeSpecs]
      const staged = gitQuiet(mainCwd, ['diff', '--cached', '--name-only', ...stagedPathspec], { timeout: 30000 }) || ''
      if (staged) {
        try {
          // 用 Buffer 模式读取，避免二进制 patch 被 UTF-8 解码损坏
          // QUAL-01 收口：git-helper 新增 encoding:'buffer' 支持（二进制输出专用，跳过 trim）
          const patchBuf = git(mainCwd, ['diff', '--cached', '--binary', ...stagedPathspec], { encoding: 'buffer', timeout: 30000 });
          if (patchBuf && patchBuf.length > 0) {
            const patchFile = join(worktreePath, '.sillyspec-baseline-staged.patch');
            try {
              writeFileSync(patchFile, patchBuf);
              git(worktreePath, ['apply', '--binary', patchFile], { timeout: 30000 });
            } finally {
              // git apply 抛错时也要清掉 patch 临时文件，避免泄漏到 worktree/主仓根
              // （filterDeliverableFiles 不排除 .sillyspec-baseline-*，泄漏会级联 BLOCKED 下游 apply）
              try { rmSync(patchFile, { force: true }); } catch {}
            }
          }
        } catch (e) {
          errors.push(`staged: ${e.message}`);
        }
        files.push(...staged.split('\n').filter(Boolean));
      }

      // unstaged 变更（同上 pathspec 排除 + 他者声明剔除；--binary 不带 --cached）
      const unstagedAll = gitQuiet(mainCwd, ['diff', '--name-only'], { timeout: 30000 }) || ''
      collectExcluded(unstagedAll, excludedSpecFiles)
      const unstagedForeign = splitForeignLane(unstagedAll)
      const unstagedPathspec = ['--', '.', EXCLUDE_PATHSPEC, ...unstagedForeign.excludeSpecs]
      const unstaged = gitQuiet(mainCwd, ['diff', '--name-only', ...unstagedPathspec], { timeout: 30000 }) || ''
      if (unstaged) {
        try {
          // 用 Buffer 模式读取，避免二进制 patch 被 UTF-8 解码损坏（QUAL-01 收口，同上）
          const patchBuf = git(mainCwd, ['diff', '--binary', ...unstagedPathspec], { encoding: 'buffer', timeout: 30000 });
          if (patchBuf && patchBuf.length > 0) {
            const patchFile = join(worktreePath, '.sillyspec-baseline-unstaged.patch');
            try {
              writeFileSync(patchFile, patchBuf);
              git(worktreePath, ['apply', '--binary', patchFile], { timeout: 30000 });
            } finally {
              // git apply 抛错时也要清掉 patch 临时文件，避免泄漏到 worktree/主仓根
              try { rmSync(patchFile, { force: true }); } catch {}
            }
          }
        } catch (e) {
          errors.push(`unstaged: ${e.message}`);
        }
        files.push(...unstaged.split('\n').filter(Boolean));
      }

      // untracked 文件（排除 .sillyspec/.runtime 等）；目录跳过避免 readFileSync EISDIR
      const untracked = gitQuiet(mainCwd, ['ls-files', '--others', '--exclude-standard'], { timeout: 30000 }) || '';
      const skippedDirs = [];
      const skippedArtifacts = [];
      // untracked 道 foreign 切分（一次全量非 .sillyspec 集，循环内仅 Map 查询）
      const untrackedForeign = splitForeignLane(untracked)
      if (untracked) {
        for (const f of untracked.split('\n').filter(Boolean)) {
          const norm = f.replace(/\\/g, '/')
          if (norm === '.sillyspec' || norm.startsWith('.sillyspec/')) { excludedSpecFiles.push(f); continue }
          // 产物防御（坑 baseline-checkpoint-binary-sweep）：归档扩展名/超体积帽 untracked 恒不进
          // baseline checkpoint——289MB tar.gz 入分支（FF 破坏 + 二进制永久入 git）的实际代价兜底
          const artifactWhy = isCheckpointSkippableArtifact(join(mainCwd, f));
          if (artifactWhy) { skippedArtifacts.push(`${f}（${artifactWhy}）`); continue }
          // 他者会话声明的在途文件不复制（与 skipped-dir/artifact 同型跳过；明细已在切分时
          // 计入隔离清单）——quotepath 引号路径先剥引号归一再比对
          if (untrackedForeign.foreignSet.has(normalizeGitPath(f))) continue;
          const r = copyUntrackedEntry(join(mainCwd, f), join(worktreePath, f));
          if (r.status === 'copied') files.push(f);
          else if (r.status === 'skipped-dir') skippedDirs.push(f);
          else if (r.status === 'error') errors.push(`untracked ${f}: ${r.error}`);
        }
      }
      if (skippedDirs.length > 0) {
        console.log(`ℹ️  baseline overlay 跳过 ${skippedDirs.length} 个 untracked 目录（不读目录避免 EISDIR，坑 execute-worktree-overlay-untracked-dir-eisdir）`);
      }
      if (skippedArtifacts.length > 0) {
        console.warn(`⚠️ baseline checkpoint 跳过 ${skippedArtifacts.length} 个产物/大文件（不进分支，留在主仓原位）：${skippedArtifacts.slice(0, 5).join('、')}${skippedArtifacts.length > 5 ? ' 等' : ''}`);
        console.warn(`   归档/分发物与大文件不该入 git——补 .gitignore（如 *.tar.gz / dist/ / deploy/）或移出仓库；本跳过仅护 baseline checkpoint，git add -A 仍会把它们卷进提交`);
      }
      // 跨变更 spec 文档隔离可见性：列出被排除的 .sillyspec/ 文件（去重，截断展示），
      // 让「ROADMAP 被谁改动、为何不在本 baseline」在 create 时刻可查，不需事后考古
      const excludedUnique = [...new Set(excludedSpecFiles)]
      if (excludedUnique.length > 0) {
        const preview = excludedUnique.slice(0, 8).join(', ') + (excludedUnique.length > 8 ? ` …（共 ${excludedUnique.length} 个）` : '')
        console.log(`🧹 baseline overlay 已隔离 ${excludedUnique.length} 个 .sillyspec/ 未提交文件（跨变更 spec 文档不进本变更 baseline，留在主仓各自归属）：${preview}`)
      }
      // 并行会话声明隔离可见性：foreign 文件去重截断一行（对齐上方 .sillyspec/ 隔离打印
      // 样式）——哪些在途文件被隔离、归属谁，create 时刻可查，不需事后考古
      const foreignUnique = [...new Set(foreignIsolated)]
      if (foreignUnique.length > 0) {
        const preview = foreignUnique.slice(0, 8).join(', ') + (foreignUnique.length > 8 ? ` …（共 ${foreignUnique.length} 个）` : '')
        console.log(`🧹 baseline overlay 已隔离 ${foreignUnique.length} 个并行会话声明的在途文件（worktree 取基线 HEAD 版本，不随本变更 apply）：${preview}`)
      }

      if (files.length > 0) {
        console.log(`📁 baseline overlay: ${files.length} 个未提交文件已同步到 worktree`);
        // 非阻断 advisory（治「已做完没提交」被裹进 execute 交付）：这批未提交改动会单独 commit
        // 成 baseline checkpoint（git 历史与本阶段新改动分层，可分开验收），但 apply 回 main 时会
        // 随本阶段交付落地。若它们是独立变更、需要独立验收，先提交到独立分支另行处理——
        // 注意不能在 main 直接 commit（那等于无验收并入主干、污染 main，正是坑1 形态）。
        // sillyspec 只做确定性提示（改动是事实），该不该拆分属意图判定，留给 agent/用户。
        console.log(`    ℹ️  它们将作为独立 baseline checkpoint 提交到 worktree 分支（与本阶段新改动分层、可分开验收），`);
        console.log(`       但 apply 回 main 会随本阶段交付。若是独立变更、需独立验收：先提交到独立分支另行处理`);
        console.log(`       （不要在 main 直接 commit——那等于无验收并入主干、污染 main），再回到本变更跑 execute。`);
      }
    } catch (e) {
      errors.push(`unexpected: ${e.message}`);
    }

    // 有 pending 文件但 overlay 部分失败 → fail-fast
    if (errors.length > 0) {
      throw new Error(`baseline overlay 失败 (${errors.length} 个错误): ${errors.join('; ')}`);
    }

    const uniqueFiles = [...new Set(files)];

    // 本变更声明集命中子集（2026-11-12-baseline-own-declared-skip）：这些文件是本变更
    // 交付物（brainstorm/执行前置阶段已在主仓生成、尚未提交），复制进 worktree 保持在场，
    // 但不进 baseline checkpoint——以未提交态等待本变更 Wave 提交收编，NEW: 声明的
    // target_files 对账（diff baselineCommit..HEAD）才能看见它们（此前被 checkpoint 收编
    // 导致 verify 对账误判「声明未做」＋归档交付面混入，2026-11-11-workspace-ia-redesign
    // 实证原型三件套）。也不入 meta.baselineFiles（那是「主仓并行在途」归因清单）。
    const ownDeclaredFiles = [];
    if (changeName) {
      try {
        const ownSet = loadOwnDeclaredSet(
          join(mainCwd, '.sillyspec'),
          join(mainCwd, '.sillyspec', '.runtime'),
          changeName,
        );
        if (ownSet.size > 0) {
          for (const f of uniqueFiles) {
            if (ownSet.has(String(f).replace(/\\/g, '/'))) ownDeclaredFiles.push(f);
          }
        }
      } catch { /* 声明集加载失败 → 退回旧行为（全进 checkpoint，不阻断 create） */ }
    }

    // 计算 baseline hash（用于 merge 前校验主工作区是否变化）
    const baselineHash = uniqueFiles.length > 0 ? computeBaselineHash(mainCwd) : null;

    return { files: uniqueFiles, ownDeclaredFiles, baselineHash };
  }

  /**
   * 在 worktree 内创建 baseline checkpoint commit
   * 用于区分 "前置 dirty baseline" 和 "子代理新增改动"
   * @param {string} worktreePath
   * @param {string} changeName
   * @param {string[]} [baselineFiles] 主仓并行在途文件清单（_overlayBaseline 返回的 files，
   *   已排除 .sillyspec 与本变更声明文件）——写入提交信息正文（坑
   *   baseline-checkpoint-opaque-carriage，2026-08-24 用户反馈三期③：checkpoint 把主仓并行
   *   脏文件带进分支 diff，逐任务归因要靠人肉区分；清单入 message 后 `git log` 一眼可辨、
   *   可机械排除）
   * @param {string[]} [ownDeclaredFiles] 本变更声明文件（2026-11-12-baseline-own-declared-skip）：
   *   pathspec 排除出 checkpoint，以未提交态留在 worktree 等工作区提交收编——否则会被
   *   checkpoint 收编、target_files 对账（diff baselineCommit..HEAD）看不见（实证原型三件套）
   * @returns {string} commit hash
   */
  _createBaselineCheckpoint(worktreePath, changeName, baselineFiles = [], ownDeclaredFiles = []) {
    // 临时 git identity（用户未配置 user.name/email 时兜底）。终批-③：{ ...process.env } 展开
    // 而非裸替换——裸 env 丢 SystemRoot/USERPROFILE/TEMP（Windows 上 git 直接起不来）；
    // 提交走统一 git() 入口（safe.directory/timeout/maxBuffer 与全仓其他调用同口径——
    // 旧裸 execFileSync 在 dubious-ownership 环境（CI/挂载盘）必败且无超时无 maxBuffer）。
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 'sillyspec',
      GIT_AUTHOR_EMAIL: 'sillyspec@baseline',
      GIT_COMMITTER_NAME: 'sillyspec',
      GIT_COMMITTER_EMAIL: 'sillyspec@baseline',
    };
    try {
      // 本变更声明文件不进 checkpoint（pathspec 排除，数组传参字面安全）：留在 worktree
      // 未提交态，由本变更 Wave 提交收编 → target_files 对账可见、归档交付面干净。
      const own = Array.isArray(ownDeclaredFiles) ? ownDeclaredFiles.filter(Boolean) : []
      const excludeSpecs = own.map((f) => ':(exclude)' + String(f).replace(/\\/g, '/'))
      git(worktreePath, ['add', '-A', '--', '.', ...excludeSpecs], { timeout: 30000 });
      // 检查是否有实际变更（可能 overlay 后和 HEAD 完全一致）
      const status = gitQuiet(worktreePath, ['status', '--porcelain'], { timeout: 30000 });
      if (!status) {
        return gitQuiet(worktreePath, ['rev-parse', 'HEAD']);
      }
      // 提交信息正文列夹带文件（封顶 30 行，超出记总数）——清单与 meta.baselineFiles 同源
      const CAP = 30
      const files = Array.isArray(baselineFiles) ? baselineFiles.filter(Boolean) : []
      const ownBody = own.length > 0
        ? [`\n本变更声明文件（留在工作区待本变更提交，未入 checkpoint）：`,
           ...own.slice(0, CAP).map(f => `- ${f}`),
           ...(own.length > CAP ? [`…等共 ${own.length} 个`] : [])].join('\n')
        : ''
      const body = files.length > 0
        ? ['\n主仓并行在途文件（非本变更改动，逐任务归因时排除）：',
           ...files.slice(0, CAP).map(f => `- ${f}`),
           ...(files.length > CAP ? [`…等共 ${files.length} 个`] : [])].join('\n')
        : ''
      // --no-verify：baseline 是锚点不是交付物，只是把主仓库 dirty 文件快照到 worktree
      // 分支上以便区分「前置 baseline」与「子代理新增改动」。它不该触发项目 pre-commit
      // hook（如 ruff format），否则主仓库 dirty 文件中任一不达标的会被 hook reformat
      // 致 commit 失败 → worktree 创建失败 → execute 无法启动。
      git(
        worktreePath,
        ['commit', '--no-verify', '-m', `sillyspec: baseline checkpoint for ${changeName}${body}${ownBody}`],
        { timeout: 30000, env }
      );
      const hash = git(worktreePath, ['rev-parse', 'HEAD']);
      console.log(`📌 baseline checkpoint: ${hash}`);
      return hash;
    } catch (e) {
      throw new Error(`baseline checkpoint 创建失败: ${e.message}`);
    }
  }
}
