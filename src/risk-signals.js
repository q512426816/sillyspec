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

export default { PRIMITIVE_RE, IRREVERSIBLE_PATH_RE, IRREVERSIBLE_DDL_RE, DECLARATION_RE, ENTRY_RE, PERMISSION_RE }
