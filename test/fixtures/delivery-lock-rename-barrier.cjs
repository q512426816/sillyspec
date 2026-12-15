/**
 * delivery-lock-rename-barrier.cjs — 测试钩子（node --require 预加载）：把子进程的 fs 原语变为可控屏障/注入点，
 * 用于**确定性**制造并发时序（2026-12-15 外部核查 P0-1 回归与守卫分支覆盖；禁止只靠随机多进程压力）。
 * 生效条件：环境变量 RACE_CTL_DIR 在场；模式由 RACE_HOOK 指定（缺省 rename）：
 *   rename        —— 仅拦截源路径以 .lock 结尾的**首次** renameSync（即回收 rename）：rename 前等 <ctl>/b-settled，rename 后等 <ctl>/c-settled；
 *                    落 <ctl>/a-at-rename 标记。用于「A 停在 rename 前 → B 回收并进入 → A rename 后 C 取锁」时序。
 *   open          —— 仅拦截路径以 .reap-guard 结尾的**首次** openSync（即取回收守卫）：落 <ctl>/a-at-guard 后等 <ctl>/go-1 再放行。
 *                    用于「A 观察死锁后停在取守卫前，控制器令 lockPath 变 ENOENT 或空内容」的守卫内重读分支。
 *   swap-restore  —— 拦截对 .lock 路径的**第 2 次** readFileSync（第 1 次为取锁循环分类，第 2 次为守卫内重读）：真实读取返回后，
 *                    把 lockPath 原地改写为「活持有者」内容（模拟外力在守卫内读→rename 区间替换）→ 回收比对失配、原位空 → 放回分支。
 *   swap-conflict —— 在 swap-restore 基础上再拦截首次 .lock renameSync：真实 rename 后立刻在 lockPath 写入新的活锁（第三方抢位）→ 放回失败分支。
 * 通过 module.syncBuiltinESMExports() 让 ESM 具名导入绑定到补丁函数。
 */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const ctl = process.env.RACE_CTL_DIR
const hook = process.env.RACE_HOOK || 'rename'
function waitFile(p) {
  const deadline = Date.now() + 15000
  while (!fs.existsSync(p)) {
    if (Date.now() > deadline) throw new Error('barrier timeout: ' + p)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
  }
}
const liveHolder = (nonce) => JSON.stringify({ pid: process.pid, host: os.hostname(), session: null, startedAt: new Date().toISOString(), purpose: 'swap-injected', nonce })

if (ctl) {
  const { syncBuiltinESMExports } = require('node:module')
  if (hook === 'open') {
    const origOpen = fs.openSync
    let phase = 0
    fs.openSync = function (p, flags, mode) {
      const s = String(p)
      if (phase !== 0 || !s.endsWith('.reap-guard')) return origOpen.call(this, p, flags, mode)
      phase = 1
      fs.writeFileSync(path.join(ctl, 'a-at-guard'), s)
      waitFile(path.join(ctl, 'go-1'))
      return origOpen.call(this, p, flags, mode)
    }
  } else if (hook === 'swap-restore' || hook === 'swap-conflict') {
    const origRead = fs.readFileSync
    let lockPath = null, reads = 0
    fs.readFileSync = function (p, enc) {
      const r = origRead.call(this, p, enc)
      const s = String(p)
      if (s.endsWith('.lock')) {
        if (lockPath === null) lockPath = s
        if (s === lockPath) {
          reads += 1
          if (reads === 2) { fs.writeFileSync(s, liveHolder('swap0')) ; fs.writeFileSync(path.join(ctl, 'a-swapped'), '1') }
        }
      }
      return r
    }
    if (hook === 'swap-conflict') {
      const origRename = fs.renameSync
      let phase = 0
      fs.renameSync = function (from, to) {
        const s = String(from)
        const r = origRename.call(this, from, to)
        if (phase === 0 && s.endsWith('.lock')) { phase = 1; fs.writeFileSync(s, liveHolder('swap1')); fs.writeFileSync(path.join(ctl, 'a-conflict'), '1') }
        return r
      }
    }
  } else {
    const origRename = fs.renameSync
    let phase = 0
    fs.renameSync = function (from, to) {
      const s = String(from)
      if (phase !== 0 || !s.endsWith('.lock')) return origRename.call(this, from, to)
      phase = 1
      fs.writeFileSync(path.join(ctl, 'a-at-rename'), String(to))
      waitFile(path.join(ctl, 'b-settled'))
      const r = origRename.call(this, from, to)
      waitFile(path.join(ctl, 'c-settled'))
      return r
    }
  }
  syncBuiltinESMExports()
}
