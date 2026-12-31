/**
 * Machine Interface v1 — 机器接口层（SillyHub driver 模式地基）
 *
 * 把 SillySpec 既有的门控与事实核验从「埋在 run <stage> --done 人类可读输出流里」
 * 抽象成可被程序化消费的统一 JSON envelope + 退出码契约。
 *
 * 设计原则（见 change 2026-07-09-machine-interface-v1 design.md §2/§3）：
 *   - 方案 B：独立模块单点封装，不污染既有 run/progress 输出
 *   - 只聚合不新增校验：复用 stage-contract / task-review / verify-postcheck 既有策略引擎
 *   - 只读语义边界（D-002@v1）：只调 ProgressManager 读路径，不写 sillyspec.db
 *   - stdout 纯 JSON（D-005@v1）：--json 模式下由 CLI 层（src/index.js 的 withJsonOutput）
 *     在调用 runGate/runDerive 期间劫持 console.log 到 stderr，防被调模块污染机器输出
 *   - 退出码 0/1/2 三段语义（D-004@v1）：0=通过，1=事实阻断，2=无法核验
 *
 * 仅依赖 Node 18+ 原生 API，零新增外部依赖。
 */

import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { ProgressManager, resolveSpecDir } from './progress.js';
import { resolveRuntimeRoot } from './run/shared.js';
import { runValidators, checkTransition, checkExecuteCodeEvidence } from './stage-contract.js';
import { validateTaskReviews, resolveLatestExecuteRunId } from './task-review.js';
import { runVerifyTestCheck } from './verify-postcheck.js';
import { checkCode } from './diagnostic-codes.js';
// CliResult 码表（2026-12-24-agent-blackbox-contract task-02）：信封 status 缺省按 codes 首码取码表 status——
// 复用同名码（DIAGNOSTIC_CODES ∪ REASON_CODES），本模块仍只读聚合不引入恢复计算
import { reasonMeta } from './cli-result.js';

// ============ 退出码常量（D-004@v1）============
export const EXIT_OK = 0;          // 核验通过（可含 warnings）
export const EXIT_BLOCKED = 1;     // 事实性阻断（JSON 含 errors）
export const EXIT_UNKNOWN = 2;     // 无法核验（用法错/变更不存在/环境错/内部异常）

// ============ envelope schema 版本（D-005@v1）============

export const SCHEMA_VERSION = 1;

// ============ envelope 组装 ============

/**
 * 组装统一的 JSON envelope。
 *
 * 顶层固定字段：schema_version / command / change / ok / errors / warnings / generated_at。
 * stage / facet / checks / data 仅在显式传参（!== undefined）时出现——保持 envelope 紧凑，
 * daemon 可只看顶层 ok/errors/warnings。
 *
 * @param {object} fields
 * @param {string|undefined} [fields.command]
 * @param {string|undefined} [fields.stage]
 * @param {string|undefined} [fields.facet]
 * @param {string|undefined} [fields.change]
 * @param {boolean} fields.ok
 * @param {string[]} [fields.errors=[]]
 * @param {string[]} [fields.warnings=[]]
 * @param {Array<object>|undefined} [fields.checks]
 * @param {object|undefined} [fields.data]
 * @param {string[]|undefined} [fields.codes] - 诊断码聚合（2026-09-17-mi-diagnostic-codes
 *   加法式：失败 check 的 code 按出现序去重；信封级错误路径单码。可选键遵循 optional-once：
 *   !== undefined 才挂。errors 仍 string[]，中文 message 不变，schema_version 仍 1。
 * @returns {object} 可直接 JSON.stringify 的 envelope 对象
 */
export function buildEnvelope({
  command,
  stage,
  facet,
  change,
  ok,
  errors = [],
  warnings = [],
  checks,
  data,
  codes,
  // CliResult 加法扩展（2026-12-24-agent-blackbox-contract task-02 / interface-contract §6 加法规则）：
  // status / reason_code 由 runGate/runDerive/runStatusOverview 按 ok+codes 同步派生；
  // next_actions / resume_command / required_reads / requires_user 由 CLI 层 emitResult 包装时经
  // resolveRecovery 现算补齐（本模块保持只读聚合、不引入恢复计算）。schema_version 不 bump。
  status,
  reasonCode,
  nextActions,
  resumeCommand,
  requiredReads,
  requiresUser,
}) {
  const envelope = {
    schema_version: SCHEMA_VERSION,
    command,
    change,
    ok,
    errors,
    warnings,
    generated_at: new Date().toISOString(),
  };

  // 按需字段：仅当显式传参时挂上，避免空 null 污染
  if (stage !== undefined) envelope.stage = stage;
  if (facet !== undefined) envelope.facet = facet;
  if (checks !== undefined) envelope.checks = checks;
  if (data !== undefined) envelope.data = data;
  if (codes !== undefined) envelope.codes = codes;
  if (status !== undefined) envelope.status = status;
  if (reasonCode !== undefined) envelope.reason_code = reasonCode;
  if (nextActions !== undefined) envelope.next_actions = nextActions;
  if (resumeCommand !== undefined) envelope.resume_command = resumeCommand;
  if (requiredReads !== undefined) envelope.required_reads = requiredReads;
  if (requiresUser !== undefined) envelope.requires_user = requiresUser;

  // status / reason_code 缺省同步派生（ok → 'ok'；否则取 codes 首码的码表 status，表外/无码回落 'blocked'）——
  // 全部 gate / derive / progress show 信封自此带 CliResult 身份字段；恢复命令仍归 CLI 层 resolveRecovery
  if (envelope.status === undefined) {
    if (ok) {
      envelope.status = 'ok';
      envelope.reason_code = null;
    } else {
      const code = Array.isArray(codes) && codes.length ? codes[0] : null;
      const meta = code ? reasonMeta(code) : null;
      envelope.status = meta ? meta.status : 'blocked';
      envelope.reason_code = code ?? null;
    }
  }

  return envelope;
}

// ============ 输出纪律（design §8）============
// --json 模式的 stdout 劫持（console.log/info → stderr）由 CLI 层 src/index.js 的
// withJsonOutput 在调用 runGate/runDerive 期间统一处理（覆盖整个调用期，非仅输出瞬间）。
// 本模块只返回 { envelope, exitCode }，不直接写 stdout。

// ============ gate 聚合门控 ============

/**
 * 聚合「变更 <changeName> 的 <stage> 阶段此刻能否被标记完成」的综合结论。
 *
 * 只读：仅调 ProgressManager.read，不写状态（D-002@v1）。
 * 只聚合：每个 check 复用既有策略引擎，不在本模块重写校验逻辑（design §2）。
 *
 * @param {string} stage - 目标阶段（brainstorm/plan/execute/archive/...）
 * @param {string} changeName - 变更名
 * @param {object} opts
 * @param {string} opts.cwd - 项目根目录
 * @param {string} [opts.specBase] - .sillyspec（或平台 specRoot）目录；默认 resolveSpecDir(cwd)
 * @param {string} [opts.runtimeRoot] - .runtime 目录；默认 resolveRuntimeRoot 三级优先级解析
 * @param {string} [opts.specDriftAnchor] - drift 场景主仓 specBase 锚点（坑 execute-runs-isolation）。
 *   drift 守卫命中时由调用方传入，task-reviews 的 execute-run-id marker 落点经
 *   resolveRuntimeRoot 锚主仓 .runtime，不读 worktree 副本（与 contract-matrix 调用方同语义）。
 * @param {object} [opts.ctx] - MultiRepoContext 单例（W3 task-09，D-013）。缺省=null 退化单仓。
 *   透传给 validateTaskReviews（execute task-reviews check）+ runVerifyTestCheck（verify-test check），
 *   让两函数按 ctx 切跨仓 gitDir / per-repo cwd。null 时两函数按既有单仓行为零回归。
 * @returns {Promise<{ envelope: object, exitCode: number }>}
 */
export async function runGate(stage, changeName, { cwd, specBase, runtimeRoot, specDriftAnchor, ctx = null, full = false, docsOnly = false } = {}) {
  const specRoot = specBase || resolveSpecDir(cwd);
  // A4：pm 用 specRoot（而非默认 resolveSpecDir(cwd)）——--spec-dir/平台模式下 specBase 是真实
  // specDir，默认解析会指向本地孤儿库，与下方 planContent/changeDir 的 specRoot 两套事实源混拼。
  const pm = new ProgressManager({ specDir: specRoot });

  try {
    // ── 只读契约守卫（D-002@v1）：db 不存在时 fail-closed 返回 exit 2，不触发建库落盘 ──
    // pm.read → _ensureDB → db.init() 在 db 不存在/schema 戳落后时会 _createSchema + _save 落盘
    // （db.js:init），这会让一个声明只读的查询命令在 spec 目录凭空建 sillyspec.db，违反只读契约。
    // db 还没建 = 该变更从未跑过流程，无从核验 → 显式返回「无法核验」而非建库。
    const dbPath = join(specRoot, '.runtime', 'sillyspec.db');
    if (!existsSync(dbPath)) {
      const envelope = buildEnvelope({
        command: 'gate',
        stage,
        change: changeName,
        ok: false,
        errors: [`无法核验：进度库不存在（${dbPath}）——变更 ${changeName} 尚未运行过任何阶段，只读 gate 不会为其建库`],
        codes: ['db_missing'],
      });
      return { envelope, exitCode: EXIT_UNKNOWN };
    }

    // ── 读进度：变更不存在 → exit 2（D-004@v1）──
    const progress = pm.read(cwd, changeName);
    if (!progress) {
      const envelope = buildEnvelope({
        command: 'gate',
        stage,
        change: changeName,
        ok: false,
        errors: [`变更不存在: ${changeName}`],
        codes: ['change_not_found'],
      });
      return { envelope, exitCode: EXIT_UNKNOWN };
    }

    const currentStage = progress.currentStage || '';
    // verify 阶段已退役（2026-11-26-verify-stage-retire）：gate verify 全族下线，指路四阶段。
    if (stage === 'verify') {
      return {
        envelope: buildEnvelope({
          command: 'gate',
          stage,
          change: changeName,
          ok: false,
          errors: [
            'verify 阶段已退役：完整流程为 brainstorm → plan → execute → archive 四阶段。',
            '收口实测门随 run archive 执行（archive 首步）；存量在途 verify 变更请 sillyspec doctor --legacy-complete-verify --change <名> --confirm。',
          ],
          codes: ['stage_retired'],
        }),
        exitCode: EXIT_UNKNOWN,
      };
    }
    const checks = [];

    // W4-G (D-008)：execute 阶段预计算 code evidence 一次，供 artifacts check（经 runValidators
    // → validateExecuteOutputs）与下方 execute-evidence check 共享——避免各调一次 checkExecuteCodeEvidence
    // 各 spawn 2 个 git 进程（gate execute 一次省 ≈ 60-200ms on Windows）。
    const sharedEvidence = stage === 'execute' ? checkExecuteCodeEvidence(cwd, changeName) : undefined;

    // ── gate 预检实况注入（2026-10-14-gate-verify-apiface-preflight FR-01~FR-03）：facts.apiFace
    // 唯一生产者曾是 run verify --done 收尾前置 backfill（run/gates.js）——已随 verify 阶段退役删除，
    // 现无生产者；gate 路径不回填且 --init
    // 刻意不落键 → 锚点核对 parseSet 空/旧 → design接口表# 锚点恒空指（平台 6 轮 gate 实证）。
    // 此处以同一解析器实况解析 design.md 经 context 注入 validator（与 --done backfill 产物同形
    // 同源，零落盘守 D-002 只读契约）；design.md 缺失/不可读 helper 返 null、解析异常 fail-soft
    // ——两种态都不注入，退回 facts 口径（现状行为；评审 P1：空面注入会覆写有效 facts 反致误阻断）。──
    // ── a. artifacts：阶段产物校验（全部阶段）──
    const r = runValidators(stage, cwd, changeName, {
      projectName: progress.project,
      specRoot,
      
      ...(sharedEvidence ? { evidence: sharedEvidence } : {}),
    });
    checks.push({
      id: 'artifacts',
      code: checkCode('artifacts'),
      ok: r.ok,
      errors: r.errors || [],
      warnings: r.warnings || [],
    });

    // ── a2. design 文件清单行级核验（brainstorm；坑 design-file-ref-late-feedback，2026-09-15
    //    wp EHS 会话实证：41 条 design_file_ref_invalid 只在 --done 末步爆出，gate 预检全绿——
    //    前移进 gate 让写作期预检即可见，免「末步拦→改文档→重跑 --done」整轮往返。与 complete.js
    //    --done 硬门同源实现（design-facts.js validateDesignFileList），gate 只读不写）──
    if (stage === 'brainstorm') {
      try {
        const { validateDesignFileList } = await import('./design-facts.js');
        const dfl = validateDesignFileList({ changeDir: join(specRoot, 'changes', changeName), cwd });
        checks.push({
          id: 'design-file-list',
          code: checkCode('design-file-list'),
          ok: (dfl.errors || []).length === 0,
          // errors 元素是 {path, message} 对象（与 complete.js --done 打印侧同源），gate check 面拍平为 message 字符串
          errors: (dfl.errors || []).map(e => e && e.message ? e.message : String(e)),
          warnings: dfl.warnings || [],
        });
      } catch (e) {
        // fail-open 与 complete.js 同口径：核验自身异常不误拦，warning 留痕
        checks.push({
          id: 'design-file-list',
          code: checkCode('design-file-list'),
          ok: true,
          errors: [],
          warnings: [`design 清单核验自身异常，跳过（${e && e.message ? e.message : e}）`],
        });
      }
    }

    // ── b. transition：状态转换合法性（参与综合 ok，与 completeStep 硬阻断一致）──
    // 与 run.js runStage 同源：传 fromStageData 触发 failed_post_check 门控。
    // transition 必须参与 ok：否则 gate 返回 ok=true、exit 0，Agent 据此 --done 却被
    // runStage 的 checkTransition 硬阻断（exit 1），gate/run 判定分裂（design §8 漂移）。
    const fromStageData = (progress.stages && currentStage && progress.stages[currentStage]) || undefined;
    const t = checkTransition(currentStage, stage, fromStageData ? { fromStageData } : {});
    checks.push({
      id: 'transition',
      code: checkCode('transition'),
      ok: t.allowed,
      errors: t.allowed ? [] : [t.reason].filter(Boolean),
      warnings: [],
    });

    // ── c. execute 阶段追加 execute-evidence + task-reviews ──
    // D-008 + W4-G：checkExecuteCodeEvidence 整个 runGate 只调一次（顶部 sharedEvidence 预计算），
    // 这里复用——真正落实去重（原注释声称"只调一次"但实现里 execute-evidence check 仍重复调了第二次）。
    if (stage === 'execute') {
      const ev = sharedEvidence;
      checks.push({
        id: 'execute-evidence',
        code: checkCode('execute-evidence'),
        ok: ev.status !== 'unchanged',
        errors: ev.status === 'unchanged' ? [`base..head 无代码变更: ${ev.detail}`] : [],
        warnings: ev.status === 'unknown' ? [`无法判定代码变更: ${ev.detail}`] : [],
        data: { status: ev.status, detail: ev.detail },
      });

      // task-reviews：参数组装照抄 run.js:3223-3249 现成范式
      const planDir = join(specRoot, 'changes', changeName);
      const planPath = join(planDir, 'plan.md');
      let planContent = '';
      if (existsSync(planPath)) {
        try {
          planContent = readFileSync(planPath, 'utf8');
        } catch {
          planContent = '';
        }
      }

      // drift 场景经 resolveRuntimeRoot 三级优先级解析（runtimeRoot > specDriftAnchor > 本地兜底），
      // 锚主仓 .runtime，不读 worktree 副本（坑 execute-runs-isolation，与 contract-matrix 调用方同语义）
      const rtRoot = resolveRuntimeRoot({ runtimeRoot, specDriftAnchor }, specRoot);
      // marker 缺失/为空时先扫描 execute-runs/ 找回真实 runId（与 gates.js #6 同源），
      // 避免拿 '' 进 validateTaskReviews 拼出 execute-runs//tasks/... 产出全量误导 errors。
      let executeRunId = '';
      try {
        executeRunId = resolveLatestExecuteRunId({ runtimeRoot: rtRoot, changeName }) || '';
      } catch {
        executeRunId = '';
      }

      // git 真实性交叉校验目录：worktree 存在用 worktreePath，否则 null（交由 task-review 降级 warning）
      let gitDir = null;
      try {
        const { WorktreeManager } = await import('./worktree.js');
        const wm = new WorktreeManager({ cwd });
        const meta = wm.getMeta(changeName);
        if (meta?.worktreePath && meta.mode !== 'in-place-fallback' && existsSync(meta.worktreePath)) {
          gitDir = meta.worktreePath;
        }
      } catch {
        gitDir = null;
      }

      const tr = validateTaskReviews({
        planContent,
        runtimeRoot: rtRoot,
        executeRunId,
        changeDir: planDir,
        gitDir,
        ctx,
      });
      checks.push({
        id: 'task-reviews',
        code: checkCode('task-reviews'),
        ok: tr.ok,
        errors: tr.errors || [],
        warnings: tr.warnings || [],
      });
    }

    // ── d. verify-test / verify-lint：随 verify 阶段退役（2026-11-26-verify-stage-retire；
    //    测试实测门已前移 archive 首步 = runArchiveCloseGate）──

    // ── e. --full 只读预检档（P1 / FR-01 / D-002@batch3，2026-09-21-r5-efficiency-batch3 task-03）──
    // 覆盖 --done 独有的贵门（batch2 实证四类盲区：reconcile 两轮/stage review 缺失各吃一整 agent
    // 回合）：①target_files reconcile 只读跑（reconcileTargetFiles 纯计算不落盘，--done 的写结果
    // 文件在其调用方）；②stage review 在场探测（marker+review.json——缺则报预期路径，同 --done
    // Stage Review Gate 口径，只报缺不生成）。全只读零副作用；未传 full 零行为变化。
    if (full && (stage === 'execute' || stage === 'brainstorm' || stage === 'plan')) {
      // e2. stage review 在场探测（Stage Review Gate 拦截面的 --full 预检——brainstorm/plan/execute
      // 三阶段与 gates.js Stage Review Gate 实拦范围逐字对齐；verify 不在其列，坑
      // stage-review-verify-enum-gap 2026-10-11：register 枚举亦无 verify，verify 阶段不产
      // stage review 期望；verify 的真实门面是 e1 对账。dsh z1 实证（2026-10-21-p0-p1-hardening
      // FR-04）：此前 execute 单值使 brainstorm Step8 --done 被 Stage Review Gate「伏击」——
      // gate 预检全绿而 --done 被拦，46 分钟+3 轮子代理评审才过）
      if (stage === 'execute' || stage === 'brainstorm' || stage === 'plan') try {
        const { getLatestStageReviewRunId } = await import('./stage-review.js');
        const { resolveIndependentReviewExplicit } = await import('./review-tier.js');
        const rrRoot = runtimeRoot || join(specRoot, '.runtime');
        const runId = getLatestStageReviewRunId(rrRoot, stage, changeName);
        const explicitReview = resolveIndependentReviewExplicit({ cwd, changeDir: join(specRoot, 'changes', changeName) });
        const lacking = explicitReview.required && !runId;
        checks.push({
          id: 'full-stage-review',
          code: checkCode('full-stage-review') || 'full_stage_review_missing',
          ok: !lacking,
          errors: lacking
            ? [`缺 ${stage} 阶段的 stage review.json（显式要求独立评审：${explicitReview.source}）——${stage} --done 将被 Stage Review Gate 拦；可先 sillyspec register-stage-review --change ${changeName} --stage ${stage} 生成骨架再填（降级条款照 review.json reviewerNotes 首行留痕）`]
            : [],
          data: { runId: runId || null, explicitRequired: explicitReview.required },
        });
      } catch (e) {
        checks.push({
          id: 'full-stage-review',
          code: 'full_stage_review_missing',
          ok: true,
          informational: true,
          warnings: [`--full stage review 探测装配失败（fail-open）: ${e && e.message ? e.message : e}`],
        });
      }
    }

    // ── e3. stage-review 默认档提示（2026-10-07-flow-friction-batch3 task-01）── postmortem
    //    （provider-model-list）：gate execute 默认档不含 Stage Review 检查（在 --full 档），
    //    agent 跑 gate 见 ok、--done 却被 Stage Review Gate 拦。默认档补 informational 探测
    //    （同一 getLatestStageReviewRunId 只读 marker 存在性，秒级）：缺 review → warning 带
    //    register 指引；在场 → 静默 ok。独立 check id 不与 --full 的 full-stage-review 碰撞，
    //    error 语义（--done 拦）仍归 --full 档与 --done 本体。
    // stage 期望面对齐（坑 stage-review-verify-enum-gap，2026-10-11 实证）：Stage Review Gate
    // 实际只拦 brainstorm/plan/execute（gates.js），register-stage-review 枚举亦无 verify——
    // verify 阶段不产 stage review 提示（提示命令不可执行 + 指称的门禁不存在，双重误导）。
    // 覆盖面扩全（2026-10-21-p0-p1-hardening FR-04 / dsh z1 实证）：此前 execute 单值——brainstorm
    // Step8 --done 被 Stage Review Gate 伏击（预检绿灯 vs 收口拦截口径不一致，损失 46 分钟）。
    // 现与 gates.js 拦截面三阶段逐字对齐；文案按 stage 参数化。
    if (!full && (stage === 'execute' || stage === 'brainstorm' || stage === 'plan')) {
      try {
        const { getLatestStageReviewRunId } = await import('./stage-review.js');
        const { resolveIndependentReviewExplicit } = await import('./review-tier.js');
        const rrRoot = runtimeRoot || join(specRoot, '.runtime');
        const runId = getLatestStageReviewRunId(rrRoot, stage, changeName);
        const explicitReview = resolveIndependentReviewExplicit({ cwd, changeDir: join(specRoot, 'changes', changeName) });
        checks.push({
          id: 'stage-review-hint',
          code: 'stage_review_hint',
          ok: true,
          informational: true,
          warnings: runId ? [] : explicitReview.required
            ? [`缺 ${stage} 阶段的 stage review.json（显式要求独立评审：${explicitReview.source}）——${stage} --done 的 Stage Review Gate 会拦（本提示不改变 gate 结论）。先产出评审再注册：sillyspec register-stage-review --change ${changeName} --stage ${stage}（骨架生成后填，或 --from review.json 过继独立评审产出）`]
            : [`按需独立评审：默认不要求 stage review.json（${stage} --done 不再因缺评审被拦）；如需独立评审，设 local.yaml ceremony.force_tier: S2/S3 后重跑可注册：sillyspec register-stage-review --change ${changeName} --stage ${stage}`],
          data: { runId: runId || null, explicitRequired: explicitReview.required },
        });
      } catch (e) {
        // fail-open：探测装配失败不留痕（默认档零行为变化承诺）
      }
    }

    // ── 综合结论：所有非 informational check 均 ok ──
    const ok = checks.filter((c) => !c.informational).every((c) => c.ok);
    const exitCode = ok ? EXIT_OK : EXIT_BLOCKED;

    // 诊断码聚合（加法式）：失败 check 的 code 按出现序（push 序）去重；成功为空数组。
    // 非 1:1：多条 errors 可共享一个 check 级码，逐条归因请读 checks[].code。
    const codes = [...new Set(checks.filter((c) => !c.ok && c.code).map((c) => c.code))];

    const errors = [];
    const warnings = [];
    for (const c of checks) {
      if (c.errors && c.errors.length) errors.push(...c.errors);
      if (c.warnings && c.warnings.length) warnings.push(...c.warnings);
    }

    const envelope = buildEnvelope({
      command: 'gate',
      stage,
      change: changeName,
      ok,
      errors,
      warnings,
      checks,
      codes,
    });

    return { envelope, exitCode };
  } catch (e) {
    // 内部异常兜底（D-004@v1 / design §3.5）：保证 stdout 永远是合法 JSON 结构，exit 2
    const envelope = buildEnvelope({
      command: 'gate',
      stage,
      change: changeName,
      ok: false,
      errors: [`internal: ${e.message}`],
      codes: ['internal_error'],
    });
    return { envelope, exitCode: EXIT_UNKNOWN };
  }
}

// ============ derive 单项事实核验 ============

/**
 * facet 枚举（D-003@v1）。machine 接口对外只接受这四个值。
 */
export const FACETS = ['execute-evidence', 'verify-test', 'task-reviews', 'artifacts'];

/**
 * 单项事实核验：针对变更 <changeName> 查询某一 facet 的真实状态（design §3.2）。
 *
 * 与 gate 的差异：gate 聚合某阶段所有 check 的综合结论；derive 只返回单一 facet 的结构化 data，
 * daemon 用来做细粒度事实采集（如轮询 execute-evidence 判断代码是否变更）。
 *
 * 只读语义边界同 gate（D-002@v1）：仅调 ProgressManager.read，不写 sillyspec.db。
 * 唯一例外是 verify-test 会真实执行测试并落盘 test-result.json（产物取证，非状态写入，design §3.3）。
 *
 * 退出码语义（D-004@v1）：0=事实通过，1=事实性阻断，2=无法核验（用法错/变更不存在/内部异常）。
 *
 * @param {string} facet - 必须 ∈ FACETS
 * @param {string} changeName - 变更名
 * @param {object} opts
 * @param {string} opts.cwd - 项目根目录
 * @param {string} [opts.specBase] - .sillyspec（或平台 specRoot）目录；默认 resolveSpecDir(cwd)
 * @param {string} [opts.runtimeRoot] - .runtime 目录；默认 resolveRuntimeRoot 三级优先级解析
 * @param {string} [opts.specDriftAnchor] - drift 场景主仓 specBase 锚点（坑 execute-runs-isolation），
 *   task-reviews facet 的 execute-run-id marker 落点经 resolveRuntimeRoot 锚主仓 .runtime，不读副本。
 * @param {object} [opts.ctx] - MultiRepoContext 单例（W3 task-09，D-013）。缺省=null 退化单仓。
 *   透传给 verify-test / task-reviews facet（runVerifyTestCheck + validateTaskReviews）。
 * @returns {Promise<{ envelope: object, exitCode: number }>}
 */
export async function runDerive(facet, changeName, { cwd, specBase, runtimeRoot, specDriftAnchor, ctx = null } = {}) {
  // ── 非法 facet：用法错 → exit 2（D-004@v1）──
  if (!FACETS.includes(facet)) {
    const envelope = buildEnvelope({
      command: 'derive',
      facet,
      change: changeName,
      ok: false,
      errors: [`非法 facet: ${facet}，合法值: ${FACETS.join(', ')}`],
      codes: ['unknown_facet'],
    });
    return { envelope, exitCode: EXIT_UNKNOWN };
  }

  const specRoot = specBase || resolveSpecDir(cwd);
  // A4：同 runGate——pm 用 specRoot 统一事实源，平台/--spec-dir 模式不读本地孤儿库。
  const pm = new ProgressManager({ specDir: specRoot });

  try {
    // ── 只读契约守卫（D-002@v1，同 runGate）：db 不存在时 fail-closed 返回 exit 2，不建库落盘 ──
    const dbPath = join(specRoot, '.runtime', 'sillyspec.db');
    if (!existsSync(dbPath)) {
      const envelope = buildEnvelope({
        command: 'derive',
        facet,
        change: changeName,
        ok: false,
        errors: [`无法核验：进度库不存在（${dbPath}）——变更 ${changeName} 尚未运行过任何阶段，只读 derive 不会为其建库`],
        codes: ['db_missing'],
      });
      return { envelope, exitCode: EXIT_UNKNOWN };
    }

    // ── 读进度：变更不存在 → exit 2 ──
    const progress = pm.read(cwd, changeName);
    if (!progress) {
      const envelope = buildEnvelope({
        command: 'derive',
        facet,
        change: changeName,
        ok: false,
        errors: [`变更不存在: ${changeName}`],
        codes: ['change_not_found'],
      });
      return { envelope, exitCode: EXIT_UNKNOWN };
    }

    const currentStage = progress.currentStage || '';

    let data;
    let ok;
    let errors = [];
    let warnings = [];
    let exitCode;

    switch (facet) {
      // ── a. execute-evidence：base..head 代码变更判定 ──
      // 语义与 validateExecuteOutputs 一致：unknown 不等于失败（无法判定不应阻断）。
      case 'execute-evidence': {
        const ev = checkExecuteCodeEvidence(cwd, changeName);
        data = { status: ev.status, detail: ev.detail };
        ok = ev.status !== 'unchanged';
        errors = ev.status === 'unchanged' ? [`base..head 无代码变更: ${ev.detail}`] : [];
        warnings = ev.status === 'unknown' ? [`无法判定代码变更: ${ev.detail}`] : [];
        exitCode = ok ? EXIT_OK : EXIT_BLOCKED;
        break;
      }

      // ── b. verify-test：随 verify 阶段退役（2026-11-26-verify-stage-retire；收口实测门
      //    改由 run archive 首步 runArchiveCloseGate 执行，derive 面不再提供）──
      case 'verify-test': {
        data = { status: 'retired', reason: 'verify 阶段已退役，测试实测随 run archive 首步执行' };
        ok = false;
        errors = ['verify-test 已退役：请用 sillyspec run archive --change <名>（archive 首步为收口实测门）'];
        warnings = [];
        exitCode = EXIT_UNKNOWN;
        break;
      }

      // ── c. task-reviews：plan 任务评审核验（参数组装照抄 runGate execute 段）──
      case 'task-reviews': {
        const changeDir = join(specRoot, 'changes', changeName);
        const planPath = join(changeDir, 'plan.md');
        let planContent = '';
        if (existsSync(planPath)) {
          try {
            planContent = readFileSync(planPath, 'utf8');
          } catch {
            planContent = '';
          }
        }

        // drift 场景经 resolveRuntimeRoot 三级优先级解析（同 runGate execute 段），锚主仓 .runtime 不读副本
        const rtRoot = resolveRuntimeRoot({ runtimeRoot, specDriftAnchor }, specRoot);
        // marker 缺失/为空时先扫描 execute-runs/ 找回真实 runId（同 runGate execute 段），避免拿 '' 误导校验
        let executeRunId = '';
        try {
          executeRunId = resolveLatestExecuteRunId({ runtimeRoot: rtRoot, changeName }) || '';
        } catch {
          executeRunId = '';
        }

        // git 真实性交叉校验目录：worktree 存在用 worktreePath，否则 null（交由 task-review 降级 warning）
        let gitDir = null;
        try {
          const { WorktreeManager } = await import('./worktree.js');
          const wm = new WorktreeManager({ cwd });
          const meta = wm.getMeta(changeName);
          if (meta?.worktreePath && meta.mode !== 'in-place-fallback' && existsSync(meta.worktreePath)) {
            gitDir = meta.worktreePath;
          }
        } catch {
          gitDir = null;
        }

        const tr = validateTaskReviews({
          planContent,
          runtimeRoot: rtRoot,
          executeRunId,
          changeDir,
          gitDir,
          ctx,
        });
        data = {
          ok: tr.ok,
          errors: tr.errors,
          warnings: tr.warnings,
          requiredEvidence: tr.requiredEvidence,
        };
        ok = tr.ok;
        errors = tr.errors || [];
        warnings = tr.warnings || [];
        exitCode = ok ? EXIT_OK : EXIT_BLOCKED;
        break;
      }

      // ── d. artifacts：当前阶段产物校验 ──
      // runValidators 需要 stage：用 progress.currentStage（若为空串则校验器内部处理）。
      // 与 runGate 同款实况注入（原 2026-10-14-gate-verify-apiface-preflight 为 verify 阶段加，阶段退役后沿用）：同因——
      // facts.apiFace 原生产者 --done backfill 已随 verify 退役（现无生产者），derive 不回填 → 锚点核对恒空指；零落盘 +
      // fail-soft（缺失返 null/异常两态都不注入退回 facts 口径），守 D-002 只读契约。
      case 'artifacts': {
        const r = runValidators(currentStage, cwd, changeName, {
          projectName: progress.project,
          specRoot,
          
        });
        data = { ok: r.ok, errors: r.errors, warnings: r.warnings };
        ok = r.ok;
        errors = r.errors || [];
        warnings = r.warnings || [];
        exitCode = ok ? EXIT_OK : EXIT_BLOCKED;
        break;
      }

      // 不可达：facet 已在入口白名单校验
      default: {
        const envelope = buildEnvelope({
          command: 'derive',
          facet,
          change: changeName,
          ok: false,
          errors: [`非法 facet: ${facet}，合法值: ${FACETS.join(', ')}`],
          codes: ['unknown_facet'],
        });
        return { envelope, exitCode: EXIT_UNKNOWN };
      }
    }

    // stage 仅 artifacts 时出现（产物校验绑定阶段语义）；其余 facet 不传 stage。
    // 诊断码（加法式）：facet 失败面单码（execute-test 类 facet 失败即对应码），成功为空数组。
    const FACET_FAILURE_CODE = {
      'execute-evidence': 'execute_evidence_unchanged',
      'verify-test': 'verify_test_failed',
      'task-reviews': 'task_reviews_invalid',
      artifacts: 'artifacts_invalid',
    };
    const envelope = buildEnvelope({
      command: 'derive',
      facet,
      change: changeName,
      ok,
      errors,
      warnings,
      data,
      codes: ok ? [] : [FACET_FAILURE_CODE[facet]].filter(Boolean),
      stage: facet === 'artifacts' ? currentStage : undefined,
    });

    return { envelope, exitCode };
  } catch (e) {
    // 内部异常兜底（D-004@v1 / design §3.5）：保证 stdout 永远是合法 JSON 结构，exit 2
    const envelope = buildEnvelope({
      command: 'derive',
      facet,
      change: changeName,
      ok: false,
      errors: [`internal: ${e.message}`],
      codes: ['internal_error'],
    });
    return { envelope, exitCode: EXIT_UNKNOWN };
  }
}

// ============ 全局状态总览（单一状态源，2026-09-02 跨 agent 协作改进 P0-1）============

/**
 * 全局状态总览：全部活跃变更列表 + 各自阶段/步骤进度 + ghost/stall 标记。
 *
 * 与 gate/derive（单变更粒度）和 progress dump（单变更视角、daemon 轮询）互补——
 * 本命令回答「这个项目现在有谁在动哪些变更」，供 SillyHub 面板 / 跨 agent 消费
 * （`sillyspec progress show --json`）。
 *
 * 只读契约（同 runGate D-002@v1）：仅 ProgressManager 读路径，不写 sillyspec.db；
 * DB 不存在 → fail-closed 返回 exit 2（项目未初始化，无从总览），不建库。
 * 数据组装单点在 StageMachine.overview（与 show 汇总视图同源 listChanges/_stallSignal），
 * 本函数只做 envelope 封装——沿「只聚合不新增校验」的模块定位。
 *
 * @param {object} opts
 * @param {string} opts.cwd - 项目根目录
 * @param {string} [opts.specBase] - .sillyspec（或平台 specRoot）目录；默认 resolveSpecDir(cwd)
 * @returns {{ envelope: object, exitCode: number }} exitCode：0 总览成功（含空列表）/ 2 无法核验
 */
export function runStatusOverview({ cwd, specBase } = {}) {
  const specRoot = specBase || resolveSpecDir(cwd);

  try {
    const dbPath = join(specRoot, '.runtime', 'sillyspec.db');
    if (!existsSync(dbPath)) {
      const envelope = buildEnvelope({
        command: 'progress show',
        ok: false,
        errors: [`无法核验：进度库不存在（${dbPath}）——项目尚未初始化进度，只读总览不会为其建库`],
        codes: ['db_missing'],
      });
      return { envelope, exitCode: EXIT_UNKNOWN };
    }

    const pm = new ProgressManager({ specDir: specRoot });
    const data = pm.overview(cwd);

    // ghost（目录缺失残留记录）升 warnings：不阻断 ok（总览本身是成功的，ghost 是待清理事实）
    const warnings = data.changes
      .filter(c => c.ghost)
      .map(c => `${c.name}: 目录缺失（残留记录，sillyspec doctor --cleanup-ghosts --confirm 可归档清理）`);
    // P2-2-①：未决同步冲突同样升 warnings（冲突可见性——daemon/面板看顶层即知有冲突待处理）
    for (const cf of (data.pending_conflicts || [])) {
      warnings.push(`${cf.change}: 未决同步冲突（${cf.type === 'progress' ? '进度' : 'spec 树'}，sillyspec platform resolve 处理）`);
    }

    const envelope = buildEnvelope({
      command: 'progress show',
      ok: true,
      warnings,
      data,
      codes: [],
    });
    return { envelope, exitCode: EXIT_OK };
  } catch (e) {
    // 内部异常兜底（同 runDerive）：stdout 永远合法 JSON，exit 2
    const envelope = buildEnvelope({
      command: 'progress show',
      ok: false,
      errors: [`internal: ${e.message}`],
      codes: ['internal_error'],
    });
    return { envelope, exitCode: EXIT_UNKNOWN };
  }
}

// ============ gate 失败明细稳定路径落盘（quick-D，2026-09-20 报告问题 D）============

/**
 * `sillyspec gate <stage> --change <name>` 的失败信封落盘（稳定路径，每次覆盖）。
 * 背景：gate 失败明细只在 stdout——宿主把长命令转后台截断输出后 ❌ 段落实际取不回
 * （2026-09-20 实证：agent 靠推断绕 3 轮）。runGate 本体保持只读契约（D-002@v1，不写
 * sillyspec.db），落盘由本函数承担（CLI 层调用，fail-soft）——审计附件非状态。
 * @param {{ specBase: string, stage: string, changeName: string, envelope: object }} opts
 * @returns {string|null} 成功返回落盘路径；失败返回 null
 */
export function writeGateResultArtifact({ specBase, stage, changeName, envelope }) {
  try {
    // 纵深防御（2026-11-30-index-arg-sanitize）：MCP 直调路径不经过 CLI 白名单——stage 只允许
    // 小写字母/连字符，防拼出 .runtime 之外的路径；不合规视为无附件（与 catch 同语义）。
    if (typeof stage !== 'string' || !/^[a-z-]+$/.test(stage)) return null
    const runsDir = join(specBase, '.runtime', 'verify-runs')
    const resultPath = join(runsDir, `gate-${stage}-${changeName}.json`)
    mkdirSync(runsDir, { recursive: true })
    writeFileSync(resultPath, JSON.stringify({
      written_at: new Date().toISOString(),
      stage,
      change: changeName,
      envelope,
    }, null, 2) + '\n')
    return resultPath
  } catch {
    return null // fail-soft：落盘是审计附件，失败只缺附件不误门
  }
}

/**
 * gate last 的读取面（2026-10-06-verify-friction-fix task-02）：writeVerifyGatePointer（gates.js
 * quick-D）只写不读——看上轮收口门（archive --done / flow done）blocked 原因只能重跑全量 gate（超时转后台）或手翻
 * 两层 JSON。本函数读稳定指针并带上其指向取证目录里的 reconcile/probe-consistency 明细。
 * run 目录用指针内 latest_run_dir 的 basename 在当前根下重推导（指针里的绝对路径可能来自
 * 另一机器/根，跨环境直接拼会静默指空）。fail-soft：指针缺失 → found:false；损坏 → unreadable。
 * @param {{ specBase: string, changeName: string }} opts
 * @returns {{ found: boolean, pointerPath: string, unreadable?: boolean, error?: string } &
 *   Partial<{ blocked: boolean, note: string, latest_run_dir: string, run_dir_resolved: string,
 *     written_at: string, reconcile: object, probeConsistency: object }>}
 */
export function summarizeVerifyGatePointer({ specBase, changeName }) {
  const runsDir = join(specBase, '.runtime', 'verify-runs')
  const pointerPath = join(runsDir, `gate-last-${changeName || 'change'}.json`)
  if (!existsSync(pointerPath)) return { found: false, pointerPath }
  let pointer
  try {
    pointer = JSON.parse(readFileSync(pointerPath, 'utf8'))
  } catch (e) {
    return { found: true, unreadable: true, pointerPath, error: e.message }
  }
  const out = { found: true, pointerPath, ...pointer }
  const runDirName = pointer.latest_run_dir
    ? String(pointer.latest_run_dir).split(/[\\/]/).filter(Boolean).pop()
    : null
  if (runDirName) {
    const runDir = join(runsDir, runDirName)
    out.run_dir_resolved = runDir
    for (const [key, file] of [['reconcile', 'reconcile-result.json'], ['probeConsistency', 'probe-consistency-result.json']]) {
      const p = join(runDir, file)
      if (!existsSync(p)) continue
      try {
        out[key] = JSON.parse(readFileSync(p, 'utf8'))
      } catch (e) {
        out[key] = { unreadable: true, error: e.message }
      }
    }
  }
  return out
}
