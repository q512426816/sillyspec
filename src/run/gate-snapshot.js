/**
 * gate-snapshot.js — quick --done test+lint 门禁的隔离快照执行（2026-09-10 驾驭小结第六批②，
 * 用户实证「lint 实测对账在主仓跑，被并行会话的脏文件拦门」）。
 *
 * 问题：门禁在主仓工作区跑 commands.test/lint——多会话共享仓里并行会话的未提交 src/test
 * 改动（语法错误/半成品/锚漂）会污染实测结果，把无辜会话的 --done 拦在门上（只能走
 * advisory 逃生口）。
 *
 * 修法：HEAD 干净快照 + 会话文件 overlay——`git worktree add --detach <tmp> HEAD` 取干净
 * 基线（并行脏文件天然不在），把本会话审计/声明的变更文件覆盖进快照，node_modules 经
 * junction 复用主仓依赖（零拷贝），local.yaml 从主仓复制（gitignore 不进 HEAD），在快照
 * cwd 跑对账。快照基建任何失败 → 返回 null，调用方回退主仓现行为（零回归兜底）。
 *
 * 快照生命周期：一次门禁一批（create → run → cleanup）；崩溃残留（进程被杀时 cleanup
 * 不跑）由账本回收路径兜底——gate-snapshot-ledger.js 登记 create、cleanup 双清确认后销账，
 * 下个门禁建快照前按 TTL×pid 双闸自愈回收（账本落 runtime 域 .sillyspec/.runtime/，
 * 不进 git 不上平台）。
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, existsSync, readdirSync, statSync, symlinkSync, readFileSync } from 'node:fs'
import { join, dirname, relative, resolve, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import { registerGateSnapshot, unregisterGateSnapshot, reclaimStaleGateSnapshots } from './gate-snapshot-ledger.js'
import { safeRemoveDirWithLinks, unlinkLinkPath, collectLinkPathsUnder } from './junction-rm.js'

/**
 * worktree 会话跳快照判定（2026-09-23 R9/R10 双实证根治）：cwd 位于 sillyspec 会话专属
 * execute worktree（.sillyspec/.runtime/worktrees/<change>）时，隔离快照的立命之本——
 * 「主仓共享工作区并行会话脏文件不污染本会话门禁」——天然不成立问题不存在：worktree
 * 本身就是单会话独占的隔离环境。而快照在此场景只剩纯成本：venv/node_modules junction
 * 冻结与慢 I/O 面（R9 3MB/0CPU 冻结、R10 15min 慢跑均出自 Temp 快照内）、快照构建时延、
 * 双层 overlay。跳过 = 直接在 worktree cwd 实测（口径与主仓 fallback 同构）。
 * 判定（跨平台）：路径分隔符先归一为 /，再匹配 /.sillyspec/.runtime/worktrees/<name>。
 */
export function shouldSkipGateSnapshotForWorktree(cwd) {
  const p = String(cwd || '').replace(/\\/g, '/')
  return /\/\.sillyspec\/\.runtime\/worktrees\/[^/]+/.test(p)
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, windowsHide: true }).trim()
}

/**
 * 快照回退主仓的可见性 + 摩擦记账（2026-10-09-verify-reuse-friction FR-02）。
 * 2026-10-09 取证：快照创建慢性失败静默回退主仓口径——apply 前实测的是「无变更代码」的
 * HEAD 且绿结论可被 --done 复用消费（正确性风险），全程零可见零记账，只能靠 .runtime 考古
 * 发现。本 helper 统一两处调用点（gates.js verify 实测门 / verify-quality-scan.js noAI 动作）
 * 的告警块与 gate_snapshot_fallback 摩擦事件；记账 best-effort 不影响门禁。
 */
export async function reportGateSnapshotFallback({ cwd, changeName, platformOpts = null, where, reason }) {
  console.warn(`⚠️ [gate-snapshot-fallback] ${where}：隔离快照创建失败——实测回退主仓口径。`)
  console.warn(`   影响并行 WIP 可能混入判定；apply 前主仓 HEAD 可能不含本变更代码——实测结论须按主仓口径解读，收口前确认变更代码已落主仓。`)
  console.warn(`   原因：${reason}`)
  console.warn(`   排查：git worktree 可用性（.git/worktrees 可写）与变更文件集非空；确要主仓口径显式设 SILLYSPEC_VERIFY_GATE_SNAPSHOT_OFF=1（口径切换会使复用指纹失配一次后收敛）。`)
  try {
    const { recordFrictionEvent } = await import('../friction-tally.js')
    await recordFrictionEvent({ cwd, platformOpts, changeName, type: 'gate_snapshot_fallback', detail: `${where}: ${String(reason).slice(0, 160)}` })
  } catch { /* 记账失败不影响门禁 */ }
}


/** worktree 注册是否仍登记该 root（跨平台路径归一 + win32 大小写不敏感） */
function worktreeListContains(cwd, snapshotRoot) {
  const out = git(cwd, ['worktree', 'list', '--porcelain'])
  const norm = (s) => {
    const v = String(s).replace(/\\/g, '/')
    return process.platform === 'win32' ? v.toLowerCase() : v
  }
  const target = norm(snapshotRoot)
  return out.split('\n').some((line) => line.startsWith('worktree ') && norm(line.slice('worktree '.length)) === target)
}

/**
 * 快照目录 + worktree 注册的清理体（2026-09-24-gate-snapshot-lifecycle task-02，FR-02）——
 * Windows 硬化：rmSync 带重试（EPERM/junction 锁是本次 41 个残留目录的实证成因），
 * worktree remove 失败后补 prune 清 prunable 注册（本次实证 2 条）。
 * git/删目录/存在性判定的依赖均可注入（故障注入测试见 test/gate-snapshot-cleanup.test.mjs）。
 * 返回双清结果供调用方决定账本销账（D-004@v2）；全失败不抛（fail-open）。
 */
const REMOVE_DIR_RETRY = { maxRetries: 5, retryDelay: 100 }

export function cleanupSnapshot({
  snapshotRoot,
  cwd,
  runGit = (c, a) => git(c, a),
  // junction 安全删除（坑 git-worktree-remove-pierce，2026-09-24 实证）：`git worktree remove
  // --force` 的递归删在 Windows **跟随 junction 删目标内容**（实测 victim 复现；worktree.js
  // cleanup 链的 unlinkNodeModulesLinks 先解链正是防它）——快照内 node_modules/venv/copy 面/
  // 钉定缓存链接全部指向主仓真身，必须**先解链再交给 git/rmSync 删目录本体**。解链失败 →
  // 保护性放弃本次删除（目录留账本待回收——双清契约天然兼容）。
  removeDir = (p, opts) => safeRemoveDirWithLinks(p, opts),
  dirExists = (p) => existsSync(p),
  worktreeRegistered = (c, p) => worktreeListContains(c, p),
}) {
  let worktreeCleaned = true
  // 0. 先解链快照内全部 junction/reparse 点（含深层：venv 族与 gate_snapshot.copy 面在
  //    子目录层）。解链失败不删目录（穿透风险下，保护主仓优先于清理彻底性）。
  let linksCleared = true
  try {
    for (const link of collectLinkPathsUnder(snapshotRoot)) unlinkLinkPath(link)
  } catch (e) {
    linksCleared = false
    console.warn(`⚠️ 快照 junction 解链失败（保护主仓链接目标，本次不删快照目录——条目留账本待下轮回收）: ${e && e.message ? e.message : e}`)
  }
  if (linksCleared) {
    // 注：worktree remove/prune 无 --quiet 选项（非法 flag 会必抛并被 catch 吞掉——旧实现
    // 正是因此让 git remove 每次都失败、只剩无重试 rmSync 兜底，41 个残留目录的根因之一）
    try {
      runGit(cwd, ['worktree', 'remove', '--force', snapshotRoot])
    } catch {
      worktreeCleaned = false
    }
  } else {
    worktreeCleaned = false
  }
  let dirRemoved = !dirExists(snapshotRoot)
  if (linksCleared && !dirRemoved) {
    try { removeDir(snapshotRoot, REMOVE_DIR_RETRY) } catch { /* 删不掉→下方按实际存在性判定 */ }
    dirRemoved = !dirExists(snapshotRoot)
  }
  if (!worktreeCleaned) {
    // remove 失败：prune 清掉「目录已不在但注册悬空」的 prunable 条目
    try { runGit(cwd, ['worktree', 'prune']) } catch { /* prune 失败→下方复核 */ }
  }
  // 双清契约（D-004@v2）：worktreeCleaned 只认 git worktree list 的确认答复——remove 退出码
  // 为零不等于注册已清（prune 未生效或 list 仍含该 root 时仍可能残留）。查询异常按未清。
  try { worktreeCleaned = !worktreeRegistered(cwd, snapshotRoot) } catch { worktreeCleaned = false }
  return { dirRemoved, worktreeCleaned }
}

/**
 * overlay import 冒烟多轮收敛（坑 verify-sandbox-overlay-partial-state-importerror）：
 * 单轮回退有两个盲点——①坏的是依赖文件（缺名/缺模块），报错的是 importer，回退 importer
 * 不解决问题；②一次回退后依赖关系变化。策略：最多 3 轮，每轮对未回退的 overlay .py 冒烟；
 * 失败时解析报错点名的模块名 → 若能映射到**另一个 overlay .py 文件**则回退那个依赖文件
 *（事故形态：crud.py 半成品缺名，importer 报错点名 crud → 回退 crud 的 HEAD 健版），
 * 否则回退报错文件自身（语法坏/自身缺依赖）；HEAD 无版的新文件回退不了 → warn 保留。
 */
function runOverlayImportSmoke(pythonBin, snapshotRoot, overlaidFiles) {
  const reverted = new Set()
  const byModule = new Map() // 末段模块名 → 文件（映射报错点名）
  for (const f of overlaidFiles) byModule.set(f.split('/').pop().replace(/\.py$/, ''), f)
  const revertToHead = (f, why) => {
    try {
      writeFileSync(join(snapshotRoot, f), git(snapshotRoot, ['show', `HEAD:${f}`]))
      reverted.add(f)
      console.warn(`⚠️ 快照 overlay 冒烟：${f} ${why}——已回退 HEAD 版（并行会话半成品部分态不进沙箱）`)
      return true
    } catch {
      console.warn(`⚠️ 快照 overlay 冒烟：${f} ${why}且 HEAD 无该文件（新增半成品）——保留原样，模块子集实测若红先查此文件`)
      return false
    }
  }
  for (let round = 0; round < 3; round++) {
    let acted = false
    for (const f of overlaidFiles) {
      if (reverted.has(f)) continue
      const bad = smokeImportPython(pythonBin, snapshotRoot, f, byModule)
      if (!bad) continue
      acted = true
      // 依赖归因：报错点名另一 overlay 文件 → 回退依赖（ importer 自身往往无恙）
      const named = bad.match(/(?:No module named|from)\s+['"]?([A-Za-z_][\w.]*)/i)
      const depFile = named ? byModule.get(named[1].split('.').pop()) : null
      if (depFile && depFile !== f && !reverted.has(depFile)) {
        if (revertToHead(depFile, `被 ${f} 的 import 报错点名（${bad.slice(0, 60)}）`)) continue
      }
      revertToHead(f, `import 失败（${bad.slice(0, 60)}）`)
    }
    if (!acted) return
  }
}

/**
 * 快照内寻找 python 解释器（overlay 冒烟用）：环境目录发现集里的 venv 族
 *（.venv/venv/env）在快照内已 junction——按平台拼 Scripts/bin 下的 python 路径。
 * @returns {string|null} 解释器绝对路径；找不到返回 null
 */
function findSnapshotPython(envRelDirs, snapshotRoot) {
  for (const rel of envRelDirs) {
    if (!/(^|\/)(\.?venv|env)(\/|$)/.test(rel)) continue
    const bin = process.platform === 'win32'
      ? join(snapshotRoot, rel, 'Scripts', 'python.exe')
      : join(snapshotRoot, rel, 'bin', 'python')
    if (existsSync(bin)) return bin
  }
  return null
}

/**
 * 单文件 import 冒烟：`python -c "import <mod>"`，包根从浅到深全尝试后才定性。
 *
 * 坑 verify-gate-worktree-crossrepo-three-defects 缺陷一（2026-09-21 实证）：旧实现首个
 * import-class 错误立即判坏——浅根（快照根）下 `No module named 'backend'`（backend 不是
 * 快照根顶层包，包根本就该在 backend/）属 **cwd 假阳性**，却触发交付文件被回退 HEAD →
 * 快照内丢 stats() 等新增 → 模块子集 AttributeError 连环假红。
 *
 * 定性规则（全根耗尽后）：
 *   - 任一根 import 成功 → 文件健康（null）；
 *   - SyntaxError → 立即判坏（语法坏与包根无关）；
 *   - `cannot import name X`（模块已解析、缺名）→ 判坏（真部分态，根无关）；
 *   - `ModuleNotFoundError: No module named 'X'` → 仅当 X 末段映射到**另一 overlay .py**
 *     （byModule）才判坏（overlay 依赖缺失）；第三方依赖缺失/浅根前缀 → 环境问题不判坏
 *     （回退语义只针对「部分态坏文件」，坑原文口径）。
 *
 * @param {string} pythonBin 解释器
 * @param {string} snapshotRoot 快照根
 * @param {string} relFile overlay 文件（仓库根相对 POSIX）
 * @param {Map<string,string>} byModule 末段模块名 → overlay 文件（缺失归因用）
 * @returns {string|null} 失败原因（判坏时）；通过/环境性失败返回 null
 */
function smokeImportPython(pythonBin, snapshotRoot, relFile, byModule) {
  const noExt = relFile.replace(/\.py$/, '')
  const parts = noExt.split('/')
  while (parts.length > 0 && parts[parts.length - 1] === '__init__') parts.pop()
  if (parts.length === 0) return null
  let nameErr = null
  let missingOverlayErr = null
  for (let cut = 0; cut < parts.length; cut++) {
    const mod = parts.slice(cut).join('.')
    if (!mod || !/^[A-Za-z_][\w.]*$/.test(mod)) continue
    const pkgRoot = join(snapshotRoot, ...parts.slice(0, cut))
    const r = spawnSync(pythonBin, ['-c', `import ${mod}`], {
      cwd: pkgRoot, encoding: 'utf-8', timeout: 10_000, windowsHide: true,
    })
    if (r.status === 0) return null
    const err = String((r.stderr || '') + (r.stdout || ''))
    if (/SyntaxError/i.test(err)) {
      // 语法坏与包根无关：该文件任何根下都不可导入，立即判坏
      return (err.match(/SyntaxError[^\n]*/) || ['语法错误'])[0].slice(0, 120)
    }
    if (/cannot import name/i.test(err)) {
      // 模块已解析、缺名 = 真部分态（依赖 overlay 兄弟缺符号）；记录，全根耗尽后判坏
      if (!nameErr) nameErr = (err.match(/cannot import name[^\n]*/) || ['cannot import name'])[0].slice(0, 120)
      continue
    }
    const mnf = err.match(/ModuleNotFoundError: No module named '([A-Za-z_][\w.]*)'/)
    if (mnf) {
      const missingLast = mnf[1].split('.').pop()
      if (byModule.has(missingLast)) {
        // 缺的模块是 overlay 兄弟（如 crud.py 未进快照）→ 部分态候选，记录
        if (!missingOverlayErr) missingOverlayErr = (err.match(/ModuleNotFoundError[^\n]*/) || ['module not found'])[0].slice(0, 120)
      }
      // else：第三方依赖缺失 / 浅根前缀（cwd 假阳性）→ 环境问题，继续试更深包根
      continue
    }
    // 其余失败（超时/崩溃等）→ 环境性，继续
  }
  if (nameErr) return nameErr
  if (missingOverlayErr) return missingOverlayErr
  return null
}

/**
 * local.yaml `gate_snapshot:` 段 `copy:` 列表的轻量行扫描（与 verify-postcheck
 * extractLintCommand 同风格——单键定向取值，不引 js-yaml，本文件零新依赖）。
 *
 * 认块列表（缩进 `- <path>` 条目）与 inline flow（`copy: [a, b]`）两形态（对齐
 * worktree.supplyFiles 等既有数组键的「块列表或 inline flow 均可解析」约定）；空行/注释行
 * 跳过不破段；离开 gate_snapshot 段（缩进回收到段头及以下 / 新顶层键）即止。容错：值剥
 * 尾注（` #…`）与成对引号。
 * @param {string} yamlText local.yaml 原文
 * @returns {string[]} copy 条目原始值（未规整，交 applyGateSnapshotCopy 逐条规整）
 */
function _stripYamlValue(v) {
  let s = String(v).trim()
  const hash = s.indexOf(' #')
  if (hash >= 0) s = s.slice(0, hash).trim()
  if ((s.startsWith('"') && s.endsWith('"') && s.length >= 2) || (s.startsWith("'") && s.endsWith("'") && s.length >= 2)) {
    s = s.slice(1, -1).trim()
  }
  return s
}

function parseGateSnapshotCopy(yamlText) {
  if (!yamlText) return []
  const out = []
  let inGate = false   // 位于 gate_snapshot: 段内
  let gateIndent = -1
  let inCopy = false   // 位于段内 copy: 列表内
  let copyIndent = -1
  for (const raw of String(yamlText).split(/\r?\n/)) {
    const content = raw.trim()
    if (!content || content.startsWith('#')) continue // 空行/注释行不破段
    const indent = raw.match(/^[ \t]*/)[0].length
    if (!inGate) {
      if (/^gate_snapshot:\s*(?:#.*)?$/.test(content)) { inGate = true; gateIndent = indent; inCopy = false }
      continue
    }
    if (indent <= gateIndent) { inGate = false; inCopy = false; continue } // 出段（新顶层键）
    if (!inCopy) {
      const flow = content.match(/^copy:\s*\[([^\]]*)\]/)
      if (flow) {
        for (const part of flow[1].split(',')) {
          const v = _stripYamlValue(part)
          if (v) out.push(v)
        }
        continue // inline flow 当行自洽，继续扫段内后续内容
      }
      if (/^copy:\s*(?:#.*)?$/.test(content)) { inCopy = true; copyIndent = indent }
      continue // 段内其它子键忽略
    }
    if (indent < copyIndent) { inCopy = false; continue } // 缩进回收出列表
    const item = content.match(/^-\s*(.+)$/)
    if (!item) { inCopy = false; continue } // 同层非列表行 = 列表结束
    const v = _stripYamlValue(item[1])
    if (v) out.push(v)
  }
  return out
}

/**
 * local.yaml `gate_snapshot:` 段 `commands:` 列表扫描（2026-09-17-feedback-hardening
 * R1 / FR-01 / D-002@v2，坑 gate-snapshot-missing-generated-artifacts 二阶——copy 面只搬
 * 「主仓现有态」，主仓侧生成物缺失（fresh clone 未跑 postinstall）或过期（build-id 类
 * 构建期产物随版本变）时供给缺失/陈旧态，快照内全量 lint/test 必挂，用户 2026-09-17
 * 负面①实证）。与 parseGateSnapshotCopy 同风格段内单键扫描（本文件零新依赖，不引
 * js-yaml）；认块列表（缩进 `- <cmd>` 条目）与 inline flow（`commands: [a, b]`）双形态
 *（对齐 supplyFiles/copy 既有数组键约定）；空行/注释行不破段；缩进回收到段头及以下/
 * 新顶层键即出段——段外同名键（顶层 `commands:` 命令段 / 其它段内嵌 commands）不误收。
 * @param {string} yamlText local.yaml 原文
 * @returns {string[]} 命令串（未配置/空段/读失败 → []）
 */
export function parseGateSnapshotCommands(yamlText) {
  if (!yamlText) return []
  const out = []
  let inGate = false    // 位于 gate_snapshot: 段内
  let gateIndent = -1
  let inCmds = false    // 位于段内 commands: 列表内
  let cmdsIndent = -1
  for (const raw of String(yamlText).split(/\r?\n/)) {
    const content = raw.trim()
    if (!content || content.startsWith('#')) continue // 空行/注释行不破段
    const indent = raw.match(/^[ \t]*/)[0].length
    if (!inGate) {
      if (/^gate_snapshot:\s*(?:#.*)?$/.test(content)) { inGate = true; gateIndent = indent; inCmds = false }
      continue
    }
    if (indent <= gateIndent) { inGate = false; inCmds = false; continue } // 出段（新顶层键）
    if (!inCmds) {
      const flow = content.match(/^commands:\s*\[([^\]]*)\]/)
      if (flow) {
        for (const part of flow[1].split(',')) {
          const v = _stripYamlValue(part)
          if (v) out.push(v)
        }
        continue // inline flow 当行自洽，继续扫段内后续内容
      }
      if (/^commands:\s*(?:#.*)?$/.test(content)) { inCmds = true; cmdsIndent = indent }
      continue // 段内其它子键（copy 等）忽略
    }
    if (indent < cmdsIndent) { inCmds = false; continue } // 缩进回收出列表
    const item = content.match(/^-\s*(.+)$/)
    if (!item) { inCmds = false; continue } // 同层非列表行 = 列表结束
    const v = _stripYamlValue(item[1])
    if (v) out.push(v)
  }
  return out
}

/**
 * gate_snapshot.commands 执行段（D-002@v2）：快照构建期在快照根逐条执行生成物命令，产出
 * 「本仓应然态」。调用契约：cwd=**快照根**（环境目录 junction 已就位；命令产出真实文件
 * → 后续 copy 面对已存在 dst 跳过，新鲜度优先）。每条 300s 超时帽；非零退出/超时只
 * warn（含 cmd 与输出尾 ≤300 字）继续下一条——fail-open 与 copy 面同策略，不作废快照；
 * 执行结果不落 meta（快照即用即弃，console 输出即审计面）。信任级与
 * commands.install/test/lint 同：主仓 local.yaml 用户自持配置，不加命令白名单。
 * 内部导出（createGateSnapshot 唯一运行时消费方；直测断言返回值）。
 * @param {string} snapshotRoot 快照根（命令 cwd）
 * @param {string[]} commands 命令串列表（parseGateSnapshotCommands 产物）
 * @returns {{ ran: number, failed: Array<{cmd: string, reason: string}> }} ran=实际执行条数（含失败），failed=逐条失败记录
 */
export function runGateSnapshotCommands(snapshotRoot, commands) {
  if (!Array.isArray(commands) || commands.length === 0) return { ran: 0, failed: [] }
  let ran = 0
  const failed = []
  for (const raw of commands) {
    const cmd = String(raw).trim()
    if (!cmd) continue
    ran++
    let r = null
    try {
      r = spawnSync(cmd, { shell: true, cwd: snapshotRoot, timeout: 300_000, encoding: 'utf8', windowsHide: true })
    } catch (e) {
      const reason = `spawn 异常：${e && e.message ? e.message : e}`
      failed.push({ cmd, reason })
      console.warn(`⚠️ gate_snapshot.commands 条目失败（${reason}，不作废快照）：${cmd}`)
      continue
    }
    const timedOut = r && r.error && (r.error.code === 'ETIMEDOUT' || /ETIMEDOUT/i.test(String(r.error.message || '')))
    if (r.error || r.status !== 0) {
      const reason = timedOut
        ? '超时（>300s 帽）'
        : (r.error ? `spawn 失败：${r.error.message}` : `非零退出码 ${r.status}`)
      failed.push({ cmd, reason })
      const tail = String((r.stdout || '') + (r.stderr || '')).trim().slice(-300)
      console.warn(`⚠️ gate_snapshot.commands 条目失败（${reason}，不作废快照继续下一条）：${cmd}${tail ? `｜输出尾：${tail}` : ''}`)
      continue
    }
  }
  return { ran, failed }
}

/** 目录递归复制（copy 面 junction 不可用时的回退）。符号链接条目跳过（生成物目录内不追链）。 */
function copyDirRecursive(srcDir, dstDir) {
  mkdirSync(dstDir, { recursive: true })
  for (const e of readdirSync(srcDir, { withFileTypes: true })) {
    const s = join(srcDir, e.name)
    const d = join(dstDir, e.name)
    if (e.isDirectory()) copyDirRecursive(s, d)
    else if (e.isFile()) copyFileSync(s, d)
  }
}

/**
 * gate_snapshot.copy 面（2026-09-16-friction5-hardening R4 / FR-04 / D-002@v1，坑
 * gate-snapshot-missing-generated-artifacts——用户 2026-09-16 驾驭小结④实证只能
 * SNAPSHOT_OFF 对照）：HEAD 快照缺 gitignored 生成物（api-types/generated 类不进 HEAD
 * 也不在会话文件集）→ 快照内 lint/test 环境性假败。按主仓 local.yaml 的 copy 清单把
 * 生成物从主仓 junction 链接进快照（失败回退复制），消除环境性假败。
 *
 * 调用契约：cwd=**主仓**根（local.yaml 从主仓读——快照内 local.yaml 是稍后复制的复制件，
 * copy 面必须先于复制生效）；在 overlay 之后调用（dst 已存在 = overlay 已覆盖本变更最新态，
 * 跳过不覆盖）。
 *
 * 逐条容错（fail-open，与本文件快照基建策略一致，任何失败不作废快照）：路径规整
 *（String、反斜杠→正斜杠、trim）；含 '..' 或绝对路径形态（POSIX / 与 Windows 盘符）拒绝
 * warn 跳过；主仓不存在 warn 跳过；junction 抛错回退递归 copy（目录）/ copyFileSync（文件）；
 * 再失败 warn 跳过。成功 ≥1 条 console.log 一行报备。未配置/空清单/读失败 → 全段空转
 * 零输出零行为（存量 local.yaml 逐字节不变）。
 *
 * ⚠️ junction 是活链接：快照内再跑生成命令会写穿到主仓该目录（constraints 明示，
 * config-schema desc 与 renderExample 注释同步警告）。
 *
 * 新增内部导出（symbol-impact：内部测试直测边界条目用；createGateSnapshot 唯一运行时消费方）。
 * @param {string} cwd 主仓根
 * @param {string} snapshotRoot 快照根
 * @returns {number} 成功链接/复制的条目数
 */
export function applyGateSnapshotCopy(cwd, snapshotRoot) {
  let entries = []
  try {
    const cfgPath = join(cwd, '.sillyspec', 'local.yaml')
    if (!existsSync(cfgPath)) return 0
    entries = parseGateSnapshotCopy(readFileSync(cfgPath, 'utf8'))
  } catch { return 0 } // 读侧容错：解析/读失败与未配置同兜底（空转，不连坐快照）
  if (!Array.isArray(entries) || entries.length === 0) return 0
  let linked = 0
  for (const raw of entries) {
    const p = String(raw).replace(/\\/g, '/').trim()
    if (!p) continue
    if (p.includes('..') || p.startsWith('/') || /^[A-Za-z]:\//.test(p)) {
      console.warn(`⚠️ gate_snapshot.copy 条目「${p}」含 .. 或绝对路径形态，拒绝（快照外写面）——跳过`)
      continue
    }
    let srcStat = null
    try { srcStat = statSync(join(cwd, p)) } catch { /* 主仓不存在，下方 warn 跳过 */ }
    if (!srcStat) {
      console.warn(`⚠️ gate_snapshot.copy 条目主仓不存在，跳过：${p}`)
      continue
    }
    const src = join(cwd, p)
    const dst = join(snapshotRoot, p)
    if (existsSync(dst)) continue // overlay 已覆盖（本变更最新态优先）
    try {
      mkdirSync(dirname(dst), { recursive: true })
      let viaLink = false
      try {
        symlinkSync(src, dst, 'junction')
        // Windows 文件 junction 可「建成但不解析」（重解析点指向非目录，symlinkSync 不抛、
        // existsSync 为假）——链接后验真，假成功回退复制（平台差异实测坑）
        viaLink = existsSync(dst)
      } catch { viaLink = false }
      if (!viaLink) {
        // 假链接残留清理：dst 是 junction 本体——rmSync(dst) 在 Node v24 Windows 会穿透删
        // 链接目标（主仓 copy 面真身，坑 junction-pierce-rm-sync），必须 rmdir 解链语义
        try { unlinkLinkPath(dst) } catch { /* 假链接残留清不掉 → 下方复制报错走 warn */ }
        if (srcStat.isDirectory()) copyDirRecursive(src, dst)
        else copyFileSync(src, dst)
      }
      linked++
    } catch (e) {
      console.warn(`⚠️ gate_snapshot.copy 条目「${p}」junction/复制均失败：${e && e.message ? e.message : e}——跳过（不作废快照）`)
    }
  }
  if (linked > 0) {
    console.log(`🔬 门禁快照 copy 面：${linked} 个 gate_snapshot.copy 条目自主仓 junction/复制进快照（⚠️ junction 是活链接，快照内再跑生成命令会写穿到主仓该目录）`)
  }
  return linked
}

/**
 * 创建隔离快照：HEAD worktree + 会话文件 overlay + node_modules junction + local.yaml。
 * @param {{ cwd: string, files: string[] }} opts cwd=主仓根；files=本会话变更文件（仓库根相对 POSIX）
 * @returns {{ snapshotRoot: string, cleanup: () => void, reason?: string }|null} 失败返回 null（调用方回退主仓）
 */
export function createGateSnapshot({ cwd, files, carriedFiles = [], sourceRoot = null, skipImportSmoke = false, mergeBase = null, runtimeRoot = null, failRef = null, baselineCommit = null }) {
  // failRef 可选出参（坑 snapshot-fallback-reason-blind，2026-10-16 下游实证）：所有失败分支
  // 把结构化原因写进 failRef.reason——调用方（收口实测门 / noAI 质量扫描）消费它
  // 替换硬编码笼统文案，降级原因可直读（pnpm 布局拒建 ≠ 文件集为空 ≠ junction 失败）。
  // 返回契约不变（失败恒 null）；不传 failRef 行为与既有逐字节一致。
  const setFail = (reason) => { if (failRef && typeof failRef === 'object') failRef.reason = reason }
  let snapshotRoot = null
  try {
    // 前置：主仓须是 git 仓且有 HEAD（无 git 环境回退主仓现行为）
    git(cwd, ['rev-parse', 'HEAD'])

    // 陈旧快照自愈（2026-09-24-gate-snapshot-lifecycle，D-002@v1/D-003@v2/D-004@v2）：
    // 建快照前同步回收账本内「守卫通过 ∧ 超 TTL ∧ pid 明确死」的条目（目录+worktree 注册
    // 双清，删不掉的保留待下轮）。全 try/catch 恒吞——回收异常零阻断建快照；reclaimed 空
    // 时零输出（正常路径逐字节不变）。runtimeRoot 缺失→账本链路退 no-op（禁 cwd 猜）。
    try {
      if (runtimeRoot) {
        const { reclaimed, skipped } = reclaimStaleGateSnapshots({ runtimeRoot, cwd })
        if (reclaimed.length > 0) {
          console.log(`🧹 门禁快照自愈：回收 ${reclaimed.length} 个失活残留${skipped.length > 0 ? `（${skipped.length} 个删不掉，留账本待下轮）` : ''}`)
        }
      }
    } catch { /* 回收异常 fail-open 退现状 */ }

    // symlink-store 布局探测（坑 gate-snapshot-pnpm-store-break，2026-09-12 驾驭第十七批②，
    // 用户第三次踩「lint 沙箱临时目录跑 pnpm 必假败」）：pnpm/bun/lerna 的 node_modules 内部
    // 是指向 store 的符号链接网——junction 进临时目录后跨根解析失效，实测必假败。
    // 与其让沙箱报无关错误逼 advisory，不如布局命中即作废快照回退主仓（宁可主仓口径）。
    const layoutHit = detectSymlinkStoreLayout(cwd)
    if (layoutHit) {
      setFail(`symlink-store 布局拒建（${layoutHit}）：node_modules 符号链接 store 经 junction 跨根失效，实测必假败——设计性回退主仓实测`)
      console.warn(`⚠️ 门禁快照对 ${layoutHit} 布局不可靠（node_modules 符号链接 store 经 junction 跨根失效，实测必假败）——跳过快照回退主仓实测；主仓失败再做污染归属鉴定`)
      return null
    }

    snapshotRoot = mkdtempSync(join(tmpdir(), 'sillyspec-gate-'))
    // P0-4：可选 baselineCommit——以变更基线树建快照（而非现 HEAD，后者可能已混入并行会话提交）；
    // 缺省 HEAD 保持旧调用方行为零变化。
    git(cwd, ['worktree', 'add', '--detach', '--quiet', snapshotRoot, baselineCommit || 'HEAD'])
    // 登记账本（D-004@v2）：进程被杀时 cleanup 不跑，条目是残留唯一的可追踪凭据
    registerGateSnapshot({ runtimeRoot, snapshotRoot })

    // 会话文件 overlay：主仓工作区版本覆盖进快照（本会话的最新态；文件不存在=已删，跳过）。
    // sourceRoot（verify 门定向跑用，2026-09-10 驾驭小结第八批）：overlay 源切换为本变更
    // worktree 根——「--worktree 定向跑本变更分支内容」的快照实现（缺省仍是主仓 cwd）。
    // .sillyspec/ 跳过面收窄（P2-d 落地实证的快照盲区）：原一刀切跳过整个 .sillyspec/ ——
    // 会话声明的 tracked docs（module-map 补录/知识库/模块卡）进不了快照，门禁读到 HEAD
    // 旧版恒误报（src 未录 module-map 的修复在主仓生效、快照里仍然失败）。真正需要隔离的
    // 是共享运行时面：.runtime/（sqlite 锁/在途 marker）与 quicklog/（跨会话共享账本）；
    // local.yaml 由下方 cfg 段显式复制（单一来源，不经 overlay）。
    const overlayRoot = sourceRoot || cwd
    // 双写一致性（2026-09-20 红线机检变更实证：主 agent 在主仓直写而 execute 已建 worktree 时，
    // overlay 源=worktree 拿陈旧内容盖掉快照 HEAD 的新版——快照内 import 找不到新导出→门禁假红）。
    // 祖先判据（fr-index-l2 二次实证升级）：基线优先取 merge-base 的每文件祖先内容
    //（git show mb:file——worktree 有自家 checkpoint 提交时，快照 HEAD 不是公共祖先，
    // wtDiff/cwdDiff 同谱不可分；祖先内容可精确分「worktree 停在分叉点=陈旧」与「真有修改」）。
    // 两份都变于祖先且互不相等（真双写分叉）→ 显式警告 + 取 cwd（主仓直写=本会话最新编辑位约定）。
    // 行尾归一（坑 autocrlf-byte-misjudge）：本机 autocrlf=true 时快照 checkout 是 CRLF、
    // 工作区文件常是 LF——字节直比会误判「两边都改」。比较一律 CRLF→LF 归一后做。
    // 对称 trim（坑 gate-snapshot-ancestor-trim，2026-09-20 taskcard-yaml-hardgate verify 实证）：
    // git() 助手对全部输出 .trim()（rev-parse 场景需要），git show 的祖先内容因此被剥掉尾换行——
    // 与磁盘读取（仅 CRLF 归一）不对称，已存在文件恒 anc!==cwd 误判「双写分叉」取主仓旧版，
    // worktree 交付的修改进不了 verify 门快照→门假红（新文件因主仓不存在幸免）。比较三侧
    // 统一 normalizeEol+trim 同口径——首尾空白差异不参与分叉判定（语义修改不会只差首尾空白）。
    const normalizeEol = (buf) => String(buf).replace(/\r\n/g, '\n')
    const cmpText = (t) => normalizeEol(t).trim()
    const headFileContent = (rel) => {
      if (mergeBase) {
        try {
          const anc = git(cwd, ['show', `${mergeBase}:${rel}`])
          if (typeof anc === 'string') return cmpText(anc)
        } catch { /* 祖先无此文件（新增文件）→ 落到快照 HEAD 口径 */ }
      }
      try { return cmpText(readFileSync(join(snapshotRoot, rel))) } catch { return null }
    }
    // 单文件 overlay（判定面 files 与携带面 carriedFiles 共用，2026-10-20-gate-snapshot-
    // carried-deps 提取）：源=overlayRoot；worktree 模式经三态判定（陈旧取主仓/正常取
    // worktree/分叉取 worktree 血统 M2）；源侧不存在返回 false（已删/不在场不拷）。
    const overlayOne = (f) => {
      const isSillyspecRuntime = typeof f === 'string' && (f.startsWith('.sillyspec/.runtime/') || f.startsWith('.sillyspec/quicklog/') || f === '.sillyspec/local.yaml' || f === '.sillyspec/.sillyspec-platform.json')
      if (typeof f !== 'string' || f.includes('..') || f.startsWith('/') || isSillyspecRuntime) return false
      let src = join(overlayRoot, f)
      if (sourceRoot && sourceRoot !== cwd) {
        const wtPath = join(sourceRoot, f), cwdPath = join(cwd, f)
        if (existsSync(wtPath) && existsSync(cwdPath)) {
          let wtText = null, cwdText = null
          try { wtText = cmpText(readFileSync(wtPath)) } catch { /* 读失败不介入 */ }
          try { cwdText = cmpText(readFileSync(cwdPath)) } catch { /* 读失败不介入 */ }
          if (wtText !== null && cwdText !== null && wtText !== cwdText) {
            const base = headFileContent(f)
            const wtDiff = base === null || wtText !== base
            const cwdDiff = base === null || cwdText !== base
            if (cwdDiff && !wtDiff) {
              src = cwdPath // 主仓直写新、worktree 停在基线 → 取主仓
            } else if (!(wtDiff && !cwdDiff)) {
              // M2（2026-09-21-r5-efficiency-batch2 D-002@v2）：双写分叉改取 worktree 分支版——sourceRoot=worktree
              // 定向跑的语义=验证本变更分支交付（batch1 实证：分叉取主仓拿走无本变更代码的版本，配上
              // worktree 新增测试文件 → src/test 血统断裂 → module 实测假红一轮）。主仓侧同文件异动是
              // 干扰源，其内容在 apply/对齐后由主仓单源复核兜底。
              console.warn(`⚠️ 快照双写分叉：${f} 在主仓与 worktree 均有不同修改——取 worktree 分支版（本变更交付血统）；主仓侧改动若需保留请 apply/对齐后复跑`)
              src = wtPath
            } // wtDiff && !cwdDiff → 保持 worktree（正常流零改变）
          }
        }
      }
      if (!existsSync(src)) return false
      const dst = join(snapshotRoot, f)
      mkdirSync(dirname(dst), { recursive: true })
      copyFileSync(src, dst)
      return true
    }
    let overlaid = 0
    for (const f of files) { if (overlayOne(f)) overlaid++ }

    // 携带面 overlay（2026-10-20-gate-snapshot-carried-deps，坑 verify-gate-…-three-defects
    // 缺陷二）：他者声明文件从判定面剔除但物理携带进快照——快照复现本变更实测时真实的依赖
    // 环境（worktree 模式≈worktree 自洽态；in-place≈主仓混合树）。坑文场景：本变更文件 import
    // 他者未提交导出（quick 的 stripPathPrefix）→ 原快照装 HEAD 旧版必 TypeError 假红，携带后
    // 自洽。判定面（files/overlaid）不含携带件——归属语义不变，假红可经控制台清单归因到他者。
    const carriedList = []
    if (Array.isArray(carriedFiles) && carriedFiles.length > 0) {
      for (const f of carriedFiles) {
        if (files.includes(f)) continue // 判定面已含（own 声明优先级高于他者）——不重复拷
        if (overlayOne(f)) carriedList.push(f)
      }
    }

    // 环境目录链接（坑 gate-snapshot-env-mismatch，2026-09-12 驾驭第十三批③，用户实证：
    // 沙箱实测 venv 不装 dev 依赖（xdist 缺失）+ node_modules 缺失——快照只链 node_modules 时
    // Python 项目的 commands.test 在快照内找不到 venv，误伤持续且难归因）。链接面扩 venv 族
    // （.venv/venv/env——链接后 dev 依赖与主仓同源，不缺 xdist）；链接失败/主仓本就没有时
    // ⚠️ 显式可见（环境不一致的门禁会持续误伤——宁可吵不可静默错）。
    // 递归依赖发现（坑 gate-snapshot-monorepo-layout，2026-09-12 驾驭第十五批①，用户实证
    // 「对 monorepo 依赖布局完全不可用，四次重试才定位」）：pnpm/nx/lerna workspace 的
    // packages/<pkg>/node_modules 子目录依赖不在根四目录——深度≤3 扫描发现集逐个 junction。
    const envRelDirs = discoverEnvDirs(cwd)
    for (const rel of envRelDirs) {
      const src = join(cwd, rel)
      const dst = join(snapshotRoot, rel)
      try {
        mkdirSync(dirname(dst), { recursive: true })
        symlinkSync(src, dst, 'junction')
      } catch (e) {
        console.warn(`⚠️ 门禁快照环境目录链接失败（${rel}）：${e && e.message ? e.message : e}——快照内实测可能因缺该目录误伤，失败时先核对快照环境`)
      }
    }
    if (envRelDirs.length === 0) {
      console.warn(`⚠️ 门禁快照：主仓未发现任何环境目录（node_modules / venv 族，含子包递归）——commands.test/lint 若依赖它们将快照/主仓都不可用（环境未安装？）`)
    }

    // 环境完整性预检（坑 gate-snapshot-env-mismatch 二阶，2026-09-12 驾驭第十四批①，用户
    // 实证「verify lint 沙箱必挂 node_modules 缺失只能 advisory」）：主仓存在某环境目录而
    // 快照内缺失（链接失败/布局差异）→ 快照对该仓 commands 是假环境，实测必挂——快照作废
    // 回退主仓现行为（主仓口径可能被并行脏文件污染，但环境真实；两害取轻 + 回退原因可见）。
    const envMissing = envDirsLinked(cwd, snapshotRoot)
    if (envMissing.length > 0) {
      setFail(`环境目录链接不完整（${envMissing.join('、')} 在主仓存在、快照内缺失）——快照作废回退主仓实测`)
      console.warn(`⚠️ 门禁快照环境不完整（${envMissing.join('、')} 在主仓存在、快照内缺失）——快照作废回退主仓实测（宁可主仓口径不可假沙箱硬挂；回退后失败先做污染归属鉴定）`)
      // 与正常 cleanup/失败 catch 同一清理体：双清确认才销账（该早退曾残留旧式 --quiet
      // 清理与无重试 rmSync——独立审查 P1-1 根因未除尽的漏网面）
      try {
        const { dirRemoved: dGone, worktreeCleaned: wClean } = cleanupSnapshot({ snapshotRoot, cwd })
        if (dGone && wClean) unregisterGateSnapshot({ runtimeRoot, snapshotRoot })
      } catch {}
      return null
    }

    // env 钉定缓存链接面（r5l 方案 5 / P17，通用机制见 resolvePinnedCacheLinks jsdoc）：
    // 工具把缓存钉在仓内（UV_CACHE_DIR=.uv-cache 类）时 gitignored 不进 HEAD，快照缺它 →
    // 构建隔离环境（含已装构建后端）缺失 → 快照内构建假红。junction 同相对路径进快照，
    // 与环境目录族同款链接原语。整段 fail-soft：链接失败只 warn 不作废快照（缓存面缺失的
    // 影响是工具自身的构建失败，失败输出自带归因提示）；未钉定/钉在仓外 → 全段零行为零输出。
    const pinnedCacheLinks = []
    for (const link of resolvePinnedCacheLinks({ cwd })) {
      if (!existsSync(link.srcAbs)) continue
      const dst = join(snapshotRoot, link.rel)
      try {
        mkdirSync(dirname(dst), { recursive: true })
        symlinkSync(link.srcAbs, dst, 'junction')
        pinnedCacheLinks.push({ envName: link.envName, tool: link.tool, rel: link.rel })
      } catch (e) {
        console.warn(`⚠️ 门禁快照构建缓存链接失败（${link.envName}=${link.rel}）：${e && e.message ? e.message : e}——快照内该工具构建可能缺缓存假红，失败先对照主仓口径`)
      }
    }
    if (pinnedCacheLinks.length > 0) {
      console.log(`🔬 门禁快照构建缓存面：${pinnedCacheLinks.map((x) => `${x.envName}=${x.rel}`).join('、')} 已 junction 进快照（P17：gitignored 仓内缓存携带构建隔离环境——缺它快照内构建假红；⚠️ 活链接，快照内构建写穿回主仓缓存）`)
    }

    // gate_snapshot.commands 命令面（D-002@v2，2026-09-17-feedback-hardening R1，用户
    // 2026-09-17 负面①实证「全量快照必挂」）：主仓侧生成物缺失（fresh clone 未跑
    // postinstall）或过期时，copy 面只搬「主仓现有态」供给缺失/陈旧态——本段在环境链接
    // 就位后、copy 面前于快照根逐条执行 postinstall 类生成命令，产出「本仓应然态」（命令
    // 产出真实文件 → copy 面对已存在 dst 跳过，新鲜度优先）。配置恒从主仓 cwd 读原文
    //（local.yaml 复制段在后面，快照内副本不采信——与 copy 键同源）。未配置 → 全段空转
    // 零输出（存量快照逐字节不变）；整段 try/catch fail-open：任何异常只 warn 不作废快照。
    try {
      const gsCfgPath = join(cwd, '.sillyspec', 'local.yaml')
      const gsCommands = existsSync(gsCfgPath) ? parseGateSnapshotCommands(readFileSync(gsCfgPath, 'utf8')) : []
      if (gsCommands.length > 0) {
        console.log(`🔬 门禁快照 commands 面：${gsCommands.length} 条 gate_snapshot.commands 在快照内逐条执行（cwd=快照根，产出本仓应然态生成物）`)
        console.warn(`⚠️ 环境目录是活链接：命令不得改写 node_modules/venv 等环境目录（写会穿透到主仓）——只放生成物命令（npm run gen:build-id 类）`)
        runGateSnapshotCommands(snapshotRoot, gsCommands)
      }
    } catch (e) {
      console.warn(`⚠️ gate_snapshot.commands 执行段异常（不作废快照）：${e && e.message ? e.message : e}`)
    }

    // gate_snapshot.copy 面（R4 / D-002@v1，2026-09-16-friction5-hardening）：gitignored
    // 生成物从主仓 junction/复制进快照。位置=环境目录链接段之后（环境优先级最高）、
    // local.yaml 复制段之前（从主仓 cwd 读原文——快照内 local.yaml 是稍后才复制的复制件，
    // 且 copy 面必须先于复制生效）；overlay 已在上面完成（dst 已存在即跳过，本变更最新态优先）。
    // 未配置 gate_snapshot.copy → 全段空转零行为（见 applyGateSnapshotCopy jsdoc）。
    applyGateSnapshotCopy(cwd, snapshotRoot)

    // local.yaml（gitignore 不进 HEAD；门禁命令配置来源）+ package-lock 保持 HEAD 版（npm test 不装新依赖）
    for (const cfg of [join('.sillyspec', 'local.yaml')]) {
      const src = join(cwd, cfg)
      if (existsSync(src)) {
        mkdirSync(dirname(join(snapshotRoot, cfg)), { recursive: true })
        copyFileSync(src, join(snapshotRoot, cfg))
      }
    }

    // ── overlay import 闭合冒烟（坑 verify-sandbox-overlay-partial-state-importerror，
    // 2026-09-13 实证：in-place 变更的文件集含主仓未提交并行 WIP——「改了引用方没改被引用方」
    // 的部分态进快照，模块子集测试 197 ERROR 只能人工三步排查）──
    // 对 overlay 进快照的 .py 文件逐个 `python -c import`（用快照内链接的 venv 解释器）；
    // ImportError/SyntaxError → 该文件回退 HEAD 版（git show）+ warn——半成品坏文件不进沙箱，
    // HEAD 健版保证 import 图闭合。新增文件（HEAD 无版）无法回退 → 醒目 warn 保留。
    // 全链 fail-open：找不到解释器/基建异常只 warn 不作废快照（主场景是 Python 项目，
    // JS/TS 的 vitest load 冒烟成本高留后续）。
    const overlaidPyFiles = [...files, ...carriedList].filter(f => typeof f === 'string' && f.endsWith('.py')
      && !f.startsWith('.sillyspec/')
      && existsSync(join(snapshotRoot, f)))
    if (overlaidPyFiles.length > 0 && !skipImportSmoke) {
      const pythonBin = findSnapshotPython(envRelDirs, snapshotRoot)
      if (pythonBin) {
        runOverlayImportSmoke(pythonBin, snapshotRoot, overlaidPyFiles)
      } else {
        console.warn(`⚠️ 快照 overlay 冒烟跳过：快照内未找到 python 解释器（venv 族未链接）——并行半成品部分态可能引发 ImportError 假红，实测红先 SNAPSHOT_OFF 对照`)
      }
    }

    const cleanup = () => {
      // 残留不再「交 OS tmp 清理」（%TEMP% 不会被 OS 清）——删不掉的快照由账本回收路径
      // （下个 create 前按 TTL×pid 双闸自愈，2026-09-24-gate-snapshot-lifecycle）兜底；
      // 销账只在「目录+worktree 注册双清确认」后执行（D-004@v2），删不掉保留条目待下轮
      try {
        const { dirRemoved, worktreeCleaned } = cleanupSnapshot({ snapshotRoot, cwd })
        if (dirRemoved && worktreeCleaned) unregisterGateSnapshot({ runtimeRoot, snapshotRoot })
      } catch { /* 双失败已由 cleanupSnapshot 吞掉；条目保留 */ }
    }
    return { snapshotRoot, cleanup, overlaid, pinnedCacheLinks, carriedFiles: carriedList, carried: carriedList.length }
  } catch (e) {
    // 基建失败（worktree add 拒绝/磁盘满/…）：尽力清理后回退主仓；销账同走双清确认
    // （D-004@v2：清不掉的条目保留待回收——它不是悬空条目，是待回收记录）。
    // 异常细节不再静默（坑 snapshot-fallback-reason-blind）：failRef 带原因 + warn 落日志。
    setFail(`快照基建异常: ${e && e.message ? e.message : e}`)
    try { console.warn(`⚠️ 门禁快照基建失败（回退主仓实测）: ${e && e.message ? e.message : e}`) } catch { /* 输出失败不影响回退 */ }
    if (snapshotRoot) {
      try {
        const { dirRemoved, worktreeCleaned } = cleanupSnapshot({ snapshotRoot, cwd })
        if (dirRemoved && worktreeCleaned) unregisterGateSnapshot({ runtimeRoot, snapshotRoot })
      } catch {}
    }
    return null
  }
}


/** symlink-store 包管理布局探测：命中即 junction 快照不可靠。返回布局名或 null。 */
export function detectSymlinkStoreLayout(cwd) {
  try {
    if (existsSync(join(cwd, 'pnpm-lock.yaml'))) return 'pnpm'
    if (existsSync(join(cwd, 'bun.lockb')) || existsSync(join(cwd, 'bun.lock'))) return 'bun'
    if (existsSync(join(cwd, 'lerna.json'))) return 'lerna'
    // ── 子目录 lockfile（apps 型 monorepo——2026-09-30-snapshot-symlink-store-subdir）──
    // 实证：multi-agent-platform（frontend/ + sillyhub-daemon/ 各自 pnpm-lock.yaml，根目录无
    // lockfile）漏检 → 快照照建，verify 收敛循环每轮 ~160s 纯烧快照构建/junction。packages/*
    // workspace 型不扫（该形态 lockfile 在根，根判据已覆盖）。子目录命中=该 app 的
    // node_modules 符号链接网同样跨根失效——跳快照回主仓是既有保守裁决（宁主仓口径）。
    try {
      for (const e of readdirSync(cwd, { withFileTypes: true })) {
        if (!e.isDirectory()) continue
        if (e.name === 'node_modules' || e.name.startsWith('.')) continue
        const d = join(cwd, e.name)
        if (existsSync(join(d, 'pnpm-lock.yaml'))) return `pnpm(subdir:${e.name})`
        if (existsSync(join(d, 'bun.lockb')) || existsSync(join(d, 'bun.lock'))) return `bun(subdir:${e.name})`
        if (existsSync(join(d, 'lerna.json'))) return `lerna(subdir:${e.name})`
      }
    } catch { /* 根不可读（与非仓目录同语义）→ 落到 packageManager 判据 */ }
    try {
      const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))
      const pm = pkg && pkg.packageManager ? String(pkg.packageManager) : ''
      if (/pnpm@/.test(pm)) return 'pnpm(packageManager)'
      if (/yarn@/.test(pm)) return 'yarn(packageManager)'
      if (/bun@/.test(pm)) return 'bun(packageManager)'
    } catch { /* 无 package.json/损坏 → 仅锁文件判据 */ }
    return null
  } catch { return null }
}

/** 环境目录名集（根与子包通用） */
const ENV_DIR_NAMES = new Set(['node_modules', '.venv', 'venv', 'env'])

/**
 * 「env 钉定缓存目录」注册表（r5l-forensic-verdict 方案 5 / P17，用户裁定走通用机制不做
 * 单一工具硬编码）：构建/包管理工具用 env var 把缓存钉在**仓内**（相对 cwd 或仓内绝对路径）
 * 时，该目录 gitignored 不进 HEAD——隔离快照（HEAD worktree）天然缺它，快照内构建隔离
 * （uv builds-v0 / pip build 隔离环境）拿不到已装好的构建后端（P17：hatchling EPERM 假红
 * 两轮卡 37min）。机制对任意工具通用：解析「注册的 env var → 仓内路径 → junction 进快照
 * 同相对路径」，工具只是注册表一行数据——扩新工具（cargo/poetry/自定义）加一行即可，
 * 不新增代码分支。家目录缺省形态（~/.cache/uv、%LOCALAPPDATA%/uv 等）**刻意不链接**：
 * 快照内命令继承完整进程 env，家目录绝对路径直达真实缓存，junction 同一批文件零机制增益。
 * pnpm-store 族不入表：符号链接 store 经 junction 跨根失效（detectSymlinkStoreLayout 先例）。
 */
const PINNED_CACHE_ENV_VARS = [
  { env: 'UV_CACHE_DIR', tool: 'uv' },
  { env: 'PIP_CACHE_DIR', tool: 'pip' },
  { env: 'POETRY_CACHE_DIR', tool: 'poetry' },
]

/**
 * 解析 env 钉定的仓内缓存目录（纯解析，不做链接/IO 判存在——可测性）。
 * 规则：注册表逐项取 env 值；相对路径按 cwd 解析（与 uv/pip 相对 cwd 语义一致）；解析后
 * 落在仓内（relative 不出仓）才算钉定缓存；仓外路径（家目录/自定义绝对位置）经继承 env
 * 直达，不属于本面。同 var 多次出现取首个命中。
 * @returns {{ envName: string, tool: string, srcAbs: string, rel: string }[]} 仓内钉定缓存清单
 */
export function resolvePinnedCacheLinks({ cwd, env = process.env } = {}) {
  const out = []
  for (const entry of PINNED_CACHE_ENV_VARS) {
    const v = env[entry.env]
    if (!v || !String(v).trim()) continue
    const abs = isAbsolute(String(v).trim()) ? String(v).trim() : resolve(cwd, String(v).trim())
    let rel = null
    try { rel = relative(cwd, abs) } catch { continue }
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue // 仓外直达，无需链接
    if (out.some((x) => x.rel === rel.split('\\').join('/'))) continue
    out.push({ envName: entry.env, tool: entry.tool, srcAbs: abs, rel: rel.split('\\').join('/') })
  }
  return out
}

/**
 * 递归依赖发现（坑 gate-snapshot-monorepo-layout）：深度 ≤3 扫描（跳过环境目录自身内部/
 * .git/dist/build/.sillyspec），返回所有环境目录的仓库根相对 POSIX 路径（含根四目录）。
 * pnpm/nx/lerna workspace 的 packages/<pkg>/node_modules 覆盖。
 */
export function discoverEnvDirs(cwd, { maxDepth = 3 } = {}) {
  const out = []
  const skip = new Set(['.git', 'dist', 'build', '.sillyspec', 'out', 'target'])
  const walk = (dir, rel, depth) => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (!e.isDirectory() || skip.has(e.name)) continue
      const childRel = rel ? rel + '/' + e.name : e.name
      if (ENV_DIR_NAMES.has(e.name)) {
        out.push(childRel)
        continue // 环境目录内部不再下钻（node_modules/node_modules 无意义且巨大）
      }
      if (depth < maxDepth) walk(join(dir, e.name), childRel, depth + 1)
    }
  }
  walk(cwd, '', 0)
  return out
}

/**
 * 环境完整性纯检（坑 gate-snapshot-env-mismatch 二阶，发现集口径）：主仓存在（递归发现）
 * 而快照缺失的环境目录清单。任一命中 = 快照对该仓 commands 是假环境，调用方作废回退主仓。
 * @returns {string[]} 缺失目录相对路径（空数组 = 完整/主仓本就无环境目录）
 */
export function envDirsLinked(cwd, snapshotRoot) {
  const missing = []
  for (const rel of discoverEnvDirs(cwd)) {
    try {
      if (existsSync(join(cwd, rel)) && !existsSync(join(snapshotRoot, rel))) missing.push(rel)
    } catch { missing.push(rel) /* 判定异常按缺失算（保守作废快照） */ }
  }
  return missing
}

/**
 * 快照内实测失败的归属提示（坑 gate-snapshot-monorepo-layout 配套：用户四次重试才从日志
 * 摸到 Temp\sillyspec-gate-* 路径——失败时路径/疑点/对照复跑出口必须直给）。
 * 调用方在「快照内执行且失败」的分支打印。
 */
export function printSnapshotFailureHint(snapInfo, { offEnv = 'SILLYSPEC_VERIFY_GATE_SNAPSHOT_OFF' } = {}) {
  if (!snapInfo || !snapInfo.snapshotRoot) return
  console.error(`   🔬 本次实测执行于隔离快照：${snapInfo.snapshotRoot}（HEAD + 本变更 ${snapInfo.changeFileCount ?? '?'} 个文件${snapInfo.sourceRoot ? '，overlay 自 worktree' : ''}${snapInfo.carriedFiles && snapInfo.carriedFiles.length > 0 ? `，携带 ${snapInfo.carriedFiles.length} 个他者声明文件（依赖自洽面）` : ''}）`)
  // 2026-10-20-gate-snapshot-carried-deps 评审 F3 清偿：携带面在场时他者文件**在**疑点内
  // （原「并行污染不在疑点内」只对未声明脏文件成立——携带件是声明过的他者内容）。
  if (snapInfo.carriedFiles && snapInfo.carriedFiles.length > 0) {
    const preview = snapInfo.carriedFiles.slice(0, 5).join('、')
    console.error(`   失败疑点排查顺序：① 本变更文件自身的真实失败（最常见）→ 修代码；② 携带的他者声明文件坏半态（${snapInfo.carriedFiles.length > 5 ? `${preview} 等` : preview}——他者变更在途内容，非本变更面）→ 核对他者变更状态或 SNAPSHOT_OFF 对照；③ 快照环境差异（monorepo 依赖布局/环境目录链接缺失）→ 设 ${offEnv}=1 回退主仓复跑对照——主仓过而快照挂即环境问题。`)
  } else {
    console.error(`   失败疑点排查顺序：① 本变更文件自身的真实失败（最常见）→ 修代码；② 快照环境差异（monorepo 依赖布局/环境目录链接缺失）→ 设 ${offEnv}=1 回退主仓复跑对照——主仓过而快照挂即环境问题；③ 并行污染已被快照隔离，不在疑点内。`)
  }
}

/**
 * verify 门专用快照（2026-09-10 驾驭小结第八批，用户第二次真实阻塞：verify 实测门跑
 * main 工作区，多会话并发任何人的 WIP 都能弄红别人的门）。等价「--worktree 定向跑」：
 * overlay 文件集 = resolveVerifyChangedFiles（worktree-aware：含 merge-base 补齐与
 * working-tree），overlay 源 = 本变更 worktree 根（meta 感知；in-place 退主仓 cwd）——
 * 并行会话**未声明**的在途脏文件物理不进快照（隔离核心）；他者**显式声明**的文件以携带面
 * 物理进快照（2026-10-20-gate-snapshot-carried-deps：依赖自洽——判定/归因面仍剔除）。
 * 变更文档（changes/<name>/**，test_strategy 的 module-impact.md 等消费）从主仓 specBase 随快照复制。
 * @param {{ cwd: string, changeName: string, specBase: string, platformOpts?: object }} opts
 * @returns {Promise<{snapshotRoot: string, cleanup: () => void, overlaid: number, changeFileCount: number}|null>}
 */
export async function createVerifyGateSnapshot({ cwd, changeName, specBase, platformOpts = {}, failRef = null }) {
  const setFail = (reason) => { if (failRef && typeof failRef === 'object') failRef.reason = reason }
  try {
    const { resolveVerifyChangedFiles } = await import('../verify-postcheck.js')
    const { resolveRuntimeRoot } = await import('./shared.js')
    // 账本 runtimeRoot（2026-09-24-gate-snapshot-lifecycle task-03）：函数级解析一次，
    // 平台/漂移模式口径与本函数内他处一致；解析失败退 null（账本链路 no-op，禁 cwd 猜）
    let verifyRuntimeRoot = null
    try { verifyRuntimeRoot = resolveRuntimeRoot(platformOpts, specBase) } catch { verifyRuntimeRoot = null }
    const { splitOwnVsForeignDiffFiles } = await import('../foreign-declared.js')
    // 变更文件集为空三分成因区分（坑 snapshot-fallback-reason-blind）：null=git 不可用/解析
    // 失败；[]=HEAD 无 diff；他者声明过滤清空在下方单独计——三者处置同为回退主仓，但排查
    // 出路完全不同，笼统「变更文件集为空」曾把 pnpm 布局拒建也误标成它。
    const rawChangeFiles = resolveVerifyChangedFiles(cwd, changeName, null, {
      specBase, includeWorkingTree: true,
    })
    let changeFiles = rawChangeFiles || []
    if (changeFiles.length === 0) {
      setFail(rawChangeFiles === null
        ? '变更文件集为空（git 不可用/解析失败——非 git 仓或 git 异常，无从定向 overlay）'
        : '变更文件集为空（HEAD 无 diff——改动可能已全部提交，无可隔离面）')
      return null // 无变更文件集 → 无从定向，回退主仓
    }
    // 他者声明归属过滤（坑 verify-reconcile-foreign-wip 同款）：in-place 模式 working-tree
    // 并入后主仓全部在途文件进场——他者活跃变更显式声明的文件（quick --files / 他者 design
    // 清单）从**判定面**剔除，只留本变更相关面（无主文件保留，fail-closed 口径与 probe6 一致）。
    // 2026-10-20-gate-snapshot-carried-deps（坑 verify-gate-…-three-defects 缺陷二）：被剔
    // 文件改以「携带面」物理进快照（carriedFiles）——快照依赖自洽，判定/归属语义不变。
    let carriedForeignFiles = []
    try {
      const { foreign } = splitOwnVsForeignDiffFiles(cwd, changeName, changeFiles, { specBase, runtimeRoot: verifyRuntimeRoot })
      if (foreign.length > 0) {
        const foreignSet = new Set(foreign.map(x => x.file))
        carriedForeignFiles = changeFiles.filter(f => foreignSet.has(f))
        changeFiles = changeFiles.filter(f => !foreignSet.has(f))
        if (changeFiles.length === 0) {
          setFail(`变更文件集为空（${foreign.length} 个 diff 文件全部被他者声明过滤——并行会话声明面覆盖了本变更全部在途文件）`)
          return null
        }
      }
    } catch { /* 过滤失败退全量（fail-closed：宁可多 overlay 不漏本变更文件） */ }

    // overlay 源：worktree meta 感知（native worktree 在则从 worktree 根取「本变更分支内容」）
    let sourceRoot = null
    let snapMergeBase = null
    try {
      const { WorktreeManager } = await import('../worktree.js')
      const wm = new WorktreeManager({ cwd })
      const meta = wm.getMeta(changeName)
      if (meta && meta.worktreePath && meta.mode !== 'in-place-fallback' && existsSync(meta.worktreePath)) {
        sourceRoot = meta.worktreePath
        // 陈旧 worktree 判定（2026-09-20 fr-index-l2 实证）：主 agent 在主仓直写并提交后，
        // worktree 停在基线——内容三方（worktree/cwd/快照HEAD）判不出「领先」与「落后」
        // （同谱）。精确判据 = merge-base 的每文件祖先内容（git show mb:file）：
        // worktree 内容==祖先 → 陈旧（主仓取新）；≠ → worktree 有真修改（正常流保 worktree）。
        // 此处只算 mergeBase 一次（拓扑级），每文件祖先内容由 createGateSnapshot 按需取。
        try {
          const wtTip = git(sourceRoot, ['rev-parse', 'HEAD'])
          const mainHead = git(cwd, ['rev-parse', 'HEAD'])
          const mb = (wtTip && mainHead && wtTip !== mainHead) ? git(cwd, ['merge-base', wtTip, mainHead]) : null
          if (wtTip && mainHead && wtTip !== mainHead && mb) {
            snapMergeBase = String(mb).trim()
          }
        } catch { /* 拓扑判定失败退快照HEAD口径（既有兜底） */ }
      }
    } catch { /* meta 读取失败 → 主仓 cwd 源（files 已含本变更 working-tree 改动） */ }

    const snap = createGateSnapshot({ cwd, files: changeFiles, carriedFiles: carriedForeignFiles, sourceRoot, mergeBase: snapMergeBase, runtimeRoot: verifyRuntimeRoot, failRef })
    if (!snap) {
      // createGateSnapshot 已把具体原因写进同一 failRef；无 reason（旧形态兜底）补笼统口径
      if (failRef && typeof failRef === 'object' && !failRef.reason) setFail('快照基建不可用（createGateSnapshot 返回 null，无更细原因）')
      return null
    }
    if (snap.carriedFiles && snap.carriedFiles.length > 0) {
      const preview = snap.carriedFiles.slice(0, 5).join('、')
      console.log(`📦 快照携带 ${snap.carriedFiles.length} 个他者声明文件（依赖自洽面，不进判定/归因面；假红先核对他者变更）${snap.carriedFiles.length > 5 ? `：${preview} 等` : `：${preview}`}`)
    }

    // 变更文档随快照：module-impact.md（test_strategy=evidence-auto 消费）/tasks.md 等
    // 在 .sillyspec（gitignore）不进 HEAD，从主仓 specBase 复制 changes/<name>/**
    try {
      const changeDir = join(specBase, 'changes', changeName)
      if (existsSync(changeDir)) {
        const copyDir = (srcDir, dstDir) => {
          for (const e of readdirSync(srcDir, { withFileTypes: true })) {
            const s = join(srcDir, e.name); const d = join(dstDir, e.name)
            if (e.isDirectory()) { mkdirSync(d, { recursive: true }); copyDir(s, d) }
            else { mkdirSync(dirname(d), { recursive: true }); copyFileSync(s, d) }
          }
        }
        copyDir(changeDir, join(snap.snapshotRoot, '.sillyspec', 'changes', changeName))
      }
    } catch { /* 文档复制失败不连坐快照（test_strategy 降级 module 集仍可跑） */ }

    // changeFiles 透出（2026-10-29-open-metrics-gate task-03）：厚道 verify 质量扫描的 metrics
    // 增量门注入（SILLYSPEC_CHANGE_FILES）需要本快照自算的变更文件集——additive，既有消费方零感知。
    return { ...snap, changeFileCount: changeFiles.length, changeFiles, sourceRoot }
  } catch (e) {
    // 任一链路异常 → 回退主仓现行为。异常细节不再静默（坑 snapshot-fallback-reason-blind）：
    // failRef 带原因 + warn 落日志，排查不再靠 stdout 考古。
    setFail(`快照链路异常: ${e && e.message ? e.message : e}`)
    try { console.warn(`⚠️ 门禁快照链路异常（回退主仓实测）: ${e && e.stack ? e.stack.split('\n')[0] : e}`) } catch { /* 输出失败不影响回退 */ }
    return null
  }
}

/**
 * 快照口径观测字段（坑 snapshot-fallback-reason-blind，FR-04 落盘面）：--done 实测门把
 * used_snapshot 与降级原因经 runVerifyTestCheck 的 observability 通道带进 test-result.json
 * extra（对齐 2026-10-09 复用观测先例）。快照在场时记录随快照销毁（无可降级事实）；
 * 回退主仓时记录恰好落在主仓 .runtime——降级证据存活在主仓，与用途一致。
 * @param {boolean} used 快照是否真实在场
 * @param {{ reason?: string }|null} failRef createVerifyGateSnapshot 的出参（可 null）
 * @returns {{ used_snapshot: boolean, snapshot_fallback_reason?: string }}
 */
export function snapshotObservability(used, failRef) {
  if (used) return { used_snapshot: true }
  const reason = failRef && failRef.reason ? String(failRef.reason) : 'createVerifyGateSnapshot 返回 null（变更文件集为空 / 快照基建不可用）'
  return { used_snapshot: false, snapshot_fallback_reason: reason }
}
