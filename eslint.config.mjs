/**
 * eslint.config.mjs — lint 门的静态缺陷小集（2026-11-30-lint-undef-gate）
 *
 * 背景：lint 门（test/check-syntax.mjs）长期只有 `node --check` 语法解析，结构上测不到
 * 未声明变量——2026-11-30 审计实证 4 处 no-undef 长期存活（被 fail-soft catch 吞成死功能
 * /静默降级）。本 config 是 check-syntax 第二阶段的规则面（npx eslint@9.39.5 运行时拉取，
 * 不进 devDependencies——保持极简依赖面；版本锁死保证多机判定一致）。
 *
 * 规则纪律：只收 error 级零误报的真 bug 形态（未声明变量/const 重赋值/重复键/不可达/
 * 自比较/finally 吞返回值等）。no-unused-vars 等 130+ 现存命中的清理型规则刻意排除
 * ——混入会阻断全仓 lint，留待后续专项治理。
 */
const nodeGlobals = {
  // Node ≥22 全局面（src 全仓实测口径：AbortController/TextDecoder/WebAssembly 等都在用）
  process: 'readonly', Buffer: 'readonly', console: 'readonly', global: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  setImmediate: 'readonly', clearImmediate: 'readonly', queueMicrotask: 'readonly',
  __dirname: 'readonly', __filename: 'readonly', require: 'readonly', module: 'readonly', exports: 'readonly',
  fetch: 'readonly', structuredClone: 'readonly', crypto: 'readonly', navigator: 'readonly',
  Worker: 'readonly', MessageChannel: 'readonly', MessagePort: 'readonly', BroadcastChannel: 'readonly',
  PerformanceObserver: 'readonly', performance: 'readonly', EventTarget: 'readonly', Event: 'readonly',
  DOMException: 'readonly', WebAssembly: 'readonly', Atomics: 'readonly', SharedArrayBuffer: 'readonly',
  AbortController: 'readonly', AbortSignal: 'readonly', TextDecoder: 'readonly', TextEncoder: 'readonly',
  URL: 'readonly', URLSearchParams: 'readonly', Blob: 'readonly', File: 'readonly', FormData: 'readonly',
  Headers: 'readonly', Request: 'readonly', Response: 'readonly', ReadableStream: 'readonly',
  WritableStream: 'readonly', TransformStream: 'readonly', CompressionStream: 'readonly', DecompressionStream: 'readonly',
  BigInt: 'readonly', BigInt64Array: 'readonly', BigUint64Array: 'readonly',
  globalThis: 'readonly', WebSocket: 'readonly',
}

export default [
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: nodeGlobals,
    },
    rules: {
      // 未声明变量（根因目标——fail-soft 吞 ReferenceError 的死功能形态）
      'no-undef': 'error',
      // 修复引入的回归形态（const 声明后被赋值，运行时必抛 TypeError）
      'no-const-assign': 'error',
      // 对象字面量重复键（静默覆盖 + 合并残留形态）
      'no-dupe-keys': 'error',
      // 同批零误报真 bug 形态
      'no-unreachable': 'error',
      'no-func-assign': 'error',
      'no-dupe-args': 'error',
      'no-duplicate-case': 'error',
      'no-import-assign': 'error',
      'no-class-assign': 'error',
      'no-unsafe-finally': 'error',
      'no-self-compare': 'error',
      'no-self-assign': 'error',
      'no-useless-backreference': 'error',
      'no-empty-character-class': 'error',
    },
  },
]
