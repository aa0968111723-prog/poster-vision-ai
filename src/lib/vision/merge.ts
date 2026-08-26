import type { AnalyzeOptions, DetectedElement, ElementType, TextRegion } from "./types.ts";
import type { VisionOcr, VisionSemantic } from "./xai-vision.ts";
import { typeLabel } from "./scoring.ts";
import { uid } from "../utils.ts";

interface LocalRegion {
  id: string;
  type: string;
  bbox: number[];
  bboxOriginal?: number[];
  confidence: number;
  source: string;
  metrics: {
    areaRatio: number;
    center: { x: number; y: number };
    sharpness: number;
    brightness: number;
    contrast: number;
    saliency: number;
    colorContrast: number;
    outOfSafeArea: boolean;
    bboxNorm?: [number, number, number, number];
  };
  occluded?: boolean;
  occludedBy?: (string | number)[];
}

function iouNorm(a: [number, number, number, number], b: [number, number, number, number]) {
  const ax1 = a[0] + a[2];
  const ay1 = a[1] + a[3];
  const bx1 = b[0] + b[2];
  const by1 = b[1] + b[3];
  const x0 = Math.max(a[0], b[0]);
  const y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(ax1, bx1);
  const y1 = Math.min(ay1, by1);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a[2] * a[3] + b[2] * b[3] - inter;
  return union > 0 ? inter / union : 0;
}

function toBBox(norm: [number, number, number, number], w: number, h: number) {
  return { x: norm[0] * w, y: norm[1] * h, w: norm[2] * w, h: norm[3] * h };
}

function asType(t: string): ElementType {
  const allowed: ElementType[] = [
    "person",
    "face",
    "title",
    "subtitle",
    "date",
    "location",
    "cta",
    "text",
    "logo",
    "brand",
    "product",
    "deity",
    "mascot",
    "decoration",
    "background",
    "custom",
    "other",
  ];
  return (allowed as string[]).includes(t) ? (t as ElementType) : "other";
}

function guessRoleFromText(text: string): TextRegion["role"] {
  const t = text.replace(/\s+/g, "");
  if (/報名|立即|名額|cta|sign\s?up|join/i.test(t)) return "cta";
  if (/\d{4}[.\/年-]\d{1,2}[.\/月-]\d{1,2}|星期|週[一二三四五六日]|am|pm|\d{1,2}:\d{2}/i.test(t)) return "date";
  if (/地點|地址|樓|館|廳|路|市|區|venue|location/i.test(t)) return "location";
  if (t.length <= 18 && t.length >= 2) return "title";
  if (t.length <= 28) return "subtitle";
  return "body";
}

export function mergeDetections(
  locals: LocalRegion[],
  vision: VisionSemantic,
  imageSize: { width: number; height: number },
  options: AnalyzeOptions,
): { elements: DetectedElement[]; textRegions: TextRegion[] } {
  const w = imageSize.width;
  const h = imageSize.height;
  const minSide = Math.min(w, h);
  const usedLocal = new Set<string>();
  const elements: DetectedElement[] = [];

  const localNorm = locals.map((r) => {
    const bbox = r.bboxOriginal ?? r.bbox;
    const norm: [number, number, number, number] = r.metrics.bboxNorm ?? [
      bbox[0] / w,
      bbox[1] / h,
      bbox[2] / w,
      bbox[3] / h,
    ];
    return { r, norm };
  });

  for (const ve of vision.elements ?? []) {
    if (!ve?.bboxNorm || ve.bboxNorm.length !== 4) continue;
    const bn = ve.bboxNorm.map((n) => Math.max(0, Math.min(1, Number(n)))) as [number, number, number, number];
    if (bn[2] < 0.01 || bn[3] < 0.01) continue;
    let best: (typeof localNorm)[number] | undefined;
    let bestIou = 0;
    for (const loc of localNorm) {
      if (usedLocal.has(loc.r.id)) continue;
      const i = iouNorm(bn, loc.norm);
      if (i > bestIou) {
        bestIou = i;
        best = loc;
      }
    }
    const m = best && bestIou > 0.12 ? best.r.metrics : approxMetrics(bn);
    if (best && bestIou > 0.12) usedLocal.add(best.r.id);
    const type = asType(ve.type);
    const bbox = toBBox(bn, w, h);
    elements.push({
      id: uid("el"),
      type,
      label: ve.label || typeLabel(type),
      bbox,
      bboxNorm: bn,
      areaRatio: m.areaRatio || bn[2] * bn[3],
      attentionRatio: 0,
      attentionNote: "",
      center: m.center,
      sharpness: m.sharpness,
      brightness: m.brightness,
      contrast: m.contrast,
      colorContrast: m.colorContrast,
      saliency: m.saliency,
      occluded: Boolean(best?.r.occluded),
      occludedBy: best?.r.occludedBy?.map(String) ?? [],
      outOfSafeArea: m.outOfSafeArea,
      confidence: Number(ve.confidence ?? 0.5),
      source: best ? `xai+${best.r.source}` : "xai",
      text: ve.text,
    });
  }

  for (const loc of localNorm) {
    if (usedLocal.has(loc.r.id)) continue;
    const type = asType(loc.r.type === "text" ? "text" : loc.r.type);
    const bbox = {
      x: (loc.r.bboxOriginal ?? loc.r.bbox)[0],
      y: (loc.r.bboxOriginal ?? loc.r.bbox)[1],
      w: (loc.r.bboxOriginal ?? loc.r.bbox)[2],
      h: (loc.r.bboxOriginal ?? loc.r.bbox)[3],
    };
    elements.push({
      id: loc.r.id,
      type,
      label: typeLabel(type),
      bbox,
      bboxNorm: loc.norm,
      areaRatio: loc.r.metrics.areaRatio,
      attentionRatio: 0,
      attentionNote: "",
      center: loc.r.metrics.center,
      sharpness: loc.r.metrics.sharpness,
      brightness: loc.r.metrics.brightness,
      contrast: loc.r.metrics.contrast,
      colorContrast: loc.r.metrics.colorContrast,
      saliency: loc.r.metrics.saliency,
      occluded: Boolean(loc.r.occluded),
      occludedBy: loc.r.occludedBy?.map(String) ?? [],
      outOfSafeArea: loc.r.metrics.outOfSafeArea,
      confidence: loc.r.confidence,
      source: loc.r.source,
    });
  }

  const textRegions: TextRegion[] = [];
  const ocrList: VisionOcr[] = vision.ocr?.length
    ? vision.ocr
    : elements
        .filter((e) => ["title", "subtitle", "date", "location", "cta", "text"].includes(e.type))
        .map((e) => ({
          text: e.text || e.label,
          bboxNorm: e.bboxNorm,
          confidence: e.confidence,
          role: (e.type as TextRegion["role"]) || "unknown",
          uncertain: e.confidence < 0.5,
        }));

  const faces = elements.filter((e) => e.type === "face" || e.type === "person" || e.type === "deity");

  for (const o of ocrList) {
    if (!o?.text?.trim() || !o.bboxNorm) continue;
    const bn = o.bboxNorm.map((n) => Math.max(0, Math.min(1, Number(n)))) as [number, number, number, number];
    const bbox = toBBox(bn, w, h);
    const fontPx = bbox.h;
    const fontRatio = fontPx / minSide;
    const role = o.role && o.role !== "unknown" ? o.role : guessRoleFromText(o.text);
    const overlapsFace = faces.some((f) => iouNorm(bn, f.bboxNorm) > 0.08);
    const matched = elements.find((e) => iouNorm(bn, e.bboxNorm) > 0.35);
    if (matched && ["text", "other", "decoration"].includes(matched.type) && role !== "unknown") {
      matched.type = role as ElementType;
      matched.label = o.text.slice(0, 24) || matched.label;
      matched.text = o.text;
    }
    textRegions.push({
      id: matched?.id ?? uid("tx"),
      text: o.text.trim(),
      bbox,
      bboxNorm: bn,
      fontPx,
      fontRatio,
      contrast: matched?.colorContrast ?? 0.35,
      role,
      confidence: Number(o.confidence ?? 0.5),
      uncertain: Boolean(o.uncertain) || Number(o.confidence ?? 1) < 0.55,
      overlapsFace,
      mobileReadable: fontRatio >= (role === "title" ? 0.04 : 0.028) && (matched?.colorContrast ?? 0.35) >= 0.22,
    });
  }

  if (options.heroLabel) {
    const hit = elements.find((e) => e.label.includes(options.heroLabel!) || (e.text ?? "").includes(options.heroLabel!));
    if (hit && hit.type === "other") hit.type = "custom";
  }

  return { elements, textRegions };
}

function approxMetrics(bn: [number, number, number, number]) {
  return {
    areaRatio: bn[2] * bn[3],
    center: { x: bn[0] + bn[2] / 2, y: bn[1] + bn[3] / 2 },
    sharpness: 0.4,
    brightness: 0.5,
    contrast: 0.35,
    saliency: 0.35,
    colorContrast: 0.35,
    outOfSafeArea: bn[0] < 0.05 || bn[1] < 0.05 || bn[0] + bn[2] > 0.95 || bn[1] + bn[3] > 0.95,
  };
}
