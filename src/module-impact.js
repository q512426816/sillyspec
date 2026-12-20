/**
 * module-impact.js — `sillyspec module-impact` 的归类骨架生成
 * （2026-08-21 agent-手工产出审计第三批 D3）。
 *
 * archive 阶段的 module-impact.md 要求「模块影响矩阵」+「未匹配文件」两章节、≥20 行，
 * agent 此前从零手写整份矩阵。文件 × 模块的归属是纯机械分类（module-map paths 前缀匹配，
 * 与 scan diff 归属同源），影响类型判定（逻辑/数据结构/接口/调用关系/配置/新增）是语义——
 * 骨架预填「模块|文件|状态」三列，影响类型列留 <!--TODO--> 由 agent 逐行填。
 *
 * diff 源：resolveVerifyChangedFiles（worktree-aware，与 task-review 同源）；
 * module-map：.sillyspec/docs/<p>/modules/_module-map.yaml 的 modules.<id>.paths
 * （目录条目以 / 结尾按前缀匹配，与模块上下文索引读侧口径一致）。
 * 声明源（plan --done 首版，2026-09-08 刀②）：design 文件变更清单——代码未写、无 diff，
 * 归属分类同一套 module-map 前缀匹配，仅输入来源不同。
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'fs'
import { modulePathMatches } from './modules.js'
import { join } from 'path'
import { resolveVerifyChangedFiles } from './verify-postcheck.js'
import { resolveSpecDir } from './run/shared.js'
import { ownershipFacePaths } from './change-ownership.js'

/**
 * 轻量解析 _module-map.yaml：modules.<id>.paths 列表（手写解析同 parseRepoRegistry 风格，
 * 只取 paths 平面信息，status/doc 等忽略）。
 * @returns {Map<string, string[]>} moduleId → paths（posix）
 */
export function parseModuleMapPaths(yamlText) {
  const map = new Map()
  if (!yamlText) return map
  // CRLF 归一（Windows 生成的 map：块式行靠 \s*$/.trim() 蒙混，内联数组正则恒失配——
  // sillyhub-daemon 整图内联 CRLF 实证漏 343 条）
  const text = String(yamlText).replace(/\r\n/g, '\n')
  let currentModule = null
  let inPaths = false
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      inPaths = line.startsWith('modules:')
      currentModule = null
      continue
    }
    const modMatch = line.match(/^  ([A-Za-z0-9_.\-]+):\s*$/)
    if (modMatch) {
      currentModule = modMatch[1]
      inPaths = false
      continue
    }
    // 内联 paths 数组（ground truth 审计实证：sillyhub-daemon 整图内联写法，本解析器此前
    // 恒漏 343 条 paths＝归属全盲——对齐 parseModulePathsSubset / parseModuleMapSimple 的既有内联支持）
    const inlinePaths = currentModule && line.match(/^    paths: \[(.*)\]$/)
    if (inlinePaths) {
      if (!map.has(currentModule)) map.set(currentModule, [])
      for (const v of inlinePaths[1].split(',').map(s => s.trim()).filter(Boolean)) {
        const unquoted = v.replace(/^(['"])([\s\S]*)\1$/, '$2')
        map.get(currentModule).push(unquoted.replace(/\\/g, '/'))
      }
      inPaths = false
      continue
    }
    if (currentModule && /^    paths:\s*$/.test(line)) {
      inPaths = true
      if (!map.has(currentModule)) map.set(currentModule, [])
      continue
    }
    if (inPaths && currentModule) {
      const item = line.match(/^      - (.+)$/)
      if (item) {
        // 引号剥离（坑 map-quoted-path-deadmatch，2026-09-21 R4-L 实证）：docs/<p>/modules/
        // _module-map.yaml 存在带引号条目（"frontend/src/app/page.tsx"）——只 trim 不剥引号时
        // classifyFile 的 === / startsWith 恒失配，引号条目全是死路径（frontend map 790 条
        // 几乎全带引号＝整图失效）。仅首尾成对引号才剥（路径内部引号不动）。
        const raw = item[1].trim()
        const unquoted = raw.replace(/^(['"])([\s\S]*)\1$/, '$2')
        map.get(currentModule).push(unquoted.replace(/\\/g, '/'))
        continue
      }
    }
    // 结构守卫（坑 module-map-list-leak，2026-10-06-wallclock-entry 实测发现）：paths 收集只在
    // 「6 缩进项行 / 空行 / 注释」上存活，其余任何行——字段头（字段名开放集不枚举）、顶层段
    // （span_risk:/blast:）、异缩进项（2 缩进 "- prefixes:"）——终结收集，防 tags/aliases/
    // depends_on 字段项与顶层 blast prefixes 漏进 paths 污染 classifyFile 归属分类。
    inPaths = false
  }
  return map
}

function classifyFile(posixPath, modulePaths) {
  for (const [moduleId, paths] of modulePaths) {
    for (const p of paths) {
      // 目录条目以 / 结尾 → 前缀匹配；文件条目 → 精确或子路径（与模块上下文索引读侧口径一致）
      if (modulePathMatches(posixPath, p)) return moduleId
    }
  }
  return null
}

/**
 * 生成 module-impact.md 骨架。
 * @param {{ cwd: string, changeName: string, specDir?: string|null, sourceFiles?: string[]|null, origin?: string|null, ownership?: object|null }} opts
 *   sourceFiles：声明来源（plan --done 首版用 design 文件变更清单——此时代码未写、无 diff 可取）；
 *     缺省走 diff 来源（resolveVerifyChangedFiles，archive/execute 后的真实改动）。
 *   ownership：ChangeOwnership 快照（优先于上两者）——只取 ownershipFacePaths(snapshot) own 文件面；
 *     legacyFallback 时忽略回退。未传时行为与现网一致。
 *   origin：骨架首行的生成方说明（区分 plan 首版与 CLI 命令生成，追溯来源用）。
 * @returns {{ markdown: string, matchedCount: number, unmatchedCount: number }|null}
 *   无 module-map / 无可归类文件 → null（无可归类输入，agent 全手写）
 */
/**
 * 模块文档 sidecar 同步命令化（2026-09-09 刀批，轮次经济学 §3.1 模块文档同步项）：
 * quick/archive 两处 prompt 让 agent 手写 sidecar 追加行——机械部分（变更归属模块、
 * sidecar 追加、卡 updated_at 戳）CLI 代算，agent 只留卡片正文语义更新。
 * 幂等：sidecar 已含 `- <change> |` 行则跳过该模块；卡不存在只建 sidecar 不建卡（卡内容是语义）。
 * @returns {{ synced: string[], unmatched: string[], skipped: string[] }}
 */
export function syncModuleDocSidecars({ cwd, changeName, note, specDir = null }) {
  const specBase = resolveSpecDir(cwd, { specDir })
  // 复用 generateModuleImpactSkeleton 的 map 发现 + 归类（diff 来源）
  const skel = generateModuleImpactSkeleton({ cwd, changeName, specDir })
  if (!skel) return { synced: [], unmatched: [], skipped: [], reason: '无 module-map 或无 diff 可归类' }
  // 结构化归类直用（classified 含 project 归属；multimap-first-found-mismatch 同坑修复面）——
  // 不再反解 markdown（正则脆且丢 project 维度）。classified 缺席时兜底反解 + 首个 modules 目录。
  let mods = []
  if (Array.isArray(skel.classified) && skel.classified.length >= 0) {
    const seen = new Set()
    for (const r of skel.classified) {
      const key = r.project + '/' + r.module
      if (seen.has(key)) continue
      seen.add(key)
      mods.push({ project: r.project, module: r.module, modulesDir: join(specBase, 'docs', r.project, 'modules') })
    }
  } else {
    const modulesDir = findModulesDir(specBase)
    if (!modulesDir) return { synced: [], unmatched: [], skipped: [], reason: 'modules 目录不存在' }
    mods = [...new Set([...skel.markdown.matchAll(/^\| (\S+) \| `([^`]+)`/gm)].map(m => m[1]))]
      .map(mod => ({ project: null, module: mod, modulesDir }))
  }
  const unmatched = Array.isArray(skel.unmatchedFiles)
    ? skel.unmatchedFiles
    : [...skel.markdown.matchAll(/^- `([^`]+)` /gm)].map(m => m[1])
  const synced = []
  const skipped = []
  for (const { project: proj, module: mod, modulesDir } of mods) {
    const sidecarPath = join(modulesDir, `${mod}.changelog.md`)
    let sidecar = ''
    try { sidecar = readFileSync(sidecarPath, 'utf8') } catch { sidecar = '' }
    if (sidecar.includes(`- ${changeName} |`)) { skipped.push(proj ? `${proj}/${mod}` : mod); continue }
    const NL = String.fromCharCode(10)
    const line = `- ${changeName} | ${note || '(见该变更 quicklog/归档)'}`
    const base = sidecar
      ? sidecar.replace(/\n*$/, NL)
      : `# ${mod} 变更索引` + NL + NL
    writeFileSync(sidecarPath, base + line + NL)
    // 卡 updated_at 戳（存在才戳）
    const cardPath = join(modulesDir, `${mod}.md`)
    try {
      const card = readFileSync(cardPath, 'utf8')
      // 全量 ISO（机器可比时间戳，scan-postcheck 同字段同口径）——旧式 UTC 数字拼硬编码
      // '+08:00' 的瞬间恒早真实时刻 8h（数字取 UTC、偏移写死，机器无关地错）
      const stamped = card.replace(/^updated_at:.*$/m, `updated_at: ${new Date().toISOString()}`)
      if (stamped !== card) writeFileSync(cardPath, stamped)
    } catch { /* 卡不存在——sidecar 照写，卡内容留给 agent */ }
    synced.push(proj ? `${proj}/${mod}` : mod)
  }
  return { synced, unmatched, skipped }
}

function findModulesDir(specBase) {
  try {
    for (const p of readdirSync(join(specBase, 'docs'), { withFileTypes: true })) {
      if (!p.isDirectory()) continue
      const cand = join(specBase, 'docs', p.name, 'modules')
      if (existsSync(join(cand, '_module-map.yaml'))) return cand
    }
  } catch { /* 无 docs/ */ }
  return null
}

export function generateModuleImpactSkeleton({ cwd, changeName, specDir = null, sourceFiles = null, origin = null, ownership = null }) {
  const specBase = resolveSpecDir(cwd, { specDir })

  // 多项目 map 联合归类（坑 multimap-first-found-mismatch，2026-09-21 R4-L 实证）：docs/ 下
  // 各项目可各带 _module-map.yaml（对撞仓 5 个），原「取首个命中」让 daemon/frontend 文件对
  // 按目录序排前的 backend map 全失配——24 文件全未匹配、sidecar 也写错项目目录。联合口径：
  // 逐项目 classify、目录序首个命中 wins（单项目时联合退化为一图，行为不变）。
  const moduleMaps = []
  try {
    for (const p of readdirSync(join(specBase, 'docs'), { withFileTypes: true })) {
      if (!p.isDirectory()) continue
      const candidate = join(specBase, 'docs', p.name, 'modules', '_module-map.yaml')
      if (existsSync(candidate)) {
        const pm = parseModuleMapPaths(readFileSync(candidate, 'utf8'))
        if (pm.size > 0) moduleMaps.push({ project: p.name, modulePaths: pm })
      }
    }
  } catch { /* 无 docs/ */ }
  if (moduleMaps.length === 0) return null

  let sourceFileList
  if (ownership && ownership.legacyFallback !== true) {
    // ownership 口径（2026-12-18-shared-repo-change-ownership task-03 / FR-07）：文件输入只取本变更 own
    // 文件面（含已提交 own 文件与 own 工作区文件，含 own hunk 所在的混合文件）；own 面为空沿用返回 null。
    // legacyFallback（无 git/无 baseline）回退旧来源；resolveVerifyChangedFiles 签名与语义不动。
    sourceFileList = ownershipFacePaths(ownership).map((f) => f.split('\\').join('/')).filter((f) => !f.startsWith('.sillyspec/'))
  } else if (sourceFiles) {
    // NEW: 前缀剥离（坑 module-impact-new-prefix-mismatch，2026-09-10 驾驭小结③，用户实锤）：
    // design 清单待建文件带 NEW: 标记，pathMatches 比对侧早已剥（坑
    // platform-sync-progress-rollback-and-db-corruption 坑3「仅在比对处剥」），本归类是同
    // 语义比对（目标文件 × module-map paths）却漏剥——前缀不剥则 classifyFile 前缀匹配必
    // 失配，NEW 文件全部落「未匹配文件」逼手动回填。剥后与裸路径去重（NEW: a.js 与 a.js 同文件）。
    sourceFileList = [...new Set(sourceFiles
      .map(f => String(f).replace(/^NEW:\s*/, '').split('\\').join('/').trim())
      .filter(f => f && !f.startsWith('.sillyspec/')))]
  } else {
    // includeWorkingTree 同 verify module 子集（坑 module-subset-zero-hit-uncommitted）：
    // worktree 未提交改动也计入模块影响面（module-impact 按实际 diff 归属模块）
    const diffFiles = resolveVerifyChangedFiles(cwd, changeName, null, { includeWorkingTree: true, specBase }) || []
    sourceFileList = diffFiles.map(f => f.split('\\').join('/')).filter(f => !f.startsWith('.sillyspec/'))
  }
  if (sourceFileList.length === 0) return null

  const byModule = new Map()
  const classified = [] // {project, module, file}——syncModuleDocSidecars 按 project 落 sidecar 用
  const unmatched = []
  for (const f of sourceFileList) {
    let hit = null
    for (const m of moduleMaps) {
      const mod = classifyFile(f, m.modulePaths)
      if (mod) { hit = { project: m.project, moduleId: mod }; break }
    }
    if (hit) {
      if (!byModule.has(hit.moduleId)) byModule.set(hit.moduleId, [])
      byModule.get(hit.moduleId).push(f)
      classified.push({ project: hit.project, module: hit.moduleId, file: f })
    } else {
      unmatched.push(f)
    }
  }

  const L = [
    origin
      ? `# 模块影响分析（骨架由 ${origin} 生成）`
      : '# 模块影响分析（骨架由 `sillyspec module-impact --change <变更名>` 生成）',
    '',
    '> 文件×模块归属由 CLI 按 _module-map.yaml paths 前缀匹配预填；',
    '> **影响类型**（逻辑变更/数据结构变更/接口变更/调用关系变更/配置变更/新增）与 review 标记是语义判断，',
    '> 逐行把 <!--TODO--> 替换为真实结论——以 git diff 为准（真实 > 声明）。',
    '',
    '## 模块影响矩阵',
    '',
    '| 模块 | 变更文件 | 影响类型 | 需 review |',
    '|---|---|---|---|',
  ]
  const rows = [...byModule.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  for (const [moduleId, files] of rows) {
    for (const f of files) {
      L.push(`| ${moduleId} | \`${f}\` | <!--TODO--> | <!--TODO--> |`)
    }
  }
  L.push('')
  L.push('## 未匹配文件')
  L.push('')
  if (unmatched.length === 0) {
    L.push('无（全部变更文件已归属到模块）。')
  } else {
    L.push('以下变更文件未命中 _module-map.yaml 任何模块 paths——确认是模块索引过期（该跑 `sillyspec modules rebuild`）还是真的游离文件：')
    L.push('')
    for (const f of unmatched) L.push(`- \`${f}\` <!--TODO: 归属判定-->`)
  }
  L.push('')
  L.push('## 影响类型说明')
  L.push('')
  L.push('逻辑变更 / 数据结构变更 / 接口变更 / 调用关系变更 / 配置变更 / 新增；不确定的影响标 needs review。')
  L.push('')
  // 「更新结果」表骨架（2026-08-21 审查 CLI-3）：archive 前置死信门（extractPendingDocSyncRows；原 verify --done）
  // 与 archive 移动前校验同一口径硬校验本表无 pending 行，但骨架此前不产出该表——agent 只能
  // 从 gate 报错反推格式（plan.js prompt 自认的坑）。此处按矩阵命中模块机械生成行，agent 只回填状态。
  L.push('## 更新结果')
  L.push('')
  L.push('| 目标 | 操作 | 状态 |')
  L.push('|------|------|------|')
  for (const [moduleId] of rows) {
    L.push(`| \`modules/${moduleId}.md\` | 更新${moduleId}模块卡（本次变更涉及） | pending |`)
  }
  if (unmatched.length > 0) {
    L.push('| `_module-map.yaml` | <!--TODO: 有未匹配文件，判定模块索引是否需增改（modules rebuild）--> | pending |')
  } else {
    L.push('| `_module-map.yaml` | 无变化（未增删模块） | skipped |')
  }
  L.push('')
  L.push('规则：execute/verify 完成文档同步后把对应行回填 done；确定不同步的行改 skipped 并在操作列写明原因。')
  L.push('')

  return { markdown: L.join('\n'), matchedCount: sourceFileList.length - unmatched.length, unmatchedCount: unmatched.length, classified, unmatchedFiles: unmatched }
}
