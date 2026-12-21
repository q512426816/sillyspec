# 决策知识 — legacy-dup-sample

> 本文件为平台仓 multi-agent-platform 知识库真实数据形态的脱敏测试夹具（2026-12-14-sillyspec-c1-c3-knowledge task-04）。
> 形态①（frontend_components.md 形态）：legacy 局部号 D-002@v1 多条来自不同变更——变更名不同即不同身份，裸 `号@版本` 键会丢记录。
> 形态②（backend.md:5 / :159 形态）：变更名为空的同侧同身份键两条 (null, D-001@v1)——同侧重复身份键，MUST NOT 归约为单值。
> 形态③（fr/backend.md FR-backend-146 / FR-backend-156 同变更同锚 #FR-07 + 取代链引用）属 FR 文件形态，在测试内联构造（见 test/merge-driver.test.mjs 与 test/knowledge-duplicate-ids.test.mjs）。

## D-002@v1 plan 模式采用强确认交互
状态：implemented
变更：2026-10-20-codex-confirm-mode

## D-002@v1 平台用户头像存文件中心
状态：implemented
变更：2026-11-01-avatar-file-center

## D-002@v1 第三方登录回调签名校验
状态：implemented
变更：2026-11-10-oauth-callback-signature

## D-001@v1 plan 模式采用强确认交互（无变更行 legacy）
状态：implemented
锚点：src/plan.ts:12

## D-001@v1 平台用户头像存文件中心（无变更行 legacy）
状态：implemented
锚点：src/avatar.ts:34
