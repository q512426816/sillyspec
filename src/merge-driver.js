/**
 * merge-driver.js — 知识库聚合文件条目级三方并集 Git merge driver（2026-12-14-sillyspec-c1-c3-knowledge task-04）
 *
 * 定位：纯函数 mergeKnowledgeSections 零 fs / 零子进程；runMergeDriver 做 fs 与 `git merge-file` 兜底。
 * 被 `sillyspec merge-driver <kind> %O %A %B [%P]`（task-05 注册）调用；driver 内不重编号、不做 supersedes 清理。
 *
 * 身份键（D-012@v2）：decision / fr 条目 key = (变更名, 号@版本)——与蒸馏 sameDecisionNumber 同源，不是裸 号@版本
 *   （裸键会在平台仓 legacy 局部号同文件多条同号时丢记录：frontend_components.md 实测 85 条）。
 *   legacy 局部号变更名不同即不同身份全部保留；全局号同变更同号多副本 = 同一身份（字节一致留一份）；
 *   **同全局号不同变更名 = 撞号 → dup-global 冲突**（两段保留 + exit 1，不静默并集）。
 *   **同侧重复身份键检测**：构建 Map 前先在 base / ours / theirs 各侧检测同 key 多条（变更名为空的 legacy 同号
 *   真实形态：平台仓 backend.md (null, D-001@v1) ×2）→ 不归约，整组原文保留 + same-side-dup 冲突。
 * 三方语义矩阵（含删除）：base 无/单侧有 → 新增；base 无/双侧有 → add-add（一致留一份，否则冲突）；
 *   base 有/三方有 → 取修改侧（ours==base 取 theirs；theirs==base 取 ours；相等留一份；否则 modify 冲突）；
 *   base 有/单侧删除 → 保留侧==base 取删除，保留侧≠base → delete-modify 冲突（防复活也防丢修改）；双侧删除 → 删除。
 *   删除矩阵对 base 预存的同侧重复组同样适用（整组删除、对侧未动 → 取删除，D-017 ⑨）。
 * 输出形态（执行期裁决 D-016）：preamble 取 ours；ours 段保持原文件顺序为骨架；theirs 新增段按 (变更名, 号, 版本) 排序键追加；
 *   冲突组就地保留 ours 段 theirs 段并包 `<<<<<<< ours / ======= / >>>>>>> theirs` 标记（标记置于条目外）；dup-global 冲突组
 *   按 ours 骨架中首个成员的位置就地展开（D-016@v1 故障面）。纯函数 → 同 (base, ours, theirs) 三元组多次运行字节一致；
 *   不重排既有行避免 merge 噪音 diff。
 * index kind：`## 段` 内路由行按「关键词串→路径」key 并集，非路由行按整行 key；同 key 三方裁决——一方==base 取另一方，
 *   三侧分歧 / add-add 异 payload / delete-modify → 行级冲突标记 + conflicts + exit 1（D-001@v1，取代旧 ours 优先）；
 *   不做词表派生（D-unmapped-197 否决一致）。
 * changelog kind：frontmatter + 标题取 ours；变更行（模块变更索引表格 / 列表行，按变更名整格识别）按变更名 key 并集，
 *   同变更名异摘要同冲突口径（三侧分歧报冲突阻断，冲突块随变更行参与排序且块内三行相邻不拆散）；输出按（日期，变更名）排序（读侧 module-changelog 本就排序）。
 * 无损贯穿标准（设计目标 7）：两侧每一条独立记录在输出中恰有一条同身份键对应（冲突组成对保留）；身份 / 归属不确定
 *   必须显式报告，MUST NOT 静默覆盖。
 * runMergeDriver：读 %O %A %B → parsed=false（decision/fr 非空文件切段为零）时 driver 不写自身并集产物，改为
 *   子进程 `git merge-file %A %O %B`（git 默认三方文本合并就地写 %A）并透传退出码（冲突数 ≥1 → 1；255 错误 → 255）；
 *   conflicts 非空 → 写带标记结果到 %A 并 return 1；否则写 %A return 0。「空文件」与「解析失败」可区分。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { splitKnowledgeSections, joinKnowledgeFile } from './decision-distill.js'
import { buildDecisionSectionRegex, buildFrSectionRegex, isGlobalDecisionId, isGlobalFrId } from './knowledge-id.js'

const KINDS = new Set(['decision', 'fr', 'index', 'changelog'])
const CHANGE_NAME_RE = /^(\d{4}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]*|ql-\d{8}-\d{3}-[a-z0-9]+)$/i

/** 段字节（比较用）：标题行 + 正文体 */
const sectionBytes = (s) => s.lines.join('\n').replace(/\s+$/, '')
/** 身份键：(变更名, 号@版本)——与蒸馏 sameDecisionNumber 同源 */
const identityKey = (s) => `${s.change || ''}\u0000${s.number}@v${s.version}`
/** 冲突项 */
const conflict = (key, kind, extra = {}) => ({ key, kind, ...extra })

/**
 * 解析失败判定（known-issues「解析器 catch 返回空默认值」坑——「空文件」与「解析失败」必须可区分）：
 * 有节段 → 可解析；零节段时，仅当正文含「非节头、非 H1、非引用/注释/frontmatter、非空行」的散文行
 * （如 '这不是知识文件'）或含不匹配文法的 `## ` 节头（格式异常）才判失败；仅 H1 / 空行 / 引用注释的
 * 合法空集文件（刚建域文件）可解析。
 */
function looksUnparseable(txt, sections) {
  if (sections.length > 0) return false
  for (const raw of String(txt).replace(/\r\n/g, '\n').split('\n')) {
    const l = raw.trim()
    if (!l || l.startsWith('# ') || l.startsWith('> ') || l.startsWith('<!--') || l === '---') continue
    if (l.startsWith('## ')) return true // 节头在场却不匹配文法 = 格式异常
    return true // 散文行 = 不是知识文件
  }
  return false
}

/**
 * decision / fr 条目级三方并集（纯函数）。
 * 冲突判定口径（D-012@v3，Wave 3 独立复核返修；第二轮复核 P0-1 补全部分删除）：
 * 同侧重复身份键先收集三侧重复键全集再读每侧完整成员（含部分删除后仅剩一条的侧），MUST NOT 只收集
 * 「仍重复的侧」——否则部分删除被误判为整组删除；删除矩阵（一侧/双侧整组或部分删除且对侧未动 → 取删除）
 * 对预存重复组适用；其余合并引入/改动记 same-side-dup 冲突，两侧完整成员成对保留不归约。
 * 仅合并引入或改动的撞号 / 同侧重复才记冲突；base 已预存且 ours / theirs 均未改动（字节多重集相等）的组
 * 逐字透传不记冲突（检出归 doctor/validate，修复归 renumber --duplicates 人工触发；D-003）；
 * 无损不变量不变——任何组都不归约。
 * @returns {{ parsed: boolean, content: string, conflicts: Array<{key:string, kind:string}> }}
 */
function mergeEntryKind({ kind, base, ours, theirs }) {
  const sectionRegex = kind === 'decision' ? buildDecisionSectionRegex() : buildFrSectionRegex()
  const isGlobal = kind === 'decision' ? isGlobalDecisionId : isGlobalFrId
  const B = splitKnowledgeSections(base, { sectionRegex })
  const O = splitKnowledgeSections(ours, { sectionRegex })
  const T = splitKnowledgeSections(theirs, { sectionRegex })
  // 解析失败与空文件可区分：任一侧不可解析 → parsed=false（退回 git merge-file）
  for (const [txt, parsed] of [[base, B], [ours, O], [theirs, T]]) {
    if (looksUnparseable(txt, parsed.sections)) return { parsed: false, content: '', conflicts: [] }
  }
  // 零改动逐字透传（第二轮复核附带）：三侧字节相同 → 原样返回输入（保留 CRLF / 空行 / 尾空白等
  // 原始排版），MUST NOT 经重建归一化改写字节。
  if (base === ours && ours === theirs) return { parsed: true, content: ours, conflicts: [] }
  const conflicts = []
  // 同侧重复身份键（D-012@v2/v3，第二轮复核 P0-1 修复）：先收集三侧重复键全集（任一侧该 key ≥2 条），
  // 再读取每侧该键的**完整成员**（包括部分删除后仅剩一条的侧）——旧实现只在「仍重复的侧」收集成员，
  // 部分删除后该侧成员集为空 → 被误判为整组删除、静默丢失剩余成员。
  const byKeyOf = (sections) => {
    const m = new Map()
    for (const s of sections) {
      const k = identityKey(s)
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(s)
    }
    return m
  }
  const Bk = byKeyOf(B.sections), Ok = byKeyOf(O.sections), Tk = byKeyOf(T.sections)
  const dupKeys = new Set()
  for (const m of [Bk, Ok, Tk]) for (const [k, arr] of m) if (arr.length > 1) dupKeys.add(k)
  const bytesMultiset = (arr) => arr.map(sectionBytes).sort()
  const msEqual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
  const isSubMultiset = (sub, sup) => {
    if (sub.length > sup.length) return false
    const counts = new Map()
    for (const x of sup) counts.set(x, (counts.get(x) || 0) + 1)
    for (const x of sub) { const c = counts.get(x) || 0; if (c === 0) return false; counts.set(x, c - 1) }
    return true
  }
  const sideDupConflictKeys = new Set() // 冲突：标记裹三侧完整成员成对保留（标记恒闭合）
  const sideDupPassKeys = new Set()     // 预存且两侧未动：ours 原序逐字透传
  const sideDupKeepKeys = new Map()     // 删除已生效：key → 存活成员（取删除方完整成员；可为空）
  for (const k of dupKeys) {
    const bList = Bk.get(k) || [], oList = Ok.get(k) || [], tList = Tk.get(k) || []
    const bMs = bytesMultiset(bList), oMs = bytesMultiset(oList), tMs = bytesMultiset(tList)
    const oBase = msEqual(oMs, bMs), tBase = msEqual(tMs, bMs)
    const bDup = bList.length > 1
    if (bDup && oBase && tBase) { sideDupPassKeys.add(k); continue } // D-012@v3：预存且两侧未动 → 逐字透传
    // 两侧结果完全一致（双侧整组删除 / 双侧各删同一成员 / 双侧同法修改）→ 无分歧，取 ours 侧结果
    // （与单条目 o==t 同款裁决；预存重复组的「双侧删除取删除」不退化回冲突）
    if (bDup && msEqual(oMs, tMs)) { sideDupKeepKeys.set(k, { list: oList, side: 'ours' }); continue }
    // 删除矩阵对 base 预存同侧重复组适用：对侧未动且本侧是 base 的子多重集（整组删除或部分删除）→ 取删除，
    // 保留本侧存活成员（含仅剩一条），不记冲突不输出标记。
    if (bDup && tBase && isSubMultiset(oMs, bMs)) { sideDupKeepKeys.set(k, { list: oList, side: 'ours' }); continue }
    if (bDup && oBase && isSubMultiset(tMs, bMs)) { sideDupKeepKeys.set(k, { list: tList, side: 'theirs' }); continue }
    // 其余（合并引入重复 / 修改成员 / 两侧各删不同成员）→ same-side-dup 冲突；两侧完整成员成对保留，不归约
    sideDupConflictKeys.add(k)
    conflicts.push(conflict(k, 'same-side-dup', {
      count: Math.max(bList.length, oList.length, tList.length),
      sides: [['base', bList], ['ours', oList], ['theirs', tList]].filter(([, l]) => l.length > 0).map(([n]) => n),
    }))
  }
  const bMap = new Map(), oMap = new Map(), tMap = new Map()
  for (const s of B.sections) { const k = identityKey(s); if (!dupKeys.has(k)) bMap.set(k, s) }
  for (const s of O.sections) { const k = identityKey(s); if (!dupKeys.has(k)) oMap.set(k, s) }
  for (const s of T.sections) { const k = identityKey(s); if (!dupKeys.has(k)) tMap.set(k, s) }

  const keys = new Set([...bMap.keys(), ...oMap.keys(), ...tMap.keys()])
  const kept = new Map()       // key → section（保留单份）
  const keptMeta = new Map()   // key → { side: 'ours'|'theirs', unchanged: boolean }（unchanged = 两侧均等于 base）
  const dupGroups = new Map()  // key → { ours: section[], theirs: section[] }（冲突成对保留，标记恒闭合）
  for (const k of keys) {
    const b = bMap.get(k), o = oMap.get(k), t = tMap.get(k)
    if (b && !o && !t) continue                                   // 双侧删除 → 删除
    if (!b && o && !t) { kept.set(k, o); keptMeta.set(k, { side: 'ours', unchanged: false }); continue }
    if (!b && !o && t) { kept.set(k, t); keptMeta.set(k, { side: 'theirs', unchanged: false }); continue }
    if (!b && o && t) {                                           // add/add
      if (sectionBytes(o) === sectionBytes(t)) { kept.set(k, o); keptMeta.set(k, { side: 'ours', unchanged: false }) }
      else { dupGroups.set(k, { ours: [o], theirs: [t] }); conflicts.push(conflict(k, 'add-add')) }
      continue
    }
    if (b && o && !t) {                                           // theirs 删除
      if (sectionBytes(b) === sectionBytes(o)) continue           // 保留侧==base → 取删除
      dupGroups.set(k, { ours: [o], theirs: [] }); conflicts.push(conflict(k, 'delete-modify')); continue
    }
    if (b && !o && t) {                                           // ours 删除
      if (sectionBytes(b) === sectionBytes(t)) continue
      dupGroups.set(k, { ours: [], theirs: [t] }); conflicts.push(conflict(k, 'delete-modify')); continue
    }
    // 三方在场：取修改侧
    const bo = sectionBytes(b) === sectionBytes(o), bt = sectionBytes(b) === sectionBytes(t), ot = sectionBytes(o) === sectionBytes(t)
    if (ot) { kept.set(k, o); keptMeta.set(k, { side: 'ours', unchanged: bo }) }
    else if (bo) { kept.set(k, t); keptMeta.set(k, { side: 'theirs', unchanged: false }) }
    else if (bt) { kept.set(k, o); keptMeta.set(k, { side: 'ours', unchanged: false }) }
    else { dupGroups.set(k, { ours: [o], theirs: [t] }); conflicts.push(conflict(k, 'modify')) }
  }
  // 同全局号不同变更名 = 撞号（dup-global）：跨 key 按裸号聚合（legacy 局部号不同变更是合法共存，不冲突）。
  // 全局检测覆盖**所有最终存活成员**（第二轮复核 P1-1）：除普通 kept 外，还纳入同侧重复组透传（pass）与
  // 部分删除后存活成员（keep）——旧实现只看 kept 漏掉与透传/存活成员撞号的新引入条目（A+B 透传 + C 新撞号）。
  // D-012@v3：仅当组内任一成员是合并引入 / 改动（!unchanged）才记冲突；base 预存且两侧未动 → 逐字透传（doctor/validate 已报）。
  const globalCandidates = []
  for (const [k, s] of kept) {
    globalCandidates.push({ ref: k, section: s, unchanged: !!keptMeta.get(k)?.unchanged, side: keptMeta.get(k)?.side === 'theirs' ? 'theirs' : 'ours', normalKey: k })
  }
  for (const k of sideDupPassKeys) {
    ;(Ok.get(k) || []).forEach((s, i) => globalCandidates.push({ ref: `${k}#pass#${i}`, section: s, unchanged: true, side: 'ours', dupKey: k }))
  }
  for (const [k, { list, side }] of sideDupKeepKeys) {
    list.forEach((s, i) => globalCandidates.push({ ref: `${k}#keep#${i}`, section: s, unchanged: true, side, dupKey: k }))
  }
  const byNumber = new Map()
  const dupGlobalMemberKeys = new Map() // 成员 ref → dup-global 组 key（骨架循环按首个成员位置就地展开整组）
  const dupSurvivorGroupKeys = new Map() // 同侧重复存活 key → dup-global 组 key（透传/删除存活成员参与全局撞号时）
  for (const c of globalCandidates) { const n = c.section.number; if (!n) continue; if (!byNumber.has(n)) byNumber.set(n, []); byNumber.get(n).push(c) }
  for (const [n, cs] of byNumber) {
    if (cs.length < 2 || !isGlobal(n)) continue
    const changes = new Set(cs.map((c) => c.section.change || ''))
    if (changes.size < 2) continue  // 同变更 fanout 同文件多条（非 side-dup）——按身份同源留一份
    if (cs.every((c) => c.unchanged)) continue // 预存撞号两侧未动 → 透传不记冲突
    const groupKey = `dup-global:${n}`
    const group = { ours: [], theirs: [], members: cs.map((c) => c.ref) }
    for (const c of cs) {
      if (c.normalKey) kept.delete(c.normalKey)
      if (c.dupKey) dupSurvivorGroupKeys.set(c.dupKey, groupKey)
      const side = c.side === 'theirs' ? 'theirs' : 'ours'
      group[side].push(c.section)
      dupGlobalMemberKeys.set(c.ref, groupKey)
      conflicts.push(conflict(c.ref, 'dup-global', { number: n }))
    }
    dupGroups.set(groupKey, group)
  }
  // 组装：preamble 取 ours；ours 原序为骨架；冲突组 / 同侧重复冲突组就地展开（标记恒闭合）；dup-global 组按 ours 骨架中
  // 首个成员的位置就地展开（Wave 3 复审 ③-4：不整组挪到骨架末尾）；同侧重复透传组逐字输出；theirs 新增按键追加。
  const out = []
  const emitted = new Set()
  const renderDup = (group) => {
    const lines = ['<<<<<<< ours']
    for (const s of group.ours || []) lines.push(...s.lines)
    lines.push('=======')
    for (const s of group.theirs || []) lines.push(...s.lines)
    lines.push('>>>>>>> theirs')
    return lines.join('\n')
  }
  const dupKeysInO = new Set([...dupGroups.keys()].filter((k) => !k.startsWith('dup-global:')))
  // 删除已生效的存活成员按字节多重集在 O 骨架中逐位保留（P2 D-016：不集中挪到首个成员位置）；
  // 存活成员 ⊆ O 多重集恒成立（keep 来自 O 或来自 T⊆base=O 的 oBase 分支）。
  const sideDupKeepCounts = new Map()
  for (const [k, { list }] of sideDupKeepKeys) {
    const counts = new Map()
    for (const x of list) { const b = sectionBytes(x); counts.set(b, (counts.get(b) || 0) + 1) }
    sideDupKeepCounts.set(k, counts)
  }
  for (const s of O.sections) {
    const k = identityKey(s)
    if (sideDupKeepKeys.has(k)) { // 删除已生效（整组/部分删除）：按存活成员在 O 原位输出（可为空 = 整组删除）
      const gk = dupSurvivorGroupKeys.get(k)
      if (gk) { // 存活成员参与 dup-global 冲突 → 组在首个成员位置就地展开一次
        if (!emitted.has(gk)) { out.push(renderDup(dupGroups.get(gk))); emitted.add(gk); for (const mk of dupGroups.get(gk).members) emitted.add(mk) }
        continue
      }
      const counts = sideDupKeepCounts.get(k)
      const b = sectionBytes(s)
      const c = counts ? (counts.get(b) || 0) : 0
      if (c > 0) { counts.set(b, c - 1); out.push(b) }
      continue
    }
    if (sideDupPassKeys.has(k)) { // 预存同侧重复逐字透传（每个出现各输出一次；参与 dup-global 时整组就地展开）
      const gk = dupSurvivorGroupKeys.get(k)
      if (gk) {
        if (!emitted.has(gk)) { out.push(renderDup(dupGroups.get(gk))); emitted.add(gk); for (const mk of dupGroups.get(gk).members) emitted.add(mk) }
        continue
      }
      out.push(sectionBytes(s)); continue
    }
    if (emitted.has(k)) continue
    if (sideDupConflictKeys.has(k)) { out.push(renderDup({ ours: Ok.get(k) || [], theirs: Tk.get(k) || [] })); emitted.add(k); continue }
    const gk = dupGlobalMemberKeys.get(k)
    if (gk) { out.push(renderDup(dupGroups.get(gk))); emitted.add(gk); for (const mk of dupGroups.get(gk).members) emitted.add(mk); continue }
    if (dupKeysInO.has(k)) { out.push(renderDup(dupGroups.get(k))); emitted.add(k); continue }
    if (kept.has(k)) { out.push(sectionBytes(kept.get(k))); emitted.add(k) }
  }
  for (const [k, group] of dupGroups) { if (!emitted.has(k) && !kept.has(k)) { out.push(renderDup(group)); emitted.add(k) } }
  // 同侧重复冲突组：ours 侧无该 key（仅 theirs 引入重复等）时在骨架末尾展开
  for (const k of sideDupConflictKeys) { if (!emitted.has(k)) { out.push(renderDup({ ours: Ok.get(k) || [], theirs: Tk.get(k) || [] })); emitted.add(k) } }
  // theirs 新增（不在 ours 原序中）：按 (变更名, 号, 版本) 追加
  const appended = [...kept.entries()].filter(([k]) => !emitted.has(k)).sort((a, b) => {
    const [ka, sa] = a, [kb, sb] = b
    return (sa.change || '').localeCompare(sb.change || '', 'en') || sa.number.localeCompare(sb.number, 'en') || (sa.version || 0) - (sb.version || 0)
  })
  for (const [, s] of appended) out.push(sectionBytes(s))
  const pre = O.preamble.join('\n').replace(/\s+$/, '')
  const content = (pre ? pre + '\n\n' : '') + out.join('\n\n') + (out.length ? '\n' : '')
  return { parsed: true, content, conflicts }
}


/** 路由行 key：`- kw → [t](path#anchor)` → kw→path（去锚）；非路由行返回 null（逐字透传，不参与并集裁决） */
const routeLineKey = (line) => {
  const m = /^\s*-\s+(.+?)\s*→\s*\[[^\]]*\]\(([^)#]+)(#[^)]*)?\)\s*$/.exec(line)
  return m ? `${m[1]}→${m[2]}` : null
}
/** 模块变更索引行 key：表格行 / 列表行中整格匹配变更名 → @name；非变更行返回 null */
const changeRowKey = (line) => {
  const s = line.trim()
  if (!s.startsWith('|') && !s.startsWith('-')) return null
  const cells = s.startsWith('|') ? s.slice(1, -1).split('|') : s.replace(/^-\s+/, '').split('|')
  const name = cells.map((c) => c.trim()).find((c) => CHANGE_NAME_RE.test(c))
  return name ? `@${name}` : null
}
const dateOf = (name) => Number((String(name).match(/\d/g) || []).slice(0, 8).join('') || 0)

/**
 * index / changelog 行级并集（纯函数）。语义行（路由行 / 变更行）按 key 三方裁决（D-001@v1）：
 * 一方等于 base 取另一方；单侧新增保留；单侧删除且对侧未动取删除；三侧分歧（modify）、add-add 异 payload、
 * delete-modify → 记冲突并输出 `<<<<<<< ours` / `=======` / `>>>>>>> theirs` 三行闭合行级冲突块（取代旧 ours 优先静默择一侧）。
 * 冲突块在该 key 的 ours 骨架首次出现处就地展开（无 ours 骨架成员时追加末尾）；changelog 冲突块随该变更行参与
 * （日期，变更名）排序且块内三行保持相邻不拆散。非语义行（frontmatter / 标题 / 注释 / 空行）逐字透传 ours 原样，
 * 不参与去重（空行与 --- 不会被折叠）；theirs 独有的非空非语义行（新节标题 / 注释）与新增语义行按 theirs 原序追加到末尾。
 * changelog 的变更行输出按（日期，变更名）排序（读侧 module-changelog 本就排序）；index 不排序。
 * @returns {{ parsed: boolean, content: string, conflicts: Array<{key:string, kind:string}> }}
 */
function mergeLineKind({ kind, base, ours, theirs }) {
  // 零改动逐字透传（第二轮复核附带）：三侧字节相同 → 原样返回（保留原行尾与排版）
  if (base === ours && ours === theirs) return { parsed: true, content: ours, conflicts: [] }
  const toLines = (t) => String(t).replace(/\r\n/g, '\n').split('\n')
  const B = toLines(base), O = toLines(ours), T = toLines(theirs)
  const keyOf = kind === 'index' ? routeLineKey : changeRowKey
  const bSem = new Map(), oSem = new Map(), tSem = new Map()
  for (const l of B) { const k = keyOf(l); if (k && !bSem.has(k)) bSem.set(k, l) }
  for (const l of O) { const k = keyOf(l); if (k && !oSem.has(k)) oSem.set(k, l) }
  for (const l of T) { const k = keyOf(l); if (k && !tSem.has(k)) tSem.set(k, l) }
  const oNonSem = new Set(O.filter((l) => !keyOf(l) && l.trim()))
  const conflicts = []
  const conflictKey = (k) => (kind === 'changelog' ? k.slice(1) : k)
  const renderConflict = (oLine, tLine) => {
    const lines = ['<<<<<<< ours']
    if (oLine !== null) lines.push(oLine)
    lines.push('=======')
    if (tLine !== null) lines.push(tLine)
    lines.push('>>>>>>> theirs')
    return lines.join('\n')
  }
  // 逐 key 三方裁决（D-001@v1）
  const decision = new Map() // k → { action: 'keep'|'delete'|'conflict', text?: string }
  const allKeys = new Set([...bSem.keys(), ...oSem.keys(), ...tSem.keys()])
  for (const k of allKeys) {
    const b = bSem.get(k), o = oSem.get(k), t = tSem.get(k)
    if (b !== undefined && o !== undefined && t !== undefined) {
      if (o === t) decision.set(k, { action: 'keep', text: o })
      else if (o === b) decision.set(k, { action: 'keep', text: t })
      else if (t === b) decision.set(k, { action: 'keep', text: o })
      else {
        decision.set(k, { action: 'conflict', text: renderConflict(o, t) })
        conflicts.push(conflict(conflictKey(k), 'modify'))
      }
    } else if (b === undefined && o !== undefined && t !== undefined) {
      if (o === t) decision.set(k, { action: 'keep', text: o })
      else {
        decision.set(k, { action: 'conflict', text: renderConflict(o, t) })
        conflicts.push(conflict(conflictKey(k), 'add-add'))
      }
    } else if (b === undefined && o !== undefined) {
      decision.set(k, { action: 'keep', text: o })           // base 无、ours 单侧新增
    } else if (b === undefined && t !== undefined) {
      decision.set(k, { action: 'keep', text: t })           // base 无、theirs 单侧新增
    } else if (o !== undefined) {                             // base 有、theirs 删除
      if (o === b) decision.set(k, { action: 'delete' })
      else {
        decision.set(k, { action: 'conflict', text: renderConflict(o, null) })
        conflicts.push(conflict(conflictKey(k), 'delete-modify'))
      }
    } else if (t !== undefined) {                             // base 有、ours 删除
      if (t === b) decision.set(k, { action: 'delete' })
      else {
        decision.set(k, { action: 'conflict', text: renderConflict(null, t) })
        conflicts.push(conflict(conflictKey(k), 'delete-modify'))
      }
    } else {
      decision.set(k, { action: 'delete' })                   // 双侧删除
    }
  }
  // ours 骨架：非语义行逐字透传；语义行按裁决就地输出（冲突块在该 key 首次出现位置就地展开）
  const out = [] // { text, change: string|null }
  const seen = new Set()
  const changeOf = (k) => (kind === 'changelog' ? k.slice(1) : null)
  for (const l of O) {
    const k = keyOf(l)
    if (!k) { out.push({ text: l, change: null }); continue }
    if (seen.has(k)) continue                              // ours 内重复语义行去重
    seen.add(k)
    const d = decision.get(k)
    if (!d || d.action === 'delete') continue
    out.push({ text: d.text, change: changeOf(k) })
  }
  // theirs 独有：语义行（单侧新增、或 ours 删除的 delete-modify 冲突块）与非空非语义行（新节标题 / 注释）按原序追加
  const extra = []
  for (const l of T) {
    const k = keyOf(l)
    if (k) {
      if (seen.has(k)) continue
      seen.add(k)
      const d = decision.get(k)
      if (!d || d.action === 'delete') continue
      extra.push({ text: d.text, change: changeOf(k) })
      continue
    }
    if (l.trim() && !oNonSem.has(l) && !extra.some((e) => e.text === l)) extra.push({ text: l, change: null })
  }
  let content
  if (kind === 'changelog') {
    const rows = [...out.filter((u) => u.change !== null), ...extra.filter((u) => u.change !== null)]
      .sort((a, b) => dateOf(a.change) - dateOf(b.change) || a.change.localeCompare(b.change))
    const skeleton = out.filter((u) => u.change === null)
    const firstIdx = out.findIndex((u) => u.change !== null)
    // 变更行（含冲突块）放回首个变更行原位置；无则追加末尾（frontmatter / 表头 / 非变更行保持 ours 原序）
    const insertAt = firstIdx < 0 ? skeleton.length : firstIdx
    const merged = [...skeleton.slice(0, insertAt), ...rows, ...skeleton.slice(insertAt)]
    content = [...merged, ...extra.filter((u) => u.change === null)].map((u) => u.text).join('\n')
  } else {
    content = [...out, ...extra].map((u) => u.text).join('\n')
  }
  if (content && !content.endsWith('\n')) content += '\n'
  return { parsed: true, content, conflicts }
}

/**
 * 纯函数入口（零 fs / 零子进程）。
 * @param {{ kind: 'decision'|'fr'|'index'|'changelog', base: string, ours: string, theirs: string }} args
 * @returns {{ parsed: boolean, content: string, conflicts: Array<{key:string, kind:string}> }}
 */
export function mergeKnowledgeSections({ kind, base = '', ours = '', theirs = '' }) {
  if (!KINDS.has(kind)) throw new Error(`merge-driver: 未知 kind「${kind}」（合法：${[...KINDS].join('|')}）`)
  if (kind === 'decision' || kind === 'fr') return mergeEntryKind({ kind, base, ours, theirs })
  return mergeLineKind({ kind, base, ours, theirs })
}

/**
 * Git merge driver 入口：`sillyspec merge-driver <kind> %O %A %B [%P]`。
 * 读 O/A/B → 纯函数 → parsed=false 走 git merge-file 兜底（driver 不写自身产物）；conflicts 非空写带标记 %A 并 1；
 * 否则写 %A 并 0。返回退出码由调用方 process.exit。
 * @returns {number} exit code
 */
export function runMergeDriver({ kind, argv, cwd = process.cwd() }) {
  const [oPath, aPath, bPath] = argv
  if (!oPath || !aPath || !bPath) throw new Error('merge-driver: 用法 merge-driver <kind> <base> <ours> <theirs> [<path>]（git 传 %O %A %B [%P]）')
  // 任一输入读取失败：返回错误码（255，git driver 协议致命错误），MUST NOT 把读取异常当空文件继续合并、
  // MUST NOT 写 %A（第二轮复核 P1-2：旧实现 try/catch 置 '' 会按「base/theirs 删除」写坏 %A）。
  let base, ours, theirs
  try {
    base = readFileSync(oPath, 'utf8')
    ours = readFileSync(aPath, 'utf8')
    theirs = readFileSync(bPath, 'utf8')
  } catch (e) {
    try { console.error(`merge-driver: 读取输入失败（${e?.message || e}）——不写 %A，返回错误`) } catch {}
    return 255
  }
  const res = mergeKnowledgeSections({ kind, base, ours, theirs })
  if (!res.parsed) {
    // 退回 git 默认三方文本合并：就地写 %A；冲突数 ≥1 → 1；255（错误）→ 255；其余 >1 亦按冲突 1（git driver 协议 >1 即错误）
    const r = spawnSync('git', ['merge-file', aPath, oPath, bPath], { cwd, encoding: 'utf8', windowsHide: true })
    const status = r.status === null || r.status === undefined ? 255 : r.status
    return status === 0 ? 0 : (status >= 255 ? 255 : 1)
  }
  writeFileSync(aPath, res.content, 'utf8')
  return res.conflicts.length > 0 ? 1 : 0
}
