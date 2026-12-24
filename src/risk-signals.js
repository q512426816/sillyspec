/**
 * risk-signals.js — 风险复核共享信号词表（Layer 0 叶模块，零仓内 import）。
 * flow-review re-export 既有常量；risk-recheck 直接 import，避免循环依赖。
 */
export const PRIMITIVE_RE = /asyncio\.(?:Lock|Event|Queue|gather)|threading\.|with_for_update|IntegrityError|ON CONFLICT|AbortSignal|AbortController|signal\.abort|\.rollback\(|since=|\.cursor\(|\bnext_cursor\b/i

export const IRREVERSIBLE_PATH_RE = /(^|\/)(migrations?|alembic|ddl|auth|permissions?|acl|rbac|security|crypto|secrets?)(\/|\.|$)/i

export const IRREVERSIBLE_DDL_RE = /\b(?:ALTER\s+TABLE|CREATE\s+TABLE|DROP\s+TABLE|TRUNCATE\s+TABLE|DROP\s+COLUMN|GRANT\s+|REVOKE\s+)/i

// 通用跨语言增删行信号（只作加严触发器，不按行数/文件数/语言/框架/业务词免检）
export const DECLARATION_RE = /\b(?:export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)|module\.exports\b|exports\.\w+\s*=|public\s+(?:class|interface|enum|static|void)|protected\s+(?:class|interface|enum|static|void)|private\s+(?:class|interface|enum|static|void)|(?:function|class|interface|type|enum|struct)\s+[A-Za-z_$][\w$]*|def\s+[A-Za-z_]\w*\s*\(|func\s+[A-Za-z_]\w*\s*\(|fun\s+[A-Za-z_]\w*\s*\()/m

export const ENTRY_RE = /(?:router\.(?:get|post|put|delete|patch)|\bapp\.(?:get|post|put|delete|patch)\b|@(?:Get|Post|Put|Delete|Patch|Request)Mapping\b|\baddCommand\b|\bprogram\.command\b|\bcommand\s*\(|\bentrypoint\b|\bmain\s*\()/i

export const PERMISSION_RE = /\b(?:permission|permissions|auth|authz|authorize|role|roles|acl|rbac|policy|policies|grant|revoke)\b/i

// ── micro 专用收窄信号（2026-12-24-micro-escalation-governance，D-001@v1）──────────────────
// micro 升档只看「对外契约」与「权限原语」：前端组件内新增 type X / function f()、useAuth/role 字样不再触发；
// 上面两个共享常量（DECLARATION_RE / PERMISSION_RE）与 risk-recheck 的 v3 补答判定零变化。
// 收窄口径：声明 = export（含 default / 列表 re-export）/ module.exports / exports.x = / public·protected 类 /
// python 公开 def（非下划线）/ Go 导出 func（首字母大写）；权限 = 去掉裸 auth / role（用户裁决）。
export const MICRO_CONTRACT_RE = /\b(?:export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\b|export\s*\{|module\.exports\b|exports\.\w+\s*=|public\s+(?:class|interface|enum)\s+[A-Za-z_]|protected\s+(?:class|interface|enum)\s+[A-Za-z_]|def\s+[A-Za-z]\w*\s*\(|func\s+[A-Z]\w*\s*\()/m

export const MICRO_PERMISSION_RE = /\b(?:permission|permissions|authz|authorize|acl|rbac|policy|policies|grant|revoke)\b/i

export default { PRIMITIVE_RE, IRREVERSIBLE_PATH_RE, IRREVERSIBLE_DDL_RE, DECLARATION_RE, ENTRY_RE, PERMISSION_RE, MICRO_CONTRACT_RE, MICRO_PERMISSION_RE }
