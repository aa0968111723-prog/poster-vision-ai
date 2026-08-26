import assert from "node:assert/strict";
import { test } from "node:test";
import { compareAnalyses } from "./compare.ts";
import type { AnalysisResult } from "./types.ts";

function dummy(partial: Partial<AnalysisResult>): AnalysisResult {
  const base = {
    id: "x",
    createdAt: new Date().toISOString(),
    purpose: "event" as const,
    options: { purpose: "event" as const },
    imageSize: { width: 100, height: 100 },
    detectedElements: [],
    textRegions: [],
    areaRatios: {},
    attentionRatios: {},
    saliencyMap: {
      impression: { pngBase64: "", width: 1, height: 1, label: "" },
      reading: { pngBase64: "", width: 1, height: 1, label: "" },
      browse: { pngBase64: "", width: 1, height: 1, label: "" },
    },
    visualOrder: [],
    compositionMetrics: {
      visualCenter: { x: 0.5, y: 0.5 },
      balanceX: 0,
      balanceY: 0,
      thirdsDistance: 0,
      whitespaceRatio: 0.3,
      elementDensity: 0.1,
      symmetry: 0.5,
      headroom: 0.5,
      edgeSaliency: 0.1,
      leftWeight: 0.5,
      rightWeight: 0.5,
      topWeight: 0.5,
      bottomWeight: 0.5,
    },
    readabilityMetrics: {
      titlePresent: true,
      datePresent: true,
      locationPresent: true,
      ctaPresent: true,
      titleContrast: 0.4,
      overlappingTextCount: 0,
      fontSizeLevels: 3,
      crowding: 0.2,
      traditionalChineseIssues: 0,
      minTitleFontRatio: 0.05,
    },
    mobilePreviewMetrics: {
      thumbnailEdgeSurvival: 0.5,
      thumbnailReadable: true,
      igPostReadable: true,
      storyReadable: true,
      unreadableTextCount: 0,
      thumbnailWidth: 320,
      igSquare: { width: 1080, height: 1080 },
      igStory: { width: 1080, height: 1920 },
    },
    issues: [],
    recommendations: [],
    scores: {
      total: 50,
      theme: { score: 10, max: 20, note: "" },
      hierarchy: { score: 10, max: 20, note: "" },
      readability: { score: 10, max: 20, note: "" },
      composition: { score: 8, max: 15, note: "" },
      color: { score: 8, max: 15, note: "" },
      mobile: { score: 4, max: 10, note: "" },
    },
    confidence: { overall: 0.5, geometric: 0.5, semantic: 0.5, ocr: 0.5, note: "" },
    modelVersions: { engine: "test" },
    degraded: [],
    disclaimer: "",
    saveImage: false,
    status: "done" as const,
    progress: 100,
    progressMessage: "ok",
  };
  return { ...base, ...partial };
}

test("compare reports score and attention deltas", () => {
  const before = dummy({
    id: "b",
    scores: {
      total: 40,
      theme: { score: 8, max: 20, note: "" },
      hierarchy: { score: 8, max: 20, note: "" },
      readability: { score: 10, max: 20, note: "" },
      composition: { score: 6, max: 15, note: "" },
      color: { score: 6, max: 15, note: "" },
      mobile: { score: 2, max: 10, note: "" },
    },
    attentionRatios: { 主標題: 0.18, 日期: 0.22 },
  });
  const after = dummy({
    id: "a",
    scores: {
      total: 55,
      theme: { score: 14, max: 20, note: "" },
      hierarchy: { score: 12, max: 20, note: "" },
      readability: { score: 8, max: 20, note: "" },
      composition: { score: 8, max: 15, note: "" },
      color: { score: 8, max: 15, note: "" },
      mobile: { score: 5, max: 10, note: "" },
    },
    attentionRatios: { 主標題: 0.29, 日期: 0.15 },
  });
  const cmp = compareAnalyses(before, after);
  assert.equal(cmp.scoreDelta.total, 15);
  assert.ok(cmp.summary.includes("18%") || cmp.improved.join().includes("主標題"));
  assert.ok(cmp.regressed.some((x) => x.includes("日期") || x.includes("可讀性")));
});
