/**
 * tdd-policy.js — 项目级 TDD 档位读取与统一策略行（2026-12-31-test-strategy-slimming）
 *
 * 单一来源：.sillyspec/local.yaml 根级标量 `tdd: auto|off|strict`（缺省 auto）。
 *   - auto（缺省）：仅实际高风险行为强制测试先行；普通风险按需、低风险默认不新增自动化测试。
 *   - off：不强制测试先行，允许按需增删改测试。
 *   - strict：保留严格测试先行策略。
 * 三档均不关闭既有回归测试与收口实测门（门禁逻辑在 verify-postcheck / flow 等，不在本模块）。
 *
 * fail-soft：未配置 / 读取失败 / 非法值 → 回落 auto，不阻断主流程（config-absent 三态口径）。
 */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

/** 有效档位（顺序即文档顺序）。 */
export const TDD_MODES = Object.freeze(['auto', 'off', 'strict'])

/** 缺省档位。 */
export const TDD_DEFAULT_MODE = 'auto'

/** 各档一条统一的策略提示行（注入提示词用，单一来源，禁止各入口另写）。 */
export const TDD_POLICY_LINES = Object.freeze({
  auto: 'TDD 档位 auto（缺省）：仅实际高风险行为强制测试先行；普通风险按需、低风险默认不新增自动化测试——判据见「测试用例设计」。',
  off: 'TDD 档位 off：不强制测试先行，按需写测试；既有回归测试与收口实测门照常。',
  strict: 'TDD 档位 strict：保留严格测试先行策略（纯逻辑先写测试再实现；样式/纯配置不写）。',
})

/**
 * 读取项目 TDD 档位（fail-soft）。
 * @param {string} specBase 规范目录（.sillyspec 或 specRoot）
 * @returns {'auto'|'off'|'strict'}
 */
export function readTddMode(specBase) {
  try {
    const p = join(specBase || '.sillyspec', 'local.yaml')
    if (!existsSync(p)) return TDD_DEFAULT_MODE
    const text = String(readFileSync(p, 'utf8')).replace(/\r\n?/g, '\n')
    // 宽松行匹配（与 readFlowConfig 同风格）：只认顶层 `tdd:` 标量行，忽略引号与行尾注释
    const m = text.match(/^tdd\s*:\s*['"]?([A-Za-z-]+)['"]?\s*(?:#.*)?$/m)
    const v = m && m[1] ? m[1].trim().toLowerCase() : ''
    return TDD_MODES.includes(v) ? v : TDD_DEFAULT_MODE
  } catch {
    return TDD_DEFAULT_MODE
  }
}

/**
 * 渲染当前档位的统一策略行（替换 {TDD_POLICY} 用）。
 * @param {string} mode
 * @returns {string}
 */
export function renderTddPolicyLine(mode) {
  return TDD_POLICY_LINES[mode] || TDD_POLICY_LINES[TDD_DEFAULT_MODE]
}
