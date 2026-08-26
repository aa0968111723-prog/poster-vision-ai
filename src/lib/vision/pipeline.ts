import { uid } from "../utils.ts";
import { mergeDetections } from "./merge.ts";
import { runCvEngine } from "./python-engine.ts";
import { runTsEngine } from "./ts-engine.ts";
import {
  buildIssues,
  buildRecommendations,
  computeAttention,
  mobileMetrics,
  readability,
  scoreAnalysis,
  visualOrder,
} from "./scoring.ts";
import { putAnalysis } from "./store.ts";
import type { AnalysisResult, AnalyzeOptions } from "./types.ts";
import { runXaiVision } from "./xai-vision.ts";

const g = globalThis as unknown as { __pvaJobs?: Map<string, AnalysisResult> };
g.__pvaJobs ??= new Map();
const jobs = g.__pvaJobs;

export function getJob(id: string) {
  return jobs.get(id);
}

function extFor(mime: string) {
  if (mime === "image/png") return ".png";
  if (mime === "image/webp") return ".webp";
  if (mime === "image/gif") return ".gif";
  return ".jpg";
}

export async function startAnalysis(image: Buffer, mime: string, options: AnalyzeOptions): Promise<AnalysisResult> {
  const id = uid("an");
  const stub: AnalysisResult = {
    id,
    createdAt: new Date().toISOString(),
    purpose: options.purpose,
    options,
    imageSize: { width: 0, height: 0 },
    detectedElements: [],
    textRegions: [],
    areaRatios: {},
    attentionRatios: {},
    saliencyMap: {
      impression: { pngBase64: "", width: 0, height: 0, label: "1 秒第一印象（AI 推估）" },
      reading: { pngBase64: "", width: 0, height: 0, label: "3 秒閱讀（AI 推估）" },
      browse: { pngBase64: "", width: 0, height: 0, label: "5 秒完整瀏覽（AI 推估）" },
    },
    visualOrder: [],
    compositionMetrics: {
      visualCenter: { x: 0.5, y: 0.5 },
      balanceX: 0,
      balanceY: 0,
      thirdsDistance: 0,
      whitespaceRatio: 0,
      elementDensity: 0,
      symmetry: 0,
      headroom: 0,
      edgeSaliency: 0,
      leftWeight: 0,
      rightWeight: 0,
      topWeight: 0,
      bottomWeight: 0,
    },
    readabilityMetrics: {
      titlePresent: false,
      datePresent: false,
      locationPresent: false,
      ctaPresent: false,
      titleContrast: 0,
      overlappingTextCount: 0,
      fontSizeLevels: 0,
      crowding: 0,
      traditionalChineseIssues: 0,
      minTitleFontRatio: 0,
    },
    mobilePreviewMetrics: {
      thumbnailEdgeSurvival: 0,
      thumbnailReadable: false,
      igPostReadable: false,
      storyReadable: false,
      unreadableTextCount: 0,
      thumbnailWidth: 320,
      igSquare: { width: 1080, height: 1080 },
      igStory: { width: 1080, height: 1920 },
    },
    issues: [],
    recommendations: [],
    scores: {
      total: 0,
      theme: { score: 0, max: 20, note: "" },
      hierarchy: { score: 0, max: 20, note: "" },
      readability: { score: 0, max: 20, note: "" },
      composition: { score: 0, max: 15, note: "" },
      color: { score: 0, max: 15, note: "" },
      mobile: { score: 0, max: 10, note: "" },
    },
    confidence: { overall: 0, geometric: 0, semantic: 0, ocr: 0, note: "" },
    modelVersions: { engine: "pending" },
    degraded: [],
    disclaimer: "視覺注意力與視線順序為演算法推估，不能代表真實眼動追蹤。",
    saveImage: Boolean(options.saveImage),
    status: "processing",
    progress: 4,
    progressMessage: "已接收檔案，準備分析",
  };
  jobs.set(id, stub);
  await putAnalysis(stub);
  await runJob(id, image, mime, options);
  return jobs.get(id) ?? stub;
}

async function runJob(id: string, image: Buffer, mime: string, options: AnalyzeOptions) {
  const update = (patch: Partial<AnalysisResult>) => {
    const cur = jobs.get(id);
    if (!cur) return;
    jobs.set(id, { ...cur, ...patch });
  };
  try {
    update({ progress: 10, progressMessage: "幾何與顯著性分析" });
    let cv;
    let usedFallback = false;
    try {
      cv = await runCvEngine(image, extFor(mime), (pct, msg) => update({ progress: Math.min(70, pct), progressMessage: msg }));
    } catch (err) {
      usedFallback = true;
      update({ progress: 28, progressMessage: "OpenCV 不可用，改用 JS 降級引擎" });
      cv = await runTsEngine(image, mime);
      cv.degraded = [
        ...(cv.degraded ?? []),
        { component: "opencv", reason: err instanceof Error ? err.message : String(err) },
      ];
    }

    update({
      progress: 72,
      progressMessage: "語意辨識與 OCR（Grok Vision）",
      imageSize: cv.imageSize,
      saliencyMap: cv.saliencyMap,
      compositionMetrics: cv.compositionMetrics,
      thumbnailJpegBase64: cv.thumbnailJpegBase64,
    });

    // Downscale for vision spend control
    const visionB64 = image.toString("base64");
    const vision = await runXaiVision(visionB64, mime, options);
    if (!vision.available) {
      update({
        progress: 80,
        progressMessage: "語意模型降級：僅使用幾何與文字區域",
      });
    }

    const { elements, textRegions } = mergeDetections(cv.localRegions ?? [], vision, cv.imageSize, options);
    const withAtt = computeAttention(elements, options);
    const order = visualOrder(withAtt);
    const read = readability(textRegions, withAtt);
    const mobileExtra = mobileMetrics(textRegions, cv.mobilePreviewMetrics.thumbnailEdgeSurvival);
    const mobile = {
      ...cv.mobilePreviewMetrics,
      ...mobileExtra,
    };
    const issues = buildIssues(withAtt, textRegions, read, cv.compositionMetrics, mobile, options, order);
    const recs = buildRecommendations(withAtt, textRegions, issues, options, order, cv.compositionMetrics);
    const scores = scoreAnalysis(withAtt, textRegions, read, cv.compositionMetrics, mobile, options, order);

    const areaRatios: Record<string, number> = {};
    const attentionRatios: Record<string, number> = {};
    for (const el of withAtt) {
      areaRatios[el.label] = el.areaRatio;
      attentionRatios[el.label] = el.attentionRatio;
    }

    const geometric = usedFallback ? 0.55 : 0.86;
    const semantic = vision.available ? Math.min(0.9, 0.5 + withAtt.length * 0.03) : 0.2;
    const ocr = textRegions.length ? (vision.available ? 0.72 : 0.35) : 0.15;
    const overall = geometric * 0.4 + semantic * 0.4 + ocr * 0.2;

    const done: AnalysisResult = {
      ...(jobs.get(id) as AnalysisResult),
      status: "done",
      progress: 100,
      progressMessage: "分析完成",
      imageSize: cv.imageSize,
      thumbnailJpegBase64: cv.thumbnailJpegBase64,
      detectedElements: withAtt,
      textRegions,
      areaRatios,
      attentionRatios,
      saliencyMap: cv.saliencyMap,
      visualOrder: order,
      compositionMetrics: cv.compositionMetrics,
      readabilityMetrics: read,
      mobilePreviewMetrics: mobile,
      issues,
      recommendations: recs,
      scores,
      confidence: {
        overall,
        geometric,
        semantic,
        ocr,
        note: vision.available
          ? "幾何指標來自 OpenCV／像素運算；語意與 OCR 來自 Grok Vision，視線為推估。"
          : `語意模型不可用（${vision.error ?? "unknown"}），僅幾何分析有效。`,
      },
      modelVersions: {
        engine: cv.engine,
        opencv: cv.modelVersions.opencv,
        yunet: cv.modelVersions.yunet,
        xai: vision.model ?? "unavailable",
        fallback: cv.modelVersions.fallback,
        numpy: cv.modelVersions.numpy,
      },
      degraded: [
        ...(cv.degraded ?? []),
        ...(vision.available ? [] : [{ component: "xai-vision", reason: vision.error ?? "unavailable" }]),
      ],
      disclaimer: "視覺注意力、熱圖與第一／二／三眼順序皆為 AI 推估，不能代表真實眼動追蹤。",
    };
    jobs.set(id, done);
    await putAnalysis(done);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[poster-vision] analysis failed", id, err);
    update({ status: "error", progress: 100, progressMessage: "分析失敗", error: message });
    const failed = jobs.get(id);
    if (failed) await putAnalysis(failed);
  }
}

export async function rescore(result: AnalysisResult, options: AnalyzeOptions): Promise<AnalysisResult> {
  const withAtt = computeAttention(result.detectedElements, options);
  const order = visualOrder(withAtt);
  const read = readability(result.textRegions, withAtt);
  const issues = buildIssues(withAtt, result.textRegions, read, result.compositionMetrics, result.mobilePreviewMetrics, options, order);
  const recs = buildRecommendations(withAtt, result.textRegions, issues, options, order, result.compositionMetrics);
  const scores = scoreAnalysis(withAtt, result.textRegions, read, result.compositionMetrics, result.mobilePreviewMetrics, options, order);
  const areaRatios: Record<string, number> = {};
  const attentionRatios: Record<string, number> = {};
  for (const el of withAtt) {
    areaRatios[el.label] = el.areaRatio;
    attentionRatios[el.label] = el.attentionRatio;
  }
  const next: AnalysisResult = {
    ...result,
    options,
    purpose: options.purpose,
    detectedElements: withAtt,
    visualOrder: order,
    issues,
    recommendations: recs,
    scores,
    areaRatios,
    attentionRatios,
    readabilityMetrics: read,
  };
  jobs.set(next.id, next);
  await putAnalysis(next);
  return next;
}
