/**
 * run/scan-profile.js（W6 Step2 从 run.js 抽出）。
 *
 * scan profile 数据生成 + quick scan CLI preflight/postcheck（自洽，不依赖 run.js 闭包）。
 * 安全锚：run.js 始终 barrel，本模块函数 run.js import 回来；无 test 直接 import，无需 re-export。
 *
 * 路径修正（相对 src/run/）：
 *   - executeScanPostcheck 的 scan-postcheck.js 动态 import './scan-postcheck.js' → '../scan-postcheck.js'
 *   - executeScanPostcheck 原冗余动态 import('fs'/'path'/'child_process') 删除，改顶部静态（execSync 实际未直接用，纯遗留）
 */
import { join, basename, extname } from 'node:path'
import { runtimeStatePath } from '../runtime-paths.js'
import { existsSync, readdirSync, statSync, mkdirSync, writeFileSync, unlinkSync, readFileSync } from 'node:fs'
import { safeGit, resolveRuntimeRoot } from './shared.js'
import { SCAN_REQUIRED_DOCS, SCAN_REQUIRED_DOCS_QUICK } from '../constants.js'

/**
 * 估算源码规模（文件数 + 字节数）—— 跨平台 Node 遍历，替代 Unix `find`（原生 Windows 无 find，
 * 原 find 失效会让所有 Windows 项目永远 fallback 到 standard profile）。
 * 扩展名限定源码后缀；skipDirs 排除依赖/构建产物/覆盖率等非源码目录；maxFiles 封顶避免超大仓库遍历过久
 * （超限时 fileCount 已远超 quick/standard 阈值，不影响 profile 判定）；maxDepth 兜底防极深嵌套产物。
 */
export function estimateSourceSize(cwd, maxFiles = 5000, maxDepth = 6) {
  const sourceExts = new Set(['.js','.ts','.tsx','.py','.java','.go','.rs','.rb','.php','.c','.cpp','.h','.jsx','.vue','.svelte'])
  // skipDirs：排除依赖、版本控制、构建产物、覆盖率、临时目录等非源码目录。
  // 原清单只排了 node_modules/.git/dist/build 等，漏了 .next/.nuxt/coverage/.svelte-kit 等构建产物，
  // 导致带构建产物的小项目被产物里的海量 .js 拉高 fileCount/sourceBytes → 误判 deep。
  const skipDirs = new Set([
    'node_modules', '.git', 'dist', 'build', 'out', 'target',
    '__pycache__', '.venv', 'venv',
    '.next', '.nuxt', '.output', '.svelte-kit', '.astro', '.turbo', '.parcel-cache',
    'coverage', '.nyc_output', '.vitest', '.cache',
    'vendor', 'bower_components',
    'dist-types',
    '.sillyspec', '.claude',
    'tmp', 'temp', '.tmp', 'logs',
  ])
  let fileCount = 0
  let sourceBytes = 0
  // stack 存 [dir, depth]：maxDepth 兜底，防极深嵌套的产物/生成目录在 skipDirs 漏网时被全遍历。
  const stack = [[cwd, 0]]
  while (stack.length) {
    const [dir, depth] = stack.pop()
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) }
    catch { continue }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!skipDirs.has(e.name) && depth < maxDepth) stack.push([join(dir, e.name), depth + 1])
      } else if (e.isFile() && sourceExts.has(extname(e.name))) {
        fileCount++
        try { sourceBytes += statSync(join(dir, e.name)).size } catch {}
        if (fileCount >= maxFiles) return { fileCount, sourceBytes }
      }
    }
  }
  return { fileCount, sourceBytes }
}

/**
 * 根据 project 规模计算 scan profile
 * quick:   fileCount≤30 && sourceBytes≤80KB && projectCount≤3 → 3 步，0 子代理，4 份文档
 * standard: fileCount≤200 && sourceBytes≤800KB → 压缩步骤，最多 1 子代理
 * deep:    大项目或 --deep → 完整流程
 */
export function computeScanProfile(cwd, platformOpts) {
  // 显式 profile flag 优先于自动判定（三档互斥由 command.js 检测；此处取首个命中即可）
  const flags = process.argv.slice(2)
  if (flags.includes('--quick')) {
    return { mode: 'quick', reason: '用户指定 --quick', maxAgentCalls: 0, maxDocs: SCAN_REQUIRED_DOCS_QUICK.length }
  }
  if (flags.includes('--standard')) {
    return { mode: 'standard', reason: '用户指定 --standard', maxAgentCalls: 1, maxDocs: 8 }
  }
  if (flags.includes('--deep')) {
    return { mode: 'deep', reason: '用户指定 --deep', maxAgentCalls: 4, maxDocs: 99 }
  }

  const specDir = platformOpts?.specRoot || join(cwd, '.sillyspec')
  const projectsDir = join(specDir, 'projects')
  let projectCount = 1
  try {
    if (existsSync(projectsDir)) {
      projectCount = readdirSync(projectsDir).filter(f => f.endsWith('.yaml')).length
    }
  } catch {}

  // 快速估算源码规模（Node 遍历，跨平台；原 Unix find 在原生 Windows 上失效会永远 fallback standard）
  let fileCount = 0
  let sourceBytes = 0
  try {
    const est = estimateSourceSize(cwd)
    fileCount = est.fileCount
    sourceBytes = est.sourceBytes
  } catch {
    // 遍历异常时假设中等规模
    return { mode: 'standard', reason: '无法估算项目规模', maxAgentCalls: 1, maxDocs: 8 }
  }

  if (fileCount <= 30 && sourceBytes <= 80_000 && projectCount <= 3) {
    return { mode: 'quick', reason: `${fileCount} 源文件, ${Math.round(sourceBytes / 1024)}KB`, maxAgentCalls: 0, maxDocs: SCAN_REQUIRED_DOCS_QUICK.length, _fileCount: fileCount, _sourceBytes: sourceBytes, _projectCount: projectCount }
  }
  if (fileCount <= 200 && sourceBytes <= 800_000) {
    return { mode: 'standard', reason: `${fileCount} 源文件, ${Math.round(sourceBytes / 1024)}KB`, maxAgentCalls: 1, maxDocs: 8, _fileCount: fileCount, _sourceBytes: sourceBytes, _projectCount: projectCount }
  }
  return { mode: 'deep', reason: `${fileCount} 源文件, ${Math.round(sourceBytes / 1024)}KB`, maxAgentCalls: 4, maxDocs: 99, _fileCount: fileCount, _sourceBytes: sourceBytes, _projectCount: projectCount }
}

/**
 * quick 档 3 步表构建（唯一真相）：applyScanProfileSteps（首进程裁剪）与 getStageSteps
 * （后续进程重取定义）共用。此前 quick 步骤表只在首进程 applyScanProfileSteps 里内联构建，
 * getStageSteps('scan') 恒返回 11 步注册表 → 同进程 outputStep 用注册表 defSteps[1] 渲染错位
 * prompt；跨进程 ensureStageSteps 见 3 vs 11 触发长度漂移重播种，quick 已完成步丢失、
 * agent 从未做过的注册表步骤被 --done（坑 scan-quick-profile-step-mismatch）。
 */
export function buildQuickScanSteps() {
  return [
    {
      name: '项目概览（自动探测）',
      status: 'pending',
      noAI: true,
      _cliAction: 'scanPreflight',
      prompt: '',
      outputHint: 'preflight 结果',
      optional: false
    },
    {
      name: '生成核心文档',
      status: 'pending',
      prompt: `## Quick Scan — 核心文档生成

当前为 quick profile（小项目自动判定 或 用户显式 --quick），一次性生成核心文档用于快速接入。

### 操作
1. 先跑 \`sillyspec scan facts\`（CLI 确定性抽取端点/依赖/规模，产物 {DOCS_ROOT}/scan/_facts.md，零 token）——PROJECT/ARCHITECTURE 的技术栈与集成事实以底稿为准，不重复 grep 发现
2. 读取项目结构和关键文件（package.json / pyproject.toml / README / 入口文件）
3. 生成以下 4 份文档并写入 \`{DOCS_ROOT}/scan/\`：
   - **PROJECT.md** — 项目简介、技术栈、模块划分
   - **ARCHITECTURE.md** — 架构概览、模块关系、技术决策
   - **CONVENTIONS.md** — 代码风格、框架隐形规则
   - **STRUCTURE.md** — 目录树 + 模块说明
4. 如发现子项目，注册到 \`{PROJECTS_ROOT}/\` 下

每份文档正文第 1 行直接写中文标题；frontmatter（author / created_at / source_commit / updated_at / generator / scan_depth: quick——标记快速接入的浅层版本，后续深度扫描 --deep 会识别此标记并覆盖升级）**由 CLI 在终检时自动注入，你不需要写 frontmatter、也不要跑 git 取值**。

### ⛔ 硬约束
- **严禁使用子代理（Agent/Task 工具）。** 所有文档在一个 turn 内完成。
- 不要搜索 .sillyspec/ .claude/ .git/ node_modules/ dist/ build/
- 关键事实（模块职责/技术栈组件/外部集成）须带反引号 path:line 引用（如 \`src/db.js:42\`，真实可核验——CLI postcheck 逐条核验）；不确定就不写行号，**禁止编造**
- --output 只需要列出生成的文件名，不要写长篇总结

### 输出
生成的文件列表`,
      outputHint: '文件列表',
      optional: false
    },
    {
      // 名字与注册表末步一致（按名匹配/迁移语义）；prompt 清空、noAI postcheck 自动执行
      name: '自检和提交',
      status: 'pending',
      prompt: '',
      outputHint: '结果',
      optional: false,
      noAI: true,
      _cliAction: 'scanPostcheck'
    }
  ]
}

/**
 * 根据 scanProfile 裁剪步骤
 * quick:   3 步 — CLI preflight / AI generate / CLI postcheck
 * standard: 跳过续扫检测(4), 跳过可选步骤(9)
 */
export function applyScanProfileSteps(stageData, profile, cwd, platformOpts) {
  const steps = stageData.steps
  const mode = profile.mode

  if (mode === 'quick') {
    // 3 步表构建抽至 buildQuickScanSteps（getStageSteps 同源复用，防跨进程 3 vs 11 漂移）
    stageData.steps = buildQuickScanSteps()
    return
  }

  if (mode === 'standard') {
    // 跳过 Step 9（flows+glossary，可选）。「断点续扫检测」不再跳过（2026-11-30-scan-p2-cleanup
    // FR-02）：noAI 化后零 token，其输出（缺失文档清单 + IR 增量 advisory）被 step 5 prompt 依赖。
    const skipNames = ['生成业务流程和术语表（可选）']
    for (const step of stageData.steps) {
      if (skipNames.includes(step.name) && step.status === 'pending') {
        step.status = 'skipped'
        step.skippedAt = new Date().toLocaleString('zh-CN', { hour12: false })
      }
    }
  }
}

/**
 * CLI-only: quick scan preflight
 * 收集项目快照，打印 summary，不调 AI
 */
export async function executeScanPreflight(cwd, platformOpts, scanProfile) {
  const specBase = platformOpts?.specRoot || join(cwd, '.sillyspec')
  const projectName = basename(cwd)
  console.log(`  📁 项目: ${projectName}`)
  console.log(`  📊 Profile: ${scanProfile.mode} (${scanProfile.reason})`)
  // 快速列出顶层结构（readdirSync 跨平台，避免 spawn shell + 5 个 grep 进程）
  try {
    const skip = new Set(['node_modules', '.git', '.sillyspec', '.claude'])
    const dirNames = readdirSync(cwd, { withFileTypes: true })
      .filter(d => d.isDirectory() && !skip.has(d.name) && !d.name.startsWith('.'))
      .slice(0, 20)
      .map(d => d.name)
    if (dirNames.length) {
      console.log(`  📂 目录: ${dirNames.join(', ')}`)
    }
  } catch {}
  console.log(`  ✅ Preflight 完成，准备生成核心文档\n`)
}

/**
 * CLI-only: quick scan postcheck
 * 执行文件存在性 + manifest 检查，不调 AI
 */
export async function executeScanPostcheck(cwd, platformOpts, scanProfile) {
  // scan-postcheck.js 在 src/，本模块在 src/run/ → 退一层（真环依赖，保留动态 import）
  const { runScanPostCheck, printScanPostCheckResult, stampScanDocHeaders } = await import('../scan-postcheck.js')
  const specDir = platformOpts?.specRoot || null
  // ② frontmatter CLI 盖章（幂等，只补缺不覆盖）：quick 档注入含 scan_depth: quick
  const stamped = stampScanDocHeaders({ cwd, specDir, mode: scanProfile?.mode })
  if (stamped.fixed.length > 0) console.log(`  📝 frontmatter 已由 CLI 注入 ${stamped.fixed.length} 份文档`)
  const result = runScanPostCheck({
    cwd,
    specDir,
    scanProfile: scanProfile || null,
    scanMeta: {
      projectListParsed: true,
      manifestWritten: undefined,
    },
  })
  printScanPostCheckResult(result)
  // 写 manifest（如果还没写）
  if (platformOpts?.specRoot) {
    try {
      const manifestDir = platformOpts.specRoot
      let sourceCommit = null
      let sourceCommitError = null
      try {
        const gitResult = safeGit(cwd, ['rev-parse', 'HEAD'])
        sourceCommit = gitResult.value
        sourceCommitError = gitResult.error
      } catch (e) {
        sourceCommitError = e.message
      }
      mkdirSync(manifestDir, { recursive: true })
      const manifest = {
        scan_profile: {
          mode: scanProfile.mode,
          file_count: scanProfile._fileCount || 0,
          source_bytes: scanProfile._sourceBytes || 0,
          project_count: scanProfile._projectCount || 0,
          reason: scanProfile.reason,
        },
        workspace_id: platformOpts.workspaceId || null,
        scan_run_id: platformOpts.scanRunId || null,
        source_commit: sourceCommit,
        source_commit_error: sourceCommit === null ? (sourceCommitError || 'unknown') : undefined,
        generated_at: new Date().toISOString(),
        schema_version: 2,
      }
      const manifestPath = join(manifestDir, 'manifest.json')
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
      console.log(`  📄 manifest.json 已写入: ${manifestPath}`)
    } catch (e) {
      console.warn(`  ⚠️ manifest 写入失败: ${e.message}`)
    }
  }
}

// ─── noAI 化步骤动作（2026-09-05 ①：ls 级操作不值整轮 agent 往返） ─────────────

/** 已注册项目清单（projects/*.yaml 文件名去后缀）；无注册时回退 [仓库根 basename]（单项目口径） */
function listRegisteredProjects(specBase, cwd) {
  const projectsRoot = join(specBase, 'projects')
  try {
    const names = readdirSync(projectsRoot).filter(f => f.endsWith('.yaml')).map(f => f.replace(/\.yaml$/, ''))
    if (names.length > 0) return names
  } catch { /* 无 projects 目录 → 回退单项目 */ }
  return [basename(cwd)]
}

/**
 * CLI-only: 子项目探测（scan 步骤 1 的 noAI 化）。
 * 顶层目录 × 构建文件存在性 → 打印建议清单；**只建议不注册**（原红线语义不变，注册仍由用户确认）。
 */
export async function executeScanDetectProjects(cwd, platformOpts) {
  const specBase = platformOpts?.specRoot || join(cwd, '.sillyspec')
  const projectsRoot = join(specBase, 'projects')
  const buildFiles = [
    ['package.json', 'Node.js'], ['pom.xml', 'Java/Maven'], ['build.gradle', 'Java/Gradle'],
    ['pyproject.toml', 'Python'], ['requirements.txt', 'Python'], ['go.mod', 'Go'], ['Cargo.toml', 'Rust'],
  ]
  const skip = new Set(['node_modules', '.git', '.sillyspec', 'dist', 'build', 'out', 'target', 'coverage', '.claude'])
  console.log('  📁 子项目探测（CLI，只建议不注册——注册需用户在后续步骤确认）')
  let found = 0
  try {
    for (const e of readdirSync(cwd, { withFileTypes: true })) {
      if (!e.isDirectory() || skip.has(e.name) || e.name.startsWith('.')) continue
      const hit = buildFiles.find(([f]) => existsSync(join(cwd, e.name, f)))
      if (!hit) continue
      found++
      const registered = existsSync(join(projectsRoot, `${e.name}.yaml`))
      console.log(`  - ${e.name}：${hit[1]} · ${registered ? '已注册' : '未注册（是否注册由用户确认）'}`)
    }
  } catch { /* 顶层目录读取失败 → 空清单 */ }
  if (found === 0) console.log('  （未发现独立子项目，按单项目扫描）')
  console.log('')
}

/**
 * CLI-only: 断点续扫检测（scan 步骤 4 的 noAI 化）。existsSync 级检查，一次遍历全部已注册项目。
 */
export async function executeScanResumeCheck(cwd, platformOpts) {
  const specBase = platformOpts?.specRoot || join(cwd, '.sillyspec')
  for (const p of listRegisteredProjects(specBase, cwd)) {
    const scanDir = join(specBase, 'docs', p, 'scan')
    const states = SCAN_REQUIRED_DOCS.map(d => existsSync(join(scanDir, d)) ? `✅${d.replace('.md', '')}` : `⬜${d.replace('.md', '')}`)
    const facts = existsSync(join(scanDir, '_facts.md')) ? '· 底稿✅' : '· 底稿⬜'
    console.log(`  📂 ${p}: ${states.join(' ')} ${facts}`)
  }
  console.log('')

  // IR 增量回灌 advisory（change: 2026-09-07-ir-hardening，D-006@v1，FR-03）：读
  // .runtime/last-delta.json（归档/delta 补跑写入的最近变更快照），14 天窗口内提示本轮
  // scan 优先核对其涉及模块——advisory 不阻断不改变步骤结构；缺失/过期/解析失败静默。
  try {
    const sidecarPath = runtimeStatePath(resolveRuntimeRoot(platformOpts, specBase), 'last-delta.json')
    if (existsSync(sidecarPath)) {
      const sidecar = JSON.parse(readFileSync(sidecarPath, 'utf8'))
      const ageMs = Date.now() - Date.parse(sidecar.updatedAt || '')
      const FOURTEEN_DAYS = 14 * 24 * 60 * 60 * 1000
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= FOURTEEN_DAYS
        && Array.isArray(sidecar.affectedModules) && sidecar.affectedModules.length > 0) {
        console.log(`🔁 增量回灌提示（上次归档变更 ${sidecar.change}，${new Date(sidecar.updatedAt).toISOString().slice(0, 10)}）：`)
        console.log(`   其涉及模块 ${sidecar.affectedModules.join('、')} 的文档与 staleRefs 本轮 scan 优先核对（advisory，不据此跳过其他模块）`)
        console.log('')
      }
    }
  } catch { /* sidecar 读取/解析失败静默跳过（advisory 缺席零影响） */ }
}

/**
 * CLI-only: scan 终检（步骤 11「自检和提交」的 noAI 化，含 ② frontmatter 盖章）。
 * 顺序：frontmatter 注入（幂等）→ 清理 _env-detect.md → runScanPostCheck（本地/平台同款必需文档校验）
 * → 非平台 git add 扫描产物（不 commit）。failed_post_check 不在此 throw——状态由
 * handleScanStageCompleted 收尾分支落盘并阻断完成（本地/平台同款）。
 */
export async function executeScanFinalize(cwd, platformOpts, projectNames = null) {
  const specDir = platformOpts?.specRoot || null
  const specBase = specDir || join(cwd, '.sillyspec')
  const { stampScanDocHeaders, runScanPostCheck, printScanPostCheckResult } = await import('../scan-postcheck.js')

  const stamped = stampScanDocHeaders({ cwd, specDir })
  if (stamped.fixed.length > 0) console.log(`  📝 frontmatter 已由 CLI 注入 ${stamped.fixed.length} 份文档（${stamped.stampedKeys} 个键，只补缺不覆盖）`)

  // ── 增量 scan 统一推进（2026-11-14-scan-incremental FR-05/D-007）──
  // 触发条件=本次会话 guard 的 mode==='scan-incremental'（guard 每次 scan 启动重写——是
  // 会话态权威；不用计划文件存在性判断，防上次增量的审计残留让后续全量 scan 的 generator
  // 错标，execute 审查 note 修正）。stamp（只补缺）后把全部基线载体统一 bump 至当前
  // HEAD——增量核对了整个漂移窗口（受影响者重写、未受影响者经验证），staleness 判定转
  // fresh（C6 兼容）。bump 在 stamp 之后执行使 generator 终态=sillyspec-scan-incremental。
  // 全程 fail-soft：guard 缺失/读取失败/非 git 仓 → 跳过（非增量会话零行为变化）。
  try {
    const guardPath = runtimeStatePath(join(specBase, '.runtime'), 'scan-guard.json')
    let guardMode = null
    try { guardMode = JSON.parse(readFileSync(guardPath, 'utf8')).mode || null } catch { /* 无 guard → 非增量 */ }
    if (guardMode === 'scan-incremental') {
      const headShortRes = safeGit(cwd, ['rev-parse', '--short', 'HEAD'])
      const hs = headShortRes.error ? null : String(headShortRes.value).trim()
      if (hs) {
        const { bumpScanDocBaselines } = await import('../scan-postcheck.js')
        const bump = bumpScanDocBaselines({ cwd, specDir, project: null, docs: SCAN_REQUIRED_DOCS, headShort: hs, generator: 'sillyspec-scan-incremental' })
        if (bump.bumped.length > 0) {
          console.log(`  ⚡ 增量收口：基线统一推进 ${bump.bumped.length} 份文档（source_commit→${hs} / generator→sillyspec-scan-incremental）`)
        }
        for (const s of bump.skipped) console.log(`  ⏭️  ${s.file}：${s.reason}`)
      } else {
        console.warn('  ⚠️ 增量收口跳过：git rev-parse --short HEAD 失败（非 git 仓？）')
      }
    }
  } catch (e) {
    console.warn(`  ⚠️ 增量收口失败（不阻断）：${String((e && e.message) || e).split('\n')[0]}`)
  }

  for (const p of listRegisteredProjects(specBase, cwd)) {
    const tmp = join(specBase, 'docs', p, 'scan', '_env-detect.md')
    try { if (existsSync(tmp)) { unlinkSync(tmp); console.log(`  🧹 已清理 ${p}/scan/_env-detect.md`) } } catch { /* 清理失败不阻断 */ }
  }

  const result = runScanPostCheck({ cwd, specDir })
  printScanPostCheckResult(result)
  // 不 throw：平台模式的 manifest/指针/exit(1) 由 handleScanStageCompleted 在阶段完成时统一落
  //（throw 会拦在完成前 → manifest.json 永不写入，破坏 SillyHub 消费契约，实测
  //  run-complete-step-scan-platform Case 1）；本地模式的告警打印/postcheck-result.json 同理
  // 由 complete-handlers 非平台收尾分支负责。本动作只负责：盖章 + 清理 + 即时报告 + 暂存。

  if (!specDir) {
    // 精确暂存面（2026-11-30-scan-toolchain-fixes FR-03）：只 add 本次扫描项目的 scan 目录
    // + knowledge 5 个已知文件（存在才加）——此前整树 add 会夹带其他项目/并行会话的未提交
    // 改动（实证 dashboard/SillyHub 旧残留被反复扫入）；knowledge 目录不存在时整条 add 失败
    // 的连带 bug 也一并消除（逐路径存在性过滤）。
    const projects = Array.isArray(projectNames) && projectNames.length > 0
      ? projectNames
      : listRegisteredProjects(specBase, cwd)
    const addPaths = projects.map(p => `.sillyspec/docs/${p}/scan`)
    for (const f of ['INDEX.md', 'conventions.md', 'patterns.md', 'known-issues.md', 'uncategorized.md']) {
      if (existsSync(join(cwd, '.sillyspec', 'knowledge', f))) addPaths.push(`.sillyspec/knowledge/${f}`)
    }
    const r = addPaths.length > 0 ? safeGit(cwd, ['add', '--', ...addPaths]) : null
    if (r && r.error) console.warn(`  ⚠️ git add 扫描产物失败（可手动处理）`)
    else console.log(`  📦 已暂存扫描产物（${projects.join(', ')} 的 scan 与 knowledge 已知文件；未提交，由统一提交工具处理）`)
  }
}
