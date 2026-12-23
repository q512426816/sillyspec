/**
 * timeline.js — 变更合成时间线（2026-09-26-watcher-timeline）。
 *
 * 只读合成器：watcher 事件流（jsonl）× tasks.md 勾选行 × git 提交锚 → 人类可读时间线。
 * 轻量变更无阶段 --done 步骤面（平台 UI 时间线只覆盖完整流程），本模块把既有留痕事后
 * 合成——零新落盘、零协议负担。CLI 出口：sillyspec watcher timeline --change <名>
 * （index.js watcher case，与 alerts 同族只读）。
 *
 * 纯度口径：本文件全部纯函数（git 经 gitLook 注入面，测试零真仓）；I/O 与退出码归接线层。
 * 诚实面（FR-04）：事件流 task-done 只记计数不记任务 id——勾选时刻按翻格顺序推断，表头
 * 显式「≈」，计数链断裂标「推断不可用」；提交 hash 不可解析只显 hash 并标注。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { aggregateStageTiming } from './watcher.js';

/** tasks.md 勾选行解析：`- [x] task-01: 描述` / `- [ ] task-02 无冒号描述`。 */
export function parseTaskLines(tasksMd) {
  const out = [];
  for (const line of String(tasksMd || '').split(/\r?\n/)) {
    const m = /^[-*] \[( |x|X)\] (task-\d+):?[ \t]*(.*)$/.exec(line);
    if (m) out.push({ id: m[2], checked: m[1].toLowerCase() === 'x', desc: m[3].trim() });
  }
  return out;
}

/** task id 归一：task-2 → task-02（与 task-tick normalizeTaskId 同口径，非 task-N 形态返 null）。 */
function normTaskId(s) {
  const m = /^task-(\d+)$/.exec(String(s || '').trim());
  return m ? `task-${String(Number(m[1])).padStart(2, '0')}` : null;
}

/**
 * 侧车勾选留痕解析（2026-10-14-timeline-ticktime-anchor-scope）：task-ticks.jsonl 行集
 * （{ts,task,source}）→ Array<{ts,task}>。坏行跳过；id 归一；同任务取最早（时钟回拨/重复
 * 留痕容错——勾选时刻语义=首次翻格时刻）。文件缺失/不可读由调用方 catch 成空数组。
 */
export function parseTickLog(raw) {
  const byTask = new Map();
  for (const line of String(raw || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      const id = normTaskId(o && o.task);
      const ts = Number(o && o.ts);
      if (!id || !Number.isFinite(ts)) continue;
      const p = byTask.get(id);
      if (!p || ts < p.ts) byTask.set(id, { ts, task: id });
    } catch { /* 坏行跳过 */ }
  }
  return [...byTask.values()];
}

/**
 * 翻格顺序推断（FR-04）：task-done（stage='tasks'）事件序列 → 每任务序号的勾选时刻。
 * 计数链衔接（from === 游标）才赋值；**中段**断裂（from ≠ 游标）标 broken 并停止赋值。
 * 尾部未覆盖（链完整但拍数少于任务数——在途变更未勾完）不标 broken（2026-09-26-watcher-timeline-p2
 * 语义收窄：那是自然态不是断裂；「已勾任务缺时刻」由渲染层按事实单独标注）。
 * @returns {{times:(number|null)[], broken:boolean}} times 按任务序号索引；未推断到 = null。
 */
export function inferFlipTimes(events, total) {
  const times = new Array(Math.max(0, total || 0)).fill(null);
  let cursor = 0;
  let broken = false;
  for (const e of events || []) {
    if (!e || e.kind !== 'task-done' || (e.stage && e.stage !== 'tasks')) continue;
    const m = /^checked (\d+)→(\d+)$/.exec(String(e.detail || ''));
    if (!m) continue;
    const from = Number(m[1]);
    const to = Number(m[2]);
    if (from !== cursor) { broken = true; break; }
    for (let i = from; i < to && i < times.length; i++) times[i] = e.ts;
    cursor = to;
  }
  return { times, broken };
}

/** 提交消息里的 task token 清单（去重保序）。 */
function tokensOf(text) {
  const out = [];
  for (const t of String(text || '').match(/task-\d+(?!\d)/g) || []) {
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

/**
 * 提交锚解析：事件流 kind=commit 的短 hash → gitLook 解析出主题/时间/token。
 * @param {Function} gitLook (hash) => null | {hash, dateISO, message}（注入面，接线层包 gitQuiet）
 * @param {string|null} change 变更名（2026-10-14-timeline-ticktime-anchor-scope）：在场时逐 anchor
 *   算 sameChange=提交全消息（%B 含正文）includes(change)——锚定面据此收敛，杀跨变更 token 撞车
 *   （litellm-retire 实证：他变更提交消息含 task-01/04/05 被误锚）；缺省恒 true 向后兼容。
 * @returns {Array<{hash, ts, subject, tokens, resolvable, sameChange}>} ts 取事件观测时刻（git 日期仅存证）。
 */
export function resolveCommitAnchors(events, gitLook, change = null) {
  const out = [];
  for (const e of events || []) {
    if (!e || e.kind !== 'commit' || !e.detail) continue;
    const hash = String(e.detail).trim();
    let info = null;
    try { info = gitLook ? gitLook(hash) : null; } catch { info = null; }
    out.push({
      hash,
      ts: e.ts,
      subject: info ? String(info.message || '').split(/\r?\n/)[0] : null,
      tokens: info ? tokensOf(info.message) : [],
      resolvable: Boolean(info),
      sameChange: !change || (info ? String(info.message || '').includes(change) : false),
    });
  }
  return out;
}

/** 本地 HH:MM:SS（与 watcher alerts fmtLocal 同风格，供渲染层一致时间面）。 */
function fmtHMS(ts) {
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return String(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const clip = (s, n) => {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, Math.max(0, n - 1)) + '…' : t;
};

/** 事件 → 时间轴行文本（图标+标签+剪裁 detail；提交行拼 subject）。 */
function eventRow(e, anchors) {
  const icon = { file: '📄', 'file-update': '📝', 'task-done': '✅', commit: '🔀', verify: '🔬', warning: '⚠️', archived: '📦' }[e.kind] || '·';
  let label = e.detail || '';
  if (e.kind === 'commit') {
    const a = anchors.find((x) => x.hash === String(e.detail).trim());
    label = a && a.resolvable
      ? `${e.detail}  ${clip(a.subject, 56)}`
      : `${e.detail}（subject 不可解析——hash 失联/他仓）`;
  } else if (e.kind === 'warning') {
    label = `${e.rule || 'warning'}  ${clip(e.detail, 64)}`;
  } else {
    label = clip(e.detail, 72);
  }
  return `${fmtHMS(e.ts)}  ${icon} ${label}`;
}

/** 秒数 → 人类可读时长（<60s 秒、<60h 分、以上时分）。 */
function fmtDur(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}min`;
  return `${Math.floor(m / 60)}h${m % 60}min`;
}

/**
 * 展示层 task-done 合并（父包 D-010@v1 / 2026-12-21-micro-spec-core）：同窗口（≤5s）同跳
 * task-done 按 source 优先合并为一行——窗口簇内存在 task-tick 精确事件则保留首条精确事件，
 * 否则保留最早一条；簇内其余事件剔除。非 task-done 事件原样保留。
 */
export function mergeTaskDoneEvents(events, windowMs = 5000) {
  const list = Array.isArray(events) ? events : [];
  const drop = new Set();
  const groups = new Map();
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || e.kind !== 'task-done') continue;
    const k = String(e.detail || '');
    const arr = groups.get(k) || [];
    arr.push(i);
    groups.set(k, arr);
  }
  for (const arr of groups.values()) {
    if (arr.length < 2) continue;
    const sorted = [...arr].sort((a, b) => (Number(list[a].ts) || 0) - (Number(list[b].ts) || 0));
    let cluster = [];
    let clusterStart = null;
    const flush = () => {
      if (cluster.length > 1) {
        // 按 source 优先合并：簇内存在 task-tick 精确事件才合并（保留首条精确事件，剔除其余）；
        // 全为无 source 采样重复（旧观测双拍）不合并——保留既有断裂注语义（watcher-timeline 测试锚）。
        const precise = cluster.find((i) => list[i].source === 'task-tick');
        if (precise != null) {
          for (const i of cluster) if (i !== precise) drop.add(i);
        }
      }
      cluster = [];
      clusterStart = null;
    };
    for (const i of sorted) {
      const ts = Number(list[i].ts) || 0;
      if (clusterStart == null || ts - clusterStart <= windowMs) {
        if (clusterStart == null) clusterStart = ts;
        cluster.push(i);
      } else {
        flush();
        clusterStart = ts;
        cluster.push(i);
      }
    }
    flush();
  }
  if (drop.size === 0) return list;
  return list.filter((_, i) => !drop.has(i));
}

/**
 * 合成渲染（纯函数，接线层 console.log）。
 * @param {object} args
 * @param {string} args.change 变更名
 * @param {Array} args.events 事件流（readWatcherEvents.events）
 * @param {Array|null} args.tasks parseTaskLines 产物（null=任务面缺失）
 * @param {Array} args.anchors resolveCommitAnchors 产物（锚定只取 sameChange!==false 的行）
 * @param {number|null} args.birthTs 诞生锚（工件 frontmatter created_at 毫秒；null=缺）
 * @param {string|null} args.tier flow-state tier（null=缺/未知）
 * @param {Array|null} args.tickLog parseTickLog 产物（2026-10-14-timeline-ticktime-anchor-scope：
 *   侧车勾选留痕——任务行时刻三级降级：侧车精确（无 ≈）> 事件流推断（≈）> ?）
 */
export function renderTimeline({ change, events, tasks, anchors, birthTs, tier, tickLog = null }) {
  const L = [];
  // 展示层 task-done 合并（父包 D-010@v1）：同窗口（≤5s）同跳按 source 优先合并为一行
  const mergedEvents = mergeTaskDoneEvents(events || []);
  L.push(`📅 ${change} — 合成时间线（${tier || 'tier 未知'}｜事件流 × tasks.md × git 提交锚）`);
  L.push('');
  L.push('── 事件时间轴 ──');
  if (birthTs != null) L.push(`${fmtHMS(birthTs)}  🁢 变更诞生（工件 frontmatter created_at）`);
  if (mergedEvents.length === 0) L.push('（无事件——watcher 未观测到活动）');
  for (const e of mergedEvents) L.push(eventRow(e, anchors));

  if (tasks) {
    L.push('');
    L.push('── 任务面（勾选时刻：精确=task tick 侧车留痕｜≈=事件流顺序推断｜tasks.md 描述行 × 提交锚）──');
    const { times, broken } = inferFlipTimes(mergedEvents, tasks.length);
    const tickMap = new Map((tickLog || []).map((r) => [String(r && r.task), Number(r && r.ts)]));
    // 断裂注按需打（2026-10-14-timeline-ticktime-anchor-scope）：侧车已覆盖全部已勾位时推断层
    // 与展示无关——watcher 重复采样（0→1 双拍）也会撞断游标，此时打断裂注是误导噪音。
    const inferenceMatters = tasks.some((t) => t.checked && !tickMap.has(t.id));
    if (broken && inferenceMatters) L.push('（计数链中段断裂——断裂点后勾选时刻推断不可用，标 ?）');
    if (tasks.some((t, i) => t.checked && times[i] == null && !tickMap.has(t.id))) L.push('（已勾任务缺推断时刻——观测盲窗/水位丢失，标 ?）');
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      const when = !t.checked
        ? '未勾'
        : tickMap.has(t.id) ? fmtHMS(tickMap.get(t.id))
          : times[i] != null ? `≈${fmtHMS(times[i])}`
            : '?';
      const anchor = anchors.filter((a) => a && a.sameChange !== false && a.tokens.includes(t.id)).sort((a, b) => a.ts - b.ts)[0];
      const ev = anchor ? anchor.hash : (t.checked ? '无提交锚⚠️' : '—');
      L.push(`${t.id}  ${when.padEnd(10)}  ${clip(t.desc, 44).padEnd(46)}${ev}`);
    }
  } else {
    L.push('');
    L.push('── 任务面缺失（change 目录无 tasks.md——活跃/归档双路径均未命中）──');
  }

  const evN = mergedEvents.length;
  const commits = anchors.length;
  const lastTs = evN > 0 ? mergedEvents[mergedEvents.length - 1].ts : birthTs;
  const wall = birthTs != null && lastTs != null ? Math.max(0, lastTs - birthTs) : null;
  const done = tasks ? tasks.filter((t) => t.checked).length : null;
  const stages = aggregateStageTiming(mergedEvents);
  L.push('');
  L.push(`墙钟：${wall != null ? fmtDur(wall) : '未知'}｜事件 ${evN} 条｜提交 ${commits}｜${tasks ? `任务 ${done}/${tasks.length} 勾选` : '任务面缺失'}`);
  if (stages.length > 0) {
    L.push(`阶段墙钟：${stages.map((s) => `${s.stage} ${fmtDur(s.durationMs)}`).join('｜')}`);
  }
  L.push('注：观测起点≠诞生时刻（watcher 后拉起/单飞锁盲窗）；勾选时刻精确值=task tick 侧车留痕（task-ticks.jsonl），≈=事件流顺序推断（事件不记任务 id）；描述行含机器稿截断。');
  return L.join('\n');
}

/**
 * 归档烤制文本（2026-09-28-archive-timeline-bake）：快照头注记 + renderTimeline 全文。
 * 事件流机本位（.runtime gitignore），本快照随归档包进 git 跨机可读；watcher 终拍可能晚于
 * 烤制落盘——诚实注记而非数据错误。eventsCopySkipped=副本未随包形态（尺寸超帽或读源失败，
 * 评审 P3-1：注记必须与实际产出一致，不虚报副本在场）。
 */
export function renderBakedTimeline({ change, events, tasks, anchors, birthTs, tier, bakedAtIso, eventsCopySkipped = false, tickLog = null }) {
  const head = [
    `# 合成时间线快照 — ${change}`,
    '',
    `> 烤制于归档链（${bakedAtIso}）：事件流机本位（.runtime gitignore），本快照随归档包进 git 跨机可读。`,
    '> 末尾事件（含「目录已移入 archive」终拍）可能晚于烤制未入快照；勾选时刻：精确=task tick 侧车留痕，≈=事件流顺序推断。',
    eventsCopySkipped
      ? '> 原始事件副本未随包（尺寸超帽或读源失败）——细粒度复核回本机 .runtime 或平台 observation 事件面。'
      : '> 原始事件副本：本目录 watcher-events.jsonl（时点快照）。',
    '',
  ]
  return head.join('\n') + renderTimeline({ change, events, tasks, anchors, birthTs, tier, tickLog })
}

/** change 目录双路径探测（活跃 > 归档）+ tasks.md / task-ticks.jsonl 读取 → {changeDir, tasksMd, tickLog}（缺 tasksMd=null、tickLog=空数组）。 */
export function loadChangeTasks(specBase, change) {
  const active = join(specBase, 'changes', change);
  const archived = join(specBase, 'changes', 'archive', change);
  const dir = [active, archived].find((d) => { try { return readFileSync(join(d, 'tasks.md'), 'utf8') != null } catch { return false } });
  if (!dir) return { changeDir: null, tasksMd: null, tickLog: [] };
  let tickLog = [];
  try { tickLog = parseTickLog(readFileSync(join(dir, 'task-ticks.jsonl'), 'utf8')); } catch { /* 侧车缺失/不可读按空 */ }
  return { changeDir: dir, tasksMd: readFileSync(join(dir, 'tasks.md'), 'utf8'), tickLog };
}

/** 诞生锚：change 目录工件 frontmatter created_at（requirements > proposal > design > tasks）。 */
export function readBirthTs(changeDir) {
  if (!changeDir) return null;
  for (const f of ['requirements.md', 'proposal.md', 'design.md', 'tasks.md']) {
    try {
      const m = /^created_at:\s*(\S+)/m.exec(readFileSync(join(changeDir, f), 'utf8'));
      const t = m ? Date.parse(m[1]) : Number.NaN;
      if (Number.isFinite(t)) return t;
    } catch { /* 缺件续查 */ }
  }
  return null;
}

export default { parseTaskLines, parseTickLog, inferFlipTimes, resolveCommitAnchors, renderTimeline, renderBakedTimeline, loadChangeTasks, readBirthTs };
