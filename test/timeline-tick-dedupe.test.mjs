import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inferEvents, dedupeSampledTaskDone } from '../src/watcher.js'
import { mergeTaskDoneEvents, renderTimeline } from '../src/timeline.js'
import { detectBatchCheckCadence } from '../src/sentinel-assertions.js'
import { autoTickAfterGate, untickTasksMd } from '../src/flow-micro.js'
import { runtimeStatePath } from '../src/runtime-paths.js'

const snap = (checked, ts = 1000) => ({
  ts,
  files: { 'tasks.md': { hash: `h${checked}`, stage: 'tasks', checked } },
})

test('inferEvents: 采样 task-done 无 source（现状基线）', () => {
  const ev = inferEvents(snap(0, 1000), snap(2, 2000))
  const td = ev.find((e) => e.kind === 'task-done')
  assert.ok(td)
  assert.equal(td.detail, 'checked 0→2')
  assert.equal(td.source, undefined)
})

test('写入层去重：同跳精确事件在场 → 采样不发', () => {
  const events = [{ kind: 'task-done', stage: 'tasks', detail: 'checked 0→2', ts: 2000, provisional: true }]
  const prior = [{ kind: 'task-done', stage: 'tasks', detail: 'checked 0→2', ts: 1900, source: 'task-tick' }]
  assert.deepEqual(dedupeSampledTaskDone(events, prior), [])
})

test('写入层去重：精确序列覆盖采样区间（0→1 + 1→2 覆盖 0→2）', () => {
  const events = [{ kind: 'task-done', stage: 'tasks', detail: 'checked 0→2', ts: 2000 }]
  const prior = [
    { kind: 'task-done', stage: 'tasks', detail: 'checked 0→1', ts: 1000, source: 'task-tick' },
    { kind: 'task-done', stage: 'tasks', detail: 'checked 1→2', ts: 1500, source: 'task-tick' },
  ]
  assert.deepEqual(dedupeSampledTaskDone(events, prior), [])
})

test('写入层去重：未覆盖采样照发；非 task-done / 已有 source / 首现带已勾保留', () => {
  const events = [
    { kind: 'file-update', stage: 'tasks', detail: 'tasks.md 内容变更', ts: 1 },
    { kind: 'task-done', stage: 'tasks', detail: 'checked 0→3', ts: 2000 },
  ]
  const prior = [{ kind: 'task-done', stage: 'tasks', detail: 'checked 0→1', ts: 1000, source: 'task-tick' }]
  const out = dedupeSampledTaskDone(events, prior)
  assert.equal(out.length, 2)
  const withSource = [{ kind: 'task-done', stage: 'tasks', detail: 'checked 0→2', ts: 2, source: 'task-tick' }]
  assert.equal(dedupeSampledTaskDone(withSource, prior).length, 1)
  const seenFirst = [{ kind: 'task-done', stage: 'tasks', detail: 'checked 0→1', ts: 5 }]
  assert.equal(dedupeSampledTaskDone(seenFirst, []).length, 1)
})

test('展示层合并：同窗口同跳按 source 优先合一行；超窗口不合并', () => {
  const events = [
    { ts: 10000, kind: 'task-done', stage: 'tasks', detail: 'checked 0→2' },
    { ts: 13000, kind: 'task-done', stage: 'tasks', detail: 'checked 0→2', source: 'task-tick' },
    { ts: 90000, kind: 'task-done', stage: 'tasks', detail: 'checked 2→4' },
  ]
  const merged = mergeTaskDoneEvents(events)
  assert.equal(merged.length, 2)
  assert.equal(merged[0].source, 'task-tick')
  assert.equal(merged[1].detail, 'checked 2→4')
  const far = [
    { ts: 1000, kind: 'task-done', stage: 'tasks', detail: 'checked 0→2' },
    { ts: 7000, kind: 'task-done', stage: 'tasks', detail: 'checked 0→2' },
  ]
  assert.equal(mergeTaskDoneEvents(far).length, 2)
})

test('renderTimeline：一次翻格只显一行 task-done', () => {
  const events = [
    { ts: 10000, kind: 'task-done', stage: 'tasks', detail: 'checked 0→2' },
    { ts: 13000, kind: 'task-done', stage: 'tasks', detail: 'checked 0→2', source: 'task-tick' },
  ]
  const out = renderTimeline({ change: 'c', events, tasks: null, anchors: [], birthTs: 5000, tier: 'thin' })
  const lines = out.split('\n').filter((l) => l.includes('checked 0→2'))
  assert.equal(lines.length, 1)
})

test('节奏门口径不变：精确事件 source 去重口径照旧', () => {
  const covered = [
    { ts: 1, kind: 'task-done', stage: 'tasks', detail: 'checked 0→1', source: 'task-tick' },
    { ts: 2, kind: 'task-done', stage: 'tasks', detail: 'checked 1→2', source: 'task-tick' },
    { ts: 3, kind: 'task-done', stage: 'tasks', detail: 'checked 0→2' },
  ]
  assert.equal(detectBatchCheckCadence(covered), null)
  const strided = [
    { ts: 1, kind: 'task-done', stage: 'tasks', detail: 'checked 0→1' },
    { ts: 2, kind: 'task-done', stage: 'tasks', detail: 'checked 1→5' },
  ]
  const worst = detectBatchCheckCadence(strided)
  assert.ok(worst && worst.from === 1 && worst.to === 5)
})

test('autoTickAfterGate：逐行精确事件 + 侧车 + autopilot_ticked；写入层去重覆盖；untick 可逆', () => {
  const specBase = mkdtempSync(join(tmpdir(), 'micro-tick-'))
  try {
    const change = '2026-09-01-micro-t'
    const changeDir = join(specBase, 'changes', change)
    mkdirSync(changeDir, { recursive: true })
    writeFileSync(join(changeDir, 'tasks.md'), '# 任务\n\n- [ ] task-01: a\n- [ ] task-02: b\n')
    writeFileSync(join(changeDir, 'flow-state.yaml'), 'tier: thin\n')
    const runtimeRoot = join(specBase, '.runtime')
    const r = autoTickAfterGate({ changeName: change, cwd: specBase, specBase, runtimeRoot })
    assert.equal(r.checked, 2)
    assert.equal(r.total, 2)
    const md = readFileSync(join(changeDir, 'tasks.md'), 'utf8')
    assert.equal((md.match(/^- \[x\] /gm) || []).length, 2)
    const fsText = readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8')
    assert.match(fsText, /auto_ticked: true/)
    assert.match(fsText, /autopilot_ticked: 2/)
    const eventsPath = runtimeStatePath(runtimeRoot, `watcher-events-${change}.jsonl`)
    const evs = readFileSync(eventsPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    assert.equal(evs.length, 2)
    assert.deepEqual(evs.map((e) => e.detail), ['checked 0→1', 'checked 1→2'])
    assert.ok(evs.every((e) => e.source === 'task-tick'))
    assert.deepEqual(dedupeSampledTaskDone([{ kind: 'task-done', stage: 'tasks', detail: 'checked 0→2' }], evs), [])
    const sidecar = readFileSync(join(changeDir, 'task-ticks.jsonl'), 'utf8').trim().split('\n')
    assert.equal(sidecar.length, 2)
    const back = untickTasksMd({ tasksMd: md })
    assert.equal((back.match(/^- \[ \] /gm) || []).length, 2)
  } finally {
    rmSync(specBase, { recursive: true, force: true })
  }
})
