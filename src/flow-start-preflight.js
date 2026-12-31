/**
 * flow-start-preflight.js — flow start 前置阻断收集器（一次报全，零副作用）
 * 2026-12-30-init-and-spec-experience-p1-3 FR-03
 *
 * 背景：flow start 原先是「逐门 fail-fast」——修完 local.yaml 才看到标题/清晰度/预审同意门/
 * 归档同名等下一个阻断，多轮往返；且预审同意门的标记消费发生在后续校验之前（失败也丢标记）。
 *
 * 本模块是纯收集层：只读盘面（existsSync）与入参，不写任何文件、不消费任何标记、不 spawn；
 * 全部阻断在 flow.js 落盘（initChange / 写 flow-state / 清标记 / watcher）之前一次性判定。
 * 每条阻断文案沿用既有单点报错的原文（单条件输出与现状逐字一致，仅多条件时加一行总头）。
 */
import { existsSync } from 'node:fs'

/**
 * 收集 flow start 前置阻断（按「参数/配置 → 全新路径」固定顺序）。
 * @param {object} opts
 * @param {string|null} [opts.routeBy] --route-by 参数值
 * @param {string|null} [opts.authorizedText] --authorized 参数值
 * @param {string|null} [opts.routeBasisText] --route-basis 归一化文本（trim 后；null=未带）
 * @param {string|null} [opts.docProtocolFlag] --doc-protocol 参数值
 * @param {boolean} [opts.modeLegacy] local.yaml flow.mode=legacy
 * @param {string|null} [opts.localYamlPath] 解析出的 local.yaml 路径
 * @param {boolean} [opts.changeDirExists] changes/<change> 目录已在场（resume/adopt 豁免 local.yaml 门）
 * @param {object|null} [opts.fresh] 全新路径参数：{ input, micro, criteriaCount, prestageMark, prestageAck, proceedFreshEmptyDir, archiveNameTaken, change }
 * @returns {{ blockers: Array<{ code: string, lines: string[] }> }}
 */
export function collectFlowStartBlockers({
  routeBy = null,
  authorizedText = null,
  routeBasisText = null,
  docProtocolFlag = null,
  modeLegacy = false,
  localYamlPath = null,
  changeDirExists = false,
  fresh = null,
} = {}) {
  const blockers = []
  const push = (code, lines) => blockers.push({ code, lines: lines.filter((l) => typeof l === 'string' && l.length > 0) })
  const _microAuthorized = typeof authorizedText === 'string' && authorizedText.trim().length > 0
  const _basis = typeof routeBasisText === 'string' && routeBasisText.trim().length > 0

  if (localYamlPath && !existsSync(localYamlPath) && !changeDirExists) {
    push('local_yaml_missing', [
      '❌ local.yaml 不存在——先跑 sillyspec init（mode/lint/known_failures 等 init 级配置的落点）。',
      '   测试面无需在此配置（测试门按变更动态推断——本变更测试 ∪ import 依赖；FR 关联回归层缺省不跑归 pre-push/CI 门（2026-10-23-fr-regress-default-off），fr_regress_cap: N|all 可开启，',
      '   runner 自项目结构 pyproject/package.json 推断；modules.*.test/commands.test 已退役，后者仅显式 test_strategy: full 生效）。',
      '   👉 修复：sillyspec init（缺 local.yaml 时自动生成最小配置）或 sillyspec local detect / sillyspec platform connect',
    ])
  }
  if (routeBy != null && !['auto', 'user'].includes(String(routeBy))) {
    push('route_by_invalid', [`❌ --route-by 取值非法：${routeBy}（合法：auto|user）`])
  }
  if (_microAuthorized && (_basis || routeBy === 'auto')) {
    push('routing_flag_mutex', ['❌ --authorized 与 --route-basis/--route-by auto 互斥：用户原话授权路径（--authorized "<用户原话>"）不带 --route-basis；智能选道自动选道请用 --route-basis "<判定依据>"（不带 --authorized，随后 flow approve 由用户单击确认）'])
  }
  if (docProtocolFlag != null && !['v3', 'v2'].includes(docProtocolFlag)) {
    push('doc_protocol_invalid', [`❌ --doc-protocol 取值非法：${docProtocolFlag}（合法：v3|v2）`])
  }
  if (modeLegacy) {
    push('flow_mode_legacy', [
      '❌ 本仓显式配置 flow.mode=legacy——走既有流程：sillyspec run <stage> --change <名>',
      '   切回轻量跑道（2026-09-25 起缺省即 thin）：local.yaml 删掉 mode: legacy 或改为 mode: thin',
    ])
  }

  if (fresh && typeof fresh === 'object') {
    const {
      input = null, micro = false, criteriaCount = 0,
      prestageMark = null, prestageAck = false, proceedFreshEmptyDir = false,
      archiveNameTaken = false, change = '',
    } = fresh
    if (!input || (!micro && criteriaCount === 0)) {
      push('input_unclear', [
        `❓ 需求不够清晰（--input ${input ? '在场但「成功标准」条目提取 0 条' : '缺失'}）——轻量跑道假定输入已含决策，两选一：`,
        `   ① 头脑风暴预段（需求不明时推荐）：sillyspec run brainstorm --change ${change}`,
        `      人机交互探索需求、出 design/决策/原型；完成后回来 sillyspec flow start --change ${change}，产物自动收编续跑轻量变更`,
        `   ② 确认输入已含决策：sillyspec flow start --change ${change} --input "<完整需求>"（引号内换行合法，可照抄形态）：`,
        '      <动机/背景在前>',
        '',
        '      成功标准：',
        '      - <可验证标准，一行一条>',
      ])
    }
    if (!proceedFreshEmptyDir && prestageMark && !prestageAck) {
      const _why = Array.isArray(prestageMark.reasons) && prestageMark.reasons.length > 0
        ? prestageMark.reasons.map((r) => (r === 'thin-but-micro-shaped' ? '交付呈 micro 形态且未记录选道依据（事后信号）' : r)).join('；')
        : '过程形态超阈'
      push('prestage_consent', [
        `❓ 预段选道同意门：上个轻量变更「${prestageMark.change}」被 route-hindsight 标记「疑似该走头脑风暴预段未走」（${_why}）。本次全新 start 须显式选道（声明即过——标记是过程形态信号非定罪）：`,
        `   ① 确认需求已含决策（成功标准来自用户原话或既有文档转写，而非你的推断）：sillyspec flow start --change ${change} --input "<原输入>" --no-prestage（声明留痕 flow-state.prestage_ack，标记消费）`,
        `   ② 需求不清晰或需方案探索：sillyspec run brainstorm --change ${change}（完成后回来 flow start 收编，标记自动消费）`,
      ])
    }
    if (archiveNameTaken) {
      push('archive_name_taken', [`❌ 变更「${change}」已归档（changes/archive/${change} 在场）——不得以同名重新立项/收编（会复活已归档身份并污染父子关系判定），请换一个新变更名。`])
    }
  }
  return { blockers }
}

/**
 * 渲染阻断输出行：单条时逐字沿用原文案（零差异）；多条时首位加一行总头（一次全列提示）。
 * @param {Array<{ code: string, lines: string[] }>} blockers
 * @returns {string[]}
 */
export function formatFlowStartBlockers(blockers) {
  if (!Array.isArray(blockers) || blockers.length === 0) return []
  const lines = []
  if (blockers.length > 1) {
    lines.push(`❌ flow start 前置检查未通过——共 ${blockers.length} 项阻断（一次全列；修复后可重跑同一命令，已通过的项不会丢失）：`)
  }
  for (const b of blockers) lines.push(...(b.lines || []))
  return lines
}
