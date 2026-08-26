import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRecommendations, computeAttention, scoreAnalysis, visualOrder } from "./scoring.ts";
import type { DetectedElement, AnalyzeOptions, CompositionMetrics, MobilePreviewMetrics, TextRegion } from "./types.ts";

function el(partial: Partial<DetectedElement> & Pick<DetectedElement, "id" | "type" | "label">): DetectedElement {
  return {
    bbox: { x: 0, y: 0, w: 100, h: 100 },
    bboxNorm: [0.1, 0.1, 0.2, 0.2],
    areaRatio: 0.1,
    attentionRatio: 0,
    attentionNote: "",
    center: { x: 0.3, y: 0.3 },
    sharpness: 0.5,
    brightness: 0.5,
    contrast: 0.5,
    colorContrast: 0.5,
    saliency: 0.5,
    occluded: false,
    occludedBy: [],
    outOfSafeArea: false,
    confidence: 0.8,
    source: "test",
    ...partial,
  };
}

const composition: CompositionMetrics = {
  visualCenter: { x: 0.5, y: 0.5 },
  balanceX: 0.1,
  balanceY: 0,
  thirdsDistance: 0.2,
  whitespaceRatio: 0.3,
  elementDensity: 0.12,
  symmetry: 0.7,
  headroom: 0.6,
  edgeSaliency: 0.1,
  leftWeight: 0.4,
  rightWeight: 0.5,
  topWeight: 0.5,
  bottomWeight: 0.5,
};

const mobile: MobilePreviewMetrics = {
  thumbnailEdgeSurvival: 0.6,
  thumbnailReadable: true,
  igPostReadable: true,
  storyReadable: true,
  unreadableTextCount: 0,
  thumbnailWidth: 320,
  igSquare: { width: 1080, height: 1080 },
  igStory: { width: 1080, height: 1920 },
};

test("attention sums to 1 and logo does not beat hero when subtle", () => {
  const options: AnalyzeOptions = { purpose: "religious", heroLabel: "藥師佛", logoPreference: "subtle" };
  const els = computeAttention(
    [
      el({ id: "a", type: "deity", label: "藥師佛", areaRatio: 0.18, saliency: 0.6 }),
      el({ id: "b", type: "logo", label: "社徽", areaRatio: 0.16, saliency: 0.8, center: { x: 0.9, y: 0.9 } }),
    ],
    options,
  );
  const sum = els.reduce((a, e) => a + e.attentionRatio, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6);
  const hero = els.find((e) => e.id === "a")!;
  const logo = els.find((e) => e.id === "b")!;
  assert.ok(hero.attentionRatio > logo.attentionRatio, `hero ${hero.attentionRatio} logo ${logo.attentionRatio}`);
});

test("recommendations include numeric actions", () => {
  const options: AnalyzeOptions = { purpose: "event", heroLabel: "主標題" };
  const els = computeAttention(
    [
      el({ id: "t", type: "title", label: "主標題", areaRatio: 0.06, saliency: 0.3 }),
      el({ id: "l", type: "logo", label: "葡萄王", areaRatio: 0.18, saliency: 0.85, center: { x: 0.5, y: 0.5 } }),
    ],
    options,
  );
  const order = visualOrder(els);
  const recs = buildRecommendations(els, [], [], options, order, composition);
  assert.ok(recs.length >= 3);
  assert.ok(recs.some((r) => /\d+%/.test(r.action) || /\d+px/.test(r.action)));
});

test("scores stay within sub-score caps", () => {
  const options: AnalyzeOptions = { purpose: "product", heroLabel: "產品" };
  const els = computeAttention([el({ id: "p", type: "product", label: "產品", areaRatio: 0.3, saliency: 0.9 })], options);
  const texts: TextRegion[] = [
    {
      id: "t",
      text: "葡萄王",
      bbox: { x: 0, y: 0, w: 10, h: 40 },
      bboxNorm: [0.1, 0.1, 0.4, 0.08],
      fontPx: 40,
      fontRatio: 0.06,
      contrast: 0.5,
      role: "title",
      confidence: 0.8,
      uncertain: false,
      overlapsFace: false,
      mobileReadable: true,
    },
  ];
  const order = visualOrder(els);
  const scores = scoreAnalysis(els, texts, {
    titlePresent: true,
    datePresent: false,
    locationPresent: false,
    ctaPresent: false,
    titleContrast: 0.5,
    overlappingTextCount: 0,
    fontSizeLevels: 3,
    crowding: 0.2,
    traditionalChineseIssues: 0,
    minTitleFontRatio: 0.06,
  }, composition, mobile, options, order);
  assert.equal(scores.theme.max, 20);
  assert.ok(scores.total <= 100);
  assert.ok(scores.theme.score <= 20);
  assert.ok(scores.mobile.score <= 10);
});
