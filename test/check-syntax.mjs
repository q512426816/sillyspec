import { spawn } from 'node:child_process'
import { cpus } from 'node:os'
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

function collect(root) {
  const files = []
  function walk(dir) {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) {
        walk(full)
        continue
      }
      if (/\.(js|cjs|mjs)$/.test(entry)) files.push(full)
    }
  }
  walk(root)
  return files
}

const srcFiles = collect('src')
const testFiles = collect('test')

// 1. 语法检查（src + test）——2026-11-30-lint-parallel：并发池（cpu-1，上限 8）。
// 旧串行 1128 个 node --check 本机实测 124s；并行后目标 <20s。失败码聚合，任一失败非零退出。
const allFiles = [...srcFiles, ...testFiles].sort()
const CHECK_LIMIT = Math.max(2, Math.min(8, (cpus().length || 4) - 1))
function checkOne(file) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--check', file], { stdio: 'inherit' })
    child.on('close', (code) => resolve(code === 0 ? 0 : 1))
    child.on('error', () => resolve(1))
  })
}
{
  let idx = 0
  const failures = []
  const workers = Array.from({ length: Math.min(CHECK_LIMIT, allFiles.length) }, async () => {
    for (;;) {
      const i = idx++
      if (i >= allFiles.length) break
      if (await checkOne(allFiles[i]) !== 0) failures.push(allFiles[i])
    }
  })
  await Promise.all(workers)
  if (failures.length > 0) {
    console.error('\n❌ 语法检查失败 ' + failures.length + ' 个文件：')
    for (const f of failures) console.error('  - ' + f)
    process.exit(1)
  }
}

// 2. 内容规则：test/ 禁用 console 的 assert 方法（拆字定义 BAD，避免本文件自匹配）。
//    该方法失败只打印不抛，run-tests.mjs runner 按 exit 0 判通过 → 断言全假也显示绿。
//    test/ 必须用 node:assert（失败抛错→非零 exit→runner 捕获）。
const BAD = 'console' + '.assert'
const contentErrors = []
for (const file of testFiles.sort()) {
  const content = readFileSync(file, 'utf8')
  if (content.includes(BAD)) {
    contentErrors.push(`${file}: 禁用 ${BAD}（失败不抛致 runner 误判通过），改用 node:assert 的 assert()`)
  }
}
if (contentErrors.length) {
  console.error('\n⚠️ lint 内容规则违规（test/）：')
  for (const e of contentErrors) console.error('  - ' + e)
  process.exit(1)
}

// 3. 未引用导出检测（22e-b，性能#7）：src/ 非入口模块的 export 符号在 src/+test/ 其余文件
//    零引用即报（A6 propose.js 死码、22d onboard 孤儿先例只能人肉 grep 发现）。
//    入口白名单：bin 入口、CLI index.js、各 stage 定义（动态经 stages/index.js registry 消费）。
//    判定是文本级（import { X } / import(X) / 字符串引用），不解析 AST——零依赖与现有 lint 一致。
const ENTRY_WHITELIST = new Set([
  'src/index.js', 'src/version.js', 'src/db.js', 'src/db-engine.js',
  'src/fs-atomic.js', 'src/git-helper.js', 'src/version.js',
  'src/docs-check.js', // applyFixes 经 CLI index.js docs 子命令消费（task-03 接线前零文本引用，2026-08-18-platform-map-auto-anchors）
])
// 符号级 pending 白名单（22e-b「收进白名单」通道，docs-check.js 先例的符号粒度形态）：跨 task
// 分批落盘的契约导出——producer task 先落盘、consumer task 接线前零 src/+test 文本引用。
// 条目必须带变更名与接线归期注释，接线落地（引用出现）后删除条目。
const PENDING_EXPORT_WHITELIST = new Map([
  // （2026-09-17-api-coverage-smoke 五条目接线已全部落地后清空过一轮：test/api-coverage-matrix
  //  .test.mjs 18 处引用覆盖全部符号，按白名单纪律删除。ql-20260918-001）
  // collectProbe8DiffFiles：2026-09-18-probe8-direct-compare task-01 provides 契约
  // （diff-files-collector：diffFiles/fileClassification/designOnlyPaths/fallbackMode），
  // 接线归期=本变更 task-05（runProbe8PayloadParity 文件源切换）——落地引用后删除本条目。
  // extractFrontendPayloadFields / isSegmentSuffix：2026-09-18-probe8-direct-compare task-02
  // provides 契约（frontend-extractor：fields/fieldLines/urlsByCall；isSegmentSuffix 为段边界
  // 后缀匹配 helper，供 task-04 URL×端点关联消费），接线归期=本变更 task-04（前端面提取器
  // 接入对账）——落地引用后删除本条目。
  // extractBackendFields / createTypeResolver：2026-09-18-probe8-direct-compare task-03 provides
  // 契约（backend-extractor：extractBackendFields/backendAllFields/requiredFields；createTypeResolver
  // 为二趟全仓类型解析回调工厂），接线归期=本变更 task-04（对账消费）/ task-05（runVerifyProbes
  // 调用侧组装）——落地引用后删除本条目。
  // comparePayloadFields / renderDirectCompareSection：2026-09-18-probe8-direct-compare task-04
  // provides 契约（compare-and-render：漂移嫌疑/必填漏发嫌疑对账 + direct-compare 子段渲染），
  // 同文件内消费（runProbe8PayloadParity 组装块/renderProbe8Lines 尾部子段）不计引用（检查器
  // 排除待检文件自身），接线归期=本变更 task-06（test/probe8-direct-compare.test.mjs 落地跨文件
  // 引用）——落地后删除本条目。
  // 并行会话在途文件（2026-09-18-probe8-direct-compare verify 期发现）：src/fr-index.js 是主仓并行
  // 会话未完成产物（baseline 6bc3b9d 已注明排除归因），其测试归该会话——接线后删条目。
  ['resolveTouchedDomains', 'src/fr-index.js'],
  // flow-validity 契约导出（2026-12-30-closure-no-rework-on-declaration-drift 已落盘）：DECLARATION_HEADING /
  // protocolOf 当前仅同文件内使用、跨文件引用接线前零文本引用——接线或去 export 后删条目。
  ['DECLARATION_HEADING', 'src/flow-validity.js'],
  ['protocolOf', 'src/flow-validity.js'],
  // 并发会话在途文件（2026-12-30 收口实测发现）：src/verify-diagnosis.js（配套 test/verify-failure-diagnosis.test.mjs）
  // 落盘时 VERIFY_DIAGNOSIS_SCHEMA 尚无跨文件引用——接线或去 export 后删条目（2026-12-30-init-and-spec-experience-p1-3 代录解阻 lint 门）。
  ['VERIFY_DIAGNOSIS_SCHEMA', 'src/verify-diagnosis.js'],
  // 并发会话在途文件 src/run/verify-attribution.js（2026-12-30 收口实测发现，跨文件接线前零引用）——
  // 接线或去 export 后删条目（2026-12-30-init-and-spec-experience-p1-3 代录解阻 lint 门）。
  ['ATTRIBUTION_LABELS', 'src/run/verify-attribution.js'],
  ['ALLOWED_VERDICTS', 'src/run/verify-attribution.js'],
  ['extractFailureSignatures', 'src/run/verify-attribution.js'],
  ['compareFailureSets', 'src/run/verify-attribution.js'],
  ['classifyVerifyFailure', 'src/run/verify-attribution.js'],
  ['formatAttributionLines', 'src/run/verify-attribution.js'],
  ['persistAttribution', 'src/run/verify-attribution.js'],
  ['readLatestAttribution', 'src/run/verify-attribution.js'],
  // 并发会话在途文件续录（2026-12-30 收口实测发现，跨文件接线前零引用）——接线或去 export 后删条目。
  ['isTestInfraPath', 'src/flow-micro.js'],
  ['formatMicroEscalationSummary', 'src/flow-micro.js'],
  ['hashMicroFace', 'src/micro-risk-face.js'],
  ['buildMicroCheapFace', 'src/micro-risk-face.js'],
  ['detectDependencyLayout', 'src/run/verify-input.js'],
  ['createVerificationInput', 'src/run/verify-input.js'],
  ['computeVerificationFingerprint', 'src/run/verify-input.js'],
  ['compareVerificationFingerprints', 'src/run/verify-input.js'],
  ['runControlCommand', 'src/run/verify-input.js'],
  // 并发会话在途文件（2026-12-30 收口实测发现，跨文件接线前零引用）——接线或去 export 后删条目。
  ['createFlowSnapshot', 'src/flow-snapshot.js'],
  // 并发会话在途文件 src/review-fingerprint.js（2026-12-30 收口实测发现，跨文件接线前零引用）——
  // 接线或去 export 后删条目。
  ['REVIEW_CONTENT_FP_VERSION', 'src/review-fingerprint.js'],
  ['REVIEW_CONTENT_FIELD_LABELS', 'src/review-fingerprint.js'],
  ['computeReviewContentFingerprint', 'src/review-fingerprint.js'],
  ['diffReviewContentFields', 'src/review-fingerprint.js'],
  ['shortContentHash', 'src/review-fingerprint.js'],
  ['renderReviewContentDiff', 'src/review-fingerprint.js'],
])
const dynamicEntryPatterns = [
  /await import\('\.\/stages\/(\w+)\.js'\)/,   // stages/index.js registry
]
const deadExports = []
const srcContents = new Map() // file -> content（复用读取）
for (const f of srcFiles) srcContents.set(f.replaceAll('\\', '/'), readFileSync(f, 'utf8'))
const testContents = new Map()
for (const f of testFiles) testContents.set(f.replaceAll('\\', '/'), readFileSync(f, 'utf8'))
// 全体内容合串（引用检测语料）；排除待检文件自身
const allContent = [...srcContents.entries(), ...testContents.entries()]
// 2026-11-30-lint-parallel：一次 tokenize（词边界单词集合）——旧实现对每个符号新建正则扫全量语料，
// O(符号×文件×长度)；改为集合查找 O(符号×文件)。
const tokenSets = allContent.map(([f, c]) => [f, new Set(c.match(/[A-Za-z_$][\w$]*/g) || [])])

for (const [file, content] of srcContents) {
  if (ENTRY_WHITELIST.has(file)) continue
  // stage 定义与 workflow 脚本经 registry/动态加载消费，跳过
  if (file.startsWith('src/stages/') || file.startsWith('src/scan-diff')) continue
  const namedExports = [...content.matchAll(/export\s+(?:async\s+)?(?:function|const|class)\s+([A-Za-z_$][\w$]*)/g)]
    .map(m => m[1])
  if (namedExports.length === 0) continue
  const isStageIndex = file === 'src/stages/index.js'
  if (isStageIndex) continue // registry 自身
  for (const sym of namedExports) {
    if (PENDING_EXPORT_WHITELIST.get(sym) === file) continue // pending 契约导出（接线归期见白名单注释）
    // 宽松文本级判定：符号名出现在其他任一 src/+test/ 文件即算引用（防误报优先；
    // 动态 import 字符串路径、destructure、注释提及都会命中——代价是漏报，可接受）
    const referenced = tokenSets.some(([f2, tokens]) => f2 !== file && tokens.has(sym))
    if (!referenced) {
      deadExports.push(`${file}: export \`${sym}\` 在 src/+test/ 其余文件零引用`)
    }
  }
}
if (deadExports.length) {
  // hard fail（22e-b 首版 advisory → 21 候选全仓核验后收紧）：text 级判定只查「src+test 其余文件
  // 零引用」——packages/bin/templates 不 import src（实证），stages/ 与 scan-diff 动态加载已跳过，
  // 入口模块白名单豁免。确为有意导出（如供外部包消费）时用注释标注或收进白名单，勿静默积累死码。
  console.error(`\n❌ 未引用导出 ${deadExports.length} 项（src/ 死码：src+test 其余文件零引用，见 22e-b 裁决）：`)
  for (const e of deadExports) console.error('  - ' + e)
  process.exit(1)
}

// ── module-map 覆盖检查（2026-09-07，「补录债」机制化：新文件落 src/ 必须录 _module-map.yaml
//    paths——否则模块卡匹配/影响推导/上下文注入对该文件全盲。历史欠账 14 个已于同批补录归零）──
{
  const mapPath = join('.sillyspec', 'docs', 'sillyspec', 'modules', '_module-map.yaml')
  if (existsSync(mapPath)) {
    const yamlText = readFileSync(mapPath, 'utf8')
    const covered = [...yamlText.matchAll(/^(\s+)- (\S+)$/gm)].map(m => m[2].replaceAll('\\', '/'))
    const uncovered = srcFiles.map(f => f.replaceAll('\\', '/')).filter(f => !covered.some(c => {
      const cc = c.endsWith('/') ? c.slice(0, -1) : c
      return f === cc || f.startsWith(cc + '/')
    }))
    if (uncovered.length) {
      console.error(`\n❌ src/ 未录 module-map ${uncovered.length} 个文件（模块归属盲区：模块卡匹配/影响推导/上下文注入对它们全盲）：`)
      for (const f of uncovered) console.error('  - ' + f)
      console.error('  修复：在 .sillyspec/docs/sillyspec/modules/_module-map.yaml 对应模块 paths 补录（或建新模块条目）')
      process.exit(1)
    }
  }
}

// 5. ESLint 静态缺陷小集（2026-11-30-lint-undef-gate）：node --check 测不到未声明变量
//    （作用域解析缺失）——4 处 no-undef 长期存活的根因。exit 1=真违规阻断；工具不可用
//    （exit≥2/spawn 失败/超时，如离线拉不到 npx 包）warn 留痕跳过，语法门不受影响。
{
  const { runStaticLint } = await import('./_static-lint.mjs')
  const r = await runStaticLint(['src', 'bin'])
  if (r.code === 1) {
    console.error('\n❌ ESLint 静态缺陷门未过（未声明变量/const 重赋值/重复键等）：')
    console.error(r.output.trim())
    process.exit(1)
  }
  if (r.code === null) {
    console.warn(`\n⚠️ ESLint 静态缺陷门跳过（${r.reason}）——本轮仅语法/内容/死码/映射面生效，静态缺陷面留待网络可用环境`)
  }
}

console.log(`Checked ${allFiles.length} JavaScript files (src ${srcFiles.length} + test ${testFiles.length}); test/ 内容规则通过 + 未引用导出 ${deadExports.length} 项（hard fail）+ module-map 覆盖全 + ESLint 静态缺陷门`)
