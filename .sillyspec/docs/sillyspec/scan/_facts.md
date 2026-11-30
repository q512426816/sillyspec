---
author: t
created_at: 2026-11-30 15:49:09
source_commit: bb241cb2
updated_at: 2026-11-30T07:49:09.963Z
generator: sillyspec-scan
---

# scan 事实底稿（CLI 确定性抽取）

> 生成：sillyspec scan facts · 2026-11-30 15:28:51 · 范围：（主项目根） · git HEAD：180c6ffa
> 本文件由 CLI 机器生成（零 AI token）。子代理**禁止重新 grep 发现**下列机械事实，只做解读与成文；与源码冲突时以本底稿为准并标注差异。

## 项目类型与清单

- 类型判定：nodejs（包名 sillyspec）
- 清单文件：package.json
- 源码规模：240 个源文件 / 6815KB

## 依赖清单

@inquirer/prompts, chalk, chokidar, js-yaml, open, ora, ws

## package.json scripts

- test:core = node --test test/preview-migration.test.mjs test/preview-progress.test.mjs test/preview-outlet.test.mjs test/preview-gc.test.mjs test/preview-gate-isolation.test.mjs test/db-engine.test.mjs test/db-concurrency.test.mjs test/db-atomic-write.test.mjs test/platform-sync-schema.test.mjs test/platform-sync-serialization.test.mjs test/change-ownership-guards.test.mjs test/watcher.test.mjs test/watcher-alerts.test.mjs test/watcher-timeline.test.mjs test/sentinel-rules.test.mjs test/handoff.test.mjs test/execution-mode-render.test.mjs test/knowledge-inbox.test.mjs test/knowledge-baseline.test.mjs test/quick-laststep-fourfields-preview.test.mjs test/doctor-align-execute-progress.test.mjs test/test-ledger.test.mjs test/test-bindings.test.mjs test/flow-draft-binding-extract.test.mjs test/gate-snapshot-lifecycle.test.mjs test/gate-snapshot-cleanup.test.mjs test/verify-trace-residual.test.mjs test/platform-creds-fallback.test.mjs test/archive-timeline-bake.test.mjs test/doc-ref-check.test.mjs test/flow-status-json.test.mjs test/flow-status-title.test.mjs test/flow-resume-title.test.mjs test/datetime-timeago.test.mjs test/resume-domain-flip.test.mjs test/fr-regress-cap-drop.test.mjs test/fr-priority-overlap.test.mjs test/archive-commit-suggest-race.test.mjs test/flow-done-fail-brief.test.mjs test/verify-probes-refresh-backup.test.mjs test/taskcard-yaml-triage-validate.test.mjs test/gate-last-reader.test.mjs test/status-multi-active-list.test.mjs test/gate-docs-only.test.mjs test/probe7-fr-prefill.test.mjs test/plan-fill-batch-config.test.mjs test/step-guide-prune.test.mjs test/gate-stage-review-hint.test.mjs test/design-ref-suggest.test.mjs test/flow-friction-batch3.test.mjs test/wave-auto-adopt.test.mjs test/test-incremental-rerun.test.mjs test/target-files-main-docs-rescue.test.mjs test/knowledge-graph.test.mjs test/explore-graph-guidance.test.mjs test/git-helper-input.test.mjs test/push-plan.test.mjs test/push-cli.test.mjs test/push-skill.test.mjs test/flow-guidance.test.mjs
- test = node test/run-tests.mjs
- lint = node test/check-syntax.mjs
- eval:dry = node eval/run.mjs --dry-run
- eval:pilot = node eval/run.mjs --pilot
- eval:knowledge = node eval/knowledge/run.mjs

## 后端端点（4 条）

- `GET /api/path` — `src/endpoint-extractor.js:103`
- `GET /api` — `src/endpoint-extractor.js:105`
- `GET /api/api/xxx` — `src/endpoint-extractor.js:132`
- `GET /api` — `src/endpoint-extractor.js:149`

## 前端 API 调用（10 条）

- `POST ${cfg.url.replace(/\/+$/, ` — `src/agent-session-log.js:1070`
- `GET /api/xxx` — `src/endpoint-extractor.js:315`
- `GET /api/xxx` — `src/endpoint-extractor.js:317`
- `POST /api/xxx` — `src/endpoint-extractor.js:318`
- `GET /api/xxx` — `src/endpoint-extractor.js:319`
- `POST /path` — `src/endpoint-extractor.js:333`
- `POST /api/xxx` — `src/endpoint-extractor.js:365`
- `POST ${cfg.url.replace(/\/+$/, ` — `src/knowledge-hits.js:76`
- `POST {param}{param}` — `src/knowledge-vector.js:165`
- `POST ${cfg.url.replace(/\/$/, ` — `src/quicklog.js:459`

