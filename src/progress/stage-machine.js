// W6 Step9d: 阶段状态机 —— completeStage/reopen/reset/validate/show/status + 产物校验 + 下游级联 +
// 显示辅助。从 src/progress.js 单体 ProgressManager 抽出（Step9 最后一步）。持有 pm 引用（构造注入），
// 调 pm.read/_write/_ensureDB/_getSpecDir/readGlobal/_runtimePath/listChanges/_appendAuditLog/
// _renderBatchProgress（persistence-core + 其他组 delegate）。组内方法互调保持 this.X（同 class）。
// completeStage 五层（resolve/validate/force/tx/history/print）整体搬迁，不拆流水线（保行为、最低风险）。
import { mkdirSync, existsSync, readdirSync, readFileSync } from 'fs';
import { join, resolve, basename } from 'path';
import { writeAtomicSync } from '../fs-atomic.js';
import { gitQuiet } from '../git-helper.js';
import { timeAgo } from '../datetime.js';
import { runValidators } from '../stage-contract.js';
import { QUICK_SID_RE } from '../run/shared.js';
// thin 出身投影读 flow-state（2026-10-21-overview-thin-stage）：叶子模块，与 progress.js
// 2026-10-13-thin-sync-stage 同款 import 先例，零新依赖链。
import { readFlowState } from '../flow-state.js';
import { VALID_STAGES, STAGE_LABELS, STAGE_ORDER, MAIN_FLOW_ORDER, SPEC_DIR_NAME, CURRENT_VERSION, STALL_WARN_DAYS, emptyStage } from './shared.js';
import { assertProgressAdmission } from './step-store.js';
import { invalidateChildDeliveryRound, childDeliveryTerminalGuard } from '../master-status.js';
import { identifyManagedRelation } from '../master-manifest.js';

/**
 * 重开时同步失效子包交付轮次（task-05 / D-007@v2）：仅在 execute 自身被重开或重开上游级联把
 * 已完成 execute 置 stale，且 master-ownership.json 处于 roundState==='delivered' 时置 invalidated；
 * pending（未交付）重开零写。调用方须确保在 db.transaction 之外（withStrictLockSync 锁内）。
 */
export function invalidateReopenedRound({ cwd, specBase: sbArg = null, changeName, reopenStageName, executeCompletedBefore = false, downstreamStages = [] } = {}) {
  const specBase = sbArg || join(cwd || process.cwd(), '.sillyspec')
  if (!changeName) return { changed: false, reason: 'no_change' }
  const childDir = join(specBase, 'changes', changeName)
  const ownPath = join(childDir, 'master-ownership.json')
  if (!existsSync(ownPath)) return { changed: false, reason: 'not_managed' }
  let own
  try { own = JSON.parse(readFileSync(ownPath, 'utf8')) } catch (e) {
    throw Object.assign(new Error(`master-ownership.json 无法解析：${e.message}`), { code: 'ownership_corrupted' })
  }
  if (!own || typeof own !== 'object' || !own.parentId || !own.childId) {
    throw Object.assign(new Error('master-ownership.json 字段不全（缺 parentId/childId）'), { code: 'ownership_invalid' })
  }
  const willInvalidate = reopenStageName === 'execute' || (Array.isArray(downstreamStages) && downstreamStages.includes('execute') && executeCompletedBefore === true)
  if (!willInvalidate) return { changed: false, reason: 'no_execute_reopen' }
  // Wave 7 / D-014@v1：父包归档且本子包已纳入其正式联合结论 → 冻结：任何触及 execute 的重开一律拒绝（与当前 roundState 无关——
  // 轮次已被改写恰是要拦的事实），reopenStage 零状态写入返回错误并指引另立变更
  {
    const g = childDeliveryTerminalGuard(specBase, changeName)
    if (g.frozen) throw Object.assign(new Error(g.message), { code: g.code })
  }
  if (own.roundState !== 'delivered') return { changed: false, reason: `roundState=${own.roundState}` }
  const res = invalidateChildDeliveryRound({ childDir, specBase, project: own.project, parentId: own.parentId, childId: own.childId })
  return { changed: Boolean(res.changed), ownership: res.ownership }
}

// quick 会话行（quick-<8hex>）按设计无实体 changes/ 目录（progress.js initChange 跳过建目录），
// 「DB active + changes/ 无同名目录」的 ghost 判定对它是类别错误——进行中的 quick 从写库那
// 一刻起即命中误报（2026-09-07 quick-inflight-ghost-misjudge，面板「一键清理」清了又长：
// 每次清理都成功，新 ghost 是清理后才启动的 quick）。show 与 overview 统一经此判定排除。
// 注意：排除的只是「判定」，doctor --cleanup-ghosts 仍保留 quick 行归档能力（QUICKLOG 已
// 完成但 DB 行未注销的收尾中断形态，那是兜底出口，不在此排除）。
function _isGhostChange(changesRoot, cn) {
  return !QUICK_SID_RE.test(cn) && !existsSync(join(changesRoot, cn));
}

/**
 * 归一化步骤的已记录等待回答（show 渲染用，跨会话恢复数据源）。
 * waitAnswers 走 pm.read 时已 JSON.parse，但容错字符串/损坏；单值列 wait_answer（旧路径）并入第 1 轮。
 */
function _stepWaitRounds(step) {
  let arr = step.waitAnswers;
  if (typeof arr === 'string') { try { arr = JSON.parse(arr); } catch { arr = null; } }
  const rounds = Array.isArray(arr) ? arr.filter(r => r && typeof r.answer === 'string' && r.answer.trim() !== '') : [];
  if (rounds.length === 0 && typeof step.waitAnswer === 'string' && step.waitAnswer.trim() !== '') {
    return [{ round: 1, answer: step.waitAnswer }];
  }
  return rounds.map((r, i) => ({ round: typeof r.round === 'number' ? r.round : i + 1, answer: r.answer }));
}

/**
 * 容错时间戳解析：ISO 8601（DB last_active 正常形态）优先，回退 zh-CN 本地格式
 * （reopenStage/reset 等旧路径曾把 toLocaleString('zh-CN') 写进 lastActive）。解析失败 → null。
 */
function _parseFlexibleTs(dateStr) {
  if (!dateStr) return null;
  let ts = Date.parse(dateStr);
  if (isNaN(ts)) {
    const m = dateStr.match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) ts = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
  }
  return isNaN(ts) ? null : ts;
}

export class StageMachine {
  constructor(pm) {
    this.pm = pm;
  }

  /**
   * 阶段产物校验门：progress complete-stage / update-step 自动完成时复用
   * stage-contract 的 validator，防止零产物阶段被直接标 completed。
   */
  _validateStageArtifacts(cwd, stage, changeName) {
    const specDir = this.pm._getSpecDir(cwd);
    const defaultSpec = join(resolve(cwd), SPEC_DIR_NAME);
    const specRoot = resolve(specDir) === defaultSpec ? null : specDir;
    let projectName = null;
    try {
      const g = this.pm.readGlobal(cwd);
      projectName = g?.project || null;
    } catch {}
    return runValidators(stage, cwd, changeName, {
      projectName: projectName || basename(resolve(cwd)),
      specRoot,
    });
  }

  completeStage(cwd, stage, changeName = null, opts = {}) {
    const { force = false, masterVerified = false } = opts;
    if (!VALID_STAGES.includes(stage)) {
      console.log(`❌ 未知阶段: ${stage}`);
      return;
    }

    const db = this.pm._ensureDB(cwd);
    const now = new Date().toISOString();

    // 获取变更名
    let cn = changeName;
    if (!cn) {
      const changes = this.pm.listChanges(cwd);
      if (changes.length === 1) cn = changes[0];
      if (!cn) { console.log('❌ 无法确定当前变更，请指定 --change <name>'); return; }
    }

    // 统一进度准入（纯同步只读；--force 不豁免受管 execute 旁路拒绝；事务之外）
    {
      let _sb = null;
      try { _sb = typeof this.pm._getSpecDir === 'function' ? this.pm._getSpecDir(cwd) : join(cwd, '.sillyspec'); } catch { _sb = join(cwd, '.sillyspec'); }
      const _adm = assertProgressAdmission({ cwd, specBase: _sb, changeName: cn, stageName: stage, attemptComplete: true, masterVerified });
      if (!_adm.allowed) {
        console.error(`❌ progress complete-stage 被拒绝（${(_adm.reasons || []).join('、')}）：${_adm.next || '关联准入未满足'}`);
        return;
      }
      // Wave 7 对抗审查 P2-5：受管父/子包的 archive 阶段禁止经 progress complete-stage（含 --force）旁路标记完成——
      // 那只改 DB 不移目录/不注销/不经终写守卫与联验重验（DB-only 假终态）；目录移动与注销只走 run archive 终写守卫（内部崩溃补盖 masterVerified 照常）
      if (stage === 'archive' && !masterVerified) {
        let rel = null;
        try { rel = identifyManagedRelation({ specBase: _sb, parentId: cn }); } catch { rel = null; }
        if (!rel || rel.code !== 'not_managed') {
          console.error(`❌ progress complete-stage 被拒绝：受管${rel && rel.kind === 'child' ? '子包' : '父包'}「${cn}」的 archive 阶段禁止经旁路标记完成（含 --force）——目录移动/注销/联合证据重验只走 sillyspec run archive --change ${cn}`);
          process.exitCode = 1;
          return;
        }
      }
    }

    // ── stale 拒绝门（W1 改动点 2）：complete-stage 不再静默回填 stale 步骤 ──
    // 放在产物校验门之前——stale 是更具体的拒绝原因（产物缺失时旧序会被产物门先拦走，
    // stale 门永远执行不到）；无 --force 拒绝并列名，有 --force 放行并把 stale 步骤名并入审计。
    let staleBackfillNote = null;
    {
      const sqlDbForStaleCheck = db.getDb();
      const changeRowForStale = sqlDbForStaleCheck.prepare('SELECT id FROM changes WHERE name = ?').get(cn);
      if (changeRowForStale !== undefined) {
        const stageRowForStale = sqlDbForStaleCheck.prepare('SELECT id FROM stages WHERE change_id = ? AND stage = ?').get(changeRowForStale.id, stage);
        if (stageRowForStale !== undefined) {
          const staleSteps = sqlDbForStaleCheck.prepare('SELECT name FROM steps WHERE stage_id = ? AND status = ?').all(stageRowForStale.id, 'stale');
          if (staleSteps.length > 0) {
            if (!force) {
              console.error(`❌ complete-stage 被拒绝：阶段 ${stage} 存在 ${staleSteps.length} 个 stale 步骤`);
              for (const st of staleSteps) console.error(`   - ${st.name}`);
              console.error(`   stale 步骤需真实执行推进（sillyspec run ${stage} 逐个完成），或确认方案未变后用 --force 强制回填（将记录审计日志）。`);
              return;
            }
            staleBackfillNote = `stale 步骤回填: ${staleSteps.map(s => s.name).join(', ')}`;
          }
        }
      }
    }

    // ── 产物校验门：complete-stage 不再是零校验后门 ──
    // 与 run.js completeStep 的 validator 同源；--force 为显式逃生口（留审计）。
    const validation = this._validateStageArtifacts(cwd, stage, cn);
    if (staleBackfillNote) {
      validation.errors = [...(validation.errors || []), staleBackfillNote];
      validation.ok = false;
    }
    if (!validation.ok) {
      if (!force) {
        console.error(`❌ complete-stage 被拒绝：阶段 ${stage} 产物校验未通过`);
        for (const err of validation.errors) console.error(`   - ${err}`);
        console.error(`   请修复产物后重试，或走正常流程 sillyspec run ${stage} --done。`);
        console.error(`   确需强制标记（如 doctor 修复），使用 --force（将记录审计日志）。`);
        return;
      }
      console.warn(`⚠️  --force 强制完成阶段 ${stage}（校验未通过，已记录审计日志）`);
      for (const err of validation.errors) console.warn(`   - ${err}`);
      this.pm._appendAuditLog(cwd, {
        action: 'complete-stage --force',
        stage,
        change: cn,
        validationErrors: validation.errors,
      });
    } else if (force) {
      // 校验通过但仍显式 --force：也留一条审计记录，保持行为可追溯
      this.pm._appendAuditLog(cwd, { action: 'complete-stage --force', stage, change: cn, validationErrors: [] });
    }

    db.transaction(() => {
      const sqlDb = db.getDb();
      const changeRow = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(cn);
      if (changeRow === undefined) return;
      const changeId = changeRow.id;

      // 确保 stages 行存在（阶段不存在时自动创建）
      sqlDb.prepare(`INSERT OR IGNORE INTO stages (change_id, stage, status) VALUES (?, ?, 'pending')`).run(changeId, stage);

      // UPDATE stages.status=completed + completed_at
      sqlDb.prepare(`UPDATE stages SET status = 'completed', completed_at = ? WHERE change_id = ? AND stage = ?`).run(now, changeId, stage);

      // 将该阶段所有 pending 步骤标记为 completed
      const stageRow = sqlDb.prepare('SELECT id FROM stages WHERE change_id = ? AND stage = ?').get(changeId, stage);
      if (stageRow !== undefined) {
        const stageId = stageRow.id;
        sqlDb.prepare(
          `UPDATE steps SET status = 'completed', completed_at = ? WHERE stage_id = ? AND status IN ('pending', 'stale')` // stale 一并回填（reopen --done 场景，坑 brainstorm-reopen-step-state-desync；--force 时放行）
        ).run(now, stageId);
      }

      // UPDATE changes.last_active
      sqlDb.prepare('UPDATE changes SET last_active = ?, revision = COALESCE(revision, 0) + 1 WHERE name = ?').run(now, cn);
      // 本地脏度（D-013 / task-04）：阶段完成是本地推进
      this.pm._touchLocalModified(cwd, cn, now);
    });

    // 写 history 文件（保持文件系统，不变）
    const data = this.pm.read(cwd, cn);
    if (data && data.stages && data.stages[stage]) {
      const historyDir = this.pm._runtimePath(cwd, 'history');
      mkdirSync(historyDir, { recursive: true });
      const ts = now.replace(/[:.TZ-]/g, '');
      const stageData = data.stages[stage];
      writeAtomicSync(
        join(historyDir, `${cn}-${stage}-${ts}.json`),
        JSON.stringify({ change: cn, stage, data: stageData, completedAt: now }, null, 2) + '\n'
      );
    }

    console.log(`✅ 阶段 ${stage} 已标记为完成（不自动推进，下一步由你决定）`);
  }

  /**
   * 退役阶段 legacy 盖戳（2026-11-26-verify-stage-retire task-09 / D-004）：
   * verify 阶段已从阶段机注销（VALID_STAGES 与 TRANSITION 均无 verify），存量在途变更
   * （stages 表 verify 行未 completed）会卡在四阶段流转外。本方法走底层直写**绕过**
   * VALID_STAGES 拦截（completeStage 的三处前置校验之一），一次写两态：
   *   verify 行 status=completed + 全 steps completed + changes.current_stage='archive'
   * 不为存量加 verify→archive 的 TRANSITION 幽灵边（map 保持四阶段形态）。
   * 幂等：已 completed 且 current_stage 已为 archive → applied=false reason='already-completed'。
   * @returns {{cwd: string, changeName: string|null, applied: boolean, reason: string|null, steps?: number}}
   */
  legacyCompleteRetiredStage(cwd, changeName = null) {
    const db = this.pm._ensureDB(cwd);
    const now = new Date().toISOString();
    let cn = changeName;
    if (!cn) {
      const active = this.pm.listChanges(cwd);
      if (active.length === 1) cn = active[0];
      if (!cn) return { cwd, changeName: null, applied: false, reason: 'need-change-name' };
    }
    const result = { cwd, changeName: cn, applied: false, reason: null, steps: 0 };
    db.transaction(() => {
      const sqlDb = db.getDb();
      const changeRow = sqlDb.prepare('SELECT id, current_stage FROM changes WHERE name = ?').get(cn);
      if (changeRow === undefined) { result.reason = 'change-not-found'; return; }
      const stageRow = sqlDb.prepare("SELECT id, status FROM stages WHERE change_id = ? AND stage = 'verify'").get(changeRow.id);
      if (stageRow === undefined) { result.reason = 'no-verify-stage-row'; return; }
      if (stageRow.status === 'completed' && changeRow.current_stage === 'archive') {
        result.reason = 'already-completed';
        return;
      }
      sqlDb.prepare("UPDATE stages SET status = 'completed', completed_at = ? WHERE id = ?").run(now, stageRow.id);
      const upd = sqlDb.prepare(
        "UPDATE steps SET status = 'completed', completed_at = ? WHERE stage_id = ? AND status IN ('pending','in-progress','stale','waiting','blocked')"
      ).run(now, stageRow.id);
      result.steps = upd.changes;
      sqlDb.prepare('UPDATE changes SET current_stage = ?, last_active = ?, revision = COALESCE(revision, 0) + 1 WHERE id = ?').run('archive', now, changeRow.id);
      result.applied = true;
    });
    if (result.applied) {
      this.pm._appendAuditLog(cwd, { action: 'legacy-complete-retired-stage', stage: 'verify', change: cn, steps: result.steps });
      console.log(`✅ legacy 盖戳：${cn} 的 verify 阶段已标记完成（${result.steps} 步），current_stage → archive`);
      console.log('   下一步：sillyspec run archive --change ' + cn);
    }
    return result;
  }

  show(cwd, changeName = null, opts = {}) {
    // 如果指定了变更名，只显示该变更
    if (changeName) {
      return this._showChange(cwd, changeName);
    }

    // 否则显示所有变更
    const changes = this.pm.listChanges(cwd);
    if (changes.length === 0) {
      console.log('ℹ️  没有活跃的变更');
      return;
    }

    if (changes.length === 1) {
      return this._showChange(cwd, changes[0]);
    }

    // 多个变更：汇总显示
    const global = this.pm.readGlobal(cwd);
    console.log('');
    console.log('  ═══════════════════════════════════════');
    console.log(`  项目: ${(global?.project) || basename(cwd) || '(未命名)'}`);
    // 当前操作目标与活跃列表区分（坑 status-change-pointer-ambiguous）：多活跃时不带
    // --change 的 run/progress 不隐式选任何一个（index.js --change 解析多活跃报错），明确
    // 说出来，防止把残留空壳（default/quick-xxx/目录缺失记录）误当操作目标跑错 change。
    console.log(`  当前操作目标: （多活跃——不带 --change 时不隐式选定，run 须显式 --change <name>）`);
    console.log(`  活跃变更记录: ${changes.length} 个（下列为 DB 中存在的活跃记录，非操作目标）`);
    console.log('  ═══════════════════════════════════════');
    console.log('');

    const changesRoot = join(this.pm._getSpecDir(cwd), 'changes');
    // P2-2-①：未决同步冲突标红（overview 同源 _listPendingConflicts；该变更命中 → 🔴 行）
    const pendingConflicts = this._listPendingConflicts(this.pm._getSpecDir(cwd));
    // 折叠显示（2026-09-17 用户反馈⑥-③，ql-20260917-005）：29 个滞留变更的全量逐条输出
    // （每条 3-5 行 + 空行）把真正需要看的信号淹掉。口径：**有信号的变更**（未决冲突/滞留/
    // 疑似完成/目录缺失/无法读取）保持原有详情渲染——它们就是该看的东西；**无信号变更**压成
    // 单行，且超过 CLEAN_SHOW_CAP 个时折叠为计数行（--all 展开全量单行；单变更详情恒走
    // --change <名>）。--json envelope（机器面）不受影响。
    const CLEAN_SHOW_CAP = 8;
    const withSignals = [];
    const clean = [];
    for (const cn of changes) {
      const data = this.pm.read(cwd, cn);
      const dirMissing = _isGhostChange(changesRoot, cn);
      const cnConflicts = pendingConflicts.filter(c => c.change === cn);
      const stall = data ? this._stallSignal(cwd, data, cn) : null;
      if (!data || dirMissing || cnConflicts.length > 0 || stall) {
        withSignals.push({ cn, data, dirMissing, cnConflicts, stall });
      } else {
        clean.push({ cn, data });
      }
    }

    for (const { cn, data, dirMissing, cnConflicts, stall } of withSignals) {
      if (!data) {
        console.log(`  📂 ${cn} — (无法读取)${dirMissing ? ' ⚠️ 目录缺失（残留记录，sillyspec doctor --cleanup-ghosts --confirm 可归档清理）' : ''}`);
        continue;
      }
      const stageLabel = STAGE_LABELS[data.currentStage] || data.currentStage || '(无)';
      const lastActive = data.lastActive ? this._timeAgo(data.lastActive) : '未知';

      console.log(`  📂 ${cn}${dirMissing ? ' ⚠️ 目录缺失（残留记录，sillyspec doctor --cleanup-ghosts --confirm 可归档清理）' : ''}`);
      // 变更级未决冲突标红（冲突可见性，2026-09-02 P2-2-①）：不再靠 agent 自己撞上才发现
      if (cnConflicts.length > 0) {
        for (const cf of cnConflicts) {
          console.log(`     🔴 未决同步冲突（${cf.type === 'progress' ? '进度' : 'spec 树'}${cf.created_at ? `，${cf.created_at}` : ''}）——请 sillyspec platform resolve 处理后再推进`);
        }
      }
      console.log(`     当前阶段: ${stageLabel}  最近活跃: ${lastActive}`);
      // 滞留/疑似完成信号（2026-08-30 用户反馈②）：多变更汇总逐行透出，无需逐个 --change 看详情
      if (stall) {
        console.log(`     ⏳ ${stall.text}`);
        console.log(stall.kind === 'likely-complete'
          ? `        → 建议：${stall.command ? `${stall.command} 收口后走 archive，或 ` : ''}sillyspec doctor --align-execute-progress 对齐派生戳`
          : `        → 若已放弃：sillyspec change-delete --change ${cn}（默认 dry-run）`);
      }
      console.log('');
    }

    // 无信号变更：单行压缩（名 + 阶段 + 最近活跃），超帽折叠（--all 展开）
    clean.sort((a, b) => String(b.data?.lastActive || '').localeCompare(String(a.data?.lastActive || '')));
    const shown = opts.all ? clean : clean.slice(0, CLEAN_SHOW_CAP);
    for (const { cn, data } of shown) {
      const stageLabel = STAGE_LABELS[data.currentStage] || data.currentStage || '(无)';
      const lastActive = data.lastActive ? this._timeAgo(data.lastActive) : '未知';
      console.log(`  📂 ${cn} — ${stageLabel} · 最近活跃 ${lastActive}`);
    }
    if (!opts.all && clean.length > shown.length) {
      console.log(`  … 另有 ${clean.length - shown.length} 个无信号活跃变更已折叠（progress show --change <名> 看单变更详情；全量单行列出加 --all）`);
    } else if (clean.length > 0) {
      console.log('');
    }

    // P2-2-① 补丁（2026-09-02 晚）：全局未决冲突汇总段——逐变更行只显示「对上活跃变更」的冲突，
    // 挂在 ghost/非活跃变更上的冲突会漏（huber 面板联调实证 11 条只显示 0）。此处按
    // pending_conflicts 全量兜底显示，与 --json envelope 顶层字段同口径。
    if (pendingConflicts.length > 0) {
      console.log(`  🔴 未决同步冲突（${pendingConflicts.length} 条，含未匹配活跃变更的）:`);
      for (const cf of pendingConflicts) {
        console.log(`     - ${cf.change}${cf.type ? `（${cf.type === 'progress' ? '进度' : 'spec 树'}${cf.created_at ? `，${cf.created_at}` : ''}）` : ''}`);
      }
      console.log(`     → sillyspec platform resolve 逐条裁决（以本地/以平台为准），处理完冲突消失`);
    }

    console.log(`  💡 查看详情：sillyspec progress show --change <name>`);
    console.log('');
  }

  /**
   * 只读全局总览数据（show 多变更汇总视图的机器版，2026-09-02 跨 agent 单一状态源）。
   * 列出全部活跃变更：各自当前阶段 / 各阶段步骤计数 / ghost（目录缺失残留）/ stall 信号。
   * 纯数据零 console——machine-interface.runStatusOverview 包装 envelope（`sillyspec progress show --json`）。
   *
   * 与 dump（§6.2 单变更视角）语义互补：dump 取最近活跃一个供 daemon 轮询「当前工作流状态」；
   * overview 列出全部活跃，供 SillyHub 面板 / 跨 agent 看「谁在动哪些变更」（多活跃是变更隔离常态）。
   * 字段 snake_case + last_active ISO 规范化（_dumpIso），与 dump 契约风格对齐（backend pydantic 消费）。
   *
   * @param {string} cwd - 项目根目录（show 同参语义，非 specDir）
   * @returns {{project: string|null, active_changes: number, changes: Array<object>}}
   */
  overview(cwd) {
    const changes = this.pm.listChanges(cwd);
    const specDir = this.pm._getSpecDir(cwd);
    const changesRoot = join(specDir, 'changes');
    const list = [];
    for (const cn of changes) {
      const data = this.pm.read(cwd, cn);
      const dirMissing = _isGhostChange(changesRoot, cn);
      // thin 出身投影（2026-10-21-overview-thin-stage，对齐 2026-10-13-thin-sync-stage
      // 平台上行同款覆写）：本地行出生恒 'brainstorm'（thin 不走阶段机），总览按
      // flow-state tier 覆写展示值——否则面板把轻量变更渲染成 brainstorm 主管线。仅覆写
      // envelope 载荷，DB 行不动；listChanges 恒回 active 行（归档不进循环，sync 侧的
      // status 守卫在此天然满足）；flow-state 缺失/损坏 readFlowState→null、tier=thick
      // 一律按行值（fail-open 同 sync 口径）。
      let currentStage = data?.currentStage || null;
      if (currentStage && readFlowState(this.pm._changePath(cwd, cn))?.tier === 'thin') {
        currentStage = 'thin';
      }
      const entry = {
        name: cn,
        readable: !!data,
        ghost: dirMissing,
        current_stage: currentStage,
        stage_label: currentStage ? (STAGE_LABELS[currentStage] || currentStage) : null,
        last_active: this.pm._dumpIso(data?.lastActive) || null,
      };
      if (data) {
        // 各阶段状态 + 步骤计数（面板进度条数据源）；总计另出顶层 steps 汇总
        let stepsTotal = 0, stepsCompleted = 0;
        const stages = {};
        for (const st of VALID_STAGES) {
          const sd = data.stages?.[st];
          if (!sd) continue;
          const steps = Array.isArray(sd.steps) ? sd.steps : [];
          const completed = steps.filter(s => s.status === 'completed').length;
          stages[st] = { status: sd.status || 'pending', steps_total: steps.length, steps_completed: completed };
          stepsTotal += steps.length;
          stepsCompleted += completed;
        }
        entry.stages = stages;
        entry.steps = { total: stepsTotal, completed: stepsCompleted };
        // 滞留/疑似完成信号（与 show 汇总同源 _stallSignal，纯数据不带渲染建议文案）
        const stall = this._stallSignal(cwd, data, cn);
        if (stall) {
          entry.stall = { kind: stall.kind, days: this._daysSince(data.lastActive), text: stall.text };
        }
      }
      // 2026-12-25-sillyspec-progress-flow-fields：类型 / 编排角色 / 已升厚 / 仪式档位
      // （计算字段，纯读 fail-open；不改既有字段与人类渲染）。
      Object.assign(entry, overviewFlowMeta(this.pm._changePath(cwd, cn), join(specDir, '.runtime'), cn));
      list.push(entry);
    }
    const global = this.pm.readGlobal(cwd);
    return {
      project: global?.project || basename(cwd) || null,
      active_changes: changes.length,
      changes: list,
      // P2-2-① 未决同步冲突透出（2026-09-02 跨 agent 工单）：fs-only 扫描 .runtime/ 下
      // sync-conflict-*（进度冲突）与 spec-sync-conflict-*（spec 树冲突），前缀/字段与
      // sync.js listConflictFiles 同源（此处不 new SyncManager——progress 层不引网络依赖，
      // 损坏文件跳过不崩同 constraints）。有冲突时 show 汇总标红、--json envelope 升 warnings。
      pending_conflicts: this._listPendingConflicts(specDir),
    };
  }

  /** 未决同步冲突列表（overview 数据源；与 sync.js listConflictFiles 同前缀同字段，fs-only） */
  _listPendingConflicts(specDir) {
    const runtimeDir = join(specDir, '.runtime');
    // 2026-10-18 布局分层：冲突文件落 state/；根目录扫描保留旧布局兜底
    let files = [];
    for (const dir of [join(runtimeDir, 'state'), runtimeDir]) {
      try { files.push(...readdirSync(dir)); } catch { /* 可选层缺失跳过 */ }
    }
    const fileDir = (f) => (existsSync(join(runtimeDir, 'state', f)) ? join(runtimeDir, 'state') : runtimeDir)
    const conflicts = [];
    for (const f of files) {
      const isProgress = f.startsWith('sync-conflict-');
      if (!(isProgress || f.startsWith('spec-sync-conflict-')) || !f.endsWith('.json')) continue;
      let change = f.replace(/^spec-sync-conflict-|^sync-conflict-/, '').replace(/\.json$/, '');
      let createdAt = null;
      let kind = null;
      try {
        const cf = JSON.parse(readFileSync(join(fileDir(f), f), 'utf8'));
        change = cf.change || change;
        createdAt = cf.created_at || null;
        kind = typeof cf.kind === 'string' ? cf.kind : null;
      } catch { /* 损坏文件按文件名兜底，不崩 */ }
      // 2026-10-09-tombstone-conflict-root-fix FR-01：kind='tombstone' 优先透传
      // （归因记账新形态——daemon 摘要/前端据此区分墓碑冲突与版本冲突）；文件名
      // 前缀判定保留兜底（旧格式/损坏文件）。
      const type = kind === 'tombstone' ? 'tombstone'
        : isProgress ? 'progress' : 'spec-tree';
      conflicts.push({ change, created_at: createdAt, type });
    }
    return conflicts;
  }

  _showChange(cwd, changeName) {
    const data = this.pm.read(cwd, changeName);
    if (!data) {
      console.log(`❌ 未找到变更 ${changeName}`);
      return;
    }

    console.log('');
    console.log('  ═══════════════════════════════════════');
    console.log(`  变更:     ${changeName}`);
    console.log(`  项目:     ${data.project || '(未命名)'}`);
    console.log(`  当前阶段: ${STAGE_LABELS[data.currentStage] || data.currentStage || '(无)'}`);
    console.log(`  最近活跃: ${data.lastActive ? this._timeAgo(data.lastActive) : '未知'}`);
    console.log('  ═══════════════════════════════════════');
    console.log('');

    const statusIcons = { pending: '⬜', 'in-progress': '🔵', completed: '✅', failed: '❌', blocked: '🚫', waiting: '⏸️', revising: '🔧', stale: '⚠️' };

    for (const stage of VALID_STAGES) {
      const stageData = data.stages[stage] || emptyStage();
      const label = STAGE_LABELS[stage] || stage;
      const icon = statusIcons[stageData.status] || '⬜';
      const isCurrent = data.currentStage === stage ? ' ◀' : '';

      console.log(`  ${icon} ${label}${isCurrent}`);

      // Show revision info
      if (stageData.revision && stageData.revision > 0) {
        console.log(`    📋 revision: ${stageData.revision}${stageData.reopenedFromStep ? `, from step: ${stageData.reopenedFromStep}` : ''}`);
      }
      if (stageData.staleReason) {
        console.log(`    ⚠️ stale: ${stageData.staleReason}`);
        if (stage === 'archive') {
          console.log(`    📁 已有归档文件仍保留在磁盘上，但不再可信。`);
        }
      }

      if (stageData.steps && stageData.steps.length > 0) {
        for (const step of stageData.steps) {
          const si = statusIcons[step.status] || '○';
          const out = step.output ? ` — ${step.output.slice(0, 60)}` : '';
          const waitingTag = step.status === 'waiting' ? ' [WAITING]' : ''
          console.log(`    ${si} ${step.name}${out}${waitingTag}`);
          if (step.status === 'waiting') {
            if (step.waitReason) console.log(`       原因：${step.waitReason}`);
            if (step.waitOptions) console.log(`       选项：${(() => { try { const p = JSON.parse(step.waitOptions); return Array.isArray(p) ? p.join(', ') : step.waitOptions; } catch { return step.waitOptions; }})()}`);
            if (step.waitedAt) console.log(`       等待时间：${step.waitedAt}`);
          }
          // 已记录的历史回答（等待中/已完成步骤都可能累积多轮；续跑时由 outputStep 自动回放，
          // 此处摘要供人工排查「中断后哪些用户回答还在」）。每轮截断 120 字，全文在进度库 wait_answers。
          const rounds = _stepWaitRounds(step);
          if (rounds.length > 0) {
            console.log(`       历史回答（${rounds.length} 轮，续跑自动回放）：`);
            for (const r of rounds) {
              console.log(`         第${r.round}轮: ${r.answer.length > 120 ? r.answer.slice(0, 120) + '…' : r.answer}`);
            }
          }
        }
      }

      if (stageData.startedAt) {
        console.log(`    开始: ${new Date(stageData.startedAt).toLocaleString('zh-CN')}`);
      }
      if (stageData.completedAt) {
        console.log(`    完成: ${new Date(stageData.completedAt).toLocaleString('zh-CN')}`);
      }
    }

    // 批量进度
    if (data.batchProgress) {
      const batchLine = this.pm._renderBatchProgress(data.batchProgress);
      if (batchLine) {
        console.log('');
        console.log(`  ${batchLine}`);
      }
    }

    // ── 滞留/疑似完成信号（2026-08-30 用户反馈②）──
    const stall = this._stallSignal(cwd, data, changeName);
    if (stall) {
      console.log('');
      console.log(`  ⏳ ${stall.text}`);
      console.log(stall.kind === 'likely-complete'
        ? `     建议：${stall.command ? `${stall.command} 收口后走 archive，或 ` : ''}sillyspec doctor --align-execute-progress 对齐派生戳`
        : `     若已放弃：sillyspec change-delete --change ${changeName}（默认 dry-run）；若仍在推进请忽略`);
    }

    // ── Next 建议 ──
    const suggestion = this._getNextSuggestion(data);
    if (suggestion) {
      console.log('');
      console.log(`  💡 ${suggestion.text}`);
      if (suggestion.command) console.log(`     ${suggestion.command}`);
    }

    console.log('');
  }

  /**
   * 根据当前状态给出下一步建议
   * @param {object} data - progress data
   * @returns {{ text: string, command?: string }|null}
   */
  _getNextSuggestion(data) {
    // 建议命令携带 --change（坑 suggestion-command-missing-change，2026-08-21 实证）：
    // 多活跃变更仓 pm.read(cwd, null) 无法自动定位变更 → 照抄建议命令（不带 --change）执行
    // 报「未找到进度数据」，阶段完结后的 --wait 确认门也登记不上。progress 带 currentChange
    // 时附加；无（测试 fixture / 旧数据）保持裸命令（存量断言零回归）。
    const cc = data.currentChange ? ` --change ${data.currentChange}` : '';
    // 找到第一个 revising 阶段
    const revisingStage = STAGE_ORDER.find(s => data.stages[s]?.status === 'revising');
    if (revisingStage) {
      const sd = data.stages[revisingStage];
      return {
        text: `${STAGE_LABELS[revisingStage] || revisingStage} 正在修订中（revision ${sd.revision || 1}），请继续完成修订。`,
        command: `sillyspec run ${revisingStage}${cc}`,
      };
    }

    // 找到第一个 stale 阶段（上游已修，下游需要重建）
    const staleStage = STAGE_ORDER.find(s => data.stages[s]?.status === 'stale');
    if (staleStage) {
      const sd = data.stages[staleStage];
      return {
        text: `${STAGE_LABELS[staleStage] || staleStage} 已失效（${sd.staleReason || '上游修订'}），需要从第一步重建。`,
        command: `sillyspec run ${staleStage} --reopen --from-step 1${cc}`,
      };
    }

    // 找到第一个有 pending/waiting/failed 步骤的 in-progress 阶段
    // C14b：排除 scan（同下方主流程推荐循环）——scan 是 auxiliary，中途未完成时恒处
    // STAGE_ORDER 首位且 in-progress，会把「下一步」劫持为 scan，掩盖主流程真实待办。
    for (const s of STAGE_ORDER) {
      if (s === 'scan') continue
      const sd = data.stages[s];
      if (!sd) continue;
      if (sd.status === 'in-progress' && sd.steps) {
        // waiting 优先于 pending/failed：暂停等用户决策的阶段，下一步是 --continue --answer
        // 恢复（坑 archive-step3-wait-answer-hint-late：建议命令前置 --answer，而非泛泛的
        // 「继续执行」让 agent 撞 --done 报错才知道要 --answer）
        const waitIdx = sd.steps.findIndex(st => st.status === 'waiting');
        if (waitIdx !== -1) {
          const ws = sd.steps[waitIdx];
          return {
            text: `${STAGE_LABELS[s] || s} 进行中，Step ${waitIdx + 1}「${ws.name}」等待用户输入${ws.waitReason ? `（${ws.waitReason}）` : ''}，用 --answer 恢复。`,
            command: `sillyspec run ${s} --continue --answer "用户回答"${cc}`,
          };
        }
        // blocked（deps/review.json 门控阻断标记）也计入待办（坑 deps-gate-blocked-invisible）：
        // 漏计会让全局「下一步」建议跳过被阻断的阶段/步骤，误导 agent 去跑更后面的阶段。
        const hasPending = sd.steps.some(st => ['pending', 'waiting', 'failed', 'blocked'].includes(st.status));
        if (hasPending) {
          return {
            text: `${STAGE_LABELS[s] || s} 进行中，继续执行下一步。`,
            command: `sillyspec run ${s}${cc}`,
          };
        }
      }
    }

    // 找主流程里第一个「未完成且上游已就绪」的阶段，推荐它作为下一步。
    // 修两个缺陷（曾导致 brainstorm 完成后误推 archive）：
    //   ① 原 steps.length>0 要求：plan/execute 首次 run 前惰性未初始化(steps 空)被跳过；
    //   ② 原 upstream 把 pending 当就绪：archive 的上游 plan/execute 即便 pending 也算 ok。
    //   叠加 → 循环跳过未初始化的中间阶段，漏到 archive(steps 非空)误推，违反流程顺序。
    // 改为：不要求 steps(空=该开始了)；upstream 必须全 completed(pending 不算就绪)——
    // archive 只在 scan/brainstorm/plan/execute 全完成后才可能被推荐（verify 已退役）。
    for (const s of STAGE_ORDER) {
      if (s === 'scan') continue  // scan 是 auxiliary（按需显式跑），不作"下一步"推荐——否则未 completed 时恒处 STAGE_ORDER 首位且 upstream 空→恒就绪→误推 scan（回头路，与 complete.js brainstorm/quick 专属分支同类根因）。prompt-control-debt plan-c。
      const sd = data.stages[s];
      if (!sd) continue;
      if (sd.status === 'completed' || sd.status === 'skipped') continue;
      const idx = STAGE_ORDER.indexOf(s);
      const upstream = STAGE_ORDER.slice(0, idx).filter(us => us !== 'scan');  // scan(auxiliary)不算上游——否则 scan 未 completed 会阻塞所有主流程阶段，与上面跳过 scan 的迭代矛盾
      const upstreamOk = upstream.every(us => data.stages[us]?.status === 'completed');
      if (upstreamOk) {
        return {
          text: `可以开始 ${STAGE_LABELS[s] || s}。`,
          command: `sillyspec run ${s}${cc}`,
        };
      }
    }

    return null;
  }

  status(cwd, changeName = null) {
    this.show(cwd, changeName);
  }

  validate(cwd, changeName = null) {
    const data = this.pm.read(cwd, changeName);
    if (!data) { console.log('❌ 无法读取进度数据'); return false; }

    const errors = [];
    if (!data._version || !Number.isInteger(data._version) || data._version < 1) {
      errors.push(`_version 缺失或无效（期望正整数，实际为 ${JSON.stringify(data._version)}）`);
    }
    if (!data.stages || typeof data.stages !== 'object') errors.push('缺少 stages');
    if (!VALID_STAGES.every(s => data.stages[s])) errors.push('缺少阶段定义');

    if (errors.length === 0) { console.log('✅ 进度数据格式正确'); return true; }

    console.log(`⚠️  发现问题，尝试修复...`);
    let fixed = { ...data, stages: { ...data.stages } };
    let changed = false;
    if (!fixed.project) {
      fixed.project = basename(cwd);
      changed = true;
    }
    if (!fixed._version || !Number.isInteger(fixed._version) || fixed._version < 1) {
      fixed._version = CURRENT_VERSION;
      changed = true;
    }
    for (const s of VALID_STAGES) {
      if (!fixed.stages[s]) { fixed.stages[s] = emptyStage(); changed = true; }
    }
    if (changed) {
      this.pm._write(cwd, fixed);
      console.log('✅ 已修复');
    }

    return true;
  }

  /**
   * 重新打开已完成的阶段进入修订模式
   * - 不带 fromStep：只允许存在 pending/stale/waiting/failed 步骤时继续
   * - 带 fromStep：从该步骤起，当前及后续步骤标记 stale/pending
   * - 自动级联标记下游阶段为 stale
   *
   * @param {string} cwd
   * @param {string} stage - 要重开的阶段
   * @param {object} opts
   * @param {string|number} [opts.fromStep] - 步骤名或序号（1-based）
   * @param {string} [opts.changeName]
   * @returns {{ ok: boolean, error?: string }}
   */
  reopenStage(cwd, stage, opts = {}) {
    const { fromStep, changeName = null } = opts;

    const data = this.pm.read(cwd, changeName);
    if (!data) return { ok: false, error: '无法读取进度数据' };

    const stageData = data.stages[stage];
    if (!stageData) return { ok: false, error: `未知阶段: ${stage}` };

    const steps = stageData.steps || [];

    // 确定 fromStep 对应的 index
    let fromIdx = null;
    if (fromStep != null) {
      if (typeof fromStep === 'number' || /^\d+$/.test(String(fromStep))) {
        fromIdx = parseInt(String(fromStep), 10) - 1; // 1-based → 0-based
        if (fromIdx < 0 || fromIdx >= steps.length) {
          return { ok: false, error: `步骤序号超出范围: ${fromStep}（共 ${steps.length} 步）` };
        }
      } else {
        // 按名称匹配
        fromIdx = steps.findIndex(s => s.name === fromStep);
        if (fromIdx === -1) {
          return { ok: false, error: `步骤不存在: ${fromStep}` };
        }
      }
    }

    // 如果不带 fromStep，检查是否存在中断步骤
    if (fromIdx === null) {
      const hasInterrupted = steps.some(s =>
        ['pending', 'stale', 'waiting', 'failed'].includes(s.status)
      );
      if (!hasInterrupted) {
        return { ok: false, error: `阶段 ${stage} 所有步骤均已完成，请使用 --from-step 指定从哪一步开始修订` };
      }
      // 找到第一个中断步骤
      fromIdx = steps.findIndex(s =>
        ['pending', 'stale', 'waiting', 'failed'].includes(s.status)
      );
    }

    // 执行重开操作
    // 重开轮次同步失效（task-05）：execute 自身重开或级联把已完成 execute 置 stale 时，先持 master 锁
    // 将子包 master-ownership.json 置 invalidated（事务外同步调用；写失败 fail-closed 保持原进度）。
    {
      let _cnReopen = changeName;
      if (!_cnReopen) {
        try { const _cs = this.pm.listChanges(cwd); if (_cs.length === 1) _cnReopen = _cs[0]; } catch { _cnReopen = null; }
      }
      if (_cnReopen) {
        const _downstreamForReopen = this._getDownstreamStages(stage);
        const _execWasCompleted = data.stages?.execute?.status === 'completed';
        try {
          let _sb = null;
          try { _sb = typeof this.pm._getSpecDir === 'function' ? this.pm._getSpecDir(cwd) : join(cwd, '.sillyspec'); } catch { _sb = join(cwd, '.sillyspec'); }
          const _inv = invalidateReopenedRound({ cwd, specBase: _sb, changeName: _cnReopen, reopenStageName: stage, executeCompletedBefore: _execWasCompleted, downstreamStages: _downstreamForReopen });
          if (_inv.changed) console.log(`🔁 子包重开：master-ownership.json 轮次已置 invalidated（旧 deliveryRoundId 失效，重达标签发新轮次）`);
        } catch (e) {
          console.error(`❌ reopen 轮次失效写入失败（${e.code || e.message}）：${e.message || e}——fail-closed 保持原进度，请修复后重试`);
          return { ok: false, error: `master_round_invalidate_failed:${e.code || e.message}` };
        }
      }
    }
    const newRevision = (stageData.revision || 0) + 1;
    const fromStepName = steps[fromIdx].name;
    // ISO（落库字段）：toLocaleString('zh-CN') 的 '/' 在字符串 MAX 中恒大于 ISO 的 '-'，污染
    // getLatestActivityAt 等取最大值比较与平台 pydantic 解析（2026-09-11 审查）
    const now = new Date().toISOString();

    // 更新步骤状态：fromStep 之前的保持 completed，fromStep 变 pending，之后的变 stale
    for (let i = 0; i < steps.length; i++) {
      if (i === fromIdx) {
        steps[i].status = 'pending';
        steps[i].completedAt = null;
        steps[i].output = null;
      } else if (i > fromIdx) {
        steps[i].status = 'stale';
        steps[i].completedAt = null;
      }
      // i < fromIdx: 保持原状（completed）
    }

    stageData.status = 'revising';
    stageData.completedAt = null;
    stageData.revision = newRevision;
    stageData.reopenedFromStep = `${fromIdx + 1}: ${fromStepName}`; // 存 "index: name" 格式
    stageData.reopenedAt = now;
    // Reopen 轮次锚（2026-12-15-autotick-change-attribution D-003@v1 / 用户约束 1）：reopen 时点 HEAD
    // 落 stages.reopen_head 列（progress.js read 映射 + UPSERT 读写——stages 表固定列，只给 stageData
    // 加属性不落库）。execute 自动代勾以 reopen_head..HEAD 为窗口，旧轮次提交不进新轮次；非 git 仓 /
    // git 失败 → null（已 reopen 变更锚缺失 → 代勾 fail-closed 停止 + 诊断，不降级到更早基线）。
    const _reopenHead = gitQuiet(cwd, ['rev-parse', 'HEAD']);
    stageData.reopenHead = (_reopenHead && String(_reopenHead).trim()) || null;
    stageData.steps = steps;

    data.lastActive = now;
    data.currentStage = stage;

    this.pm._write(cwd, data, changeName);

    // 级联标记下游阶段为 stale
    const downstreamStages = this._getDownstreamStages(stage);
    if (downstreamStages.length > 0) {
      const data2 = this.pm.read(cwd, changeName); // 重新读取以获取最新状态
      if (data2) {
        for (const ds of downstreamStages) {
          if (data2.stages[ds] && data2.stages[ds].status === 'completed') {
            data2.stages[ds].status = 'stale';
            data2.stages[ds].staleReason = `上游阶段 ${stage} 已修订 (revision ${newRevision})`;
            data2.stages[ds].completedAt = null;
          }
        }
        this.pm._write(cwd, data2, changeName);
      }
    }

    return { ok: true, revision: newRevision, fromStep: fromStepName };
  }

  /**
   * 获取指定阶段的下游主流程阶段列表
   * @param {string} stage
   * @returns {string[]}
   */
  _getDownstreamStages(stage) {
    const idx = MAIN_FLOW_ORDER.indexOf(stage);
    if (idx === -1) return [];
    return MAIN_FLOW_ORDER.slice(idx + 1);
  }

  reset(cwd, stage, changeName = null) {
    // Wave 7 对抗审查 P2-1：冻结子包（父归档且已纳入正式联合结论）禁止经 progress reset 重置非 archive 阶段或整体进度——零状态写入
    {
      let _cnRz = changeName;
      if (!_cnRz) { try { const _cs = this.pm.listChanges(cwd); if (_cs.length === 1) _cnRz = _cs[0]; } catch { _cnRz = null; } }
      if (_cnRz && stage !== 'archive') {
        let _sbRz = null;
        try { _sbRz = typeof this.pm._getSpecDir === 'function' ? this.pm._getSpecDir(cwd) : join(cwd, '.sillyspec'); } catch { _sbRz = join(cwd, '.sillyspec'); }
        const g = childDeliveryTerminalGuard(_sbRz, _cnRz);
        if (g.frozen) { console.error(`❌ progress reset 被拒绝（${g.code}）：${g.message}`); process.exitCode = 1; return; }
      }
    }
    if (stage) {
      const data = this.pm.read(cwd, changeName);
      if (!data) { console.log('❌ 无法读取进度数据'); return; }
      if (!data.stages[stage]) { console.log(`❌ 未知阶段: ${stage}`); return; }
      // 破坏性预览：reset 不可逆地清空该阶段所有步骤（含已完成），先告诉 agent 丢了什么。
      const sd = data.stages[stage];
      const steps = sd.steps || [];
      const doneCount = steps.filter(s => s.status === 'completed').length;
      console.warn(`⚠️  即将重置阶段「${stage}」：丢弃 ${steps.length} 个步骤（其中 ${doneCount} 个已完成，revision ${sd.revision || 0}）。此操作不可逆。`);
      data.stages[stage] = emptyStage();
      data.lastActive = new Date().toLocaleString('zh-CN',{hour12:false});
      this.pm._write(cwd, data);
      console.log(`✅ 已重置阶段: ${stage}`);
    } else {
      // 重置所有变更或指定变更
      if (changeName) {
        console.warn(`⚠️  即将重置变更「${changeName}」的全部进度（所有阶段的 steps + stage 状态，产物文件不动）。此操作不可逆。`);
        // SQL: 删除该变更的所有 stages 和 steps 数据
        const db = this.pm._ensureDB(cwd);
        db.transaction(() => {
          const sqlDb = db.getDb();
          const changeRow = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(changeName);
          if (changeRow !== undefined) {
            const changeId = changeRow.id;
            sqlDb.prepare('DELETE FROM steps WHERE stage_id IN (SELECT id FROM stages WHERE change_id = ?)').run(changeId);
            sqlDb.prepare('DELETE FROM stages WHERE change_id = ?').run(changeId);
            // 重新插入所有阶段（注意：上方已 DELETE stages，无需再 UPDATE）
            for (const s of VALID_STAGES) {
              sqlDb.prepare(`INSERT OR IGNORE INTO stages (change_id, stage, status) VALUES (?, ?, 'pending')`).run(changeId, s);
            }
            // 本地脏度（D-013 / task-04）：重置该变更全部进度是本地推进
            this.pm._touchLocalModified(cwd, changeName);
          }
        });
        console.log(`✅ 已重置变更 ${changeName} 的进度`);
      } else {
        const changes = this.pm.listChanges(cwd);
        console.warn(`⚠️  即将重置【所有 ${changes.length} 个变更】的进度（仅 stage 状态，产物文件不动）。此操作不可逆且范围最大。`);
        const db = this.pm._ensureDB(cwd);
        db.transaction(() => {
          const sqlDb = db.getDb();
          for (const cn of changes) {
            const changeRow = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(cn);
            if (changeRow !== undefined) {
              const changeId = changeRow.id;
              sqlDb.prepare('DELETE FROM steps WHERE stage_id IN (SELECT id FROM stages WHERE change_id = ?)').run(changeId);
              sqlDb.prepare(`UPDATE stages SET status = 'pending', started_at = NULL, completed_at = NULL WHERE change_id = ?`).run(changeId);
              // 本地脏度（D-013 / task-04）：重置进度是本地推进
              this.pm._touchLocalModified(cwd, cn);
            }
          }
        });
        console.log('✅ 已重置所有变更的进度');
      }
    }
  }

  /**
   * 滞留信号检测（2026-08-30 用户反馈②：7 个「代码全落地但流程没收口」的变更挂 38 天
   * 无人发现——progress 视图缺中期滞留提示）。两类信号（advisory，只打印提示行不阻断）：
   *   - likely-complete：tasks.md 全勾但 execute 阶段未完成（不限天数——全勾未收口本身
   *     即异常态；判据与 doctor D5 execute-progress-plan-mismatch 同源，但 D5 藏在
   *     doctor --json 里，日常 progress show 看不见）
   *   - stalled：流程未收口（archive 未完成）且 last_active 超 STALL_WARN_DAYS 天无活跃
   * 流程已收口（archive completed / currentStage=archive）不提示。
   * @returns {{kind:'likely-complete'|'stalled', text:string, command?:string}|null}
   */
  _stallSignal(cwd, data, changeName) {
    if (!data || !data.stages) return null;
    if (data.stages.archive?.status === 'completed' || data.currentStage === 'archive') return null;
    const stageLabel = STAGE_LABELS[data.currentStage] || data.currentStage || '(无)';
    // ① 实现疑似完成：tasks 全勾 + execute 未完成（回 archive 收口的前置是 execute 收口）
    if (data.stages.execute?.status !== 'completed') {
      let plan = null;
      try {
        plan = this.pm.readPlanCheckboxStatus(join(this.pm._getSpecDir(cwd), 'changes', changeName));
      } catch { plan = null; }
      if (plan && plan.total > 0 && plan.checked >= plan.total) {
        return {
          kind: 'likely-complete',
          text: `实现疑似完成未收口：tasks ${plan.checked}/${plan.total} 全勾，但流程停在「${stageLabel}」（execute 阶段 ${data.stages.execute?.status || '未开始'}）`,
          // execute 阶段才建议 run execute 收口；更早阶段（brainstorm/plan）tasks 全勾属
          // 数据异常态，只提示事实 + doctor 对齐备选，不给当前状态下不可执行的命令
          command: data.currentStage === 'execute'
            ? `sillyspec run execute${data.currentChange ? ` --change ${data.currentChange}` : ''}`
            : null,
        };
      }
    }
    // ② 滞留：超 N 天无活跃
    const days = this._daysSince(data.lastActive);
    if (days !== null && days >= STALL_WARN_DAYS) {
      return {
        kind: 'stalled',
        text: `滞留：已 ${days} 天无活跃，流程停在「${stageLabel}」未收口`,
      };
    }
    return null;
  }

  /** last_active 距今天数（向下取整）；解析失败 → null（不提示，宁漏勿误报） */
  _daysSince(dateStr) {
    const ts = _parseFlexibleTs(dateStr);
    if (ts === null) return null;
    return Math.floor((Date.now() - ts) / 86400000);
  }

  _timeAgo(dateStr) {
    const ts = _parseFlexibleTs(dateStr);
    if (ts === null) return dateStr || '未知';
    // 档位换算委托 datetime.timeAgo（单源）；zh-CN 旧格式容错解析与失败回退留在调用方
    // ——是对本模块存量 lastActive 数据的展示职责（2026-10-06-datetime-timeago 收敛）。
    return timeAgo(ts);
  }
}

/**
 * 变更类型 / 编排角色 / 已升厚 / 仪式档位 计算字段（2026-12-25-sillyspec-progress-flow-fields）。
 *
 * 纯读 fail-open（缺件 / 坏 YAML / 坏 JSON / 非法 tier 一律回落缺省值，绝不抛）；
 * 口径与平台 side（backend resolve_flow_kind / resolve_master_role）一致：
 *   - flow_kind：flow-state 存在且 mode==='micro' 且无 escalated_from_micro → 'micro'；
 *     flow-state 存在其他情形（thin/thick/legacy_fallback/escalated_from_micro）→ 'thin'；
 *     无/坏 flow-state → 'full'。
 *   - master_role：变更目录有 master-ownership.json → 'child'；有 master.json → 'parent'；
 *     均无 → null（子包凭据优先，与平台同口径）。
 *   - flow_upgraded：tier==='thick' 或 legacy_fallback===true 或含 escalated_from_micro。
 *   - ceremony_tier：读 <runtimeRoot>/state/ceremony-tier-<name>.json（旧布局 <runtimeRoot>/
 *     ceremony-tier-<name>.json 回退），tier 仅 S0~S3 合法，components 仅取
 *     blast/span/friction 字符串 → { tier, components? } | null。
 *
 * @param {string} changeDir - 变更目录绝对路径
 * @param {string} runtimeRoot - .sillyspec/.runtime 绝对路径
 * @param {string} changeName - 变更名
 * @returns {{flow_kind: 'micro'|'thin'|'full', master_role: 'parent'|'child'|null, flow_upgraded: boolean, ceremony_tier: {tier: string, components?: Record<string,string>}|null}}
 */
export function overviewFlowMeta(changeDir, runtimeRoot, changeName) {
  const meta = { flow_kind: 'full', master_role: null, flow_upgraded: false, ceremony_tier: null };
  try {
    if (existsSync(join(changeDir, 'master-ownership.json'))) meta.master_role = 'child';
    else if (existsSync(join(changeDir, 'master.json'))) meta.master_role = 'parent';
  } catch { /* fail-open */ }
  let st = null;
  try { st = readFlowState(changeDir); } catch { st = null; }
  if (st && typeof st === 'object') {
    const escalated = Object.prototype.hasOwnProperty.call(st, 'escalated_from_micro');
    meta.flow_kind = st.mode === 'micro' && !escalated ? 'micro' : 'thin';
    meta.flow_upgraded = st.tier === 'thick' || st.legacy_fallback === true || escalated;
  }
  try {
    const statePath = join(runtimeRoot, 'state', `ceremony-tier-${changeName}.json`);
    const legacyPath = join(runtimeRoot, `ceremony-tier-${changeName}.json`);
    const filePath = existsSync(statePath) ? statePath : legacyPath;
    if (existsSync(filePath)) {
      const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      const tier = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed.tier : null;
      if (tier === 'S0' || tier === 'S1' || tier === 'S2' || tier === 'S3') {
        const entryTier = { tier };
        const rawComp = parsed.components;
        if (rawComp && typeof rawComp === 'object' && !Array.isArray(rawComp)) {
          const components = {};
          for (const k of ['blast', 'span', 'friction']) {
            if (typeof rawComp[k] === 'string') components[k] = rawComp[k];
          }
          if (Object.keys(components).length > 0) entryTier.components = components;
        }
        meta.ceremony_tier = entryTier;
      }
    }
  } catch { /* fail-open */ }
  return meta;
}

