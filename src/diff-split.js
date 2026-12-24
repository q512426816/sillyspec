/**
 * diff-split.js — 全量 `git diff` 文本按文件切分（Layer 0 叶模块：仅依赖 git-helper 的 unquoteGitPath）。
 * 2026-12-24-change-ownership-batch-git 首写于 change-ownership.js；2026-12-24-micro-escalation-governance
 * 迁为独立叶模块供 flow-micro（micro 升档判定按文件看 +/- 行）复用——同一实现两处消费，等价性测试
 * test/change-ownership-batch.test.mjs T01 覆盖。
 */
import { unquoteGitPath } from './git-helper.js'

const toPosix = (p) => String(p || '').replace(/\\/g, '/')

/**
 * 把一次全量 `git diff -U0` 输出按文件切成段文本 Map。
 * 键 = 段的新路径（rename 段挂新名；`--no-renames` 下旧名为独立删除段），值 = 该文件从
 * `diff --git` 头起、到下一个头之前的全部行（parseUnifiedHunks / BINARY_DIFF_RE 直接可用）。
 *
 * 键解析优先级（2026-12-24 实证 git 头行规则：`diff --git` 对 a/b 两路径**各自**走 quote_two——
 * 仅 `"` `\` 控制字符、以及 quotepath=true 下的非 ASCII 才加引号，空格不加）：
 *   ① `+++ b/<path>` 行（行尾界定无歧义；带引号则 unquoteGitPath 还原）；`+++ /dev/null`（删除）取 `--- a/<path>`；
 *   ② `rename to <path>` / `copy to <path>` 行（纯 rename 无内容变化段无 +++ 行）；
 *   ③ `diff --git` 头行：带引号形态取第二 token；无引号形态 a==b 时按对称切分（路径含 " b/" 子串亦唯一）；
 *      非对称且无以上行时按 knownPaths 枚举切分点兜底（两侧均在已知集合才采信）。
 * 同键多段（理论上不出现）按出现顺序拼接；头行之前的输出（warning 等）丢弃。
 * @param {string} diffText 全量 diff 文本
 * @param {{ knownPaths?: string[]|null }} [opts] 已知路径集合（name-status / status 输出），仅头行兜底用
 * @returns {Map<string, string>} 新路径 → 段文本（中间段无尾随换行、末段保留；parseUnifiedHunks 不敏感）
 */
export function splitUnifiedDiffByFile(diffText, { knownPaths = null } = {}) {
  const map = new Map()
  const text = String(diffText || '')
  if (!text) return map
  const known = Array.isArray(knownPaths) && knownPaths.length > 0 ? new Set(knownPaths.map(toPosix)) : null
  // 侧 token → 路径：带引号去外层引号并还原 C 转义；否则原样（路径含空格时 git 在 ---/+++ 行尾追加一个 tab
  // 消歧，剥之）；按 a/ 或 b/ 侧剥前缀
  const keyOfSide = (tok, side) => {
    let t = String(tok || '').trim()
    if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) t = unquoteGitPath(t.slice(1, -1))
    return t.replace(new RegExp(`^${side}/`), '')
  }
  let curKey = null
  let cur = null
  let minusKey = null
  const commit = () => {
    if (!cur || curKey === null) return
    const prev = map.get(curKey)
    if (prev) prev.push(...cur)
    else map.set(curKey, cur)
  }
  for (const raw of text.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      commit()
      cur = [raw]
      curKey = null
      minusKey = null
      const rest = raw.slice('diff --git '.length)
      const mq = /^("(?:[^"\\]|\\.)*") ("(?:[^"\\]|\\.)*")$/.exec(rest)
      if (mq) {
        curKey = keyOfSide(mq[2], 'b')
        continue
      }
      const body = rest.startsWith('a/') ? rest.slice(2) : rest
      const k = (body.length - 3) / 2 // 形如 "<p> b/<p>"（a==b）：唯一对称切分点
      if (Number.isInteger(k) && k >= 0 && body.slice(k, k + 3) === ' b/' && body.slice(0, k) === body.slice(k + 3)) {
        curKey = body.slice(0, k)
      } else if (known) {
        for (let i = 0; i < body.length - 3; i++) {
          if (body.slice(i, i + 3) !== ' b/') continue
          const a = body.slice(0, i)
          const b = body.slice(i + 3)
          if (known.has(a) && known.has(b)) { curKey = b; break }
        }
      }
      continue
    }
    if (!cur) continue
    cur.push(raw)
    if (raw.startsWith('--- ')) {
      minusKey = keyOfSide(raw.slice(4), 'a')
    } else if (raw.startsWith('+++ ')) {
      // ① 行尾界定的 b 侧路径，优先级最高（头行无引号形态对非 rename 的 a==b 可解，rename 段由此取新名）
      const tok = raw.slice(4).trim()
      if (tok === '/dev/null') { if (minusKey && minusKey !== '/dev/null') curKey = minusKey } else curKey = keyOfSide(tok, 'b')
    } else if (curKey === null && /^(rename to |copy to )/.test(raw)) {
      curKey = toPosix(raw.replace(/^(rename to |copy to )/, ''))
    }
  }
  commit()
  for (const [k2, arr] of map) map.set(k2, arr.join('\n'))
  return map
}

export default { splitUnifiedDiffByFile }
