/**
 * Local Detect — 纯 fs 项目类型嗅探
 *
 * 把"生成本地配置"里的项目类型判定从 scan（半小时 + 大量 token）抽出来，
 * 变成纯 fs 同步读几秒可完成的独立探测。create/gate 只需 project.type +
 * commands，不该被迫跑完整 scan。
 *
 * 纯函数：不 spawn 任何子进程、不调用任何 AI/LLM、不消耗 token。
 * 不写 local.yaml 到磁盘——只返回数据结构，落盘由调用方（CLI 路由 / scan.js）负责。
 * 不引 yaml 依赖。
 */

import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

/**
 * 从 Makefile 文本提取 test 目标的命令（轻量正则，与 verify-postcheck 同风格）。
 * 支持的写法（按 make 语义）：
 *   - tab/空格 缩行配方：`test:\n\tpytest\n`   → 'pytest'
 *   - `;` 同行配方：`test: ; pytest`            → 'pytest'
 *   - 行内其他非空内容是 prerequisite（`test: unit integration`），不是命令——配方照常
 *     向下找缩行；无配方回退 'make test'（make 会先跑依赖目标，语义正确）
 * 边界：
 *   - 配方行以「下一个非缩进非空行」为界——空目标后跳进后续目标的配方是旧版缺陷
 *     （ql-20260911-029 复现：`test:\nbuild:\n\tnpm run build` 旧正则返回 'npm run build'）
 *   - `test := x` 变量赋值不匹配 test 目标；命令行内 `#` 注释截断
 * @param {string} makefileText
 * @returns {string}
 */
export function parseMakefileTestCommand(makefileText) {
  if (!makefileText) return 'make test'
  const lines = String(makefileText).split(/\r?\n/)
  // (?!=) 排除 `test :=` 变量赋值形态
  const testIdx = lines.findIndex(l => /^test:(?!=)/.test(l))
  if (testIdx === -1) return 'make test'
  const inline = lines[testIdx].slice(lines[testIdx].indexOf('test:') + 'test:'.length).trim()
  const semicolonRecipe = inline.match(/^;\s*(.+)$/)
  if (semicolonRecipe) {
    const cmd = semicolonRecipe[1].replace(/\s+#.*$/, '').trim()
    if (cmd) return cmd
  }
  // 向下扫配方：第一条缩进行即 test 的配方（tab 或空格缩进）；遇非缩进非空行（下一
  // 目标/变量/指令）即边界——空行与列 0 注释不构成边界
  for (let i = testIdx + 1; i < lines.length; i++) {
    const line = lines[i]
    if (line.trim() === '' || line.startsWith('#')) continue
    if (/^[ \t]+\S/.test(line)) {
      const cmd = line.replace(/^[ \t]+/, '').replace(/\s+#.*$/, '').trim()
      return cmd || 'make test'
    }
    return 'make test'
  }
  return 'make test'
}

/**
 * 嗅探 workdir 的项目类型与默认 commands（纯 fs，零 AI / 零 token）。
 *
 * 嗅探规则（按顺序，命中即返回）：
 *   - package.json → nodejs（核验 scripts.{build,test,lint} 存在才写对应键；缺失不写）
 *   - pom.xml → maven（mvn compile / mvn test / mvn checkstyle:check）
 *   - build.gradle → gradle（gradlew 存在用 ./gradlew 否则 gradle；build / test / check）
 *   - Makefile → make（test 命令从 test: 目标解析；build/lint 无则不写）
 *   - 都没有 → generic（commands 为空对象）
 *
 * @param {string} workdir - 项目根目录
 * @returns {{
 *   project: { type: 'nodejs'|'maven'|'gradle'|'make'|'generic' },
 *   commands: { build?: string, test?: string, lint?: string }
 * }}
 */
export function detectLocalYaml(workdir) {
  // 1. nodejs
  if (existsSync(join(workdir, 'package.json'))) {
    const pkgPath = join(workdir, 'package.json')
    const raw = readFileSync(pkgPath, 'utf8')
    let pkg
    try {
      pkg = JSON.parse(raw)
    } catch (e) {
      throw new Error('package.json 解析失败：' + pkgPath)
    }
    const scripts = (pkg && pkg.scripts) || {}
    const commands = {}
    if (scripts.build) commands.build = 'npm run build'
    if (scripts.test) commands.test = 'npm test'
    if (scripts.lint) commands.lint = 'npm run lint'
    return {
      project: { type: 'nodejs' },
      commands,
    }
  }

  // 2. maven
  if (existsSync(join(workdir, 'pom.xml'))) {
    return {
      project: { type: 'maven' },
      commands: {
        build: 'mvn compile',
        test: 'mvn test',
        lint: 'mvn checkstyle:check',
      },
    }
  }

  // 3. gradle
  if (existsSync(join(workdir, 'build.gradle'))) {
    // Windows 上 cmd.exe 执行不了 ./gradlew（shell 脚本）——优先 gradlew.bat；
    // 仅有 POSIX gradlew 且在 win32 时退回全局 gradle（体检 BUG-08）
    const isWin = process.platform === 'win32'
    let gradlePrefix = 'gradle'
    if (isWin) {
      gradlePrefix = existsSync(join(workdir, 'gradlew.bat')) ? 'gradlew.bat' : 'gradle'
    } else {
      gradlePrefix = existsSync(join(workdir, 'gradlew')) ? './gradlew' : 'gradle'
    }
    return {
      project: { type: 'gradle' },
      commands: {
        build: `${gradlePrefix} build`,
        test: `${gradlePrefix} test`,
        lint: `${gradlePrefix} check`,
      },
    }
  }

  // 4. make（test 命令从 Makefile 解析；build/lint 无则省略）
  const makefilePath = join(workdir, 'Makefile')
  if (existsSync(makefilePath)) {
    const makefileText = readFileSync(makefilePath, 'utf8')
    const test = parseMakefileTestCommand(makefileText)
    return {
      project: { type: 'make' },
      commands: { test },
    }
  }

  // 5. generic
  return {
    project: { type: 'generic' },
    commands: {},
  }
}

/**
 * local.yaml 最小骨架序列化（单一源：`sillyspec local detect` 与 `sillyspec init` 缺省生成共用）。
 * 只含探测到的 project.type 与 commands（缺探测到的键不写，等于走动态推断不做关闭），
 * 不含任何凭据占位（platform/mcp 由 `platform connect` 写入）；注释里给出可选扩展键示例。
 * @param {{ project?: { type?: string }, commands?: object }} detected detectLocalYaml 返回结构
 * @returns {string} 以换行结尾的 YAML 文本
 */
export function renderLocalYamlSkeleton(detected) {
  const d = detected && typeof detected === 'object' ? detected : {};
  const type = (d.project && d.project.type) || 'generic';
  const c = (d.commands && typeof d.commands === 'object') ? d.commands : {};
  const lines = [];
  lines.push('# SillySpec 本地配置（sillyspec init / local detect 自动生成，可手动修改；已存在时两者不覆盖）');
  lines.push('project:');
  lines.push(`  type: ${type}  # nodejs/maven/gradle/make/generic`);
  lines.push('');
  lines.push('commands:');
  if (c.build) lines.push(`  build: "${c.build}"`);
  if (c.test) lines.push(`  test: "${c.test}"`);
  if (c.lint) lines.push(`  lint: "${c.lint}"`);
  lines.push('');
  lines.push('# 测试策略：full=全量测试, module=已退役折算动态子集（缺省即动态推断）, skip=跳过测试');
  lines.push('test_strategy: module');
  lines.push('');
  lines.push('# monorepo 子模块映射（test_strategy: module 时按 git diff 命中模块收窄测试；inline flow 形态）');
  lines.push('# modules:');
  lines.push('#   user-service: { path: "user/", test: "cd user && npm test" }');
  lines.push('#   order-service: { path: "order/", test: "cd order && npm test" }');
  lines.push('# 已知预存失败（可选）：verify 实测时这些失败被豁免、不阻断归档；fail-safe 仅豁免能检测到的失败行');
  lines.push('# known_failures:');
  lines.push('#   - "tests/test_legacy.py::test_old"');
  return lines.join('\n') + '\n';
}
