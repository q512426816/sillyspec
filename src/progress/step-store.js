// W6 Step9c: 阶段/步骤/批量进度管理（stages + steps + batch_progress 表）。
// 从 src/progress.js 单体 ProgressManager 抽出。持有 pm 引用（构造注入），调 pm._ensureDB /
// pm.listChanges / pm._validateStageArtifacts / pm._appendAuditLog / pm.read（persistence-core
// + 其他组 delegate 留 facade）。纯 SQL + 常量，无 fs/path 依赖。
import { VALID_STAGES, STAGE_LABELS } from './shared.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspectMaster, checkAdmission, childDeliveryTerminalGuard } from '../master-status.js';
import { identifyManagedRelation } from '../master-manifest.js';

/**
 * 纯同步只读统一进度准入（task-05 / D-002@v1）：识别受管子包（master-ownership.json）与
 * 关联父包（master.json/approvals），调用 master-status inspectMaster/checkAdmission。
 * 受管子包与关联父包的 execute 禁止经 progress update-step / complete-stage 旁路标完成
 * （--force 不豁免；内部崩溃补盖走 masterVerified 显式核验通道）；普通单变更零回归。
 * 无 await、无写盘、不持锁；严禁在 db.transaction 内调用（调用点均在事务外）。
 */
export function assertProgressAdmission({ cwd, specBase: sbArg = null, changeName, stageName, attemptComplete = false, masterVerified = false } = {}) {
  const specBase = sbArg || join(cwd || process.cwd(), '.sillyspec');
  if (!changeName) return { managed: false, allowed: true, reasons: [], next: '' };
  const changeDir = join(specBase, 'changes', changeName);
  const ownPath = join(changeDir, 'master-ownership.json');
  let managed = false;
  let own = null;
  let parentId = changeName;
  let childId = null;
  let project = null;
  // task-09 / D-009@v1：受管关系识别唯一来源；角色混用（父包证据 + 本目录归属并存）fail-closed，不得因归属在场走子包分支（对抗审查 P0-A）
  let rel;
  try { rel = identifyManagedRelation({ specBase, parentId: changeName, changeDir }); } catch (e) {
    return { managed: true, allowed: false, reasons: [`master_defect:${(e && e.code) || 'corrupted'}`], next: `受管关系识别异常（${e && e.message ? e.message : e}）——fail-closed` };
  }
  if (rel.code === 'not_managed') return { managed: false, allowed: true, reasons: [], next: '' };
  if (rel.code === 'mixed_role') return { managed: true, allowed: false, reasons: ['master_defect:mixed_role'], next: rel.message };
  managed = true;
  if (rel.kind === 'child') {
    const rec = rel.childOwnership.record;
    if (!rec || typeof rec !== 'object' || !rec.parentId || !rec.childId) {
      const why = rel.childOwnership.state === 'unreadable' ? 'ownership_unreadable' : (/invalid_json|invalid_schema/.test(String(rel.childOwnership.reason)) ? 'ownership_corrupted' : 'ownership_invalid');
      return { managed: true, allowed: false, reasons: [why], next: `子包归属凭据字段不全/损坏（${rel.childOwnership.reason || ''}）：${ownPath}——fail-closed` };
    }
    own = rec;
    parentId = own.parentId;
    childId = own.childId;
    project = own.project || null;
    // Wave 7 / D-014@v1：父包归档且本子包已纳入其正式联合结论 → 交付终态冻结：brainstorm/plan/execute 的 update-step / complete-stage
    // （含 --force）与崩溃补盖一律拒绝（零状态写入）；archive 阶段照常放行（父归档后子包继续正常归档）
    if (stageName !== 'archive') {
      const g = childDeliveryTerminalGuard(specBase, changeName);
      if (g.frozen) return { managed: true, allowed: false, reasons: [g.code], next: g.message };
    }
  }
  if (masterVerified) return { managed: true, allowed: true, reasons: [], next: '内部崩溃补盖已核验正式收口依据', verified: true };
  if (stageName === 'execute' && attemptComplete) {
    const who = childId ? `受管子包「${changeName}」` : `关联父包「${changeName}」`;
    return {
      managed: true, allowed: false,
      reasons: ['managed_execute_bypass_denied'],
      next: `${who}的 execute 阶段禁止经 progress update-step / complete-stage 旁路标记完成（--force 不豁免）——请回 sillyspec run execute --done 走正式门禁${childId ? '与 deliveryRoundId 签发' : '与 acceptJoint 联合验收'}`,
    };
  }
  const summary = inspectMaster(parentId, null, { specBase, cwd, project });
  const action = childId ? (stageName === 'execute' ? 'child-deliver' : 'child-step') : 'parent-step';
  const adm = checkAdmission(summary, action, { changeDir: summary.changeDir, childId, phase: stageName, enforceSkeletonGate: true });
  if (!adm.allowed) return { managed: true, allowed: false, reasons: adm.reasons, next: adm.next };
  return { managed: true, allowed: true, reasons: [], next: '' };
}

// step 状态白名单（仅 updateStep 用，本地化）
const VALID_STATUSES = ['pending', 'in-progress', 'completed', 'failed', 'blocked', 'waiting', 'stale'];

export class StepStore {
  constructor(pm) {
    this.pm = pm;
  }

  setStage(cwd, stage, changeName = null) {
    if (!VALID_STAGES.includes(stage)) {
      console.log(`❌ 未知阶段: ${stage}，可选: ${VALID_STAGES.join(', ')}`);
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

    let changeFound = false;
    db.transaction(() => {
      const sqlDb = db.getDb();
      // 确保 change 存在
      const changeRow = sqlDb.prepare('SELECT id, current_stage FROM changes WHERE name = ?').get(cn);
      if (changeRow === undefined) return;

      changeFound = true;
      const changeId = changeRow.id;

      // UPDATE changes.current_stage + last_active
      sqlDb.prepare('UPDATE changes SET current_stage = ?, last_active = ?, revision = COALESCE(revision, 0) + 1 WHERE name = ?').run(stage, now, cn);

      // 确保 stages 行存在（INSERT OR IGNORE）
      sqlDb.prepare(`INSERT OR IGNORE INTO stages (change_id, stage, status) VALUES (?, ?, 'pending')`).run(changeId, stage);

      // UPDATE stages.status 为 in-progress（仅当仍为 pending 时）
      sqlDb.prepare("UPDATE stages SET status = 'in-progress', started_at = ? WHERE change_id = ? AND stage = ? AND status = 'pending'").run(now, changeId, stage);

      // 本地脏度（D-013 / task-04）：切换阶段是本地推进
      this.pm._touchLocalModified(cwd, cn, now);
    });

    if (!changeFound) {
      // 历史教训：变更名打错/cwd 漂移命中错误 spec 时，事务内静默 return，
      // 但旧代码此处仍无条件打「✅ 已设为」→ 假成功（agent 以为生效，实际什么都没做）。
      console.log(`❌ 变更「${cn}」不存在，未设置阶段。检查变更名拼写，或 sillyspec status 查看活跃变更；cwd 漂移时回项目根或加 --spec-dir。`);
      return;
    }

    // read() 已改为 SQL，直接通过 SQL 查询即可，无需 _write
    console.log(`✅ 当前阶段已设为: ${STAGE_LABELS[stage] || stage}（变更 ${cn}）`);
  }

  addStep(cwd, stage, stepName, changeName = null) {
    if (!stepName) { console.log('❌ 请指定步骤名称'); return; }

    const db = this.pm._ensureDB(cwd);

    // 获取变更名
    let cn = changeName;
    if (!cn) {
      const changes = this.pm.listChanges(cwd);
      if (changes.length === 1) cn = changes[0];
      if (!cn) { console.log('❌ 无法确定当前变更，请指定 --change <name>'); return; }
    }

    // 查找 stage_id
    const sqlDb = db.getDb();
    const stageRow = sqlDb.prepare(
      'SELECT s.id FROM stages s JOIN changes c ON s.change_id = c.id WHERE c.name = ? AND s.stage = ?'
    ).get(cn, stage);
    if (stageRow === undefined) {
      // stages 行不存在，静默跳过
      console.log(`ℹ️  阶段 ${stage} 不存在`);
      return;
    }
    const stageId = stageRow.id;

    // 重复步骤名检查 + INSERT 同事务（2026-08-21 审查 BUG-8）：查重在事务外时，
    // 并发 add-step 同名可双双通过检查双插（steps 无 UNIQUE 约束），另一份 status 后续被 _write 覆盖丢失
    let dupFound = false;
    db.transaction(() => {
      const tDb = db.getDb();
      const dupRow = tDb.prepare('SELECT id FROM steps WHERE stage_id = ? AND name = ?').get(stageId, stepName);
      if (dupRow !== undefined) {
        dupFound = true;
        return;
      }
      tDb.prepare(
        `INSERT INTO steps (stage_id, name, ordering, status)
         VALUES (?, ?, (SELECT COALESCE(MAX(ordering), 0) + 1 FROM steps WHERE stage_id = ?), 'pending')`
      ).run(stageId, stepName, stageId);
      tDb.prepare('UPDATE changes SET last_active = ?, revision = COALESCE(revision, 0) + 1 WHERE name = ?').run(new Date().toISOString(), cn);
      // 本地脏度（D-013 / task-04）：添加步骤是本地推进
      this.pm._touchLocalModified(cwd, cn);
    });
    if (dupFound) {
      console.log(`ℹ️  步骤 "${stepName}" 已存在于 ${stage}`);
      return;
    }

    console.log(`✅ 已添加步骤: ${stage}/${stepName}`);
  }

  updateStep(cwd, stage, stepName, options = {}, changeName = null) {
    const { status, output } = options;
    if (!stepName) { console.log('❌ 请指定步骤名称'); return; }

    const db = this.pm._ensureDB(cwd);

    // 获取变更名
    let cn = changeName;
    if (!cn) {
      const changes = this.pm.listChanges(cwd);
      if (changes.length === 1) cn = changes[0];
      if (!cn) { console.log('❌ 无法确定当前变更，请指定 --change <name>'); return; }
    }

    // 状态校验
    if (status && !VALID_STATUSES.includes(status)) {
      console.log(`❌ 无效状态: ${status}，可选: ${VALID_STATUSES.join(', ')}`);
      return;
    }

    // 统一进度准入（纯同步只读，db.transaction 之外；--force 不豁免受管 execute 旁路拒绝）
    {
      let _sb = null;
      try { _sb = typeof this.pm._getSpecDir === 'function' ? this.pm._getSpecDir(cwd) : join(cwd, '.sillyspec'); } catch { _sb = join(cwd, '.sillyspec'); }
      const _adm = assertProgressAdmission({ cwd, specBase: _sb, changeName: cn, stageName: stage, attemptComplete: status === 'completed' });
      if (!_adm.allowed) {
        console.error(`❌ progress update-step 被拒绝（${(_adm.reasons || []).join('、')}）：${_adm.next || '关联准入未满足'}`);
        return;
      }
    }

    // UPDATE steps（id 查找收进同一事务：事务外查询拿到的 id，可能在 UPDATE 前被他进程 _write 的
    // steps DELETE+重插换成新自增 id——UPDATE 命中 0 行静默丢写且照常打印成功，2026-09-11 审查 P1）
    let stageCompletionCandidateId = null;
    let stepFound = false;
    db.transaction(() => {
      const tDb = db.getDb();
      const stepRow = tDb.prepare(
        `SELECT st.id FROM steps st
         JOIN stages sg ON st.stage_id = sg.id
         JOIN changes c ON sg.change_id = c.id
         WHERE c.name = ? AND sg.stage = ? AND st.name = ?`
      ).get(cn, stage, stepName);
      if (stepRow === undefined) return;
      stepFound = true;
      const stepId = stepRow.id;
      const now = new Date().toISOString();
      if (status) {
        tDb.prepare('UPDATE steps SET status = ?, completed_at = ? WHERE id = ? AND name = ?').run(status, status === 'completed' ? now : null, stepId, stepName);
      }
      if (output !== undefined) {
        tDb.prepare('UPDATE steps SET output = ? WHERE id = ? AND name = ?').run(output, stepId, stepName);
      }

      // 自动完成检测：同 stage_id 下所有 steps 都 completed 时，候选标记 stage completed
      // （实际标记延后到事务外，先过产物校验门，防止 update-step 成为绕过 validator 的后门）
      if (status === 'completed') {
        // 获取 stage_id
        const stRow = tDb.prepare('SELECT stage_id FROM steps WHERE id = ?').get(stepId);
        if (stRow !== undefined) {
          const stId = stRow.stage_id;
          const pendingRow = tDb.prepare("SELECT COUNT(*) AS cnt FROM steps WHERE stage_id = ? AND status NOT IN ('completed','skipped')").get(stId);
          if (pendingRow.cnt === 0) {
            stageCompletionCandidateId = stId;
          }
        }
      }

      tDb.prepare('UPDATE changes SET last_active = ?, revision = COALESCE(revision, 0) + 1 WHERE name = ?').run(now, cn);
      // 本地脏度（D-013 / task-04）：更新步骤是本地推进
      this.pm._touchLocalModified(cwd, cn, now);
    });

    if (!stepFound) {
      console.log(`❌ 步骤不存在: ${stage}/${stepName}`);
      return;
    }

    if (stageCompletionCandidateId !== null) {
      // Wave 7 对抗审查 P2-C（P2-5 同类旁路）：受管父/子包的 archive 阶段禁止经 update-step 全步完成旁路自动标 completed（DB-only 假终态）——
      // 真实 run archive 链在标记前已移目录并注销（此时 changes/<name>/ 已不在、识别为 not_managed 放行）；目录仍在即旁路，fail-closed
      if (stage === 'archive') {
        let _sbAc = null;
        try { _sbAc = typeof this.pm._getSpecDir === 'function' ? this.pm._getSpecDir(cwd) : join(cwd, '.sillyspec'); } catch { _sbAc = join(cwd, '.sillyspec'); }
        let _relAc = null;
        try { _relAc = identifyManagedRelation({ specBase: _sbAc, parentId: cn }); } catch { _relAc = null; }
        if (!_relAc || _relAc.code !== 'not_managed') {
          console.error(`❌ 阶段 ${stage} 不标记 completed：受管${_relAc && _relAc.kind === 'child' ? '子包' : '父包'}「${cn}」的 archive 阶段禁止经 progress update-step 旁路标记完成——目录移动/注销/联合证据重验只走 sillyspec run archive --change ${cn}`);
          process.exitCode = 1;
          return;
        }
      }
      const { force = false } = options;
      const validation = this.pm._validateStageArtifacts(cwd, stage, cn);
      if (!validation.ok && !force) {
        console.error(`⚠️  阶段 ${stage} 所有步骤已完成，但产物校验未通过，阶段不标记为 completed：`);
        for (const err of validation.errors) console.error(`   - ${err}`);
        // 出路提示常放在 warnings（如「写明不改理由即可豁免」），阻断时必须一并打出，
        // 否则 agent 只看到症状看不到怎么过（驾驭问题根因：hint 在 warning、出口只打 error）。
        for (const warn of (validation.warnings || [])) console.error(`   · ${warn}`);
        console.error(`   请修复产物后走正常流程 sillyspec run ${stage} --done，或使用 --force（将记录审计日志）。`);
      } else {
        if (!validation.ok && force) {
          console.warn(`⚠️  --force 强制标记阶段 ${stage} completed（校验未通过，已记录审计日志）`);
          this.pm._appendAuditLog(cwd, {
            action: 'update-step --force (stage auto-complete)',
            stage,
            change: cn,
            validationErrors: validation.errors,
          });
        }
        let stageMarkedCompleted = false;
        db.transaction(() => {
          const tDb = db.getDb();
          // 提交前复查：validator 窗口（execute 校验可 spawn git 最长 15s+）内他进程 addStep 新增
          // pending 步或 reset 本阶段——按候选 id 盲写会把未完成阶段错标 completed（2026-09-11 审查）
          const recheck = tDb.prepare("SELECT COUNT(*) AS cnt FROM steps WHERE stage_id = ? AND status NOT IN ('completed','skipped')").get(stageCompletionCandidateId);
          if (recheck.cnt === 0) {
            tDb.prepare(`UPDATE stages SET status = 'completed', completed_at = ? WHERE id = ?`).run(new Date().toISOString(), stageCompletionCandidateId);
            stageMarkedCompleted = true;
          }
        });
        if (stageMarkedCompleted) {
          console.log(`✅ 阶段 ${stage} 所有步骤已完成，阶段已标记为 completed`);
        } else {
          console.log(`ℹ️  阶段 ${stage} 在校验窗口内出现新的未完成步骤，本次不标记 completed`);
        }
      }
    }

    console.log(`✅ 步骤已更新: ${stage}/${stepName} → ${status || '（仅更新 output）'}`);
  }

  updateBatchProgress(cwd, batchData, changeName = null) {
    const cn = changeName || null;

    const db = this.pm._ensureDB(cwd);
    db.transaction(() => {
      const sqlDb = db.getDb();
      // 获取 change_id
      let changeId = null;
      if (cn) {
        const row = sqlDb.prepare('SELECT id FROM changes WHERE name = ?').get(cn);
        if (row !== undefined) changeId = row.id;
      }
      if (!changeId) {
        // 尝试从唯一活跃变更获取
        const rows = sqlDb.prepare("SELECT id FROM changes WHERE status = 'active'").all();
        if (rows.length === 1) changeId = rows[0].id;
      }
      if (!changeId) return;

      sqlDb.prepare(
        `INSERT INTO batch_progress (change_id, total, completed, failed, skipped)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(change_id) DO UPDATE SET
           total = excluded.total,
           completed = excluded.completed,
           failed = excluded.failed,
           skipped = excluded.skipped`
      ).run(changeId, batchData.total || 0, batchData.completed || 0, batchData.failed || 0, batchData.skipped || 0);
      // 本地脏度（D-013 / task-04）：批量进度更新是本地推进
      const nameRow = sqlDb.prepare('SELECT name FROM changes WHERE id = ?').get(changeId);
      if (nameRow) this.pm._touchLocalModified(cwd, nameRow.name);
    });
  }

  readBatchProgress(cwd, changeName = null) {
    const data = this.pm.read(cwd, changeName);
    return data?.batchProgress || null;
  }

  _renderBatchProgress(batchProgress) {
    if (!batchProgress || !batchProgress.total) return null;
    const { total, completed = 0, failed = 0, skipped = 0 } = batchProgress;
    const barLen = 20;
    const filled = Math.round((completed / total) * barLen);
    const bar = '█'.repeat(filled) + '░'.repeat(barLen - filled);
    const parts = [];
    if (failed > 0) parts.push(`${failed} 失败`);
    if (skipped > 0) parts.push(`${skipped} 跳过`);
    const suffix = parts.length ? ` (${parts.join(', ')})` : '';
    return `📊 批量进度: ${bar} ${completed}/${total}${suffix}`;
  }
}

