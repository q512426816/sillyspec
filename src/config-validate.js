/**
 * config-validate.js — local.yaml 逐键校验器（2026-10-23-config-validate-skill）
 *
 * 用户配置哲学（2026-10-23 裁决原话）：「能不要配置的就别让用户配置，默认都集成好；实在
 * 不好配置的要生成一个技能去引导 agent 怎么填写，并且 agent 写完要 CLI 验证通过才行」。
 * 本模块是那句「CLI 验证」：sillyspec config validate 经 config-cat 权威路径链解析真实
 * local.yaml（worktree 感知），按 LOCAL_YAML_SCHEMA 单一源逐键校验——校验只消费不生产
 * （schema 注册面新增键照常跟随，无需改本模块）。
 *
 * 判级：错误（exit 1）=YAML 解析失败/顶层非映射/段非映射/枚举越界/结构性类型错（标量位
 * 收到映射或数组）/不可强转标量（number/integer 键收 "abc" 类纯文本、boolean 键收非
 * true|false 串）/段内必填键缺失（凭据族两键齐全才生效）。警告（exit 0）=未知键（可能
 * 无效果）。info（exit 0）=deprecated 键在场/空文件。标量强转语义（评审 P1 修正）：数字
 * 串与数字同义（"2400"≡2400——YAML 弱型等价），但不可强转的错拼类必拦——防「宽容」变成
 * 放过 FR 承诺要拦的坏值。缺文件=零配置可用 info exit 0（69 键仅 4 凭据键真必填且仅平台
 * 用户——零配置契约锚）。
 */
import yaml from 'js-yaml'
import { readFileSync } from 'fs'
import { LOCAL_YAML_SCHEMA } from './config-schema.js'
import { resolveLocalYaml } from './config-cat.js'

/** schema 注册面索引：path→def、已知顶层键（段 id ∪ 无点 path）、含占位段的段（免未知键误报）。 */
function buildRegistry() {
  const byPath = new Map()
  const sectionIds = new Set()
  const rootScalars = new Set()
  const placeholderSections = new Set()
  for (const sec of LOCAL_YAML_SCHEMA.sections || []) {
    sectionIds.add(sec.id)
    for (const k of sec.keys || []) {
      byPath.set(k.path, k)
      if (!k.path.includes('.')) rootScalars.add(k.path)
      if (/<[^>]+>/.test(k.path)) placeholderSections.add(sec.id)
    }
  }
  return { byPath, sectionIds, knownTop: new Set([...sectionIds, ...rootScalars]), placeholderSections }
}

const kindOf = (v) => (v === null || v === undefined ? 'null' : Array.isArray(v) ? 'array' : typeof v)

/** 类型检查（评审 P1 修正口径：可强转宽容、不可强转判错）——YAML 标量弱型下 24 与 "24"
 * 同义（number/integer 收数字串合法），但 "abc" 这类不可强转错拼必须拦（FR-01 场景）；
 * boolean 收非 true/false 串判错；string 收任意标量；结构错配（标量位收映射/数组）恒错。 */
function checkType(def, v, path, errors) {
  const kind = kindOf(v)
  if (kind === 'null') return
  const scalarSpot = ['string', 'number', 'integer', 'enum', 'boolean', 'json'].includes(def.type)
  if (scalarSpot && (kind === 'object' || kind === 'array')) {
    errors.push(`「${path}」期望${def.type === 'enum' ? `枚举（${(def.values || []).join('|')}）` : def.type}标量，实得 ${kind}——嵌套层级写错（该键是叶子值不是段）`)
    return
  }
  if (def.type === 'object' && kind !== 'object') {
    errors.push(`「${path}」期望键值映射，实得 ${kind}`)
    return
  }
  if (def.type === 'array' && kind !== 'array') {
    errors.push(`「${path}」期望列表，实得 ${kind}`)
    return
  }
  if (def.type === 'enum' && !(def.values || []).map(String).includes(String(v))) {
    errors.push(`「${path}」取值越界：${JSON.stringify(v)}（合法：${(def.values || []).join('|')}）`)
    return
  }
  if ((def.type === 'number' || def.type === 'integer') && kind === 'string' && !/^-?\d+(\.\d+)?$/.test(v.trim())) {
    errors.push(`「${path}」期望${def.type === 'integer' ? '整数' : '数字'}，实得字符串 ${JSON.stringify(v)}（不可强转——数字串可，纯文本不可）`)
    return
  }
  if (def.type === 'integer' && kind === 'string' && !/^-?\d+$/.test(v.trim())) {
    errors.push(`「${path}」期望整数，实得 ${JSON.stringify(v)}`)
    return
  }
  if (def.type === 'boolean' && kind === 'string' && !/^(true|false)$/i.test(v.trim())) {
    errors.push(`「${path}」期望布尔（true/false），实得 ${JSON.stringify(v)}`)
  }
}

/**
 * 校验 local.yaml 文本（纯函数）。@returns {{errors:string[], warnings:string[], infos:string[], keysChecked:number}}
 */
export function validateLocalYamlContent(text) {
  const { byPath, knownTop, placeholderSections } = buildRegistry()
  const errors = [], warnings = [], infos = []
  let doc
  try { doc = yaml.load(text) } catch (e) {
    return { errors: [`YAML 解析失败：${(e && e.message) || e}——agent 手改易犯缩进/Tab/编码错（doctor 的 local_yaml_integrity 维度查编码）`], warnings, infos, keysChecked: 0 }
  }
  if (doc == null) doc = {}
  const topKind = kindOf(doc)
  if (topKind !== 'object') {
    return { errors: [`local.yaml 顶层必须是键值映射（实得 ${topKind}）`], warnings, infos, keysChecked: 0 }
  }
  const sectionIds = new Set((LOCAL_YAML_SCHEMA.sections || []).map((s) => s.id))
  let checked = 0
  const checkDef = (def, v, path) => {
    checked++
    checkType(def, v, path, errors)
    if (def.status === 'deprecated') infos.push(`「${path}」已退役（${String(def.desc || '').slice(0, 80)}…）——新配置勿再写`)
    // D-008（2026-12-14-sillyspec-c1-c3-knowledge）：哈希发号在平台侧 P3 落地前，新条目在平台
    // knowledge_search 隐身（平台 7 处正则仍限定数字尾）——值合法但提醒开启时机归总纲 P4
    if (path === 'knowledge.mint_scheme' && String(v).trim().toLowerCase() === 'hash') {
      warnings.push(`「${path}」=hash：哈希发号已开启——平台侧 P3 未落地前新条目在平台检索隐身（本仓读侧双形态常开不受影响）；建议待总纲 P4 试点通过后再开启`)
    }
  }
  for (const [k, v] of Object.entries(doc)) {
    if (!knownTop.has(k)) {
      warnings.push(`未知顶层键「${k}」——sillyspec config schema 可查全部已知键（未知键大概率无效果；确认拼写与层级）`)
      continue
    }
    if (sectionIds.has(k) && byPath.has(k) === false) {
      // 纯段（如 project/commands）：校验段内键。两种真实形态：键值映射（commands.lint）
      // 与列表-of-对象（review_probes 列表项字段建模为 sec.field 点路径——本仓 dogfood 实证）。
      if (v == null) continue
      const vKind = kindOf(v)
      if (vKind !== 'object' && vKind !== 'array') { errors.push(`段「${k}」必须是键值映射或列表（实得 ${vKind}）`); continue }
      const entries = vKind === 'array'
        ? (v.every((it) => kindOf(it) === 'object') ? v.flatMap((it) => Object.entries(it)) : Object.entries(v[0] || {}))
        : Object.entries(v)
      for (const [ik, iv] of entries) {
        const path = `${k}.${ik}`
        const def = byPath.get(path)
        if (!def) {
          // 占位段（modules.<name>.path 族）：子键名是用户自定义 id，注册面无法穷举——
          // 未知子键不警告（占位形态本身合法），具体叶子键校验交给占位 path 前缀匹配不到即跳过
          if (!placeholderSections.has(k)) warnings.push(`「${path}」不在注册键表（可能拼错/层级错，或新版键未同步 schema——sillyspec config schema 核对）`)
          continue
        }
        checkDef(def, iv, path)
      }
    } else {
      // 根级标量键（test_strategy/module_gate_ignore/…）
      const def = byPath.get(k)
      if (!def) { warnings.push(`键「${k}」不在注册键表`); continue }
      checkDef(def, v, k)
    }
  }
  // 段内必填闭合（required:true 键所在段在场则须齐全——mcp/platform 凭据族两键成对才生效）
  for (const sec of LOCAL_YAML_SCHEMA.sections || []) {
    if (!(sec.id in doc) || doc[sec.id] == null || kindOf(doc[sec.id]) !== 'object') continue
    for (const kd of sec.keys || []) {
      if (kd.required !== true || !kd.path.startsWith(`${sec.id}.`)) continue
      const leaf = kd.path.slice(sec.id.length + 1)
      if (!(leaf in doc[sec.id])) {
        errors.push(`段「${sec.id}」缺必填键「${leaf}」——${sec.id === 'mcp' || sec.id === 'platform' ? '凭据两键齐全才生效（缺半整段回退缺省/env）；补齐或整段删除' : '必填键'}`)
      }
    }
  }
  // checks 段（2026-12-21-micro-spec-core）：开放命名显式验证项——名称唯一由 YAML 映射键天然
  // 保证（js-yaml 重复键解析直接报错）；command 必填非空字符串；timeout_ms 正整数；cwd/repo
  // 字符串；env 键值映射。失败即阻断（显式验证项不可静默降级）。
  if (doc.checks != null) {
    if (kindOf(doc.checks) !== 'object') {
      errors.push(`段「checks」必须是键值映射（名称→配置），实得 ${kindOf(doc.checks)}`)
    } else {
      for (const [name, raw] of Object.entries(doc.checks)) {
        if (kindOf(raw) !== 'object') {
          errors.push(`「checks.${name}」必须是键值映射（实得 ${kindOf(raw)}；command 必填）`)
          continue
        }
        if (typeof raw.command !== 'string' || raw.command.trim() === '') {
          errors.push(`「checks.${name}.command」必填非空字符串（显式验证项命令）`)
        }
        if (raw.timeout_ms != null) {
          const t = String(raw.timeout_ms).trim()
          if (!/^\d+$/.test(t) || Number(t) <= 0) {
            errors.push(`「checks.${name}.timeout_ms」必须为正整数（毫秒），实得 ${JSON.stringify(raw.timeout_ms)}`)
          }
        }
        for (const f of ['cwd', 'repo']) {
          if (raw[f] != null && typeof raw[f] !== 'string') errors.push(`「checks.${name}.${f}」必须为字符串（实得 ${kindOf(raw[f])}）`)
        }
        if (raw.env != null && kindOf(raw.env) !== 'object') errors.push(`「checks.${name}.env」必须为键值映射（实得 ${kindOf(raw.env)}）`)
        if (raw.required != null && typeof raw.required !== 'boolean') errors.push(`「checks.${name}.required」必须为布尔值（true=项目强制项 / false=仅能力定义，实得 ${kindOf(raw.required)}）`)
      }
    }
  }
  if (checked === 0 && errors.length === 0) infos.push('local.yaml 在场但无任何已注册键（空段/仅注释）——等于零配置形态')
  return { errors, warnings, infos, keysChecked: checked }
}

/**
 * config validate 子命令体：路径链解析（config-cat 同源，worktree 感知）→ 校验 → 人类/--json
 * 双态渲染。退出码：0=通过（可含警告/info），1=有错误；缺文件=零配置 info exit 0。
 */
export function cmdConfigValidate({ dir, specBase = null, json = false } = {}) {
  const r = resolveLocalYaml(dir, { specBase })
  if (!r.exists) {
    const payload = { file: null, exists: false, passed: true, errors: [], warnings: [], infos: ['local.yaml 不存在——零配置可用（全部键走缺省；仅平台/MCP 凭据族真必填）'], keysChecked: 0 }
    if (json) console.log(JSON.stringify(payload, null, 2))
    else console.log('✅ local.yaml 不存在——零配置可用（全部键走缺省；仅平台/MCP 凭据族真必填，需要时 sillyspec platform connect 一键写入）。\n   需要调优时：sillyspec config schema 查键 ＋ sillyspec-config 技能引导；写完跑 sillyspec config validate 验证。')
    return 0
  }
  let v
  try { v = validateLocalYamlContent(readFileSync(r.path, 'utf8')) } catch (e) {
    // 读盘竞态兜底（评审 P3 清偿）：resolve 与 read 之间文件消失/被锁——优雅报错不裸崩
    if (json) console.log(JSON.stringify({ file: r.path, exists: true, passed: false, errors: [`local.yaml 读取失败：${(e && e.message) || e}（可能刚被移动/删除——重跑）`], warnings: [], infos: [], keysChecked: 0 }, null, 2))
    else console.error(`❌ local.yaml 读取失败：${(e && e.message) || e}（可能刚被移动/删除——重跑 sillyspec config validate）`)
    return 1
  }
  const passed = v.errors.length === 0
  if (json) {
    console.log(JSON.stringify({ file: r.path, exists: true, passed, ...v }, null, 2))
  } else {
    console.log(`${passed ? '✅' : '❌'} local.yaml 校验${passed ? '通过' : '未通过'}（${r.path}${r.source ? `，来源 ${r.source}` : ''}；已查 ${v.keysChecked} 个注册键）`)
    for (const e of v.errors) console.error(`   错误：${e}`)
    for (const w of v.warnings) console.warn(`   警告：${w}`)
    for (const i of v.infos) console.log(`   ℹ️ ${i}`)
    if (passed && v.warnings.length === 0 && v.errors.length === 0) console.log('   无警告无未知键。')
    if (!passed) console.error('   修复后重跑：sillyspec config validate（exit 0 才算配置完成——sillyspec-config 技能硬门）')
  }
  return passed ? 0 : 1
}

export default { validateLocalYamlContent, cmdConfigValidate }
