/**
 * flow done 终态行渲染（2026-12-01-flow-done-archive-landing-semantics）。
 *
 * 动机：flow.js 收口无条件打印「✅ flow done 完成……change 已归档注销」，即便归档件尚未
 * 落库（`changes.doc_tracking=repo`）；尾部 epilogue 的 🚨 补救发生在 ✅ 之后，tail 消费
 * （agent tail / 人扫尾行）得到假成功。本纯函数三态渲染，把「✅ 假成功」从终态行根除：
 *   - repo 且 archiveLanded===false → 「📦 flow done 已归档（半态）」替代 ✅，并指向尾部 🚨；
 *   - 其余（repo 已落库 / platform / never）→ 既有「✅ flow done 完成」逐字不变。
 *
 * 与并行变更的分工（2026-12-01-archive-epilogue-doctracking）：`runArchiveChain` 13xx 段的
 * doc_tracking 分支由其承担；本模块只负责 flow.js 终态行，零 git 依赖（落库状态由调用方
 * computeArchiveLanding 喂入，单测直跑）。
 *
 * @param {{change:string, subStepsLabel:string, docTracking:string, archiveLanded:boolean|null}} p
 * @returns {string}
 */
export function renderFlowDoneTerminalLine({ change, subStepsLabel, docTracking, archiveLanded }) {
  const tail = `${change}——${subStepsLabel}`
  // repo 且明确未落库（false）才降级；null/true 均走成功行，platform/never 不论落库（不入库为设计态）。
  if (docTracking === 'repo' && archiveLanded === false) {
    return `📦 flow done 已归档（半态）：${tail}；change 已注销，但归档件尚未入库——见末尾 🚨 提交指引（执行后核对 git log）。`
  }
  return `✅ flow done 完成（2/2 协议调用收口）：${tail}；change 已归档注销。`
}
