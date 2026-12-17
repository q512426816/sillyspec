/**
 * command-registry.js — 命令→变更名参数形态单源（2026-11-30-command-registry）
 *
 * 背景：--change/位置参数的消毒散落在各命令 case（漏网反复：task/fourpiece-init/taskcard
 * 先后补丁），退出码靠 assertSafeChangeName 的 usage 标记统一到 2 但缺跨命令矩阵快照。
 * 本模块描述「哪些命令的变更名从哪来」（flag 或第几个位置参数），main 在分发前统一消毒；
 * 命令内既有断言保留（幂等双保险，防未来新增分支绕开中央门）。
 *
 * 纪律：只登记「参数确为变更名」的形态——stage/facet/子命令等位置参数不在此列。
 */
import { assertSafeChangeName } from './run/shared.js'

/**
 * command → { flag: true } | { positional: number[] }（0-based；filteredArgs[0]=命令名）
 * 两个可同时给（如 worktree 子命令名在 idx1、变更名在 idx2 且无 --change）。
 */
export const COMMAND_CHANGE_ARGS = {
  'task': { flag: true },
  'taskcard': { positional: [1] },
  'change-rename': { positional: [1, 2] },
  'change-delete': { positional: [1] },
  'checkpoint': { flag: true },
  'design-init': { flag: true },
  'fourpiece-init': { flag: true },
  'delta': { flag: true },
  'symbol-impact': { flag: true },
  'prefill-refresh': { flag: true },
  'backfill-reviews': { flag: true },
  'register-stage-review': { flag: true },
  'module-impact': { flag: true },
  'scope-audit': { flag: true },
  'endpoints': { flag: true },
  'derive': { flag: true },
  'gate': { flag: true },
  'master': { flag: true, positional: [2] }, // master status / branch create 走 --change；master start-child <child> 的位置参数在 idx2
  'worktree': { positional: [2] }, // worktree <sub> <name>；list/meta/doctor 的 idx2 非变更名时不存在/以 - 开头则跳过
}

/** 从 argv（filteredArgs）按注册表抽取可能的变更名值（不校验）。 */
export function extractRegistryChanges(command, argv) {
  const spec = COMMAND_CHANGE_ARGS[command]
  if (!spec) return []
  const out = []
  if (spec.flag) {
    const i = argv.indexOf('--change')
    if (i !== -1 && argv[i + 1] && !String(argv[i + 1]).startsWith('-')) out.push(String(argv[i + 1]))
    // --change=value 形态
    for (const t of argv) {
      if (typeof t === 'string' && t.startsWith('--change=')) out.push(t.slice('--change='.length))
    }
  }
  for (const idx of spec.positional || []) {
    const v = argv[idx]
    if (v && !String(v).startsWith('-')) out.push(String(v))
  }
  return out
}

/**
 * 中央前置校验：注册表命令的变更名一律过 assertSafeChangeName（拒绝 → 抛 usage 错误，
 * main catch 统一 exit 2）。缺值不在此报（各命令用法门自管）。
 */
export function validateRegistryCommand(command, argv) {
  for (const v of extractRegistryChanges(command, argv)) assertSafeChangeName(v, '变更名')
}
