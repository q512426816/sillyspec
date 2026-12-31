/**
 * 审查经济学文案回归（2026-12-04-review-speed-transparency FR-01/02/04/05）
 *
 * 断言对象是 prompt 源文本（src/stages/brainstorm.js Grill 步 + src/stages/plan.js 审查步），
 * 防止后续改版把批量取证预算/三档平铺/reviewScope/--refresh-hash/model 轻快档等要求改丢。
 * 红性依据：以上关键词在 baseline（0855c484）版本均不存在（git grep 可复核）。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const brainstorm = readFileSync(join(root, 'src', 'stages', 'brainstorm.js'), 'utf8')
const plan = readFileSync(join(root, 'src', 'stages', 'plan.js'), 'utf8')

let total = 0
let failed = 0
function assert(condition, msg) {
  total++
  if (!condition) { failed++; console.log(`  ❌ FAIL: ${msg}`) }
  else console.log(`  ✅ PASS: ${msg}`)
}

console.log('\n=== 审查经济学文案（brainstorm.js + plan.js 两处同口径）===\n')

// FR-01：批量取证预算
{
  for (const [name, src] of [['brainstorm', brainstorm], ['plan', plan]]) {
    assert(src.includes('取证动作') && src.includes('批量取证'),
      `${name}: 三律文案含「取证动作」与「批量取证」`)
    assert(src.includes('单文件整读仅限主审文档'),
      `${name}: 含「单文件整读仅限主审文档」指引`)
  }
  assert(!brainstorm.includes('请求预算硬上限'), 'brainstorm: 旧口径「请求预算硬上限」已移除')
  assert(!plan.includes('子代理请求上限'), 'plan: 旧口径「子代理请求上限」已移除')
}

// FR-02：三档平铺（Grill 派发纪律 + 输出格式节）
{
  assert(brainstorm.includes('三档平铺'), 'brainstorm: 派发纪律含「三档平铺」')
  assert(brainstorm.includes('非阻断 gap'),
    'brainstorm: 三档第三档「非阻断 gap」命名在案（派发纪律或输出格式）')
  assert(brainstorm.includes('## 非阻断 gap（三档平铺第三档'),
    'brainstorm: 输出格式节含「非阻断 gap」平铺段（禁止折叠进 review.json 不外显）')
  assert(brainstorm.includes('实现者视角追问') && brainstorm.includes('阻断项'),
    'brainstorm: 三档另两档（阻断项/实现者视角追问）命名在案')
}

// FR-04：增量复审律（--refresh-hash + reviewScope 更新）
{
  for (const [name, src] of [['brainstorm', brainstorm], ['plan', plan]]) {
    assert(src.includes('--refresh-hash'),
      `${name}: 增量复审律含 --refresh-hash（resume 前钉死 docHash）`)
    assert(src.includes('reviewScope') && src.includes('coveredItems'),
      `${name}: 增量复审律含 reviewScope 与 coveredItems 更新要求`)
  }
  assert(brainstorm.includes('增量通过：仅覆盖首轮'),
    'brainstorm: 含「增量通过：仅覆盖首轮」覆盖面声明（汇报须原样带上）')
}

// FR-05：子代理 model 轻快档建议
{
  for (const [name, src] of [['brainstorm', brainstorm], ['plan', plan]]) {
    assert(src.includes('轻快档'),
      `${name}: 派发指引含 model 轻快档建议`)
  }
}

// 契约同步面：stage-review.js 契约文本含 reviewScope 说明与示例
{
  const stageReview = readFileSync(join(root, 'src', 'stage-review.js'), 'utf8')
  assert(stageReview.includes('reviewScope') && stageReview.includes('"mode": "full", "fullReReview": true'),
    'stage-review: 契约含 reviewScope 说明与完整示例行')
}

// ── S3 双视角并联（2026-12-04-s3-dual-lens-review FR-01/02/03/05）──
{
  for (const [name, src] of [['brainstorm', brainstorm], ['plan', plan]]) {
    assert(src.includes('双视角'), `${name}: S3 含「双视角」`)
    assert(src.includes('A 视角') && src.includes('B 视角'), `${name}: A/B 视角命名在案`)
    assert(src.includes('review-A.json') && src.includes('review-B.json'), `${name}: 含 review-A/B.json 中间件`)
    assert(src.includes('lens'), `${name}: 含 lens 标注`)
    assert(src.includes('分歧'), `${name}: 二轮只复核分歧`)
  }
  assert(!brainstorm.includes('两轮独立评审（第二轮聚焦首轮未决项）'), 'brainstorm: 旧串行表述已移除')
  assert(!plan.includes('S3=两轮独立评审（视角互补，第二轮聚焦首轮未决项）'), 'plan: 旧串行表述已移除')

  // B 视角对账清单四类（FR-02）
  assert(brainstorm.includes('B 视角对账清单'), 'brainstorm: 含 B 视角对账清单小节')
  for (const kw of ['数据模型完整性', 'FR↔决策↔任务覆盖', '计数与路径跨文档一致', '文档自洽']) {
    assert(brainstorm.includes(kw), `brainstorm B 视角清单含「${kw}」`)
  }
  // plan B 视角对账点（FR-03）——ed165010 文案统一：测试绑定→验证方式，第四项随现行渲染文案
  for (const kw of ['FR↔任务覆盖', 'allowed_paths', '验证方式↔任务验收', '依赖无环']) {
    assert(plan.includes(kw), `plan B 视角对账点含「${kw}」`)
  }
}

console.log(`\n${'='.repeat(50)}`)
console.log(`✅ 通过: ${total - failed}  ❌ 失败: ${failed}`)
console.log('='.repeat(50))
if (failed > 0) process.exit(1)
