#!/usr/bin/env node
/**
 * Claude Code PreToolUse hook 入口
 *
 * 从 stdin 读取 JSON，调用 worktree-guard 判断是否拦截。
 *
 * Claude Code hooks.json 配置：
 * {
 *   "hooks": {
 *     "PreToolUse": [
 *       {
 *         "matcher": "Edit|Write|MultiEdit|Bash",
 *         "hooks": [
 *           {
 *             "type": "command",
 *             "command": "node /path/to/sillyspec/src/hooks/claude-pre-tool-use.cjs"
 *           }
 *         ]
 *       }
 *     ]
 *   }
 * }
 */

'use strict'

const path = require('path')
const fs = require('fs')

// 动态 import ESM 模块
async function main() {
  // Claude Code hook 通过 stdin 传入 JSON
  let input = ''
  try {
    input = await readStdin()
  } catch (e) {
    // 无法读取 stdin → 放行（安全优先于阻断），但留痕——本 hook 是阶段门禁唯一执行点，
    // 静默解除全部防护会让故障无从诊断
    console.error(`[sillyspec-hook] stdin 读取失败（放行）: ${e.message}`)
    process.exit(0)
  }

  let parsed
  try {
    parsed = JSON.parse(input)
  } catch (e) {
    console.error(`[sillyspec-hook] stdin JSON 解析失败（放行）: ${e.message}；input 长度 ${input.length}`)
    process.exit(0)
  }

  // 逃生阀（2026-11-28-file-guard-kill-switch）：与 worktree-guard 同名口径，直接放行。
  if (process.env.SILLYSPEC_DISABLE_HOOKS === '1') {
    console.error('[sillyspec-hook] SILLYSPEC_DISABLE_HOOKS=1：hook 保护已临时关闭')
    process.exit(0)
  }

  // 解析 Claude Code hook 输入格式
  // 格式：{ tool_name: string, tool_input: { ... } }
  const toolName = parsed.tool_name || parsed.tool || ''
  const toolInput = parsed.tool_input || {}

  // 转换为 shouldBlock 的输入格式
  const toolMap = {
    'Write': 'Write',
    'Edit': 'Edit',
    'MultiEdit': 'MultiEdit',
    'Bash': 'Bash',
  }

  const mappedTool = toolMap[toolName]
  if (!mappedTool) {
    // 不在拦截范围内的工具 → 放行
    process.exit(0)
  }

  // 构造 opts
  const opts = { tool: mappedTool }
  if (mappedTool === 'Bash') {
    opts.command = toolInput.command || ''
  } else {
    // Write/Edit/MultiEdit
    const fp = toolInput.file_path || toolInput.filePath
    if (fp) opts.filePath = fp
    // MultiEdit 多目标清单供 worktree-guard 逐文件判定（乐观锁块不消费——写前只校验 Write）。
    // Claude Code 的 MultiEdit payload：file_path 在顶层，edits[] 项只有 old/new_string——逐项
    // 缺省回落顶层 file_path（2026-12-03-file-guard-write-only 实证：旧收集对真实 payload 恒空
    // → worktree-guard「no file paths」exit 2，MultiEdit 一直被误拦；去重后单文件形态）。
    if (mappedTool === 'MultiEdit') {
      const fps = toolInput.edits
        ? toolInput.edits.map(e => e.file_path || e.filePath || fp).filter(Boolean)
        : (fp ? [fp] : [])
      if (fps.length > 0) opts.filePaths = [...new Set(fps)]
    }
  }

  // 加载 worktree-guard（ESM）
  let shouldBlock
  try {
    const mod = await import('./worktree-guard.js')
    shouldBlock = mod.shouldBlock
  } catch (e) {
    // 模块加载失败 → 放行（不因为 hook 出错阻断工作流）
    // eslint-disable-next-line no-console
    console.error(`[sillyspec-hook] 模块加载失败: ${e.message}`)
    process.exit(0)
  }

  // 跨项目编辑（2026-11-28-file-guard-kill-switch）：worktree-guard 的保护面是「当前项目」，
  // 目标文件若属于另一个仓（多仓并行会话常见），不能按本项目流程门误拦——跳过 worktree 判定，
  // 仅由下方 file-guard 按目标文件所属 specRoot 做乐观锁校验。
  const targetSpecRoot = opts.filePath ? findSpecRoot(path.dirname(opts.filePath)) : null
  const cwdSpecRoot = findSpecRoot(parsed.cwd || process.cwd())
  // 非 SillySpec 项目穿越（2026-11-28-hook-non-sillyspec-passthrough）：cwd 项目无 .sillyspec
  // 时没有「流程」概念可言，guard 保护面不适用——整体放行（用户级安装后本机所有项目共用
  // 本 hook，非 SillySpec 项目必须零影响）。
  if (!cwdSpecRoot) process.exit(0)
  const crossProject = Boolean(targetSpecRoot && cwdSpecRoot && targetSpecRoot !== cwdSpecRoot)
  const result = crossProject ? { blocked: false } : shouldBlock(opts)

  if (result.blocked) {
    // 输出错误信息（Claude Code 会显示给 agent）
    // eslint-disable-next-line no-console
    console.error(`[sillyspec] ❌ ${result.reason || 'blocked by worktree guard'}`)
    process.exit(2) // exit code 2 = 阻止工具执行
  }

  // ── 写入层乐观锁（2026-11-28-file-write-optimistic-lock FR-02）──
  // worktree-guard 放行后追加：读→写窗口内文件被他人改写 → 阻止并提示重读。
  // 恒 fail-open：任何异常只留痕不阻断（乐观锁是增强，不是正确性依赖）。
  // 校验面只有 Write（2026-12-03-file-guard-write-only）：乐观锁要防的是整文件覆盖把旧快照
  // 盖回去；Edit/MultiEdit 的 old_string 必须在当前盘面唯一匹配，文件变了工具自身就报错，
  // 自带「快照旧即失败」语义（Claude Code 内置另有 Edit stale-read 校验）。旧口径三查全拦
  // 在并行 Edit 同一文件时连环误判（Post(Edit₁) 落基线前 Pre(Edit₂) 已跑——hook 进程异步），
  // 每次拦截逼重读整文件，dogfood 实证一篇 design 来回写 7 次。写后基线推进
  // （PostToolUse recordWrite）对 Edit/MultiEdit 不变——Edit 落盘后紧接同文件 Write 不误拦。
  if (mappedTool === 'Write' && opts.filePath) {
    const fp = opts.filePath
    const specRoot = findSpecRoot(path.dirname(fp)) || findSpecRoot(parsed.cwd || process.cwd())
    if (specRoot) {
      try {
        const fg = await import('../file-guard.js')
        const abs = path.resolve(fp)
        const check = fg.checkBeforeWrite({
          specRoot,
          sessionId: parsed.session_id,
          filePath: abs,
        })
        if (check.block) {
          // eslint-disable-next-line no-console
          console.error(
            `[sillyspec] ❌ 文件已被他人改写，请重读后再写: ${check.path || fp}\n` +
            `   该文件自本会话读取后内容已变化（乐观锁检测，防旧快照整文件覆盖）。` +
            `请重新 Read 该文件确认最新内容后重试。`
          )
          // 留痕（取证）
          console.error(
            `[sillyspec-hook] stale-read blocked: session=${String(parsed.session_id || '').slice(0, 12)} path=${check.path || fp} baselineAt=${check.baselineAt || ''}`
          )
          process.exit(2)
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error(`[sillyspec-hook] file-guard 异常（放行）: ${e && e.message}`)
      }
    }
  }

  // ── 写入声明预快照（2026-12-18-shared-repo-change-ownership task-01，fail-open）──
  try {
    if (['Write', 'Edit', 'MultiEdit'].includes(mappedTool) && parsed.tool_use_id) {
      const wc = await import('../write-claims.js')
      const targets = mappedTool === 'MultiEdit'
        ? (opts.filePaths || [])
        : (opts.filePath ? [opts.filePath] : [])
      for (const fp of targets) {
        const abs = path.resolve(fp)
        const envRoot = process.env.SILLYSPEC_SPEC_ROOT
        const specRoot = (envRoot && fs.existsSync(envRoot))
          ? envRoot
          : (findSpecRoot(path.dirname(abs)) || findSpecRoot(parsed.cwd || process.cwd()))
        if (!specRoot) continue
        const rel = path.relative(path.dirname(specRoot), abs).split(path.sep).join('/')
        if (!rel || rel.startsWith('..') || rel.startsWith('.sillyspec/') || rel.startsWith('node_modules/') || rel.startsWith('.git/')) continue
        wc.cleanupStaleSnapshots(specRoot)
        let preText = ''
        try { preText = fs.readFileSync(abs, 'utf8') } catch (e) {
          if (e && e.code === 'ENOENT') preText = ''
          else continue // EACCES 等读失败：不猜 pre-image，跳过采集
        }
        if (preText.includes('\0') || Buffer.byteLength(preText, 'utf8') > 1024 * 1024) continue
        const pin = wc.readSessionPin({ specBase: specRoot, claimSessionId: parsed.session_id })
        wc.savePreWriteSnapshot({
          specBase: specRoot, sessionId: parsed.session_id, toolUseId: parsed.tool_use_id,
          relPath: rel, preText, toolInput, changePin: pin ? pin.change : null,
        })
      }
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(`[sillyspec-hook] write-claims 预快照失败（放行）: ${e && e.message}`)
  }

  // 放行
  process.exit(0)
}

/**
 * 从 startDir 向上找 spec 根。
 *
 * 2026-11-28-hook-non-sillyspec-passthrough 收窄：命中的 `.sillyspec` 必须与 `.git`
 * 同目录才算「项目根」——否则**家目录/临时目录**里遗留的 .sillyspec 会把其下所有目录
 * 误判成 SillySpec 项目（实测 C:\Users\<user>\.sillyspec 存在，导致 temp 目录写文件被拦）。
 * 无 .git 的 SillySpec 项目按「非 SillySpec」放行（安全侧失效，不阻塞用户）。
 */
function findSpecRoot(startDir) {
  let dir = path.resolve(startDir || process.cwd())
  for (let i = 0; i < 12; i++) {
    const hasSs = fs.existsSync(path.join(dir, '.sillyspec'))
    const hasGit = fs.existsSync(path.join(dir, '.git'))
    if (hasSs && hasGit) return path.join(dir, '.sillyspec')
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = []
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', chunk => chunks.push(chunk))
    process.stdin.on('end', () => resolve(chunks.join('')))
    process.stdin.on('error', reject)
    // 超时保护（3秒）
    setTimeout(() => {
      process.stdin.destroy()
      resolve('')
    }, 3000)
  })
}

main().catch(e => {
  console.error(`[sillyspec-hook] 未捕获异常（放行）: ${e && e.message}`)
  process.exit(0)
})
