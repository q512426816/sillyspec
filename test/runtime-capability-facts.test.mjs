/**
 * runtime-capability-facts.test.mjs — 运行时能力事实 v1 单元测试（A 包 FR-02）
 *
 * 覆盖：
 *   1. 无 plan.md 但有已注册关联仓：独立呈现工具支持、项目侧注册来源、观察时间与写权限未核验
 *   2. 只读目录元数据检查：目录可见 / 路径缺失 / 非目录 / 权限未知（绝不试写、不建目录）
 *   3. 双根来源分离：
 *      - 项目侧与规范侧异值 → 仅采信项目侧（含项目侧显式空表）
 *      - 项目侧文件不可读（EACCES/模拟读取异常）→ 标未知、绝不回退规范侧
 *      - 项目侧明确缺失、规范侧存在注册 → 单列「仅规范侧可见，执行侧未确认」，不探测规范侧路径、不作为已核验注册
 *      - 两侧均缺失 → 标未配置（不推断工具不支持）
 *   4. 混合有效项与局部解析异常：有效项保留并各自核验，重复键/缺路径/不支持值/可疑嵌套不标已核验可用
 *   5. 相对路径从当前项目工作目录解析，禁止从命令安装目录推断
 *   6. 脱敏防泄露：隐藏绝对路径、原始错误文本、配置原文与控制字符；长列表稳定摘要注明省略数与来源，readFacts 全量返回不截断
 *   7. 渲染确定性：相同 Fact[] 产出逐字节一致文本，未核验与明确失败可区分
 *   8. 观察上下文缓存（createFactsContext）：同一次渲染内同一项目只读一次，退出即释放
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const {
  readFacts,
  renderFacts,
  createFactsContext,
  summarizeRegisteredRepos,
} = await import(pathToFileURL(join(ROOT, '..', 'src', 'runtime-capability-facts.js')).href)

function mkDir(prefix = 'rcf-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function writeLocalYaml(baseDir, content) {
  const ss = join(baseDir, '.sillyspec')
  mkdirSync(ss, { recursive: true })
  writeFileSync(join(ss, 'local.yaml'), content, 'utf8')
}

test('1. 无 plan.md 且有效注册：分离工具能力、项目侧注册与未知运行条件，只读检查四态且绝不试写', () => {
  const projectRoot = mkDir('rcf-valid-')
  const peerDir = mkDir('rcf-peer-')
  const fileTarget = join(projectRoot, 'not-a-dir.txt')
  writeFileSync(fileTarget, 'plain file\n', 'utf8')
  const relPeer = join(projectRoot, 'sibling-rel')
  mkdirSync(relPeer, { recursive: true })
  const missingTarget = join(projectRoot, 'does-not-exist-repo')
  const beforeEntries = readdirSync(peerDir)

  try {
    writeLocalYaml(projectRoot, [
      'repos:',
      `  tools: ${peerDir.replace(/\\/g, '/')}`,
      '  rel: ./sibling-rel',
      `  gone: ${missingTarget.replace(/\\/g, '/')}`,
      `  nota: ${fileTarget.replace(/\\/g, '/')}`,
      '',
    ].join('\n'))

    const facts = readFacts(projectRoot, { cwd: projectRoot })
    assert.ok(Array.isArray(facts) && facts.length >= 5, `应含工具事实 + 4 条仓事实，实得 ${facts.length}`)
    for (const f of facts) {
      assert.equal(typeof f.capability, 'string', '含 capability')
      assert.equal(typeof f.subject, 'string', '含 subject')
      assert.equal(typeof f.observation, 'string', '含 observation')
      assert.equal(typeof f.source, 'string', '含 source')
      assert.equal(typeof f.observedAt, 'string', '含 observedAt')
      assert.ok(Array.isArray(f.unknowns), '含 unknowns 数组')
      assert.equal('authorized' in f, false, '单次观察不提供授权字段')
    }

    const toolFact = facts.find((f) => f.subject === 'tool' && f.capability === 'cross-repo-task')
    assert.ok(toolFact, '工具支持事实独立存在')
    assert.ok(toolFact.observation.includes('支持按任务跨仓'), `工具观察应明确支持按任务跨仓：${toolFact.observation}`)
    assert.ok(toolFact.source.includes('src/stages/plan.js') && toolFact.source.includes('src/stages/execute.js'), `工具来源指向实现：${toolFact.source}`)

    const toolsFact = facts.find((f) => f.subject === 'tools')
    assert.ok(toolsFact, 'tools 仓事实存在')
    assert.equal(toolsFact.source, '.sillyspec/local.yaml#repos.tools', '来源为相对配置位置')
    assert.ok(toolsFact.observation.includes('已注册') && toolsFact.observation.includes('目录可见'), `观察含已注册+目录可见：${toolsFact.observation}`)
    assert.ok(toolsFact.unknowns.some((u) => u.includes('写权限未核验')), `未知含写权限未核验：${JSON.stringify(toolsFact.unknowns)}`)

    const relFact = facts.find((f) => f.subject === 'rel')
    assert.ok(relFact && relFact.observation.includes('目录可见'), `相对路径从项目根解析为目录可见：${relFact?.observation}`)

    const goneFact = facts.find((f) => f.subject === 'gone')
    assert.ok(goneFact && goneFact.observation.includes('路径缺失'), `不存在路径标路径缺失：${goneFact?.observation}`)

    const notaFact = facts.find((f) => f.subject === 'nota')
    assert.ok(notaFact && notaFact.observation.includes('非目录'), `普通文件标非目录：${notaFact?.observation}`)

    // 确认对 peerDir 零写入副作用
    assert.deepEqual(readdirSync(peerDir), beforeEntries, '只读元数据检查不得向目标目录写任何临时文件')

    // 渲染输出不得含任何绝对路径
    const rendered = renderFacts(facts)
    assert.ok(rendered.includes('支持按任务跨仓'), '渲染含工具能力')
    assert.ok(rendered.includes('tools') && rendered.includes('目录可见') && rendered.includes('写权限未核验'), `渲染清晰表达状态：${rendered}`)
    assert.ok(!rendered.includes(peerDir) && !rendered.includes(peerDir.replace(/\\/g, '/')), `不得泄露绝对路径 peerDir：${rendered}`)
    assert.ok(!rendered.includes(projectRoot) && !rendered.includes(projectRoot.replace(/\\/g, '/')), `不得泄露项目绝对路径：${rendered}`)
  } finally {
    rmSync(projectRoot, { recursive: true, force: true })
    rmSync(peerDir, { recursive: true, force: true })
  }
})

test('2. 权限未知（stat 报 EACCES/EPERM）与不存在区分，不伪造目录缺失或工具不支持', () => {
  const projectRoot = mkDir('rcf-perm-')
  try {
    writeLocalYaml(projectRoot, 'repos:\n  locked: /secret/locked-repo\n')
    const facts = readFacts(projectRoot, {
      cwd: projectRoot,
      _fs: {
        statSync: () => {
          const err = new Error('EACCES: permission denied, stat /secret/locked-repo')
          err.code = 'EACCES'
          throw err
        },
      },
    })
    const locked = facts.find((f) => f.subject === 'locked')
    assert.ok(locked, 'locked 仓事实存在')
    assert.ok(locked.observation.includes('权限未知'), `EACCES 必须标权限未知：${locked.observation}`)
    assert.ok(!locked.observation.includes('路径缺失'), '权限未知不得误报路径缺失')
    assert.ok(!locked.observation.includes('/secret/locked-repo'), '不得泄露原始错误里的绝对路径')
    assert.ok(locked.unknowns.some((u) => u.includes('目录访问权限未核验')), `unknowns 含受控原因：${JSON.stringify(locked.unknowns)}`)
    const text = renderFacts(facts)
    assert.ok(!text.includes('/secret/locked-repo') && !text.includes('EACCES'), `渲染不泄露绝对路径或底层错误码：${text}`)
  } finally {
    rmSync(projectRoot, { recursive: true, force: true })
  }
})

test('3. 双根来源分离：项目侧优先、项目显式空不回退、项目不可读标未知、仅规范侧单列且不探测路径、双缺标未配置', () => {
  const projectRoot = mkDir('rcf-dual-proj-')
  const specRoot = mkDir('rcf-dual-spec-')
  const projPeer = mkDir('rcf-dual-proj-peer-')
  const specPeer = mkDir('rcf-dual-spec-peer-')

  try {
    // 3a. 两侧均缺失 → 未配置（不推出不支持）
    {
      const facts = readFacts(projectRoot, { cwd: projectRoot, specBase: specRoot })
      const toolFact = facts.find((f) => f.subject === 'tool')
      assert.ok(toolFact && toolFact.observation.includes('支持按任务跨仓'), '双缺时工具仍支持按任务跨仓')
      const cfgFact = facts.find((f) => f.capability === 'cross-repo-registry')
      assert.ok(cfgFact && cfgFact.observation.includes('未配置'), `双缺标未配置：${cfgFact?.observation}`)
      assert.equal(summarizeRegisteredRepos(facts).verifiedKeys.length, 0, '未配置时零已核验注册键')
    }

    // 3b. 仅规范侧有注册（项目侧明确缺失）→ 单列「仅规范侧可见，执行侧未确认」，绝不探测规范侧路径
    writeFileSync(join(specRoot, 'local.yaml'), `repos:\n  specOnly: ${specPeer.replace(/\\/g, '/')}\n`, 'utf8')
    {
      let probedSpecPath = false
      const facts = readFacts(projectRoot, {
        cwd: projectRoot,
        specBase: specRoot,
        _fs: {
          statSync: (p) => {
            if (String(p).includes('rcf-dual-spec-peer-')) probedSpecPath = true
            throw Object.assign(new Error('should not stat specOnly'), { code: 'ENOENT' })
          },
        },
      })
      assert.equal(probedSpecPath, false, '禁止探测仅规范侧可见的路径')
      const specFact = facts.find((f) => f.subject === 'specOnly')
      assert.ok(specFact, '仅规范侧条目有对应事实')
      assert.ok(specFact.observation.includes('仅规范侧可见，执行侧未确认'), `精确措辞供 B 辨识：${specFact.observation}`)
      assert.ok(!specFact.observation.includes('目录可见'), '不得报告目录可见')
      assert.equal(summarizeRegisteredRepos(facts).verifiedKeys.length, 0, '仅规范侧条目不得算作执行侧已核验注册')
      const rendered = renderFacts(facts)
      assert.ok(rendered.includes('仅规范侧可见，执行侧未确认'), `渲染含仅规范侧提示：${rendered}`)
      assert.ok(!rendered.includes(specPeer) && !rendered.includes(specRoot), '渲染不泄露规范侧绝对路径')
    }

    // 3c. 项目侧存在且显式空表（repos: {}）→ 仅采信项目侧，绝不混入规范侧
    writeLocalYaml(projectRoot, 'repos: {}\n')
    {
      const facts = readFacts(projectRoot, { cwd: projectRoot, specBase: specRoot })
      assert.equal(facts.some((f) => f.subject === 'specOnly'), false, '项目侧显式为空时不混入规范侧')
      const cfgFact = facts.find((f) => f.capability === 'cross-repo-registry')
      assert.ok(cfgFact && cfgFact.observation.includes('未发现关联注册'), `显式空表报未发现关联注册：${cfgFact?.observation}`)
    }

    // 3d. 两根异值 → 只采用项目侧
    writeLocalYaml(projectRoot, `repos:\n  projOnly: ${projPeer.replace(/\\/g, '/')}\n`)
    {
      const facts = readFacts(projectRoot, { cwd: projectRoot, specBase: specRoot })
      assert.ok(facts.some((f) => f.subject === 'projOnly'), '采信项目侧条目')
      assert.equal(facts.some((f) => f.subject === 'specOnly'), false, '忽略规范侧条目')
      assert.deepEqual(summarizeRegisteredRepos(facts).verifiedKeys, ['projOnly'], '仅项目侧有效键进入已核验列表')
    }

    // 3e. 项目侧存在但读取被拒 → 标未知，绝不回退规范侧
    {
      const projLocalPath = join(projectRoot, '.sillyspec', 'local.yaml')
      const facts = readFacts(projectRoot, {
        cwd: projectRoot,
        specBase: specRoot,
        _fs: {
          readFileSync: (p, enc) => {
            if (p === projLocalPath) {
              const err = new Error(`EACCES: cannot open ${projLocalPath}`)
              err.code = 'EACCES'
              throw err
            }
            return ''
          },
        },
      })
      assert.equal(facts.some((f) => f.subject === 'specOnly'), false, '项目侧拒读绝不回退规范侧')
      const cfgFact = facts.find((f) => f.capability === 'cross-repo-registry')
      assert.ok(cfgFact && cfgFact.observation.includes('读取失败'), `项目侧拒读标读取失败/未知：${cfgFact?.observation}`)
      assert.ok(cfgFact.unknowns.length > 0, 'unknowns 非空')
      const rendered = renderFacts(facts)
      assert.ok(!rendered.includes(projectRoot), '拒读错误不泄露项目绝对路径')
    }
  } finally {
    rmSync(projectRoot, { recursive: true, force: true })
    rmSync(specRoot, { recursive: true, force: true })
    rmSync(projPeer, { recursive: true, force: true })
    rmSync(specPeer, { recursive: true, force: true })
  }
})

test('4. 混合有效项与局部异常：保住无歧义有效项，重复键/缺路径/不支持值/可疑嵌套不得标为已核验可用', () => {
  const projectRoot = mkDir('rcf-mixed-')
  const okPeer = mkDir('rcf-mixed-ok-')
  const dupPeer = mkDir('rcf-mixed-dup-')
  try {
    writeLocalYaml(projectRoot, [
      'repos:',
      `  good: ${okPeer.replace(/\\/g, '/')}`,
      `  dup: ${dupPeer.replace(/\\/g, '/')}`,
      `  dup: ${okPeer.replace(/\\/g, '/')}`,
      '  nopath:',
      '    worktree: /wt-only',
      '  badval: {broken',
      '  deep:',
      `    path: ${okPeer.replace(/\\/g, '/')}`,
      '      extra: /nested',
      '  "weird key": /nope',
      '',
    ].join('\n'))

    const facts = readFacts(projectRoot, { cwd: projectRoot })
    const summary = summarizeRegisteredRepos(facts)
    assert.deepEqual(summary.verifiedKeys, ['good'], `仅无歧义有效项 good 入 verifiedKeys，实得 ${JSON.stringify(summary.verifiedKeys)}`)

    const goodFact = facts.find((f) => f.subject === 'good')
    assert.ok(goodFact && goodFact.observation.includes('已注册') && goodFact.observation.includes('目录可见'), 'good 保留正常核验')

    for (const badKey of ['dup', 'nopath', 'badval', 'deep']) {
      const f = facts.find((x) => x.subject === badKey)
      assert.ok(f, `异常键 ${badKey} 应产出独立异常事实`)
      assert.ok(!f.observation.includes('已注册，'), `异常键 ${badKey} 不得标为已核验注册：${f.observation}`)
      assert.ok(f.unknowns.length > 0, `异常键 ${badKey} unknowns 非空`)
    }

    const cfgFact = facts.find((f) => f.capability === 'cross-repo-registry')
    assert.ok(cfgFact && cfgFact.unknowns.some((u) => u.includes('局部解析异常') || u.includes('无法解释')), `配置级记录未归属行异常：${JSON.stringify(cfgFact?.unknowns)}`)

    const rendered = renderFacts(facts)
    assert.ok(!rendered.includes(okPeer) && !rendered.includes(dupPeer) && !rendered.includes('/wt-only'), '混合异常渲染不泄露任何路径值')
  } finally {
    rmSync(projectRoot, { recursive: true, force: true })
    rmSync(okPeer, { recursive: true, force: true })
    rmSync(dupPeer, { recursive: true, force: true })
  }
})

test('5. 脱敏防控制字符注入与长列表摘要：readFacts 全量返回，renderFacts 稳定排序+省略计数', () => {
  const projectRoot = mkDir('rcf-many-')
  const peer = mkDir('rcf-many-peer-')
  try {
    const lines = ['repos:']
    for (let i = 15; i >= 1; i--) {
      lines.push(`  repo-${String(i).padStart(2, '0')}: ${peer.replace(/\\/g, '/')}`)
    }
    writeLocalYaml(projectRoot, lines.join('\n') + '\n')

    const facts = readFacts(projectRoot, { cwd: projectRoot })
    const repoFacts = facts.filter((f) => f.capability === 'cross-repo-entry')
    assert.equal(repoFacts.length, 15, '交给 B 的 Fact[] 不因显示压缩而缺项（全量 15 条）')

    const rendered = renderFacts(facts, { maxRepos: 5 })
    assert.ok(rendered.includes('repo-01') && rendered.includes('repo-05'), '按稳定字典序展示前 5 项')
    assert.ok(!rendered.includes('repo-15'), '超出阈值后压缩展示')
    assert.ok(rendered.includes('省略 10 项') && rendered.includes('.sillyspec/local.yaml'), `注明省略数量与来源：${rendered}`)

    // 确定性：同一 facts 多次渲染逐字节一致
    assert.equal(renderFacts(facts, { maxRepos: 5 }), rendered, '同输入同文本')

    // 控制字符清洗（防御直接传给 renderFacts 的脏字段）
    const dirtyRendered = renderFacts([
      {
        capability: 'cross-repo-entry',
        subject: 'bad\x1b[31m\r\nkey\t0',
        observation: '异常\x00输出\n换行',
        source: '.sillyspec/local.yaml\r\n#x',
        observedAt: '2026-12-14T00:00:00.000Z',
        unknowns: ['原因\x1b[2J含控制符'],
      },
    ])
    assert.equal(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(dirtyRendered), false, `输出不得含任何控制字符：${JSON.stringify(dirtyRendered)}`)
  } finally {
    rmSync(projectRoot, { recursive: true, force: true })
    rmSync(peer, { recursive: true, force: true })
  }
})

test('6. createFactsContext 惰性上下文：同一渲染期内同一项目只读一次，新上下文重读最新配置', () => {
  const projectRoot = mkDir('rcf-ctx-')
  const peer = mkDir('rcf-ctx-peer-')
  try {
    writeLocalYaml(projectRoot, `repos:\n  first: ${peer.replace(/\\/g, '/')}\n`)
    let readCount = 0
    const trackedFs = {
      readFileSync: (p, enc) => {
        readCount++
        return `repos:\n  first: ${peer.replace(/\\/g, '/')}\n`
      },
    }
    const ctx = createFactsContext()
    const a = readFacts(projectRoot, { cwd: projectRoot, factsContext: ctx, _fs: trackedFs })
    const b = readFacts(projectRoot, { cwd: projectRoot, factsContext: ctx, _fs: trackedFs })
    assert.equal(readCount, 1, '同一观察上下文内同一项目只读一次')
    assert.deepEqual(a, b, '同上下文命中同批事实')

    // 独立调用不共享缓存（恢复场景配置变更即刷新）
    writeLocalYaml(projectRoot, 'repos:\n  second: ./missing-second\n')
    const fresh = readFacts(projectRoot, { cwd: projectRoot })
    assert.ok(fresh.some((f) => f.subject === 'second'), '无上下文或新上下文立即反映最新配置')
    assert.equal(fresh.some((f) => f.subject === 'first'), false, '旧配置不滞留')
  } finally {
    rmSync(projectRoot, { recursive: true, force: true })
    rmSync(peer, { recursive: true, force: true })
  }
})
