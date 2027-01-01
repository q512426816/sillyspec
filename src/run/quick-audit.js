/**
 * run/quick-audit.js（W6 Step2 从 run.js 抽出）。
 *
 * quick 审计结论打印 + quick 多变更关联选择（自洽，不依赖 run.js 闭包）。
 * 安全锚：run.js 始终 barrel，本模块函数 run.js import 回来；无 test 直接 import，无需 re-export。
 *
 * 路径修正（相对 src/run/）：
 *   - resolveQuickLinkedChanges 的 quick-recommend.js 动态 import './quick-recommend.js' → '../quick-recommend.js'
 *   - 脏文件信号改用 safeGit（带 safe.directory，Q3）；不再 import execSync
 *   - parsePorcelainPath 从 ./shared.js 重 import；checkbox 改交互分支内动态 import——
 *     本模块被 command.js 静态 import，顶部静态拉 @inquirer/prompts 会进**每条** run 命令
 *     启动路径（实测冷加载 100-150ms），而 checkbox 仅"≥2 活跃变更 + TTY"分支用到
 */
import { join, dirname } from 'node:path'
import { existsSync, readFileSync, readdirSync, cpSync, rmSync, renameSync } from 'node:fs'
import { parsePorcelainPath, safeGit } from './shared.js'
import { isCodeFaceFile } from './code-face-key.js'
import { collectRecentForeignDelivery, detectAssertionRewrites, readSemanticGuardEnabled } from '../semantic-guard.js'

/**
 * 打印 quick 完成审计结论（按 review.status 输出 SAFE/WARNING/BLOCKED）。
 */
export function printQuickAuditReview(review) {
  if (review.status === 'blocked') {
    console.error(`\n🚫 quick 变更边界审计 — BLOCKED：`)
    for (const r of review.reasons) {
      console.error(`   - ${r}`)
    }
    console.error(`\n   quick 已停止：请恢复/拆分这些变更，或重新运行 quick 并显式声明范围。`)
    // 解锁咒语须在 BLOCKED 分支也给出 —— 原只在 confirm/review 分支打印，
    // 普通 --done 走这里只看到「恢复/拆分」反方向指引，正确解法（带 flag 重跑）根本不出现。
    // 删除：默认 fail-closed（高危操作），但 --allow-delete 显式 opt-in 可解锁（对称 --allow-new）。
    if (review.deletedFiles && review.deletedFiles.length > 0) {
      console.error(`\n   ⛔ 本次含删除文件 ${review.deletedFiles.length} 个：${review.deletedFiles.join(', ')}`)
      console.error(`   删除是破坏性操作默认 fail-closed，确认删除这些文件请带 --allow-delete 显式解锁：`)
      console.error(`     sillyspec run quick --done --allow-delete --change <id> --output "..."`)
      console.error(`   （--force-baseline / --allow-new 不能解锁删除；不确认请 git restore 撤回删除后再 --done，或走完整流程 execute 由 review 把关）`)
    } else {
      // 分流点名（2026-09-11 用户实证：allowedFiles 推断漏了三个实改文件，被与「危险文件」
      // 混在一起推 --force-baseline——语义过宽且吓人）。按 reason 类别给精确最小解锁：
      //   超出 allowedFiles（非危险）→ 追加 --files 并入边界即可；危险/baseline → --force-baseline；
      //   新增 → --allow-new。未命中的 flag 不再出现在咒语里。
      const prot = review.reasons.filter((r) => r.startsWith('危险文件变更') || r.startsWith('覆盖 baseline'))
        .map((r) => r.split(': ')[1]).filter(Boolean)
      const news = review.reasons.filter((r) => r.startsWith('新增文件'))
        .map((r) => r.split(': ')[1]).filter(Boolean)
      const undecl = review.reasons.filter((r) => r.startsWith('超出 allowedFiles'))
        .map((r) => r.split(': ')[1]).filter(Boolean)
      const flags = []
      if (undecl.length > 0) {
        flags.push('--files <原声明文件>,' + undecl.join(','))
        console.error(`   📋 边界归属未声明（非危险变更）：${undecl.join(', ')}——本会话实际改动但未在 --files 边界内（自动推断漏掉），追加声明即可：`)
        console.error(`     sillyspec run quick --files ${undecl.join(',')} --change <id>（恢复会话追加边界，追加不替换）`)
      }
      if (news.length > 0) {
        flags.push('--allow-new')
        console.error(`   📋 新增文件待放行：${news.join(', ')}——确认收进本会话带 --allow-new。`)
      }
      if (prot.length > 0) {
        flags.push('--force-baseline')
        console.error(`   ⛔ 受保护/危险文件变更：${prot.join(', ')}——放行开关唯 --force-baseline（--files 只声明归属不改变危险判定）。`)
      }
      if (flags.length > 0) {
        console.error(`   解锁命令（按上方分类携带最小 flag 集）：`)
        console.error(`     sillyspec run quick --done ${flags.join(' ')} --change <id> --output "..."`)
      } else {
        console.error(`   如确认接受这些变更，重新运行 --done 时带上对应 flag 即可解锁：`)
        console.error(`     sillyspec run quick --done --force-baseline --allow-new --change <id> --output "..."`)
        console.error(`     （--force-baseline 覆盖受保护/危险文件如 src/run.js；--allow-new 允许新增文件；--allow-delete 允许删除文件）`)
      }
      // 两套开关明示（坑 files-flag-not-unlock-protected，2026-08-22 实证：模块文档被判危险
      // 文件，追加 --files 边界不解锁仍被拦——「追加边界」与「解锁拦截」是两套开关，交互上易误解
      // 前者能解决后者）。命中危险文件 reason 时点名：--files 只改归属口径（哪些文件计入本
      // 会话），不改变危险判定；受保护/危险文件的放行开关唯 --force-baseline。
      if (review.reasons.some(r => r.startsWith('危险文件变更'))) {
        console.error(`   ⛔ 注意：追加 --files 边界不会解锁受保护/危险文件的拦截（两套开关——--files 只声明哪些文件计入本会话，不改变危险判定）。改这类文件必须 --force-baseline。`)
      }
    }
  } else if (review.status === 'warning') {
    console.warn(`\n⚠️ quick 变更边界审计 — WARNING：`)
    for (const r of review.reasons) {
      console.warn(`   - ${r}`)
    }
    // WARNING 也给解法（坑 quick-audit-warning-no-guidance，2026-09-03 用户实证：--files 声明后
    // 追加测试文件 →「超出 allowedFiles」只列问题不给出路，非阻断但体验差——「别只警告」）。
    // 指引按 reason 类型给；其他 advisory（文档欠账/引用失效等）已有各自的处置行。
    const outOfDecl = review.reasons.filter((r) => r.startsWith('超出 allowedFiles'))
    const undeclaredNew = review.reasons.filter((r) => r.startsWith('新增文件'))
    if (outOfDecl.length > 0) {
      const sample = outOfDecl.map((r) => r.split(': ')[1]).filter(Boolean)[0] || '<追加文件>'
      console.warn(`   ➜ 出路：文件属本会话 → 带 --files（全量逗号分隔）重跑 --done 即并入边界，一条命令消掉本警告：`)
      console.warn(`     sillyspec run quick --done --files <已声明文件>,${sample} --change <会话ID>`)
      console.warn(`     （--files 只声明归属口径；确认收尾不想再改也可直接忽略本警告——非阻断。）`)
    }
    if (undeclaredNew.length > 0) {
      const sampleNew = undeclaredNew.map((r) => r.split(': ')[1]).filter(Boolean)[0] || '<新增文件>'
      console.warn(`   ➜ 出路：新增文件确认收进本会话 → --done 时 --files 声明归属 + --allow-new 放行新增：`)
      console.warn(`     sillyspec run quick --done --allow-new --files <原声明文件>,${sampleNew} --change <会话ID>`)
      console.warn(`     （两套开关：--files 管归属口径，--allow-new 管新增放行；不想要该文件可删除后再 --done。）`)
    }
  } else {
    // 区分「本轮新增」（changedFiles，已扣前序 baseline）vs「累计暂存」（stagedTotal，全部未提交）。
    // 仅当存在前序 baseline 残留（累计 > 本轮新增）时才追加括注，避免普通场景冗余。
    const stagedTotal = typeof review.stagedTotal === 'number' ? review.stagedTotal : review.changedFiles.length
    if (stagedTotal > review.changedFiles.length) {
      console.log(`\n✅ quick 变更边界审计 — SAFE (本轮新增变更 ${review.changedFiles.length} 个文件；累计暂存 ${stagedTotal} 个，含前序 baseline ${stagedTotal - review.changedFiles.length} 个未计入本轮)`)
    } else {
      console.log(`\n✅ quick 变更边界审计 — SAFE (本轮新增变更 ${review.changedFiles.length} 个文件)`)
    }
  }
  // 关联变更遗留放行提示（坑 linked-change-leftover-false-block，独立于三态都打——放行可见
  // 可审计，不静默）：这些文件属关联变更目录但不在本会话归属（启动后出现的他者遗留），
  // 已剔除出本会话文件行，由关联变更自己的流程收尾。
  if (Array.isArray(review.linkedChangeLeftovers) && review.linkedChangeLeftovers.length > 0) {
    console.warn(`
🧹 关联变更目录检测到 ${review.linkedChangeLeftovers.length} 个遗留脏文件（他者/上个 session 残留，非本会话改动）——已放行不计入本会话：`)
    for (const f of review.linkedChangeLeftovers) console.warn(`   - ${f}`)
    console.warn(`   它们归关联变更自己的流程管；若确系本会话需要改，用 --files 显式声明归属。`)
  }

  // 他者会话声明豁免提示（坑 foreign-session-declared-false-block，独立于三态都打——放行可见
  // 可审计，不静默，与上块同哲学）：多 agent 并发时并行 quick 会话 --files 已声明的文件在本会话
  // 窗口内出现——不属本会话，已退栈归该会话审计，本会话无需 --force-baseline。
  if (Array.isArray(review.foreignSessionDeclared) && review.foreignSessionDeclared.length > 0) {
    console.warn(`
🔗 ${review.foreignSessionDeclared.length} 个文件已由其他 active quick 会话声明——已剔除出本会话审计，归该会话边界管：`)
    for (const x of review.foreignSessionDeclared) console.warn(`   - ${x.file} ← ${(x.sessions || []).join(', ')}`)
    console.warn(`   并发下无需 --force-baseline：这些文件不属本会话。若确系本会话改动，恢复会话时 --files 追加声明归属（sillyspec run quick --files <file> --change <本会话ID>）；`)
    console.warn(`   他者会话若为崩溃残留（超 7 天未收尾），sillyspec run quick --cancel --change <他者会话ID> 清理后声明即失效。`)
  }

  // D-8 文档欠账显性化（advisory，独立于 status 三态都打）：改了源码没动文档 → 一行欠账标记。
  // 不阻断、不解锁、纯显性化——累积欠账可事后审计 QUICKLOG reasons 追溯。
  if (review.docSyncHint && review.docSyncHint.touchedSource > 0 && review.docSyncHint.docFiles.length === 0) {
    console.warn(`\n📝 文档欠账标记（D-8）：本次 ${review.docSyncHint.touchedSource} 个源码文件改动未同步任何模块文档。`)
    // O-1（docs-signals-o12）：模块归属——从"改了 N 文件"到"欠在哪"（matchFilesToModules 纯函数，map 缺失时空数组降级）
    if (Array.isArray(review.docSyncHint.modules) && review.docSyncHint.modules.length > 0) {
      console.warn(`   涉及模块：${review.docSyncHint.modules.map(m => m.id).join(' · ')}（模块卡待同步，execute 场景详见 [docs-debt] 块）`)
    }
    console.warn(`   quick 不强制文档同步，欠账已随本条 QUICKLOG「审计：」行落盘（可事后追溯）。若改动触及接口/契约，建议顺手同步模块文档。`)
  }
  // spec 共享面他者噪声（坑 foreign-spec-churn-fail-closed）：并行会话归档移动/文档收尾的
  // 删除与 EOL-only 假 M——软警告点名归因，不再逼 --allow-delete/--allow-new 解锁。
  if (review.foreignSpecChurn && review.foreignSpecChurn.length > 0) {
    console.warn(`⚠️ spec 共享面 ${review.foreignSpecChurn.length} 个非本会话声明的删除（.sillyspec/ docs/，疑似并行会话归档移动/收尾——归其会话收口，本会话不阻断）：`)
    for (const f2 of review.foreignSpecChurn.slice(0, 6)) console.warn(`   - ${f2}`)
    if (review.foreignSpecChurn.length > 6) console.warn(`   … 共 ${review.foreignSpecChurn.length} 个`)
  }
  if (review.eolOnlyFiles && review.eolOnlyFiles.length > 0) {
    console.warn(`⚠️ ${review.eolOnlyFiles.length} 个文件仅行尾重写（内容零变化，生成命令/编辑器 CRLF 假 M——已剔出本会话审计）：${review.eolOnlyFiles.slice(0, 5).join('、')}${review.eolOnlyFiles.length > 5 ? ' 等' : ''}`)
    console.warn(`   根治：.gitattributes 声明 text=auto eol=lf（或按文件类型钉死），生成器重写不再制造假 M`)
  }
  if (review.docsCheckHint && review.docsCheckHint.invalid > 0) {
    console.warn(`\n📎 文档引用失效（docs check）：本次改动的文档含 ${review.docsCheckHint.invalid}/${review.docsCheckHint.total} 处失效 file:line 引用。`)
    // 逐条指名（2026-09-11 用户实证：只报计数不指名哪处，四轮复现才定位——门禁输出
    // 直接带 文件:行号，另跑命令是复现不是定位）；封顶 10 与生产端对齐，超出提示全量口径
    for (const i of (review.docsCheckHint.invalidRefs || [])) {
      console.warn(`   ❌ [${i.doc}:${i.docLine}] ${i.ref} → ${i.reason}`)
    }
    if (review.docsCheckHint.invalidTruncated) {
      console.warn(`   … 共 ${review.docsCheckHint.invalid} 处（上方封顶 10，全量跑 sillyspec docs check）`)
    }
    console.warn(`   行号漂移 → 更新到当前源码；文件删改名 → 更新引用路径。跑 sillyspec docs check 可看完整清单。`)
    console.warn(`   引用格式：\`src/foo.js:<行号>\`（或 <起>-<止>）+ 同行反引号代码符号（如 \`runDocsCheck\`）——符号可让 --suggest 给出候选行号。`)
  }
  // task-03: 活文档引用真失效提示（advisory 不阻断，不改 status 三态判定）——方向与上方互补：
  // 上方查「本次改的文档」，这里查「本次改的 src 被活文档（platform-interface-map 等）引用」。
  // 2026-08-18 精度对齐：只渲染真失效引用（drift.invalid，auditQuickCompletion 已跑 runDocsCheck
  // 分层校验），行号锚未真断时零输出——不再「被引用即提示」误报。
  if (review.docsCheckHint && review.docsCheckHint.livingDocDrift) {
    const drift = review.docsCheckHint.livingDocDrift
    const invalid = Array.isArray(drift.invalid) ? drift.invalid : []
    const total = typeof drift.total === 'number' ? drift.total : drift.files.length
    if (invalid.length > 0) {
      console.warn(`\n📎 活文档引用真失效：${drift.files.length}/${total} 个改动 src 文件被 ${drift.docs.join('、')} 引用，其中 ${invalid.length} 处引用校验失败：`)
      for (const x of invalid.slice(0, 8)) {
        console.warn(`   - ${x.doc}:${x.docLine} \`${x.ref}\` → ${x.reason}`)
      }
      if (invalid.length > 8) console.warn(`   … 共 ${invalid.length} 处，跑 sillyspec docs check 看全量与建议行号`)
      else console.warn(`   行号漂移 → 更新到当前源码；跑 sillyspec docs check 可看建议行号。`)
    }
  }

  // ── [gate] 分级门禁 advisory 块（FR-03，2026-09-14-quick-exit-tiered-gates task-02）：L1/L2 画像
  // 打印级别/跨度/模块清单/风险命中/检查项 + --no-docs 指引，L0 零输出。全部 advisory：不改 status
  // 三态与 exit code（D-003）；窗口内未声明脏文件维持既有归属分流（上方 ⚖️/🔍 块），不并入文档
  // 认领判定（D-005）；数据源 = review.gateProfile（auditQuickCompletion 挂载，scope-audit 重放同源）。
  const gate = review.gateProfile
  if (gate && (gate.level === 'L1' || gate.level === 'L2')) {
    const isL2 = gate.level === 'L2'
    const spanTxt = gate.degraded
      ? 'module-map 缺失（降级档：按文件数判级）'
      : `跨 ${gate.moduleSpan} 模块${Array.isArray(gate.modules) && gate.modules.length > 0 ? `（${gate.modules.map(m => m.id).join(' · ')}）` : ''}`
    console.warn(`\n${isL2 ? '🛑' : '🚧'} [gate] ${gate.level} 规模门（${spanTxt} · ${gate.fileCount} 文件：${gate.codeFileCount} 代码 / ${gate.testFileCount} 测试）——advisory 提示不阻断：`)
    if (Array.isArray(gate.unmappedFiles) && gate.unmappedFiles.length > 0) {
      console.warn(`   ⚠️ ${gate.unmappedFiles.length} 个文件未命中 module-map（${gate.unmappedFiles.slice(0, 5).join(', ')}${gate.unmappedFiles.length > 5 ? ' 等' : ''}）`)
    }
    if (!isL2) {
      // L1 检查项：每文件注记（--file-notes 覆盖率）+ 测试增量（机械规则）
      console.warn(`   - 每文件注记检查：${gate.checks?.perFileNotes ? '✅ --file-notes 已覆盖全部变更文件' : `❌ 缺失——补 --file-notes "path1::注 || path2::注"（覆盖变更文件全集）`}`)
      const td = gate.checks?.testDelta
      console.warn(`   - 测试增量检查：${td === 'missing' ? `❌ missing——${gate.codeFileCount} 个代码文件改动无测试文件（补 test 改动进本会话）` : td === 'ok' ? '✅ 已含测试改动' : '— 不适用（≤1 代码文件）'}`)
    } else {
      // L2 检查项：模块文档认领（claimed/missing/exempt-no-docs）+ 风险命中的运行时证据要求
      const dc = gate.checks?.docClaim
      const noClaimable = gate.degraded || !Array.isArray(gate.modules) || gate.modules.length === 0
      if (dc === 'exempt-no-docs') {
        console.warn(`   - 模块文档认领：🛡️ 已 --no-docs 显式豁免（豁免已留痕 QUICKLOG 审计行）`)
      } else if (noClaimable) {
        // degraded / 无触及模块：computeGateProfile 空真 claimed——如实显示不适用，不出「已认领」误导
        console.warn(`   - 模块文档认领：— 不适用（${gate.degraded ? '无 module-map' : '触及文件均未命中模块'}，无可认领卡片）`)
      } else if (dc === 'claimed') {
        console.warn(`   - 模块文档认领：✅ 触及模块的卡片文件已在改动集`)
      } else {
        console.warn(`   - 模块文档认领：❌ missing——触及模块（${Array.isArray(gate.modules) && gate.modules.length > 0 ? gate.modules.map(m => m.id).join(' · ') : '—'}）的卡片文件不在改动集`)
        console.warn(`     ➜ 同步模块卡进本次改动，或确认无需文档落盘时 --done 带 --no-docs 显式豁免（豁免留痕，不阻断完成）`)
      }
      if (Array.isArray(gate.riskHits) && gate.riskHits.length > 0) {
        console.warn(`   - 风险命中 ${gate.riskHits.length} 处（运行时证据要求——风险路径改动需在 --result「结果：」附运行验证说明，advisory 不等待）：`)
        for (const h of gate.riskHits.slice(0, 8)) {
          console.warn(`       ⚠️ ${h.pattern} ← ${h.file}`)
        }
        if (gate.riskHits.length > 8) console.warn(`       … 共 ${gate.riskHits.length} 处`)
      }
    }
  }
}

/**
 * [gate] 分级门禁 auditNote 组装（FR-03 task-02，gate-audit-note）：L1/L2 → 单行 `[gate]` 注记
 * （随 complete-handlers 既有 auditNotes 通道落 QUICKLOG，--no-docs 豁免同通道留痕）；
 * L0 / 无画像 → null（零落账，验收「L0 无 gate 落账行」）。纯函数、与上方 [gate] 打印块同一
 * review.gateProfile 数据源；单独导出为可测（buildSemanticGuardHits 同款考量——避开
 * handleQuickStageCompletion 的 quicklog 重机件直测组装层）。
 * @param {object|null} gate review.gateProfile（auditQuickCompletion 产物；null/异常形状 → null）
 * @returns {string|null}
 */
export function buildGateAuditNote(gate) {
  if (!gate || typeof gate !== 'object' || (gate.level !== 'L1' && gate.level !== 'L2')) return null
  const span = gate.degraded
    ? 'module-map 缺失（降级档按文件数判级）'
    : `跨 ${gate.moduleSpan} 模块`
  const seg = [`[gate] ${gate.level}（${span} · ${gate.fileCount} 文件：${gate.codeFileCount} 代码/${gate.testFileCount} 测试）advisory`]
  if (gate.level === 'L1') {
    seg.push(`每文件注记${gate.checks?.perFileNotes ? '已全覆盖' : '缺失（--file-notes 覆盖变更文件全集）'}`)
    const td = gate.checks?.testDelta
    seg.push(`测试增量${td === 'ok' ? '已含' : td === 'missing' ? `缺失（${gate.codeFileCount} 个代码文件无测试改动）` : '不适用（≤1 代码文件）'}`)
  } else {
    const dc = gate.checks?.docClaim
    const noClaimable = gate.degraded || !Array.isArray(gate.modules) || gate.modules.length === 0
    seg.push(dc === 'exempt-no-docs' ? '模块文档认领已 --no-docs 显式豁免'
      : noClaimable ? '模块文档认领不适用（无可认领模块）'
        : dc === 'claimed' ? '模块文档认领已覆盖（模块卡在改动集）'
          : '模块文档认领缺失（同步模块卡进改动集，或 --no-docs 显式豁免）')
    if (Array.isArray(gate.riskHits) && gate.riskHits.length > 0) {
      seg.push(`风险命中 ${gate.riskHits.length} 处（${gate.riskHits.slice(0, 5).map(h => `${h.pattern}←${h.file}`).join('、')}${gate.riskHits.length > 5 ? ' 等' : ''}）需运行时证据`)
    }
  }
  return seg.join('；')
}

/**
 * quick 阶段关联变更解析（含单候选信号门控）。
 * - 0 活跃变更 → 不关联
 * - 1 活跃变更 → 跑 recommendChanges 双信号打分：命中（score>0）→ 自动关联 + 大声提示
 *   + autoLinked 溯源；未命中 → 不关联 + 提示。坑 quick-single-change-auto-link（2026-09-14
 *   实证）：原实现无条件 `return [activeChanges[0]]`——多 agent 仓库里唯一活跃变更常是他者
 *   会话遗留，挂载污染 tasks.md 且 --done 僵尸清理通道可误归档他者变更；单候选还绕过
 *   recommend 的 quick-<hex8> 会话过滤（新 quick 互挂另一活跃 quick）。
 * - ≥2 活跃变更 + 交互 → checkbox 多选（推荐项默认勾，空选 = 不关联）
 * - ≥2 活跃变更 + 非交互 → 不关联 + 提示用 --change a,b
 * @returns {Promise<{changes: string[], autoLinked: string[]}>} changes=最终关联清单；
 *   autoLinked=其中机器自动关联的子集（guard 落 linkedChangesAuto 溯源，--done 归档闸消费）
 */
export async function resolveQuickLinkedChanges({ pm, cwd, specDir, quickFiles, taskDescription, nonInteractive }) {
  let activeChanges = []
  try {
    activeChanges = pm.listChanges(cwd)
  } catch {
    activeChanges = []
  }
  if (activeChanges.length === 0) return { changes: [], autoLinked: [] }

  // 脏文件（推荐信号之一）。safeGit 带 safe.directory，避免 linked worktree/容器/挂载点下裸
  // `git status` 抛错致推荐信号静默丢失（multi-agent-review Q3 同类）。推荐非关键路径，失败回退 []。
  // trim:false：porcelain 首行前导空格是状态码，trim 会削掉致 parsePorcelainPath 丢首字符。
  let baselineFiles = []
  const statusResult = safeGit(cwd, ['status', '--porcelain'], { trim: false })
  if (!statusResult.error) {
    baselineFiles = (statusResult.value || '').split('\n').filter(Boolean)
      .map(l => parsePorcelainPath(l))
      .filter(Boolean)
      .filter(f => !f.startsWith('.sillyspec/'))
  }

  // 推荐打分（脏文件 + 任务描述双信号）——单候选也跑（信号门控），非仅 ≥2 交互推荐用
  let recommendations = []
  try {
    // quick-recommend.js 在 src/，本模块在 src/run/ → 退一层（真环依赖，保留动态 import）
    const { recommendChanges } = await import('../quick-recommend.js')
    recommendations = recommendChanges({ activeChanges, specDir, baselineFiles, quickFiles, taskDescription })
  } catch {
    recommendations = activeChanges.map(name => ({ name, score: 0, reasons: [] }))
  }

  // 单候选信号门控（坑 quick-single-change-auto-link）：有真实信号（脏文件命中 design 清单 /
  // 任务描述命中 proposal）才自动关联，且大声提示可反悔；无信号一律不关联。quick-<hex8> 会话
  // 行已被 recommendChanges 过滤 → recommendations 无该候选 → 不关联（防会话互挂）。
  if (activeChanges.length === 1) {
    const name = activeChanges[0]
    const rec = recommendations.find(r => r.name === name)
    if (rec && rec.score > 0) {
      console.log(`🔗 唯一活跃变更 ${name} 命中关联信号（${rec.reasons.slice(0, 2).join('；')}）——已自动关联；无关请带 --linked-changes none 重启`)
      return { changes: [name], autoLinked: [name] }
    }
    console.log(`💡 唯一活跃变更 ${name} 未命中关联信号（任务描述/脏文件无重叠）——默认不关联；如需关联请带 --linked-changes ${name} 重启`)
    return { changes: [], autoLinked: [] }
  }

  if (nonInteractive || !process.stdin.isTTY) {
    console.log('💡 非交互环境，已默认不关联变更；如需关联请用 --change a,b')
    return { changes: [], autoLinked: [] }
  }

  const scoreMap = new Map(recommendations.map(r => [r.name, r.score]))
  const reasonMap = new Map(recommendations.map(r => [r.name, r.reasons]))
  const recommendedSet = new Set(recommendations.filter(r => r.score > 0).map(r => r.name))

  // 按推荐分降序展示
  const ordered = [...activeChanges].sort((a, b) =>
    (scoreMap.get(b) || 0) - (scoreMap.get(a) || 0) || a.localeCompare(b))

  const choices = ordered.map(name => {
    const reasons = reasonMap.get(name) || []
    const isRec = recommendedSet.has(name)
    return {
      name: `${isRec ? '⭐ ' : '   '}${name}`,
      value: name,
      description: reasons.length > 0 ? reasons.join('；') : '无推荐信号',
      checked: isRec,
    }
  })

  console.log('🔗 检测到多个活跃变更，选择本次 quick 关联哪些（可多选；不勾选任何项 = 仅记 QUICKLOG，不关联变更）')
  if (recommendedSet.size > 0) {
    console.log('   ⭐ = 基于脏文件/任务描述推荐，已默认勾选')
  }
  // 动态 import：@inquirer/prompts 只在本交互分支加载，不进 run 命令通用启动路径
  const { checkbox } = await import('@inquirer/prompts')
  const selected = await checkbox({ message: '关联变更（空格切换，回车确认）', choices })
  // 用户在 TTY 上亲手勾选确认 = 显式协作声明，不进 autoLinked
  return { changes: selected, autoLinked: [] }
}

// ============ quick --done test+lint 硬门禁（2026-09-02 跨 agent 工单 P0-2）============

// ── 测试最低面 advisory（资产三小件②，2026-09-23）口径常量 ──
// 代码文件判定双通道（原为 runQuickTestLintGate 函数内常量，advisory 复用同口径提为模块级；
// 无 /g 标志无状态，提级零行为差）：
//   ① 路径段匹配：任意层出现 src / test / tests / __tests__ 段（src-guide 等长名不误蹭——按段全等）
//   ② 代码扩展名兜底：src/test 目录约定外的代码（backend/app/**.py、scripts/*.go 等）
// export（2026-10-23-turbo-docs-auto）：flow.js docs-auto 档纯文档面判定同源消费——
// 分类器单一源（宁可多跑不可漏跑口径），本体零变化
export const CODE_PATH_SEGMENT_RE = /(^|\/)(src|tests?|__tests__)(\/|$)/
export const CODE_EXTENSION_RE = /\.(?:js|mjs|cjs|ts|tsx|jsx|py|pyw|go|rs|java|kt|kts|rb|php|cs|c|h|cpp|cc|hpp|swift|scala|groovy|vue|svelte)$/

// 测试面厚度 advisory 已移除（2026-12-19-test-guidance-slimming D-001@v1）：按「src 类文件 ≥3
// 且测试零改动即警示」判定测试厚度是负激励——已有测试充分覆盖的重构同样触发，agent 为避免
// 被质疑测试不足而多写测试（用户审计 2026-12-19：过度测试根因之一）。测试充分性由
// testcase-design 模板的风险导向引导 + 收口实测门（fail-closed 零改动）承担，不再按文件数
// 计厚度。方向性取舍见该变更 decisions D-001（防按 R7-L 旧背景复潮加回）。

/**
 * 语义护栏命中组装（change: 2026-09-11-cross-change-decision-guard，task-06，FR-04，
 * D-001@v1）：断言重写检测 ∩ 近因他者交付归因 → hits 清单，gate 内一行调用拼进返回对象。
 * 单独抽出导出是为了可测性（runQuickTestLintGate 会真跑 test/lint 命令，检测组装层
 * 独立测可避免测试里真跑 npm test——卡内可测性豁免）。
 * - 步骤 0 总开关：readSemanticGuardEnabled false → 跳过检测，hits 恒空（fail-open 同 task-03）
 * - 纯新增断言（detect 不命中）/ 无他者归因标记 / 非测试文件 → 落不到 hits
 * - WARNING 级非阻断：本函数只组装数据，不参与 gate action/failed 判定
 * @param {{ cwd?: string, specBase?: string, files?: string[], changeName?: string|null }} opts
 * @returns {{ hits: Array<{ file: string, deliveredBy: string, sampleLines: string[] }> }}
 */
export function buildSemanticGuardHits({ cwd, specBase, files, changeName } = {}) {
  if (!readSemanticGuardEnabled(specBase)) return { hits: [] }
  const rewrites = detectAssertionRewrites({ cwd, files: Array.isArray(files) ? files : [] })
  if (Object.keys(rewrites).length === 0) return { hits: [] }
  // 归因只查断言命中文件（省 git log 调用；collectRecentForeignDelivery 内部封顶 20 文件）
  const delivery = collectRecentForeignDelivery({ cwd, files: Object.keys(rewrites), currentChange: changeName })
  const hits = []
  for (const file of Object.keys(rewrites)) {
    // 无归因不点名：纯新增断言 / 无标记提交 / 交付者是本变更（currentChange 透传跳过）同落空
    if (!delivery[file]) continue
    hits.push({ file, deliveredBy: delivery[file], sampleLines: rewrites[file] })
  }
  return { hits }
}

/**
 * quick --done 内置 test+lint 实测门禁：把 CLAUDE.md 规则 8「触及 src/test 的改动先
 * npm test + npm run lint」从 agent 自律下沉为 CLI 卡点。
 *
 * 语义（对齐规则 8 + verify-postcheck 既有降级哲学）：
 *   - 变更文件未触及 src/ 或 test/（纯 doc/配置改动）→ skip（不跑不阻断）
 *   - 触及 → 亲自执行 local.yaml 的 commands.test / commands.lint（复用收口门
 *     对账引擎 runVerifyTestCheck/runVerifyLintCheck，含 test_strategy/known_failures/
 *     超时语义）；未配置命令 → 内部 skipped，不阻断（兼容无测试项目）
 *   - 任一实测 failed → fail（调用方阻断 --done，step 回 pending）
 *   - 逃生门：SILLYSPEC_QUICK_TEST_GATE=skip 显式跳过（CI/特殊场景，审计留痕）
 *   - 倒推 B 模式兜底（2026-09-07，quick-f9138c2f 实证）：代码先行会话的文件全部早于
 *     启动时间窗 → 审计 changedFiles 为空 → 此前静默 skip；--files 声明边界
 *     （declaredFiles = guard.allowedFiles）明确触及 src/test 时实测仍应跑。
 *
 * verify-postcheck 顶层 import 链较重（contract-matrix 等），且本函数仅 quick --done
 * 收尾路径调用——用动态 import，不进 run 命令通用启动路径（与上方 @inquirer/prompts 同款纪律）。
 *
 * @param {object} opts
 * @param {string} opts.cwd - 仓库根（命令执行 cwd）
 * @param {string} opts.specBase - .sillyspec 目录（local.yaml 读取源，信任边界见 runVerifyTestCheck SEC-02 注释）
 * @param {string[]} [opts.changedFiles] - 审计口径的本轮变更文件（仓库根相对 POSIX 路径；空/null → 回退 declaredFiles）
 * @param {string[]} [opts.declaredFiles] - 会话声明边界（guard.allowedFiles；changedFiles 为空时的兜底判定源）
 * @param {string} [opts.changeName] - quick 会话名（evidence-auto 策略解析用 + 语义护栏归因 currentChange 透传）
 * @returns {Promise<{action:'pass'|'fail'|'skip', failed:string[], reason:string, test:object|null, lint:object|null,
 *   semanticGuard?:{hits:Array<{file:string,deliveredBy:string,sampleLines:string[]}>}}>}
 *   semanticGuard 仅检测跑过（三条早退 skip 路径不跑检测、无字段）时挂载；WARNING 级
 *   非阻断——action/failed 判定不受它影响（调用方 complete-handlers.js 只读 action/failed，零改动）。
 */
/**
 * 门禁文件集合并（ql-018）：审计口径 ∪ 声明边界，去重保序（审计在前）。声明文件即使被
 * 审计判为「前序 baseline 未计入本轮」也随会话进快照——声明即边界（治 declared∩前序脏
 * 被二选一丢弃→快照 HEAD 旧版→门禁恒假红，2026-09-23 ql-017 三轮实证）。纯函数。
 */
export function mergeGateFiles(audited, declared) {
  const out = []
  const seen = new Set()
  for (const f of [...(Array.isArray(audited) ? audited : []), ...(Array.isArray(declared) ? declared : [])]) {
    if (typeof f !== 'string' || !f || seen.has(f)) continue
    seen.add(f)
    out.push(f)
  }
  return out
}

/** 从 runVerifyTestCheck 结果对象提取测试失败签名（结果文件全文口径优先，outputTail 兜底）；located 随签名透传（2026-12-31-verify-own-test-attribution-guard）。 */
function testFailureSignatures(testResult, cwd, extractFn) {
  if (!testResult || testResult.status === 'passed') return { signatures: [], parseable: true }
  if (testResult.status === 'skipped') return { signatures: [], parseable: false }
  const sigs = []
  const located = []
  const exitCode = testResult.exitCode != null ? testResult.exitCode : 1
  const collect = (text) => {
    const r = extractFn({ kind: 'test', output: text, exitCode, cwd })
    sigs.push(...r.signatures)
    if (Array.isArray(r.located)) located.push(...r.located)
  }
  try {
    if (testResult.resultPath && existsSync(testResult.resultPath)) {
      const j = JSON.parse(readFileSync(testResult.resultPath, 'utf8'))
      const parts = []
      if (Array.isArray(j.failure_remaining)) parts.push(...j.failure_remaining.map(String))
      for (const m of Array.isArray(j.modules) ? j.modules : []) {
        if (m && typeof m.output_tail === 'string') parts.push(m.output_tail)
      }
      if (typeof j.output_tail === 'string') parts.push(j.output_tail)
      const out = parts.join('\n')
      if (out.trim()) collect(out)
    }
  } catch { /* 结果文件不可读 → 兜底 outputTail */ }
  if (sigs.length === 0) collect(String(testResult.outputTail || ''))
  const uniq = [...new Set(sigs)]
  const seenLoc = new Set()
  const uniqLoc = located.filter((l) => l && typeof l.signature === 'string' && (() => { const k = `${l.file || ''}\0${l.signature}`; if (seenLoc.has(k)) return false; seenLoc.add(k); return true })())
  return { signatures: uniq, parseable: uniq.length > 0, ...(uniqLoc.length > 0 ? { located: uniqLoc } : {}) }
}

/** own 面中的测试文件（2026-12-31-verify-own-test-attribution-guard：ownTestFiles 守卫入参；与 verify-input isTestLikePath 同口径）。 */
const TEST_DIR_SEGMENT_RE = /(^|\/)(?:test|tests|__tests__)\//
function ownTestFilesOf(files) {
  return (Array.isArray(files) ? files : [])
    .map((f) => String(f).replace(/\\/g, '/').replace(/^\.\//, ''))
    .filter((p) => TEST_DIR_SEGMENT_RE.test(p) || /\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(p))
}

/** 合并多个验证/对照分项结果 → 单一 { status, signatures, parseable, reason, located? }。 */
function mergeControlParts(parts) {
  const list = Array.isArray(parts) ? parts.filter(Boolean) : []
  const failedParts = list.filter((p) => p.status === 'failed')
  if (failedParts.length > 0) {
    const signatures = [...new Set(failedParts.flatMap((p) => Array.isArray(p.signatures) ? p.signatures : []))]
    const located = failedParts.flatMap((p) => (Array.isArray(p.located) ? p.located : []))
    return {
      status: 'failed', signatures,
      parseable: failedParts.every((p) => p.parseable !== false) && signatures.length > 0,
      ...(located.length > 0 ? { located } : {}),
      reason: failedParts.map((p) => p.reason).filter(Boolean).join('；') || undefined,
    }
  }
  if (list.some((p) => p.status === 'passed')) return { status: 'passed', signatures: [], parseable: true }
  if (list.length > 0 && list.every((p) => p.status === 'skipped')) return { status: 'skipped', signatures: [], parseable: false, reason: '对照命令全部跳过' }
  return { status: 'unavailable', signatures: [], parseable: false, reason: list.map((p) => p.reason).filter(Boolean).join('；') || '对照状态不可用' }
}

export async function runQuickTestLintGate({ cwd, specBase, changedFiles = [], declaredFiles = [], changeName = null, skipSentinel = false, precomputedRoles = null, verifyInput = null, excludeTestFiles = null, externalExecutable = false }) {
  // FR-05 门禁证据三态投影（2026-12-28-mm-t3-worktree-evidence）：本门是 test 账本咨询的真实消费方，
  // 把「账本复用(reused) / 实际执行通过(executed) / 跳过(skipped)」投影成按变更归属的门禁证据随 gate
  // 回执透出（additive；gates↔complete-handlers↔quick-audit 有静态链，故动态 import 防成环）。
  const _tgEv = await import('./gates.js').catch(() => null)
  const _projTestGateEvidence = (args) => (_tgEv && typeof _tgEv.projectTestGateEvidence === 'function'
    ? _tgEv.projectTestGateEvidence(args)
    : { change: args && args.changeName ? args.changeName : null, status: 'skipped', reason: 'projection-unavailable', key: null, ranAt: null })
  if (process.env.SILLYSPEC_QUICK_TEST_GATE === 'skip') {
    return { action: 'skip', failed: [], reason: 'SILLYSPEC_QUICK_TEST_GATE=skip 显式跳过（审计留痕）', test: null, lint: null, metrics: null, metricsRoutes: null, testEvidence: _projTestGateEvidence({ changeName, consult: null, executed: false }) }
  }
  const audited = Array.isArray(changedFiles) ? changedFiles : []
  // 门禁文件集 = 审计 ∪ 声明边界（并集，2026-09-23 ql-018 修复）：旧口径二选一（审计非空时
  // 丢弃 declaredFiles）致「declared ∩ 会话启动前已脏」的文件不进快照 overlay——快照装 HEAD
  // 旧版，本会话新增导出缺失，快照内测试 import 即炸且重跑恒红（快照分叉家族第三 sibling
  // 的根治件：声明过的文件无论审计口径是否计入，一律随会话进快照——声明即边界）。倒推 B
  // 兜底语义保留（审计为空时 declaredFiles 独撑，与旧版一致）；并集对快照零成本（overlay 与
  // HEAD 同内容的文件不产生差异）。
  const files = mergeGateFiles(audited, Array.isArray(declaredFiles) ? declaredFiles : [])
  // 隔离模式 face 与快照输入同源（2026-12-30-verify-snapshot-face-sync）：隔离快照构建成功后改写为
  // 快照过滤后的 own 面（vi.files）——动态选测/测试文件面只从快照 own 面推导，他侧脏扫/untracked 不混入。
  let gateFaceFiles = files
  const fileSource = audited.length > 0
    ? (files.length > audited.length ? `审计∪声明（审计 ${audited.length} + 声明补入 ${files.length - audited.length}）` : '审计')
    : (files.length > 0 ? '声明边界兜底（倒推 B：文件早于会话启动被基线吸收）' : '无')
  // 代码文件判定（2026-09-19 monorepo 子包实证修复：multi-agent-platform 回带收口 6 个
  // sillyhub-daemon/src/**、frontend/src/** 文件被「纯 doc/配置」误判跳过实测）：旧口径只认
  // 仓根 src/、test/ 前缀——monorepo 子包（<pkg>/src/**、backend/app/**.py）全漏。
  // 新口径双通道，方向取「宁可多跑不可漏跑」（门禁漏跑=静默放行，多跑只是费一次实测），
  // 常量已提为模块级 CODE_PATH_SEGMENT_RE / CODE_EXTENSION_RE（advisory 同口径复用）。
  // 2026-11-30-code-face-reverse：反向口径——非 .sillyspec/docs/*.md 即代码面（不枚举语言）。
  // 旧扩展名白名单把 Dart/.m/.sql/.sh/Lua 等判纯 doc 静默 SKIP 实测门（AGENTS 规约 00 违规形态）。
  const codeFiles = files.filter(isCodeFaceFile)
  if (files.length === 0) {
    return { action: 'skip', failed: [], reason: `无变更文件清单（${fileSource}口径均空——brownfield 无 guard 或空审计），跳过`, test: null, lint: null, metrics: null, metricsRoutes: null, testEvidence: _projTestGateEvidence({ changeName, consult: null, executed: false }) }
  }
  if (codeFiles.length === 0) {
    return { action: 'skip', failed: [], reason: `纯 doc/配置改动（${files.length} 个文件均未触及 src/test，规则 8 语义跳过 test+lint）`, test: null, lint: null, metrics: null, metricsRoutes: null, testEvidence: _projTestGateEvidence({ changeName, consult: null, executed: false }) }
  }

  // ── 语义护栏检测（task-06，FR-04 断言重写 WARNING，D-001@v1 非阻断）──
  // 三条早退（env skip / 无文件 / 纯 doc）已在上文 return，检测不跑——语义一致。
  // 检测对主仓 cwd 执行而非 gateCwd 隔离快照（下方才建快照）：检测对象是本会话工作树
  // 未提交改动（git diff HEAD 须见它），快照语义是 test/lint 实测隔离——两者不同层
  // （Grill X-001 附注）。specBase 同理用主仓的（快照副本 local.yaml 不参与开关判定）。
  const semanticGuard = buildSemanticGuardHits({ cwd, specBase, files, changeName })

  const { runVerifyTestCheck, runVerifyLintCheck, runVerifyMetricsCheck, runVerifyMetricsRoutesCheck } = await import('../verify-postcheck.js')

  // ── 无会执行验证项时短路隔离验证快照（2026-12-31-flow-done-perf P1-10）──
  // 本次调用不会执行 test/lint（precomputedRoles 两者皆 skipped）、调用方声明无外部可执行项
  // （显式 --verify/--check shell 项）、且 commands.metrics / metrics_routes 均不会执行时，
  // 走 verifyInput 隔离路径的 createVerificationInput 属纯空转成本（worktree add/reset 十余秒）。
  // 短路只跳过快照构建与输入指纹计算；test/lint 照旧按 precomputed 角色如实产出 skipped 与原
  // reason，对账与 gate 结论不变。任何不确定（缺角色/角色非 skipped/有侧门/判定异常）一律照旧
  // 构建（fail-closed）；非 verifyInput 老路径（createGateSnapshot）不受影响。
  const _preTestRole = precomputedRoles && typeof precomputedRoles === 'object' && precomputedRoles.test
    ? normalizePrecomputedRole(precomputedRoles.test) : null
  const _preLintRole = precomputedRoles && typeof precomputedRoles === 'object' && precomputedRoles.lint
    ? normalizePrecomputedRole(precomputedRoles.lint) : null
  let _nothingToRun = false
  if (verifyInput && verifyInput.baselineCommit && _preTestRole && _preLintRole
    && _preTestRole.status === 'skipped' && _preLintRole.status === 'skipped' && externalExecutable !== true) {
    try {
      const { sideGatesWillExecute } = await import('../verify-postcheck.js')
      const _side = sideGatesWillExecute({ specBase, changeFiles: files })
      _nothingToRun = !!(_side && _side.any === false)
    } catch { _nothingToRun = false /* 判定异常 fail-closed：照旧构建 */ }
  }
  if (_nothingToRun) {
    try {
      const { noteVerifyCache } = await import('../close-trace.js')
      noteVerifyCache('verificationSnapshot', 'skipped', 'no-executable-items')
    } catch { /* trace 上报 fail-open */ }
  }

  // ── 隔离快照执行（2026-09-10 驾驭小结第六批②，用户实证「lint 实测对账在主仓跑被并行
  // 会话脏文件拦门」）：HEAD 干净快照 + 本会话文件 overlay 后在快照内跑 test+lint——并行
  // 会话的未提交改动不再污染本会话门禁。快照基建失败 → 回退主仓现行为（零回归）。
  // 门禁结果归属：快照内失败 = HEAD+本会话文件的真实失败（拦得对）；主仓 fallback 失败
  // 语义同旧版。两条路径的命令/超时/known_failures 语义同源（runVerify*Check 只换 cwd）。
  let gateCwd = cwd
  let gateSpecBase = specBase
  let snapshot = null
  let isolationInfo = null
  let isolationEnvFailure = null
  let attribution = null
  let attributionMod = null
  let fpBefore = null
  let fpFilesSnapshot = null
  let fpSelection = null
  let fingerprintFailure = null
  let fpLiveBefore = null
  let liveOwnFiles = []
  const snapshotBuildStart = Date.now()
  if (files.length > 0 && !process.env.SILLYSPEC_QUICK_GATE_SNAPSHOT_OFF && !_nothingToRun) {
    if (verifyInput && verifyInput.baselineCommit) {
      // P0-4：基线 + 本变更交付隔离验证输入（而非 HEAD 快照——HEAD 可能已混入并行会话提交）
      try {
        const { createVerificationInput } = await import('./verify-input.js')
        let runtimeRoot = null
        try { const { resolveRuntimeRoot } = await import('./shared.js'); runtimeRoot = resolveRuntimeRoot(null, specBase) } catch { runtimeRoot = null }
        const vi = createVerificationInput({
          cwd, specBase, changeName, baselineCommit: verifyInput.baselineCommit, files,
          ownership: verifyInput.ownership || null, runtimeRoot,
          freezeDirty: verifyInput.freezeDirty === true,
          acceptedGapFiles: Array.isArray(verifyInput.acceptedGapFiles) ? verifyInput.acceptedGapFiles : [],
        })
        if (vi && vi.ok) {
          snapshot = vi
          gateCwd = vi.snapshotRoot
          gateSpecBase = join(vi.snapshotRoot, '.sillyspec')
          isolationInfo = {
            mode: 'isolated-baseline', baselineCommit: vi.baselineCommit, manifestSha: vi.manifestSha,
            unseparableFiles: vi.unseparableFiles || [], layout: vi.layout || 'none',
            snapshotMode: vi.snapshotMode || null, inputManifest: vi.inputManifest || null,
            skippedForeignFiles: vi.skippedForeignFiles || [],
            linkFarmCache: vi.linkFarmCache || null,
          }
          // link-farm 缓存命中/未命中事件上报 close-trace（FR-04；fail-open）
          try {
            const lf = vi.linkFarmCache
            if (lf) {
              const { noteVerifyCache } = await import('../close-trace.js')
              noteVerifyCache('linkFarmCache', (lf.hits || 0) > 0 ? 'hit' : 'miss', `hits=${lf.hits || 0} misses=${lf.misses || 0}`)
            }
          } catch { /* fail-open */ }
          // 选测/face 同源于快照 own 面（vi.files 为空时回退原 files 兼容）
          if (Array.isArray(vi.files)) gateFaceFiles = vi.files.length > 0 ? vi.files : files
          if (Array.isArray(vi.skippedForeignFiles) && vi.skippedForeignFiles.length > 0) {
            console.warn(`⚠️ 隔离文件面过滤：排除 ${vi.skippedForeignFiles.length} 个非本变更 own 的脏扫文件（不进快照/不选测）：${vi.skippedForeignFiles.slice(0, 5).join('、')}${vi.skippedForeignFiles.length > 5 ? ' 等' : ''}`)
          }
          // 2026-12-30-verify-snapshot-semantics-v2：快照主干为 HEAD 最终态（own 已提交面即 HEAD 版本，
          // 他侧已提交内容随 HEAD 进入快照并由失败归属因果对照判定）；并行会话未提交脏文件不进快照。
          console.log(`🧪 验证输入隔离（${vi.snapshotMode === 'head-main' ? 'HEAD 最终态主干' : '基线树'} ${String((vi.inputManifest && vi.inputManifest.headSha) || vi.baselineCommit).slice(0, 8)} + 本变更 ${vi.files.length} 文件${vi.layout && vi.layout !== 'none' ? `，依赖布局 ${vi.layout}` : ''}）：${vi.snapshotRoot}（并行会话未提交脏文件不参与判定）`)
        } else {
          isolationEnvFailure = { reasons: (vi && Array.isArray(vi.reasons) && vi.reasons.length ? vi.reasons : ['验证输入隔离构建失败']) }
          console.warn(`⚠️ 验证输入隔离构建失败（归类 D，不静默回退放行）：${isolationEnvFailure.reasons.join('；')}`)
        }
      } catch (e) {
        isolationEnvFailure = { reasons: [`验证输入隔离异常：${e && e.message ? e.message : e}`] }
        console.warn(`⚠️ 验证输入隔离异常（归类 D，不静默回退放行）：${isolationEnvFailure.reasons[0]}`)
      }
    } else {
    // worktree 会话跳快照（2026-09-23 R9/R10 根治，与 verify-quality-scan 同款）：worktree
    // 已是会话独占隔离，快照只剩 junction 冻结/慢 I/O 纯成本——直接 worktree 实测。
    let skipForWorktree = false
    try {
      const { shouldSkipGateSnapshotForWorktree } = await import('./gate-snapshot.js')
      skipForWorktree = shouldSkipGateSnapshotForWorktree(cwd)
    } catch { /* 判定异常按不跳走原路 */ }
    if (skipForWorktree) {
      console.log('🔀 cwd 是会话专属 worktree——隔离快照冗余（并行会话不在场），直接在 worktree 实测')
    } else {
    try {
      const { createGateSnapshot } = await import('./gate-snapshot.js')
      // 账本 runtimeRoot（2026-09-24-gate-snapshot-lifecycle task-03）：同本文件 P2 三键
      // 账本咨询口径（下方 ~570 行 resolveRuntimeRoot(null, specBase)）单源；解析失败传 null
      // （账本链路 no-op，禁从 cwd 猜）
      let runtimeRoot = null
      try {
        const { resolveRuntimeRoot } = await import('./shared.js')
        runtimeRoot = resolveRuntimeRoot(null, specBase)
      } catch { runtimeRoot = null }
      snapshot = createGateSnapshot({ cwd, files, runtimeRoot })
      if (snapshot) {
        gateCwd = snapshot.snapshotRoot
        gateSpecBase = join(snapshot.snapshotRoot, '.sillyspec')
        console.log(`🧪 门禁隔离快照（根：${snapshot.snapshotRoot}）：HEAD + 本会话 ${snapshot.overlaid} 个文件（并行会话脏文件不参与判定）`)
      }
    } catch { /* 快照链路异常 → 主仓现行为 */ }
    }
    }
  }
  const snapshotBuildMs = Date.now() - snapshotBuildStart
  // 验证输入指纹（P0-4 FR-03）：验证开始前记录实际参与验证的输入指纹；结束后重算比对
  // 隔离基线取实际生效基线（own 提交父提交等，见 verify-input 可信隔离基线）；回退时用 flow 基线。
  const effectiveBaseline = (isolationInfo && isolationInfo.baselineCommit) || (verifyInput && verifyInput.baselineCommit) || null
  // 隔离模式指纹以隔离快照（实际验证输入）为准：共享主仓工作区被并行会话改动不影响本输入；
  // 回退主仓模式才以主仓 cwd + HEAD/status 为输入面。
  const fingerprintDir = isolationInfo && snapshot && snapshot.snapshotRoot ? snapshot.snapshotRoot : cwd
  if (verifyInput && verifyInput.baselineCommit && !_nothingToRun) {
    try {
      const { computeVerificationFingerprint } = await import('./verify-input.js')
      fpFilesSnapshot = files.map((f) => String(f).replace(/\\/g, '/')).sort()
      // 2026-12-30-verify-snapshot-semantics-v2：隔离模式指纹选择摘要纳入 snapshotMode 与完整输入
      // 清单摘要（manifestSha 覆盖 HEAD tree sha/own 快照内容/依赖闭包内容/快照模式），实际输入任一
      // 变化即指纹变化；前后复算必须使用同一 selection。
      fpSelection = {
        changeName, files: fpFilesSnapshot,
        ...(isolationInfo ? { snapshotMode: isolationInfo.snapshotMode || null, manifestSha: isolationInfo.manifestSha || null } : {}),
      }
      fpBefore = computeVerificationFingerprint({
        cwd: fingerprintDir, files: fpFilesSnapshot, baselineCommit: effectiveBaseline,
        selection: fpSelection, includeGitState: !isolationInfo,
      })
      // 主仓实态 own-only 文件指纹（隔离模式下 own 专属/已提交文件被后改 → 漂移 E；共享混合文件
      // 含他侧脏改不纳入，避免并行会话改同文件造成误报）
      try {
        const ownList = verifyInput.ownership && Array.isArray(verifyInput.ownership.files) ? verifyInput.ownership.files : []
        liveOwnFiles = fpFilesSnapshot.filter((f) => {
          const e = ownList.find((x) => x && String(x.path).replace(/\\/g, '/') === f)
          if (!e) return false
          if (e.attribution === 'foreign') return false
          const hs = Array.isArray(e.hunks) ? e.hunks : []
          if (hs.length === 0) return e.attribution === 'own'
          return hs.every((h) => h && (h.attribution === 'own' || (Array.isArray(h.anchorOwnership) && h.anchorOwnership.includes('own') && h.anchorOwnership.every((o) => o === 'own'))))
        })
        if (isolationInfo && liveOwnFiles.length > 0) {
          fpLiveBefore = computeVerificationFingerprint({ cwd, files: liveOwnFiles, baselineCommit: null, selection: { changeName, files: liveOwnFiles } })
        }
      } catch { fpLiveBefore = null }
    } catch (e) {
      fpBefore = null
      fingerprintFailure = `验证输入指纹计算失败（fail-closed）：${e && e.message ? e.message : e}`
    }
  }
  // failed/test/lint 提升到 try 外（坑 flowdone-lint-fail-no-output 排障顺带发现 + 收编评审 P1）：
  // 此前三者均声明在 try 块内（块级作用域），finally 的快照回拷读 failed.length、resultPath
  // 重映射读 [test, lint] 各抛 ReferenceError 被空 catch 吞掉——P6b 回拷 + 重映射自 2026-09-28
  // 落地即死代码（快照 FAIL 时结果文件随临时目录蒸发、FAIL 三件套的结果文件路径恒死链）。
  // 收编首版只提升了 failed（重映射引用的 test/lint 仍死）——评审 P1 抓出后三变量齐提升。
  const failed = []
  let test = null
  let lint = null
  let metrics = null
  let metricsRoutes = null
  // FR-05 三态门禁证据（2026-12-28-mm-t3-worktree-evidence）：testEvidence 随 gate 回执透出；
  // testLedgerConsult 记 consultTestLedger 结果（三态投影输入；null = 未咨询）。
  let testEvidence = null
  let testLedgerConsult = null
  let testLedgerReused = false
  try {
    // 调用方已通过统一验证计划执行（或确实跳过）inferred test/lint 角色时，经 precomputedRoles
    // 注入真实结果——避免合入 named/ad-hoc 的同一命令被 gate 重复执行；metrics / 路由等侧门照常实测。
    const _preTest = precomputedRoles && typeof precomputedRoles === 'object' ? precomputedRoles.test : null
    const _preLint = precomputedRoles && typeof precomputedRoles === 'object' ? precomputedRoles.lint : null
    // 分段计时（2026-12-30-closeout-verify-cost FR-04）：快照构建/test/lint/基线对照/revert-own 耗时
    const timing = { snapshotBuildMs, testMs: null, lintMs: null, baselineControlMs: null, revertOwnMs: null }
    if (_preTest && _preTestRole) test = _preTestRole
    if (_preLint && _preLintRole) lint = _preLintRole
    const hasVerifyInput = !!(verifyInput && verifyInput.baselineCommit)

    /** 执行 test 实测（ledger 咨询/记账 + 快照超时回退主仓；precomputedRoles 分支在外部）。 */
    const execTest = async () => {
    const testT0 = Date.now()
    // ── P2 三键账本（D-001@v1，batch3 task-01）：同码同环境免重跑（fail-closed——无记录/
    //    键不等/分量不可得=真跑，行为不变）。quick 会话名 per-change 天然隔离账本文件。──
    let testLedgerReuse = null
    if (changeName) {
      try {
        const { consultTestLedger } = await import('./test-ledger.js')
        const { resolveRuntimeRoot } = await import('./shared.js')
        const consult = consultTestLedger({
          runtimeRoot: resolveRuntimeRoot(null, specBase), changeName,
          projectRoot: gateCwd, testRoot: join(gateCwd, 'test'), specBase: gateSpecBase, cwd: gateCwd,
        })
        testLedgerConsult = consult
        if (consult.reuse) testLedgerReuse = consult
      } catch { /* 咨询异常 → 真跑 */ }
    }
    if (!testLedgerReuse) {
      // 沙箱实测预告（坑 quick-done-长静默与快照行尾假阳性 坑1，2026-09-21 实证）：快照内
      // test+lint 实测大仓可达 841-1054s 且期间零输出——外层 exec 按「疑似挂死」杀进程每轮
      // 重建沙箱耗时成倍。预告时长预期与勿杀指引（心跳输出需异步改造留专项，预告先消除
      // 「零信息误判」主因）。
      console.log(`⏳ 开始 test+lint 实测${snapshot ? '（隔离快照内）' : ''}——大仓全量可达 15-20 分钟，期间无输出属正常；后台跑 + 长容忍（≥20 分钟），勿按超时杀进程（杀掉不丢进度，但每轮重建沙箱重跑实测耗时成倍）。`)
    }
    test = testLedgerReuse
      ? { status: 'passed', reason: `♻️ P2 三键账本复用（代码×测试面×环境全等；实测于 ${testLedgerReuse.result.ranAt}）`, command: `${testLedgerReuse.runPlan?.[0]?.runner || 'npm test'} (ledger-reuse)`, exitCode: 0, durationMs: 0, outputTail: null }
      // restrictFiles = 本会话声明文件（坑 quick-gate-并行全流程变更脏文件误伤）：模块选择
      // 与 deps(auto) 只取「实际变更 ∩ 本会话声明」，并行全流程变更 WIP 不再挡死本会话
      // faceOverride = 同一清单作权威文件面（R23-thin 实证盲区修复：快照锚 HEAD 看不见
      // 「先提交再收口」的已提交交付——files 源自 flow done 主仓侧 baseline..HEAD+status
      // 归因，含已提交交付；快照只隔离执行不重推文件面）
      : runVerifyTestCheck({ cwd: gateCwd, specBase: gateSpecBase, changeName, restrictFiles: gateFaceFiles, faceOverride: gateFaceFiles, ...(Array.isArray(excludeTestFiles) && excludeTestFiles.length > 0 ? { excludeTestFiles } : {}) })
    // 快照 test 超时/零输出冻结 → 主仓复跑（R9 实证 2026-09-23；对齐 2026-09-12 lint 同款
    // 回退先例——快照内 junction I/O 病态慢/venv 冻结无解，主仓口径保硬门；并行噪声混入时
    // 失败输出带归属鉴定提示兜底）。冻结特征=超时且 outputTail 空（真慢套件有持续输出）。
    if (snapshot && test.status === 'failed' && /超时/.test(String(test.reason || ''))) {
      console.warn(`⚠️ 快照 test ${test.outputTail ? '超时' : '超时且零输出（疑似冻结）'}（junction I/O 病态慢/冻结）→ 主仓复跑 test（并行噪声可能混入——失败先做归属鉴定）`)
      test = runVerifyTestCheck({ cwd, specBase, changeName, restrictFiles: gateFaceFiles, faceOverride: gateFaceFiles, ...(Array.isArray(excludeTestFiles) && excludeTestFiles.length > 0 ? { excludeTestFiles } : {}) })
    }
    if (!testLedgerReuse && changeName && test.status === 'passed') {
      try {
        const { recordTestLedger } = await import('./test-ledger.js')
        const { resolveRuntimeRoot } = await import('./shared.js')
        recordTestLedger({
          runtimeRoot: resolveRuntimeRoot(null, specBase), changeName,
          projectRoot: gateCwd, testRoot: join(gateCwd, 'test'), specBase: gateSpecBase, cwd: gateCwd,
          result: { pass: true, durationMs: test.durationMs ?? null, strategy: test.strategy ?? null },
        })
      } catch { /* 记账异常不影响门禁（下次仍真跑） */ }
    }
    // FR-05 门禁三态证据（2026-12-28-mm-t3-worktree-evidence）：账本命中→reused；未命中且本次实跑通过
    // →executed；其余（失败/跳过/无变更上下文）→skipped。随 gate 回执透出 + 门禁输出可读。
    testLedgerReused = Boolean(testLedgerReuse)
    testEvidence = _projTestGateEvidence({ changeName, consult: testLedgerConsult, executed: Boolean(!testLedgerReuse && test && test.status === 'passed') })
    try { console.log(`🧾 门禁证据：change=${testEvidence.change || '-'} status=${testEvidence.status}${testEvidence.reason ? `（${testEvidence.reason}）` : ''}`) } catch { /* 打印 fail-open */ }
    timing.testMs = Date.now() - testT0
    }

    /** 执行 lint 实测（快照超时回退主仓；precomputedRoles 分支在外部）。 */
    const execLint = async () => {
    const lintT0 = Date.now()
    lint = runVerifyLintCheck({ cwd: gateCwd, specBase: gateSpecBase, timeoutMs: snapshot ? 5 * 60 * 1000 : undefined })
    // 快照 lint 超时回退主仓（2026-09-12 dogfood 两连实证：junction I/O 病态慢，3min/5min 均被
    // 超时杀——主仓 60~110s 正常。按用户建议「自动回退」而非假败/advisory：主仓复跑保硬门，
    // 并行噪声混入时失败输出带归属鉴定提示）
    if (snapshot && lint.status === 'failed' && /超时/.test(String(lint.reason || ''))) {
      console.warn('⚠️ 快照 lint 超时（node_modules junction I/O 慢）→ 主仓复跑 lint（并行噪声可能混入——失败先做归属鉴定）')
      lint = runVerifyLintCheck({ cwd, specBase })
    }
    timing.lintMs = Date.now() - lintT0
    }

    // 2026-12-30-closeout-verify-cost FR-02/FR-03：verifyInput 归属路径 lint 先行 fail-fast——
    // 死码/语法/module-map/ESLint 门在 test 前执行；lint 失败先做 lint-only 归属，判 A/D/E/F
    // （本轮必阻断）即短路 test/基线 test 对照/metrics（不降门强度），判 B/C 放行后 test 照常
    // 执行并做 test-only 归属，最后 mergeKindAttributions 合并。无 verifyInput 旧路径、
    // precomputedRoles（统一验证计划已执行）、隔离环境失败/指纹失败路径保持原顺序与语义。
    const computeAttribution = async ({ pendingKinds = [], testRec = null, lintRec = null } = {}) => {
      if (!hasVerifyInput) return null
      let drift = null
      if (fpBefore) {
        try {
          const { computeVerificationFingerprint, compareVerificationFingerprints } = await import('./verify-input.js')
          const fpAfter = computeVerificationFingerprint({
            cwd: fingerprintDir, files: fpFilesSnapshot, baselineCommit: effectiveBaseline,
            selection: fpSelection || { changeName, files: fpFilesSnapshot }, includeGitState: !isolationInfo,
          })
          drift = compareVerificationFingerprints(fpBefore, fpAfter)
        } catch (e) {
          drift = { drifted: true, changed: ['指纹复算失败'] }
        }
      }
      if (isolationInfo && fpLiveBefore) {
        try {
          const { computeVerificationFingerprint, compareVerificationFingerprints } = await import('./verify-input.js')
          const fpLiveAfter = computeVerificationFingerprint({ cwd, files: liveOwnFiles, baselineCommit: null, selection: { changeName, files: liveOwnFiles } })
          const ld = compareVerificationFingerprints(fpLiveBefore, fpLiveAfter)
          if (ld.drifted && !(drift && drift.drifted)) drift = { drifted: true, changed: ['本变更 own 文件内容（主仓实态）'] }
        } catch { drift = { drifted: true, changed: ['主仓 own 指纹复算失败'] } }
      }
      if (pendingKinds.length === 0 && !(drift && drift.drifted) && !isolationEnvFailure && !fingerprintFailure) return null
      attributionMod = await import('./verify-attribution.js')
      const { extractFailureSignatures, classifyVerifyFailure } = attributionMod
      const lintSigsOf = (rec, root) => {
        const sigs = Array.isArray(rec && rec.failureSignatures)
          ? rec.failureSignatures
          : extractFailureSignatures({ kind: 'lint', output: String((rec && rec.outputTail) || ''), exitCode: (rec && rec.exitCode != null ? rec.exitCode : 1), cwd: root }).signatures
        return { signatures: sigs, parseable: rec.status === 'passed' ? true : sigs.length > 0, status: rec.status, reason: rec.reason }
      }
      const subjectParts = []
      if (pendingKinds.includes('test') && testRec) subjectParts.push({ kind: 'test', ...testFailureSignatures(testRec, gateCwd, extractFailureSignatures), status: testRec.status, reason: testRec.reason })
      if (pendingKinds.includes('lint') && lintRec) subjectParts.push({ kind: 'lint', ...lintSigsOf(lintRec, gateCwd) })
      const subjectInfo = pendingKinds.length === 0
        ? { status: 'passed', signatures: [], parseable: true }
        : mergeControlParts(subjectParts)
      let baselineInfo = null
      // 基线-only 对照快照实际混入的 own 面文件（他侧测试 import own 新增模块的合法闭包；2026-12-31-verify-own-test-attribution-guard）
      let baselineOwnFiles = []
      if (pendingKinds.length > 0) {
        try {
          const { createVerificationInput } = await import('./verify-input.js')
          let runtimeRoot = null
          try { const { resolveRuntimeRoot } = await import('./shared.js'); runtimeRoot = resolveRuntimeRoot(null, specBase) } catch { runtimeRoot = null }
          // FR-03 基线-only 对照缓存：key = (基线 sha, 对照项, 命令/local.yaml 指纹, 文件面指纹)
          let baseKey = null
          try {
            const bcMod = await import('./baseline-control-cache.js')
            if (bcMod.baselineControlCacheEnabled()) {
              baseKey = bcMod.computeBaselineControlKey({
                baselineCommit: effectiveBaseline || verifyInput.baselineCommit, kinds: pendingKinds,
                faceFiles: gateFaceFiles, specBase, cwd,
              })
              const look = bcMod.readBaselineControlCache({ runtimeRoot, key: baseKey })
              if (look && look.hit && look.result) {
                baselineInfo = { ...look.result, baselineCache: 'hit' }
                baselineOwnFiles = Array.isArray(look.result.ownContamination) ? look.result.ownContamination : []
                timing.baselineControlMs = 0
              }
            }
          } catch { baseKey = null }
          if (!baselineInfo) {
            const baseT0 = Date.now()
            // 2026-12-31-verify-own-test-attribution-guard FR-05：基线-only 对照排除本变更 own 面（own 新增验收测试不得
            // 拷入基线对照——否则同名失败 → added=0 → 误判 B 存量放行）；他侧测试仍按 HEAD 补入；own 闭包补入回传 ownContamination。
            const baseInput = createVerificationInput({
              cwd, specBase, changeName, baselineCommit: effectiveBaseline || verifyInput.baselineCommit, files: [], ownership: null, runtimeRoot,
              excludeOwnFiles: gateFaceFiles,
            })
            if (!baseInput || !baseInput.ok) {
              baselineInfo = { status: 'unavailable', signatures: [], parseable: false, reason: (baseInput && Array.isArray(baseInput.reasons) ? baseInput.reasons.join('；') : '基线对照快照构建失败') }
            } else {
              try {
                const baseSpec = join(baseInput.snapshotRoot, '.sillyspec')
                const baseParts = []
                if (pendingKinds.includes('test')) {
                  const bt = runVerifyTestCheck({ cwd: baseInput.snapshotRoot, specBase: baseSpec, changeName, restrictFiles: gateFaceFiles, faceOverride: gateFaceFiles })
                  baseParts.push({ kind: 'test', ...testFailureSignatures(bt, baseInput.snapshotRoot, extractFailureSignatures), status: bt.status, reason: bt.reason })
                }
                if (pendingKinds.includes('lint')) {
                  const bl = runVerifyLintCheck({ cwd: baseInput.snapshotRoot, specBase: baseSpec })
                  baseParts.push({ kind: 'lint', ...lintSigsOf(bl, baseInput.snapshotRoot) })
                }
                baselineInfo = mergeControlParts(baseParts)
                baselineOwnFiles = Array.isArray(baseInput.ownContamination) ? baseInput.ownContamination : []
                if (baselineOwnFiles.length > 0) baselineInfo.ownContamination = baselineOwnFiles
              } finally {
                try { baseInput.cleanup() } catch { /* 清理失败留账本 */ }
              }
            }
            timing.baselineControlMs = Date.now() - baseT0
            // 写缓存：仅结构化可复用结果（passed / failed 且可解析有签名）；unavailable 等不缓存
            try {
              if (baseKey && baselineInfo && (baselineInfo.status === 'passed' || (baselineInfo.status === 'failed' && baselineInfo.parseable === true && Array.isArray(baselineInfo.signatures) && baselineInfo.signatures.length > 0))) {
                const bcMod = await import('./baseline-control-cache.js')
                bcMod.writeBaselineControlCache({ runtimeRoot, key: baseKey, result: baselineInfo })
              }
            } catch { /* 缓存写 fail-open */ }
            if (baseKey) { try { const { noteVerifyCache } = await import('../close-trace.js'); noteVerifyCache('baselineControlCache', 'miss', String(pendingKinds.join(','))) } catch { /* fail-open */ } }
          } else {
            try { const { noteVerifyCache } = await import('../close-trace.js'); noteVerifyCache('baselineControlCache', 'hit', String(pendingKinds.join(','))) } catch { /* fail-open */ }
          }
        } catch (e) {
          baselineInfo = { status: 'unavailable', signatures: [], parseable: false, reason: `基线对照执行异常：${e && e.message ? e.message : e}` }
        }
      }
      // revert-own 隔离对照（2026-12-30-verify-snapshot-semantics-v2）：仅在隔离模式、基线对照可用且
      // 原判定将为 A（基线通过；或基线失败且本侧有新增签名）时构建执行——同 HEAD 外部输入下移除本变更
      // own 交付后重跑失败项，供 classifyVerifyFailure 判 C（对照覆盖全部可定位签名）或维持 A（阻断）。
      // 不缓存（依赖 own 面逐轮内容）。
      let revertOwnInfo = null
      if (pendingKinds.length > 0 && isolationInfo && baselineInfo && baselineInfo.status !== 'unavailable') {
        const baseSigs = Array.isArray(baselineInfo.signatures) ? baselineInfo.signatures : []
        const subjSigsNow = Array.isArray(subjectInfo.signatures) ? subjectInfo.signatures : []
        const wouldBeA = baselineInfo.status === 'passed'
          || (baselineInfo.status === 'failed' && baselineInfo.parseable !== false && baseSigs.length > 0
            && subjSigsNow.some((s) => !baseSigs.includes(s)))
        // C 因果资格要求 subject 全部失败签名为可定位签名（非 test: 仅用例名）——不满足时无需构建
        // revert-own 对照（classify 也会拒判 C），避免多跑一次全命令。
        const subjLocatable = subjSigsNow.length > 0 && subjSigsNow.every((s) => !/^test:/.test(String(s)))
        if (wouldBeA && subjLocatable) {
          const roT0 = Date.now()
          try {
            const { createVerificationInput } = await import('./verify-input.js')
            let runtimeRoot = null
            try { const { resolveRuntimeRoot } = await import('./shared.js'); runtimeRoot = resolveRuntimeRoot(null, specBase) } catch { runtimeRoot = null }
            const roInput = createVerificationInput({
              cwd, specBase, changeName, baselineCommit: verifyInput.baselineCommit, files,
              ownership: verifyInput.ownership || null, runtimeRoot, revertOwn: true,
              acceptedGapFiles: Array.isArray(verifyInput.acceptedGapFiles) ? verifyInput.acceptedGapFiles : [],
            })
            if (!roInput || !roInput.ok) {
              revertOwnInfo = { status: 'unavailable', signatures: [], parseable: false, reason: (roInput && Array.isArray(roInput.reasons) ? roInput.reasons.join('；') : 'revert-own 对照快照构建失败') }
            } else {
              try {
                const roSpec = join(roInput.snapshotRoot, '.sillyspec')
                const roParts = []
                if (pendingKinds.includes('test')) {
                  const rt = runVerifyTestCheck({ cwd: roInput.snapshotRoot, specBase: roSpec, changeName, restrictFiles: gateFaceFiles, faceOverride: gateFaceFiles })
                  roParts.push({ kind: 'test', ...testFailureSignatures(rt, roInput.snapshotRoot, extractFailureSignatures), status: rt.status, reason: rt.reason })
                }
                if (pendingKinds.includes('lint')) {
                  const rl = runVerifyLintCheck({ cwd: roInput.snapshotRoot, specBase: roSpec })
                  roParts.push({ kind: 'lint', ...lintSigsOf(rl, roInput.snapshotRoot) })
                }
                revertOwnInfo = mergeControlParts(roParts)
              } finally {
                try { roInput.cleanup() } catch { /* 清理失败留账本 */ }
              }
            }
          } catch (e) {
            revertOwnInfo = { status: 'unavailable', signatures: [], parseable: false, reason: `revert-own 对照执行异常：${e && e.message ? e.message : e}` }
          } finally {
            timing.revertOwnMs = Date.now() - roT0
          }
        }
      }
      const attrResult = classifyVerifyFailure({
        isolated: isolationInfo ? subjectInfo : null,
        main: isolationInfo ? null : subjectInfo,
        baseline: baselineInfo,
        revertOwn: revertOwnInfo,
        drift,
        env: isolationEnvFailure
          ? { failed: true, reasons: isolationEnvFailure.reasons }
          : (fingerprintFailure ? { failed: true, reasons: [fingerprintFailure] } : null),
        unseparableFiles: (isolationInfo && isolationInfo.unseparableFiles) || [],
        // 2026-12-31-verify-own-test-attribution-guard FR-01：own 面测试文件内失败用例 → 强制 A 阻断；
        // 基线对照混入 own 测试且签名不可定位 → F（守卫单源在 classifyVerifyFailure）
        ownTestFiles: ownTestFilesOf(gateFaceFiles),
        baselineOwnFiles,
      })
      // FR-03：基线对照来源（hit/miss）记入 evidence 供排障与测试断言
      if (attrResult && attrResult.evidence && baselineInfo && baselineInfo.baselineCache) {
        attrResult.evidence.baselineCache = baselineInfo.baselineCache
      }
      return attrResult
    }

    const lintFirst = hasVerifyInput && !_preTest && !_preLint && !isolationEnvFailure && !fingerprintFailure
    let lintAttr = null
    let testAttr = null
    let lintShortCircuited = false
    if (lintFirst) {
      await execLint()
      if (lint && lint.status === 'failed') {
        const attr = await computeAttribution({ pendingKinds: ['lint'], lintRec: lint })
        if (attr && attr.allowed === true) {
          lint.attributionAllowed = true
          lint.attributionVerdict = attr.verdict
          lintAttr = attr
        } else {
          if (attr) attribution = attr
          failed.push('lint')
          lintShortCircuited = true
        }
      }
      if (!lintShortCircuited) await execTest()
    } else {
      if (!_preTest) await execTest()
      if (!_preLint) await execLint()
    }
    if (!lintShortCircuited) {
    // ── 收口指标门（2026-10-29-open-metrics-gate task-03，ub-mode「确定性质量门」采纳）：
    //    commands.metrics 配置才执行，lint 同款隔离快照口径 + 超时回退主仓；非零退出计入
    //    failed 阻断收口（通过标准由命令自身定义——design 风险节声明的边界）。files 透传注入
    //    SILLYSPEC_CHANGE_FILES（审计∪声明口径，大仓增量门只扫变更面，存量债不拦新变更）。──
    metrics = runVerifyMetricsCheck({ cwd: gateCwd, specBase: gateSpecBase, timeoutMs: snapshot ? 5 * 60 * 1000 : undefined, changeFiles: files })
    if (snapshot && metrics.status === 'failed' && /超时/.test(String(metrics.reason || ''))) {
      console.warn('⚠️ 快照 metrics 超时（junction I/O 慢）→ 主仓复跑 metrics（并行噪声可能混入——失败先做归属鉴定）')
      metrics = runVerifyMetricsCheck({ cwd, specBase, changeFiles: files })
    }
    if (metrics.status === 'failed') {
      failed.push('metrics')
    }
    // ── 路由指标门（2026-10-29-metrics-routes task-02——多语言/monorepo 路径集合路由）：
    //    单命令门之后执行；failed 归并（同计 'metrics' 一次——两形态是同一道门的两种配置
    //    形态，重复计会让 failed 数组出现同名项）。files 同源注入路由（gate 命中子集）。──
    metricsRoutes = runVerifyMetricsRoutesCheck({ cwd: gateCwd, specBase: gateSpecBase, timeoutMs: snapshot ? 5 * 60 * 1000 : undefined, changeFiles: files })
    const routeTimeoutHit = (metricsRoutes.gates || []).some((g) => g && g.status === 'failed' && /超时/.test(String(g.reason || '')))
    if (snapshot && metricsRoutes.status === 'failed' && routeTimeoutHit) {
      console.warn('⚠️ 快照 metrics 路由 gate 超时（junction I/O 慢）→ 主仓复跑路由门（并行噪声可能混入——失败先做归属鉴定）')
      metricsRoutes = runVerifyMetricsRoutesCheck({ cwd, specBase, changeFiles: files })
    }
    if (metricsRoutes.status === 'failed' && !failed.includes('metrics')) {
      failed.push('metrics')
    }
    // 哨兵断言（2026-09-25-sentinel-wiring，与 flow done 同判）：tasks.md 全勾但零完成
    // 证据（区间提交消息标题与正文均无 task-NN token 且无对应 review.json）→ 计入 failed 拒收。
    // 证据面=整条提交消息（2026-09-25-thin-done-gate-calibration 坑2，同 flow 侧 %B%x1e 口径）。
    // skipSentinel：flow done 调用方自带 baseline 哨兵（更可靠区间），传 true 跳过免双判。
    if (!skipSentinel) try {
      const { detectFakeCheckCompletion } = await import('../sentinel-assertions.js')
      const tasksDir = changeName ? join(specBase, 'changes', changeName, 'tasks.md') : null
      if (tasksDir && existsSync(tasksDir)) {
        const _log = safeGit ? safeGit(cwd, ['log', '--format=%B%x1e', 'HEAD~10..HEAD']) : null
        const _logOk = !!(_log && !_log.error)
        const commitMsgs = _logOk ? String(_log.value) || '' : ''
        if (_logOk) { // 空串（区间零提交）照跑——零提交不豁免，哨兵从严
          // 证据判据统一（2026-10-07-thin-tasks-v3）：已勾任务一律按 per-task 证据判（提交 token /
          // review.json），镜像豁免与基线读取退役（quick 道本就无基线快照面）。
          const sent = detectFakeCheckCompletion({ changeDir: dirname(tasksDir), tasksMd: readFileSync(tasksDir, 'utf8'), commits: commitMsgs.split('\x1e').map((x) => x.trim()).filter(Boolean) })
          if (sent.status === 'fake') {
            console.error(`\n🚫 哨兵断言拒收：tasks.md 全勾（${sent.checked}/${sent.claimTotal}）但 ${sent.missing.length} 个任务零完成证据（区间提交标题与正文均无 token）：${sent.missing.join('、')}`)
            console.error('   补证据（提交标题或正文带 task-NN，或产 review.json）或取消勾选后重跑——假完成主张不许过门')
            failed.push('sentinel')
          }
        }
      }
    } catch (e) { console.warn(`⚠️ 哨兵断言失败（fail-open 放行）: ${(e && e.message) || e}`) }
    }
    // 纯超时降档（R4 门禁价值考古：36/106 失败是 600s 帽杀纯超时假拦——超时=未完成非测试挂）。
    // 所有失败单元 reason 均含超时 → advisory 不计入 failed；任一单元真实挂测 → 维持硬拦。
    // 护栏两态（2026-11-21-verify-gate-scope-speed FR-04/D-002）：timeout_policy degrade
    // （缺省）=本段现状降档+ledger degradedTimeout 留痕（runVerifyTestCheck 侧已落）；block
    // =超时计失败硬拦（fail-closed 旧行为显式恢复——要求超时也拦的仓用）。
    if (lintFirst) {
      // lint 先行路径（FR-02）：lint 归属已在前面完成——B/C 放行后 test 照常执行并做 test-only 归属；
      // 无 pending 项时补指纹漂移/E 收尾（与原路径语义一致）。
      if (!lintShortCircuited) {
        if (test && test.status === 'failed') {
          const { isTimeoutOnlyTestFailure, readTimeoutPolicyConfig } = await import('../verify-postcheck.js')
          const timeoutPolicy = readTimeoutPolicyConfig(gateSpecBase || specBase)
          if (isTimeoutOnlyTestFailure(test) && timeoutPolicy !== 'block') {
            console.warn(`\n⚠️ quick test 实测纯超时（无任何挂掉的测试）——护栏降档留痕不拦完成（timeout_policy: degrade）：${test.reason || ''}`)
            console.warn('   未完成部分归 pre-push/CI 门；定向复跑触碰模块自证；要求超时也硬拦配 local.yaml timeout_policy: block。')
          } else {
            testAttr = await computeAttribution({ pendingKinds: ['test'], testRec: test })
            if (testAttr && testAttr.allowed === true) {
              test.attributionAllowed = true
              test.attributionVerdict = testAttr.verdict
            } else {
              failed.push('test')
            }
          }
        }
        if (lintAttr || testAttr) {
          const { mergeKindAttributions } = await import('./verify-attribution.js')
          attribution = mergeKindAttributions({ lint: lintAttr, test: testAttr })
        }
        if (failed.length === 0) {
          const tailAttr = await computeAttribution({ pendingKinds: [] })
          if (tailAttr) {
            attribution = tailAttr
            if (tailAttr.allowed !== true) {
              failed.push(tailAttr.verdict === 'E' ? 'drift' : tailAttr.verdict === 'F' ? 'unattributed' : tailAttr.verdict === 'D' ? 'env' : 'attribution')
            }
          }
        }
      }
    } else {
    let testPendingFailure = false
    let lintPendingFailure = false
    if (test.status === 'failed') {
      const { isTimeoutOnlyTestFailure, readTimeoutPolicyConfig } = await import('../verify-postcheck.js')
      const timeoutPolicy = readTimeoutPolicyConfig(gateSpecBase || specBase)
      if (isTimeoutOnlyTestFailure(test) && timeoutPolicy !== 'block') {
        console.warn(`\n⚠️ quick test 实测纯超时（无任何挂掉的测试）——护栏降档留痕不拦完成（timeout_policy: degrade）：${test.reason || ''}`)
        console.warn('   未完成部分归 pre-push/CI 门；定向复跑触碰模块自证；要求超时也硬拦配 local.yaml timeout_policy: block。')
      } else if (verifyInput && verifyInput.baselineCommit) {
        testPendingFailure = true // P0-4：交由客观归属判定（A-F）决定放行或阻断
      } else {
        failed.push('test')
      }
    }
    // ── lint 归属鉴定降档（R4-S-F/R4-S-Q 同根因：隔离快照含 HEAD 存量债文件时 lint 恒败，
    //    agent 被逼范围外清偿才过门）。失败输出提及文件 × 本会话文件集零交集 → 存量债
    //    advisory 放行不拦完成；有交集 / 输出无可识别路径（unattributable）→ 维持硬拦。──
    if (lint.status === 'failed' && verifyInput && verifyInput.baselineCommit) {
      lintPendingFailure = true // P0-4：交由客观归属判定（替代路径交集猜测）
    } else if (lint.status === 'failed') {
      const { triageLintOwnership } = await import('../verify-postcheck.js')
      const own = triageLintOwnership({
        failureFiles: lint.failureFiles || [],
        changeFiles: files.map(f => String(f).replace(/\\/g, '/')),
      })
      if (own.verdict === 'pre-existing') {
        console.warn(`\n⚠️ quick lint 实测失败，但归属鉴定为 HEAD 存量债（失败提及文件与本会话文件集零交集）——不拦完成`)
        console.warn(`   存量债文件：${(lint.failureFiles || []).join('、') || '（见上方输出）'}`)
        console.warn('   处置建议：单独 quick 机械清偿解锁全仓 lint 门（顺手清债）；确与本会话无关可忽略本行。')
      } else if (snapshot) {
        // 主仓对照复核（坑 quick-done-长静默与快照行尾假阳性 坑2，2026-09-21 实证：快照
        // Would reformat 本会话文件、主仓同命令 1294 文件全绿——快照 checkout 行尾转换
        // 与 ruff 字节级比对不一致的环境假阳性）。失败文件与本会话有交集时主仓复跑同命令：
        // 主仓绿 = 环境假阳性 advisory 放行（本会话文件在真实工作区是格式合规的）；主仓
        // 也红 = 真实格式债维持硬拦（主仓可能有并行噪声，失败输出带归属鉴定提示）。
        const mainLint = runVerifyLintCheck({ cwd, specBase })
        if (mainLint.status === 'passed') {
          console.warn(`\n⚠️ 快照 lint 失败但主仓同命令全绿——判定为快照环境假阳性（行尾转换类），不拦完成`)
          console.warn(`   快照失败面：${(lint.failureFiles || []).join('、') || '（见上方输出）'}；主仓口径已实证格式合规。`)
        } else {
          failed.push('lint')
        }
      } else {
        failed.push('lint')
      }
    }
    // ── P0-4 失败归属（A-F 客观对照）：有 verifyInput 时替代路径交集猜测（lintFirst 分支在前已算）──
    if (hasVerifyInput) {
      const pendingKinds = []
      if (testPendingFailure) pendingKinds.push('test')
      if (lintPendingFailure) pendingKinds.push('lint')
      const attr = await computeAttribution({ pendingKinds, testRec: test, lintRec: lint })
      if (attr) {
        attribution = attr
        if (attribution.allowed === true) {
          if (testPendingFailure && test) { test.attributionAllowed = true; test.attributionVerdict = attribution.verdict }
          if (lintPendingFailure && lint) { lint.attributionAllowed = true; lint.attributionVerdict = attribution.verdict }
        } else {
          if (testPendingFailure) failed.push('test')
          if (lintPendingFailure) failed.push('lint')
          if (failed.length === 0) failed.push(attribution.verdict === 'E' ? 'drift' : attribution.verdict === 'F' ? 'unattributed' : attribution.verdict === 'D' ? 'env' : 'attribution')
        }
      }
    }
    }
    if (failed.length > 0 && snapshot) {
      try { const { printSnapshotFailureHint } = await import('./gate-snapshot.js')
        printSnapshotFailureHint({ snapshotRoot: snapshot.snapshotRoot, changeFileCount: snapshot.overlaid, sourceRoot: snapshot.sourceRoot || null }, { offEnv: 'SILLYSPEC_QUICK_GATE_SNAPSHOT_OFF' })
      } catch { /* 提示失败不影响门禁语义 */ }
    }
    // lint 结果持久化（坑 flowdone-lint-fail-no-output，2026-10-03）：runVerifyLintCheck 全程
    // 静默、tally 只记一句退出码——lint 结果对象并入 test 的 test-result.json（modules 并列
    // 一节）；test 无结果文件（skipped）而 lint 实跑时独立落盘（kind: 'lint'）。快照模式下
    // 并入写在快照路径、随 P6b FAIL 回拷回主仓（失败恰是排障需要它的时点）。
    try {
      if (lint && (lint.status === 'passed' || lint.status === 'failed')) {
        const { persistLintResult } = await import('../verify-postcheck.js')
        lint.resultPath = persistLintResult({ specBase, changeName: typeof changeName === 'string' ? changeName : null, testResultPath: test && test.resultPath, lint }) || lint.resultPath || null
      }
    } catch { /* 持久化 best-effort，不影响门禁语义 */ }
    // metrics 结果持久化（2026-10-29-open-metrics-gate task-03）：同 lint 语义——并入 test 的
    // test-result.json（metrics 节）或独立落盘（kind: 'metrics'），证据面供收口评审与排障直读。
    try {
      if (metrics && (metrics.status === 'passed' || metrics.status === 'failed')) {
        const { persistLintResult } = await import('../verify-postcheck.js')
        metrics.resultPath = persistLintResult({ specBase, changeName: typeof changeName === 'string' ? changeName : null, testResultPath: test && test.resultPath, lint: metrics, section: 'metrics' }) || metrics.resultPath || null
      }
    } catch { /* 持久化 best-effort，不影响门禁语义 */ }
    // 路由门证据（2026-10-29-metrics-routes task-02）：section 'routes'——并入 test-result.json
    // 的 routes 节或独立件 kind: 'routes'（带 gates 数组），与单命令 metrics 节并存互不覆盖。
    try {
      if (metricsRoutes && (metricsRoutes.status === 'passed' || metricsRoutes.status === 'failed')) {
        const { persistLintResult } = await import('../verify-postcheck.js')
        metricsRoutes.resultPath = persistLintResult({ specBase, changeName: typeof changeName === 'string' ? changeName : null, testResultPath: test && test.resultPath, lint: metricsRoutes, section: 'routes' }) || metricsRoutes.resultPath || null
      }
    } catch { /* 持久化 best-effort，不影响门禁语义 */ }
    // 分段计时上报（2026-12-30-closeout-verify-cost FR-04）：close-trace 模块级队列（flow done 收编进
    // flow-done-trace waits）+ CLI 摘要行。fail-open：上报/打印异常不影响门禁结论。
    try {
      const { noteVerifyTiming } = await import('../close-trace.js')
      if (typeof timing.snapshotBuildMs === 'number') noteVerifyTiming('verify.snapshotBuild', timing.snapshotBuildMs)
      if (typeof timing.lintMs === 'number') noteVerifyTiming('verify.lint', timing.lintMs)
      if (typeof timing.testMs === 'number') noteVerifyTiming('verify.test', timing.testMs)
      if (typeof timing.baselineControlMs === 'number') noteVerifyTiming('verify.baselineControl', timing.baselineControlMs)
      if (typeof timing.revertOwnMs === 'number') noteVerifyTiming('verify.revertOwn', timing.revertOwnMs)
    } catch { /* trace 上报 fail-open */ }
    try {
      const fmtMs = (ms) => (typeof ms === 'number' ? `${(ms / 1000).toFixed(1)}s` : '—')
      console.log(`⏱️ 验证分段耗时：快照构建 ${fmtMs(timing.snapshotBuildMs)}｜lint ${fmtMs(timing.lintMs)}｜test ${fmtMs(timing.testMs)}｜基线对照 ${fmtMs(timing.baselineControlMs)}${typeof timing.revertOwnMs === 'number' ? `｜revert-own ${fmtMs(timing.revertOwnMs)}` : ''}`)
    } catch { /* 打印 fail-open */ }
    // FR-05 三态证据兜底投影（precomputedRoles 短路等未走 execTest 的路径也须可区分）
    if (!testEvidence) {
      testEvidence = _projTestGateEvidence({ changeName, consult: testLedgerConsult, executed: Boolean(!testLedgerReused && test && test.status === 'passed') })
    }
    const gateEvidence = (() => {
      const all = testEvidence ? [testEvidence] : []
      return _tgEv && typeof _tgEv.filterTestGateEvidenceByChange === 'function'
        ? _tgEv.filterTestGateEvidenceByChange(all, changeName)
        : all
    })()
    return {
      action: failed.length > 0 ? 'fail' : 'pass',
      failed,
      reason: failed.length > 0
        ? `实测失败：${failed.join(' + ')}（命令与输出尾部见上；修复后重跑 --done 不丢进度）`
        : `触及 src/test 共 ${codeFiles.length} 个文件，test+lint 实测通过（或未配置命令自动跳过）${metrics && metrics.status === 'passed' ? '；metrics 指标门实测通过' : ''}${metricsRoutes && metricsRoutes.status === 'passed' ? '；metrics 路由门全过' : ''}${snapshot ? '（隔离快照口径：并行会话脏文件不计入）' : ''}${attribution && attribution.allowed ? `；失败项按归属 ${attribution.verdict} 放行留痕` : ''}`,
      test,
      lint,
      metrics,
      metricsRoutes,
      // FR-05 门禁证据三态投影（reused/executed/skipped）与按变更过滤后的证据行（additive，旧字段语义不变）
      testEvidence,
      evidence: gateEvidence,
      // 语义护栏 WARNING（task-06）：只增可选字段，action/failed 判定与调用方读取面均不受影响
      semanticGuard,
      // P0-4：结构化归属结论与隔离输入观测（未传 verifyInput 时为 null，旧字段零变化）
      attribution: attribution || null,
      isolation: isolationInfo || null,
      // 分段计时（2026-12-30-closeout-verify-cost FR-04）：快照构建/test/lint/基线对照/revert-own
      timing,
    }
  } finally {
    if (snapshot) {
      // 快照证据回拷（2026-09-28-split-guard-and-gate-report，P6b）：快照内 verify-runs 结果
      // 落快照临时目录、收尾即清——测试/lint FAIL 时先回拷主仓 .runtime 再清理，排障证据不蒸发。
      try {
        if (failed.length > 0 || attribution) {
          const copied = copySnapshotVerifyRuns(gateSpecBase, specBase)
          // 结果路径重映射（评审 P1 清偿）：快照内写下的 resultPath 指向快照临时目录——清理后
          // existsSync 恒 false，flow done 的 FAIL 三件套会静默失效。回拷后把 test/lint 的
          // resultPath 改写为主仓路径（对象即返回值，finally 在 return 落地前变异生效）。
          for (const r of [test, lint, metrics, metricsRoutes]) {
            if (r && typeof r.resultPath === 'string' && r.resultPath.startsWith(gateSpecBase)) {
              r.resultPath = specBase + r.resultPath.slice(gateSpecBase.length)
            }
            // 诊断内证据路径同源重映射（2026-12-30-verify-failure-diagnosis）：快照内写下的
            // diagnosis.items[].result_path 清理后恒死链——随 resultPath 一并改写为主仓路径。
            if (r && r.diagnosis && Array.isArray(r.diagnosis.items)) {
              for (const it of r.diagnosis.items) {
                if (it && typeof it.result_path === 'string' && it.result_path.startsWith(gateSpecBase)) {
                  it.result_path = specBase + it.result_path.slice(gateSpecBase.length)
                }
              }
            }
          }
        }
      } catch { /* 回拷 best-effort，不连坐门禁结论 */ }
      try { snapshot.cleanup() } catch { /* 清理失败不连坐门禁结论 */ }
    }
    // P0-4：归属结论落盘（verify-runs/<ts>/attribution.json + test-result.json attribution 字段）并打印
    if (attribution && attributionMod) {
      try {
        attribution.evidencePath = attributionMod.persistAttribution({
          specBase, changeName: typeof changeName === 'string' ? changeName : null,
          testResultPath: (test && test.resultPath) || (lint && lint.resultPath) || null,
          attribution,
        }) || null
        for (const line of attributionMod.formatAttributionLines(attribution)) console.warn(line)
      } catch { /* 落盘/打印 best-effort，不影响门禁结论 */ }
    }
  }
}

/** 快照 .runtime/verify-runs 全量回拷主仓（同名目录不覆盖——主仓自己的结果优先；临时名+原子改名，崩溃残端可续拷）。 */
function copySnapshotVerifyRuns(fromSpecBase, toSpecBase) {
  const fromDir = join(fromSpecBase, '.runtime', 'verify-runs')
  const toDir = join(toSpecBase, '.runtime', 'verify-runs')
  if (!existsSync(fromDir)) return 0
  let copied = 0
  for (const d of readdirSync(fromDir)) {
    const src = join(fromDir, d)
    const dst = join(toDir, d)
    if (existsSync(dst)) continue
    // 评审 P3 清偿：cpSync 非原子——中途失败留下残缺 dst 且同名跳过阻断续拷自愈。改为
    // 临时名整拷 + renameSync 原子落位；崩溃只留 .part 残端，重跑时先清再拷（可续拷）。
    const part = dst + '.part'
    rmSync(part, { recursive: true, force: true })
    cpSync(src, part, { recursive: true })
    renameSync(part, dst)
    copied++
  }
  if (copied > 0) console.warn(`📎 快照实测证据已回拷主仓：${copied} 个 verify-runs 目录（排障读主仓 .runtime 即可）`)
  return copied
}

/** 已由统一验证计划执行/跳过的角色结果 → runQuickTestLintGate 的 test/lint 记录形态。 */
function normalizePrecomputedRole(role) {
  const r = role && typeof role === 'object' ? role : {}
  const status = ['passed', 'failed', 'skipped'].includes(r.status) ? r.status : 'skipped'
  return {
    ...(typeof r.command === 'string' && r.command ? { command: r.command } : {}),
    status,
    exitCode: status === 'passed' ? (typeof r.exitCode === 'number' ? r.exitCode : 0) : (status === 'failed' ? (typeof r.exitCode === 'number' ? r.exitCode : 1) : null),
    durationMs: typeof r.durationMs === 'number' ? r.durationMs : 0,
    outputTail: typeof r.outputTail === 'string' ? r.outputTail : null,
    reason: typeof r.reason === 'string' ? r.reason : null,
    ...(r.resultPath ? { resultPath: r.resultPath } : {}),
  }
}

/**
 * 统一验证计划 inferred 项 runner 适配器（2026-12-21-micro-spec-core D-022@v1）：包装
 * runQuickTestLintGate 一次调用，按项（test / lint）映射为 runVerifyPlan 的 runner 契约
 * （{ exitCode, output, durationMs, logPath? }）。**只做结果映射**——内部动态子集推断 /
 * 隔离快照 / 哨兵语义不变；同一计划的 test 与 lint 两项共用一次底层调用（缓存 promise）。
 * impl 可注入供单测（默认 runQuickTestLintGate）；onGate 供调用方取回原始 gate 对象
 * （flow.js 的 gate_summary/fail 细渲染复用同一份实测结果，不重跑）。
 */
export function verifyPlanRunnerAdapter({ cwd, specBase, changedFiles = [], declaredFiles = [], changeName = null, skipSentinel = false, impl = null, onGate = null, precomputedRolesFor = null, verifyInput = null, excludeTestFiles = null, externalExecutable = false } = {}) {
  let pending = null
  const run = typeof impl === 'function' ? impl : runQuickTestLintGate
  const invokeGate = (precomputedRoles = null) => {
    if (!pending) {
      const opts = { cwd, specBase, changedFiles, declaredFiles, changeName, skipSentinel, ...(verifyInput ? { verifyInput } : {}), ...(Array.isArray(excludeTestFiles) && excludeTestFiles.length > 0 ? { excludeTestFiles } : {}), ...(externalExecutable === true ? { externalExecutable: true } : {}) }
      if (precomputedRoles && typeof precomputedRoles === 'object') opts.precomputedRoles = precomputedRoles
      pending = Promise.resolve().then(() => run(opts))
    }
    return pending
  }
  const notifyGate = (gate) => {
    if (typeof onGate === 'function') {
      try { onGate(gate) } catch { /* 观测回调异常不影响结果映射 */ }
    }
  }
  const runner = async (item, ctx = {}) => {
    let gate
    let roles = null
    if (typeof precomputedRolesFor === 'function') {
      try {
        roles = precomputedRolesFor({
          item,
          evidence: Array.isArray(ctx && ctx.evidence) ? ctx.evidence : [],
        }) || null
      } catch { roles = null }
    }
    try {
      gate = await invokeGate(roles)
    } catch (e) {
      return { exitCode: 1, status: 'failed', output: String((e && e.message) || e), durationMs: 0 }
    }
    notifyGate(gate)
    const name = String((item && item.name) || '');
    const rec = name === 'lint' ? (gate && gate.lint) : (name === 'test' ? (gate && gate.test) : null);
    const itemCmd = item && typeof item.command === 'string' ? item.command.trim() : '';
    // 实际执行命令：计划已解析的真实命令优先；未解析占位（inferred:*）才回退 gate rec.command
    const commandOut = itemCmd && !/^inferred:/.test(itemCmd) ? itemCmd : (rec && typeof rec.command === 'string' && rec.command.trim() ? rec.command : null);
    if (!rec) {
      if (gate && gate.action === 'skip') {
        return { exitCode: null, status: 'skipped', output: String(gate.reason || 'skip'), durationMs: 0, ...(commandOut ? { command: commandOut } : {}) };
      }
      return { exitCode: 1, status: 'failed', output: String((gate && (gate.reason || gate.message)) || '无对应实测记录'), durationMs: 0 };
    }
    // P0-1：保留真实执行状态——skipped 不得映射为 executed（exitCode 0 + executed 假绿）
    const recStatus = rec.status
    let mappedStatus
    if (recStatus === 'passed' || recStatus === 'executed') mappedStatus = 'executed'
    else if (recStatus === 'skipped') mappedStatus = 'skipped'
    else mappedStatus = 'failed'
    // P0-4：归属 B/C 放行的失败项按 executed 映射（证据留痕在 attribution，不再阻断计划门）
    const attrAllowed = rec.attributionAllowed === true && mappedStatus === 'failed'
    if (attrAllowed) mappedStatus = 'executed'
    const exitCode = mappedStatus === 'executed'
      ? (attrAllowed ? 0 : (typeof rec.exitCode === 'number' ? rec.exitCode : 0))
      : (mappedStatus === 'skipped' ? null : (typeof rec.exitCode === 'number' ? rec.exitCode : 1))
    const output = `${rec.outputTail || ''}\n${rec.reason || ''}`.trim();
    return {
      exitCode,
      status: mappedStatus,
      output,
      ...(commandOut ? { command: commandOut } : {}),
      ...(rec.reason ? { reason: String(rec.reason) } : {}),
      ...(rec.attributionVerdict ? { attributionVerdict: rec.attributionVerdict } : {}),
      durationMs: typeof rec.durationMs === 'number' ? rec.durationMs : 0,
      ...(rec.resultPath ? { logPath: rec.resultPath } : {}),
      // 失败诊断透传（2026-12-30-verify-failure-diagnosis）：gate 实测结果已携带结构化诊断
      ...(rec.diagnosis ? { diagnosis: rec.diagnosis } : {}),
    };
  }
  /**
   * P0-3 / task-02 返修：零 runner 调用（inferred 全 skipped 或合入 named/ad-hoc shell）时
   * 仍确保底层 gate 执行（metrics / 路由等侧门不得静默跳过）；precomputedRoles 透传已由
   * 统一验证计划执行/跳过的 test/lint 结果，避免同命令重复执行。底层调用共用 pending 缓存。
   */
  runner.ensureGate = async ({ precomputedRoles = null } = {}) => {
    try {
      const gate = await invokeGate(precomputedRoles)
      notifyGate(gate)
      return gate
    } catch (e) {
      const reason = String((e && e.message) || e)
      const failedGate = {
        action: 'fail', failed: ['gate'], reason: `验证门执行异常：${reason}`,
        test: { status: 'failed', exitCode: 1, durationMs: 0, outputTail: null, reason },
        lint: null, metrics: null, metricsRoutes: null,
      }
      notifyGate(failedGate)
      return failedGate
    }
  }
  return runner
}

/**
 * 打印 quick test+lint 门禁结论（fail 时附输出尾部，供 agent 直接定位修复）。
 */
export function printQuickTestLintGate(gate) {
  if (!gate) return
  if (gate.action === 'skip') {
    console.log(`\n🧪 quick test+lint 门禁 — SKIP：${gate.reason}`)
    return
  }
  for (const [label, r] of [['test', gate.test], ['lint', gate.lint], ['metrics', gate.metrics], ['metrics-routes', gate.metricsRoutes]]) {
    if (!r) continue
    const icon = r.status === 'failed' ? '❌' : r.status === 'passed' ? '✅' : '⏭️'
    const dur = typeof r.durationMs === 'number' ? ` (${(r.durationMs / 1000).toFixed(1)}s)` : ''
    const gatesNote = Array.isArray(r.gates) && r.gates.length > 0 ? ` [gates: ${r.gates.map((g) => `${g.name}=${g.status}`).join(', ')}]` : ''
    console.log(`${icon} ${label}: ${r.status}${r.command ? ` ← ${r.command}${dur}` : ''}${gatesNote}${r.status === 'skipped' && r.reason ? ` — ${r.reason}` : ''}`)
  }
  if (gate.action === 'fail') {
    console.error(`\n🚫 quick test+lint 门禁 — BLOCKED：${gate.reason}`)
    for (const key of gate.failed) {
      // 'metrics' 归并键：单命令门与路由门共用——取有输出尾部者（单命令绿而路由红时尾部挂
      // metricsRoutes；两者均红时先单命令，路由尾部在其 resultPath 证据件可读）
      let r = gate[key]
      if (key === 'metrics' && !(r && r.outputTail) && gate.metricsRoutes && gate.metricsRoutes.outputTail) r = gate.metricsRoutes
      if (r && r.outputTail) console.error(`   ── ${key} 输出尾部 ──\n${r.outputTail}`)
    }
    console.error(`   quick 已停止：修复后重跑 --done（进度不丢）；确认要跳过实测请设 SILLYSPEC_QUICK_TEST_GATE=skip（审计留痕）。`)
  } else {
    console.log(`\n✅ quick test+lint 门禁 — PASS（${gate.reason}）`)
  }

  // 语义护栏 WARNING（task-06 / FR-04，非阻断——D-001@v1：误报校准数据为零先 advisory，
  // 复潮条件：误报率实证后可升 block）：他者近因交付的测试文件既有断言行被改 → 点名
  // 文件 + 交付变更 + 被改样例行（上游 detectAssertionRewrites 已封顶 5/文件，渲染侧
  // 再 slice(0,5) 兜底）。hits 空 / 字段缺失（三条早退 skip 路径不跑检测）→ 零输出。
  const sgHits = gate.semanticGuard && Array.isArray(gate.semanticGuard.hits) ? gate.semanticGuard.hits : []
  if (sgHits.length > 0) {
    console.warn(`\n⚠️ 语义护栏 — 断言重写 WARNING（非阻断）：他者近因交付的测试文件既有断言被改`)
    for (const h of sgHits) {
      console.warn(`   - ${h.file} ← ${h.deliveredBy} 交付`)
      for (const s of (h.sampleLines || []).slice(0, 5)) console.warn(`       被改: ${String(s).trim()}`)
    }
    console.warn(`   ➜ 若确需重写：重写理由写进 quicklog --solution（--done 四参数收尾）；并复查 ${[...new Set(sgHits.map(h => h.deliveredBy))].join('、')} 的关联决策——勿以改断言重定义绿灯。`)
  }
}
