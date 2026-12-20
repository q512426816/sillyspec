#!/usr/bin/env node
/**
 * Claude Code PostToolUse hook 入口（2026-11-28-file-write-optimistic-lock）。
 *
 * 职责：Read 完成后记录目标文件的内容 sha256 基线（recordRead）；Write/Edit/MultiEdit
 * 完成后把基线推进到写后内容（recordWrite，2026-11-30-file-guard-write-rebaseline）——
 * 否则同会话第二次编辑必被误判「他人改写」。供 PreToolUse 写前校验比对
 * （写入层乐观锁的另一半在 claude-pre-tool-use.cjs）。
 *
 * Claude Code settings.json 配置片段：
 * {
 *   "hooks": {
 *     "PostToolUse": [
 *       { "matcher": "Read|Write|Edit|MultiEdit",
 *         "hooks": [{ "type": "command",
 *                     "command": "node /path/to/sillyspec/src/hooks/claude-post-tool-use.cjs" }] }
 *     ]
 *   }
 * }
 *
 * 语义：本 hook **恒 exit 0**（只记录不拦截）。任何异常静默放行并留一行痕——
 * 乐观锁是增强，不能因状态记录故障影响用户工作流。
 */

'use strict'

const fs = require('fs')
const path = require('path')

/**
 * 从 startDir 向上找 spec 根（同 pre hook：命中的 .sillyspec 必须与 .git 同目录，
 * 防家目录/临时目录里的遗留 .sillyspec 误判整棵子树）。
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

async function main() {
  // 逃生阀（2026-11-28-file-guard-kill-switch）：与 worktree-guard 同名口径，直接放行。
  if (process.env.SILLYSPEC_DISABLE_HOOKS === '1') process.exit(0)

  let input = ''
  try {
    input = await readStdin()
  } catch (e) {
    console.error(`[sillyspec-hook] stdin 读取失败（放行）: ${e.message}`)
    process.exit(0)
  }

  let parsed
  try {
    parsed = JSON.parse(input)
  } catch (e) {
    console.error(`[sillyspec-hook] stdin JSON 解析失败（放行）: ${e.message}`)
    process.exit(0)
  }

  const toolName = parsed.tool_name || ''
  const isRead = toolName === 'Read'
  const isWriteLike = toolName === 'Write' || toolName === 'Edit' || toolName === 'MultiEdit'
  if (!isRead && !isWriteLike) process.exit(0)

  const toolInput = parsed.tool_input || {}
  const targets = []
  const single = toolInput.file_path || toolInput.filePath
  if (single) targets.push(single)
  if (Array.isArray(toolInput.edits)) {
    for (const e of toolInput.edits) {
      const fp = e && (e.file_path || e.filePath)
      if (fp) targets.push(fp)
    }
  }
  if (targets.length === 0) process.exit(0)

  const seen = new Set()
  try {
    const mod = await import('../file-guard.js')
    for (const filePath of targets) {
      const abs = path.resolve(filePath)
      if (seen.has(abs)) continue
      seen.add(abs)
      // specRoot 按**目标文件**所属项目解析（跨项目读写也要记到正确项目），找不到回落 cwd。
      const specRoot = findSpecRoot(path.dirname(abs)) || findSpecRoot(parsed.cwd || process.cwd())
      if (!specRoot) continue
      // Read → 记读取基线；写类工具执行后 → 基线推进到写后内容（2026-11-30-file-guard-write-rebaseline）
      const r = isRead
        ? mod.recordRead({ specRoot, sessionId: parsed.session_id, filePath: abs })
        : mod.recordWrite({ specRoot, sessionId: parsed.session_id, filePath: abs })
      if (!r.recorded && r.reason && r.reason !== 'not-monitored') {
        console.error(`[sillyspec-hook] ${isRead ? '读取' : '写后'}基线未记录（放行）: ${r.reason} ${abs}`)
      }
    }
  } catch (e) {
    console.error(`[sillyspec-hook] file-guard 加载失败（放行）: ${e.message}`)
  }

  // ── 写入声明 claim（期望写后态校验通过才记录；新增采集逻辑 fail-open）──
  if (isWriteLike && parsed.tool_use_id) {
    try {
      const wc = await import('../write-claims.js')
      for (const filePath of targets) {
        const abs = path.resolve(filePath)
        const envRoot = process.env.SILLYSPEC_SPEC_ROOT
        const specRoot = (envRoot && fs.existsSync(envRoot))
          ? envRoot
          : (findSpecRoot(path.dirname(abs)) || findSpecRoot(parsed.cwd || process.cwd()))
        if (!specRoot) continue
        const rel = path.relative(path.dirname(specRoot), abs).split(path.sep).join('/')
        if (!rel || rel.startsWith('..') || rel.startsWith('.sillyspec/')) continue
        wc.cleanupStaleSnapshots(specRoot)
        const snap = wc.consumePreWriteSnapshot({
          specBase: specRoot, sessionId: parsed.session_id, toolUseId: parsed.tool_use_id, relPath: rel,
        })
        if (!snap) continue
        const derived = wc.deriveExpectedPostText({
          toolName: parsed.tool_name, toolInput: snap.toolInput || {}, preText: snap.preText,
        })
        if (!derived.ok) continue
        // 写后验证按字节身份（task-02 第四次返修第 19 条）：磁盘有损 UTF-8 时必须原始字节一致，
        // 不同字节不得经有损解码（U+FFFD 替换）合并后通过验证；无损时维持归一文本比较（CRLF 容忍）
        let diskBuffer = null
        try { diskBuffer = fs.readFileSync(abs) } catch { continue }
        if (!wc.verifyPostContent({ diskBuffer, expectedPostText: derived.expectedPostText })) {
          console.error(`[sillyspec-hook] write-claims skipped_unverified: session=${String(parsed.session_id || '').slice(0, 12)} path=${rel}`)
          continue
        }
        const changed = wc.computeChangedAnchors(snap.preText, derived.expectedPostText, rel)
        wc.appendWriteClaim(specRoot, {
          claimId: wc.makeClaimId({
            sessionId: parsed.session_id, toolUseId: parsed.tool_use_id, path: rel,
            postHash: wc.sha256Text(derived.expectedPostText),
          }),
          ts: Date.now(), sessionId: parsed.session_id, toolUseId: parsed.tool_use_id, path: rel,
          preHash: wc.sha256Text(snap.preText), postHash: wc.sha256Text(derived.expectedPostText),
          verified: true, change: snap.changePin || null, degraded: changed.degraded === true,
          positionAmbiguous: changed.positionAmbiguous === true,
          anchors: [...changed.addedAnchors, ...changed.removedAnchors],
        })
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error(`[sillyspec-hook] write-claims 记录失败（放行）: ${e && e.message}`)
    }
  }
  process.exit(0)
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = []
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk) => chunks.push(chunk))
    process.stdin.on('end', () => resolve(chunks.join('')))
    process.stdin.on('error', reject)
    setTimeout(() => {
      process.stdin.destroy()
      resolve('')
    }, 3000)
  })
}

main().catch((e) => {
  console.error(`[sillyspec-hook] 未捕获异常（放行）: ${e && e.message}`)
  process.exit(0)
})
