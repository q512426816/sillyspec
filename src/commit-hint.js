/**
 * apply 成功后的提交指引渲染（2026-12-04-cli-defect-fixes / FR-02）
 *
 * 缺陷②：apply 输出建议 `git add --pathspec-from-file=…`，但代提交通道（D-002 只收纯 git
 * 单段命令）会拒绝，agent 被迫改用目录级 pathspec，误卷并行会话文件。本模块只渲染逐文件级
 * 命令——分块 `git add --` + 同清单 pathspec 级 `git commit`，杜绝目录级/裸 pathspec。
 *
 * 纯函数无副作用，供 index.js apply 输出与回归测试共用。
 */

/** 路径含 shell 敏感字符时用双引号包裹（与既有输出风格一致，覆盖率不是重点）。 */
function quotePath(p) {
  const s = String(p)
  return /[\s"'$`\\]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s
}

/**
 * 渲染逐文件提交命令。
 *
 * @param {string[]} files 仓库相对路径清单（apply 的 commitPathspec）
 * @param {{ chunkSize?: number, message?: string }} [opts]
 * @returns {{ addLines: string[], commitLine: string }}
 *   addLines 每行 ≤chunkSize 个路径；commitLine 为同清单 pathspec 级 commit（路径集合完全一致）。
 */
export function renderExplicitCommitCommands(files, { chunkSize = 10, message = '<msg>' } = {}) {
  const list = [...new Set((Array.isArray(files) ? files : []).map(f => String(f)).filter(Boolean))]
  if (list.length === 0) return { addLines: [], commitLine: '' }
  const size = Math.max(1, Number(chunkSize) || 10)
  const quoted = list.map(quotePath)
  const addLines = []
  for (let i = 0; i < quoted.length; i += size) {
    addLines.push(`git add -- ${quoted.slice(i, i + size).join(' ')}`)
  }
  return {
    addLines,
    commitLine: `git commit -m "${message}" -- ${quoted.join(' ')}`,
  }
}
