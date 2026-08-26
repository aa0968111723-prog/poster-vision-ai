import { uid } from "../utils.ts";
import type { AnalysisResult, CompareResult } from "./types";

export function compareAnalyses(before: AnalysisResult, after: AnalysisResult): CompareResult {
  const scoreDelta = {
    total: after.scores.total - before.scores.total,
    theme: after.scores.theme.score - before.scores.theme.score,
    hierarchy: after.scores.hierarchy.score - before.scores.hierarchy.score,
    readability: after.scores.readability.score - before.scores.readability.score,
    composition: after.scores.composition.score - before.scores.composition.score,
    color: after.scores.color.score - before.scores.color.score,
    mobile: after.scores.mobile.score - before.scores.mobile.score,
  };

  const labels = new Set([...Object.keys(before.attentionRatios), ...Object.keys(after.attentionRatios)]);
  const attentionDelta = [...labels].map((label) => {
    const b = before.attentionRatios[label] ?? 0;
    const a = after.attentionRatios[label] ?? 0;
    return { label, before: b, after: a, delta: a - b };
  }).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));

  const improved: string[] = [];
  const regressed: string[] = [];
  if (scoreDelta.theme > 0) improved.push(`主題辨識 +${scoreDelta.theme} 分`);
  if (scoreDelta.theme < 0) regressed.push(`主題辨識 ${scoreDelta.theme} 分`);
  if (scoreDelta.hierarchy > 0) improved.push(`視覺層級 +${scoreDelta.hierarchy} 分`);
  if (scoreDelta.hierarchy < 0) regressed.push(`視覺層級 ${scoreDelta.hierarchy} 分`);
  if (scoreDelta.readability > 0) improved.push(`文字可讀性 +${scoreDelta.readability} 分`);
  if (scoreDelta.readability < 0) regressed.push(`文字可讀性 ${scoreDelta.readability} 分`);
  if (scoreDelta.mobile > 0) improved.push(`手機適配 +${scoreDelta.mobile} 分`);
  if (scoreDelta.mobile < 0) regressed.push(`手機適配 ${scoreDelta.mobile} 分`);

  for (const row of attentionDelta.slice(0, 6)) {
    if (row.delta > 0.03) improved.push(`${row.label} 注意力由 ${(row.before * 100).toFixed(0)}% 上升至 ${(row.after * 100).toFixed(0)}%`);
    if (row.delta < -0.03) regressed.push(`${row.label} 注意力由 ${(row.before * 100).toFixed(0)}% 下降至 ${(row.after * 100).toFixed(0)}%`);
  }

  const summaryParts = [
    `總分 ${before.scores.total} → ${after.scores.total}（${scoreDelta.total >= 0 ? "+" : ""}${scoreDelta.total}）`,
  ];
  if (improved[0]) summaryParts.push(improved[0]);
  if (regressed[0]) summaryParts.push(`但${regressed[0]}`);

  return {
    id: uid("cmp"),
    before,
    after,
    scoreDelta,
    attentionDelta,
    improved,
    regressed,
    summary: summaryParts.join("。") + "。",
  };
}
