import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { cmdKnowledge, cmdPropose, cmdValidate, cmdRefresh, cmdSearch, buildSearchMatches } from '../src/stages/knowledge.js'
import { buildResultFromPlatform, layerLabel } from '../src/knowledge-vector.js'
import { collectLayeredAlwaysKnowledge } from '../src/knowledge-scope.js'
import { distillIntoKnowledge, assertNotSharedGlobalTarget } from '../src/decision-distill.js'

const temps = []
function makeTmp(prefix = 'sillyspec-layering-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temps.push(dir)
  return dir
}

function captureConsole(fn) {
  const logs = []
  const orig = console.log
  console.log = (...args) => logs.push(args.map(String).join(' '))
  return Promise.resolve()
    .then(fn)
    .finally(() => { console.log = orig })
    .then(() => logs.join('\n'))
}

afterEach(() => {
  while (temps.length > 0) {
    const d = temps.pop()
    try { rmSync(d, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

describe('2026-12-03-knowledge-layering', () => {
  it('FR-01: --spec-dir 指向 shared 子树 propose/validate/eval 排除与悬空 fail-loud', async () => {
    const root = makeTmp()
    const sharedProject = join(root, '.sillyspec', 'shared', 'project')
    mkdirSync(join(sharedProject, 'knowledge', 'eval'), { recursive: true })
    writeFileSync(join(sharedProject, 'knowledge', 'INDEX.md'), '# Knowledge Index\n\n## Conventions\n- [conventions.md](conventions.md) — 规范\n', 'utf8')
    writeFileSync(join(sharedProject, 'knowledge', 'conventions.md'), '# 规范\n\n内容\n', 'utf8')
    writeFileSync(join(sharedProject, 'knowledge', 'eval', 'probe.md'), '# Eval Probe\n\n不应被 unregistered_file 报警告\n', 'utf8')

    // 1. propose 到 shared/project 落 proposed/，frontmatter 含 source: layer-promote
    const propOut = await captureConsole(() =>
      cmdPropose(root, ['--title', '跨仓规范', '--category', 'conventions', '--from', 'layer-promote', '--body', '正文内容\n\n来源：knowledge/conventions.md#锚'], { specDir: sharedProject })
    )
    const propJson = JSON.parse(propOut)
    assert.equal(propJson.ok, true)
    const propFile = join(sharedProject, propJson.path)
    assert.equal(existsSync(propFile), true)
    const propText = readFileSync(propFile, 'utf8')
    assert.match(propText, /source:\s*layer-promote/)
    assert.match(propText, /category:\s*conventions/)
    assert.match(propText, /status:\s*pending_review/)

    // 2. validate 排除 knowledge/eval/
    const valOut = await captureConsole(() => cmdValidate(root, [], { specDir: sharedProject }))
    const valJson = JSON.parse(valOut)
    assert.equal(valJson.ok, true)
    assert.equal((valJson.warnings || []).some((w) => String(w.path || '').includes('eval')), false)

    // 3. 悬空 --spec-dir fail-loud 且不创建孤儿目录
    const missingSpec = join(root, 'nonexistent', 'shared', 'project')
    for (const run of [
      () => cmdPropose(root, ['--title', '孤儿测试', '--body', 'x'], { specDir: missingSpec }),
      () => cmdValidate(root, [], { specDir: missingSpec }),
      () => cmdRefresh(root, [], { specDir: missingSpec }),
      () => cmdKnowledge(['digest', '--json'], root, { specDir: missingSpec, json: true }),
      () => cmdKnowledge(['scope', '--json'], root, { specDir: missingSpec, json: true }),
    ]) {
      const out = await captureConsole(run)
      const j = JSON.parse(out)
      assert.equal(j.ok, false)
      assert.equal(j.error?.code, 'spec_dir_missing')
      assert.equal(existsSync(missingSpec), false)
    }
  })

  it('FR-02: buildResultFromPlatform 跨层 layer 标注与无 layer 零回归', () => {
    const root = makeTmp()
    const kDir = join(root, '.sillyspec', 'knowledge')
    mkdirSync(join(kDir, 'decisions'), { recursive: true })
    writeFileSync(join(kDir, 'INDEX.md'), '# Index\n\n## Decisions\n- core → [core](decisions/core.md)\n', 'utf8')
    writeFileSync(join(kDir, 'decisions', 'core.md'), [
      '# Core Decisions',
      '',
      '## D-core-001@v1 本地决策',
      '状态：implemented',
      '变更：2026-12-01-demo',
      '理由：本地理由',
    ].join('\n'), 'utf8')

    // 1. 无 layer 字段：保持现状零回归
    const legacy = buildResultFromPlatform(kDir, [
      { spec_path: 'knowledge/decisions/core.md', anchor: 'D-core-001@v1', change: '2026-12-01-demo', score: 0.88 },
    ])
    assert.ok(legacy && legacy.matched)
    assert.equal(legacy.entries[0].layer, undefined)
    assert.equal(legacy.decisionHits[0].layer, undefined)

    // 2. 带 layer 字段（global / project）且 spec_path 为 <slug>/shared/<层>/knowledge/...
    const layered = buildResultFromPlatform(kDir, [
      { spec_path: 'org-repo/shared/global/knowledge/conventions.md', anchor: '全局规范', score: 0.93, layer: 'global' },
      { spec_path: 'proj-a/shared/project/knowledge/patterns.md', anchor: '项目模式', score: 0.85, layer: 'project' },
    ])
    assert.ok(layered && layered.matched)
    assert.equal(layered.entries.length, 2)
    assert.equal(layered.entries[0].layer, 'global')
    assert.equal(layered.entries[1].layer, 'project')
    assert.match(layered.entries[0].display, /通用层/)
    assert.match(layered.entries[1].display, /项目层/)
    assert.equal(layerLabel('global'), '通用层')
    assert.equal(layerLabel('project'), '项目层')

    const matches = buildSearchMatches(layered, kDir, 10, '规范')
    assert.equal(matches[0].layer, 'global')
    assert.equal(matches[1].layer, 'project')
    assert.match(matches[0].title, /通用层/)
  })

  it('FR-03: knowledge scope 自查输出与 skill 文档 repo/always 语义同步', async () => {
    const root = makeTmp()
    const kDir = join(root, '.sillyspec', 'knowledge')
    mkdirSync(kDir, { recursive: true })
    writeFileSync(join(kDir, 'conventions.md'), [
      '## 全局铁律',
      '<!-- scope: always -->',
      '所有仓遵守。',
      '',
      '## 本树约束',
      '<!-- scope: repo -->',
      '本树恒注入。',
    ].join('\n'), 'utf8')

    const jsonOut = await captureConsole(() => cmdKnowledge(['scope', '--json'], root, { json: true }))
    const parsed = JSON.parse(jsonOut)
    assert.equal(parsed.ok, true)
    const guideText = (parsed.guide || []).join('\n')
    assert.match(guideText, /本节点所在树恒注入/)
    assert.match(guideText, /所在树对所有叠加它的仓恒注入/)

    const textOut = await captureConsole(() => cmdKnowledge(['scope'], root, {}))
    assert.match(textOut, /本节点所在树恒注入/)
    assert.match(textOut, /所在树对所有叠加它的仓恒注入/)

    const skillText = readFileSync(join(process.cwd(), '.claude', 'skills', 'sillyspec-config', 'SKILL.md'), 'utf8')
    assert.match(skillText, /本节点所在树恒注入/)
    assert.match(skillText, /所在树对所有叠加它的仓恒注入/)
  })

  it('FR-04: distillIntoKnowledge 拒绝写入 shared/global 守卫断言', () => {
    const root = makeTmp()
    const changeDir = join(root, '.sillyspec', 'changes', '2026-12-03-demo')
    mkdirSync(changeDir, { recursive: true })
    writeFileSync(join(changeDir, 'decisions.md'), '## D-001@v1 测试\n- type: architecture\n- status: accepted\n', 'utf8')

    const globalKnowledge = join(root, '.sillyspec', 'shared', 'global', 'knowledge')
    assert.throws(() => assertNotSharedGlobalTarget(globalKnowledge), /shared\/global/)
    assert.throws(() => distillIntoKnowledge(changeDir, globalKnowledge, 'abc1234'), /shared\/global/)
    assert.equal(existsSync(globalKnowledge), false)

    // 正常本仓路径允许通过
    assert.doesNotThrow(() => assertNotSharedGlobalTarget(join(root, '.sillyspec', 'knowledge')))
  })

  it('FR-05: .layers 本地词面检索叠加与 flow start always 通用→项目→本仓注入链', async () => {
    const root = makeTmp()
    const specBase = join(root, '.sillyspec')
    const localK = join(specBase, 'knowledge')
    const globalK = join(specBase, '.layers', 'global', 'knowledge')
    const projectK = join(specBase, '.layers', 'project', 'knowledge')

    mkdirSync(localK, { recursive: true })
    mkdirSync(globalK, { recursive: true })
    mkdirSync(projectK, { recursive: true })

    writeFileSync(join(localK, 'INDEX.md'), '# Index\n\n## Local\n- localkey → [local.md](local.md)\n', 'utf8')
    writeFileSync(join(localK, 'local.md'), '## 本仓规约\n<!-- scope: always -->\n本仓恒注入内容。\n', 'utf8')

    writeFileSync(join(globalK, 'INDEX.md'), '# Global Index\n\n## Global\n- layerhit → [global-rule.md](global-rule.md)\n', 'utf8')
    writeFileSync(join(globalK, 'global-rule.md'), '## 通用规约\n<!-- scope: always -->\n通用层恒注入内容。\n', 'utf8')

    writeFileSync(join(projectK, 'INDEX.md'), '# Project Index\n\n## Project\n- layerhit → [proj-rule.md](proj-rule.md)\n', 'utf8')
    writeFileSync(join(projectK, 'proj-rule.md'), '## 项目规约\n<!-- scope: always -->\n项目层恒注入内容。\n', 'utf8')

    // 1. always 注入链顺序：通用 → 项目 → 本仓
    const chain = collectLayeredAlwaysKnowledge(specBase)
    assert.deepEqual(chain.map((e) => e.layer), ['global', 'project', 'workspace'])
    assert.deepEqual(chain.map((e) => e.heading), ['通用规约', '项目规约', '本仓规约'])

    // 2. knowledge search 叠加 .layers 词面命中
    const searchOut = await captureConsole(() => cmdSearch(root, ['--query', 'layerhit'], { specDir: specBase }))
    const searchJson = JSON.parse(searchOut)
    assert.equal(searchJson.ok, true)
    const layersFound = (searchJson.matches || []).map((m) => m.layer).filter(Boolean)
    assert.ok(layersFound.includes('global'))
    assert.ok(layersFound.includes('project'))

    // 3. .layers 缺席时零回归
    const rootNoLayers = makeTmp()
    const specNoLayers = join(rootNoLayers, '.sillyspec')
    mkdirSync(join(specNoLayers, 'knowledge'), { recursive: true })
    writeFileSync(join(specNoLayers, 'knowledge', 'local.md'), '## 仅本仓\n<!-- scope: always -->\n本仓。\n', 'utf8')
    const chainOnlyLocal = collectLayeredAlwaysKnowledge(specNoLayers)
    assert.deepEqual(chainOnlyLocal.map((e) => e.layer), ['workspace'])
  })
})
