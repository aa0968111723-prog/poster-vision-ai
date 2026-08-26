import type {
  AnalyzeOptions,
  AnalysisResult,
  DetectedElement,
  ElementType,
  Issue,
  MobilePreviewMetrics,
  PurposeId,
  ReadabilityMetrics,
  Recommendation,
  ScoreBreakdown,
  TextRegion,
  VisualOrderItem,
} from "./types";
import { uid } from "../utils.ts";

const TYPE_LABEL: Record<ElementType, string> = {
  person: "人物",
  face: "人臉",
  title: "主標題",
  subtitle: "副標題",
  date: "日期",
  location: "地點",
  cta: "報名／行動",
  text: "文字",
  logo: "Logo",
  brand: "品牌",
  product: "產品",
  deity: "佛像／主尊",
  mascot: "吉祥物",
  decoration: "裝飾",
  background: "背景",
  custom: "自訂元素",
  other: "其他",
};

export function typeLabel(t: ElementType) {
  return TYPE_LABEL[t] ?? t;
}

export function semanticWeight(type: ElementType, purpose: PurposeId): number {
  const table: Record<PurposeId, Partial<Record<ElementType, number>>> = {
    event: { title: 1.35, date: 1.2, location: 1.1, cta: 1.25, person: 1.15, face: 1.2, logo: 0.7, decoration: 0.45 },
    lecture: { face: 1.4, person: 1.25, title: 1.3, date: 1.05, location: 1.0, logo: 0.65, decoration: 0.4 },
    product: { product: 1.45, brand: 1.15, title: 1.1, logo: 1.05, person: 0.85, face: 0.9, decoration: 0.4 },
    social: { face: 1.3, person: 1.2, title: 1.2, product: 1.15, cta: 1.1, logo: 0.75 },
    campus: { title: 1.3, date: 1.2, location: 1.15, mascot: 1.1, person: 1.1, logo: 0.8, decoration: 0.55 },
    religious: { deity: 1.5, person: 1.3, face: 1.25, title: 1.2, date: 1.05, logo: 0.5, decoration: 0.7, brand: 0.55 },
    custom: { title: 1.15, person: 1.15, face: 1.15, product: 1.1 },
  };
  return table[purpose][type] ?? (type === "background" ? 0.15 : 0.85);
}

function labelBoost(el: DetectedElement, options: AnalyzeOptions): number {
  const hay = `${el.label}${el.text ?? ""}`.toLowerCase();
  let boost = 1;
  if (options.heroLabel && hay.includes(options.heroLabel.trim().toLowerCase())) boost *= 1.35;
  if (options.secondaryLabel && hay.includes(options.secondaryLabel.trim().toLowerCase())) boost *= 1.08;
  if (options.firstGlance && hay.includes(options.firstGlance.trim().toLowerCase())) boost *= 1.2;
  if (options.heroElementId && el.id === options.heroElementId) boost *= 1.4;
  if (options.logoPreference === "subtle" && (el.type === "logo" || el.type === "brand")) boost *= 0.72;
  if (options.logoPreference === "prominent" && (el.type === "logo" || el.type === "brand")) boost *= 1.18;
  return boost;
}

export function computeAttention(elements: DetectedElement[], options: AnalyzeOptions): DetectedElement[] {
  const scored = elements.map((el) => {
    const area = Math.sqrt(Math.min(1, el.areaRatio / 0.35));
    const centerBias = 1 - Math.min(1, Math.hypot(el.center.x - 0.5, el.center.y - 0.42) * 1.4);
    const raw =
      0.26 * el.saliency +
      0.16 * area +
      0.14 * (el.type === "face" || el.type === "person" || el.type === "deity" ? 0.85 + el.confidence * 0.15 : 0.2) +
      0.12 * el.contrast +
      0.1 * el.sharpness +
      0.08 * centerBias +
      0.14 * semanticWeight(el.type, options.purpose) * 0.5;
    const weight = Math.max(0.02, raw) * labelBoost(el, options);
    return { ...el, _w: weight };
  });
  const sum = scored.reduce((a, b) => a + b._w, 0) || 1;
  return scored.map(({ _w, ...el }) => {
    const attentionRatio = _w / sum;
    return {
      ...el,
      attentionRatio,
      attentionNote: `AI 推估注意力 ${(attentionRatio * 100).toFixed(1)}%（非真實眼動）`,
    };
  });
}

export function visualOrder(elements: DetectedElement[]): VisualOrderItem[] {
  const ranked = [...elements]
    .filter((e) => e.type !== "background")
    .sort((a, b) => b.attentionRatio - a.attentionRatio)
    .slice(0, 6);
  return ranked.map((el, i) => ({
    rank: i + 1,
    elementId: el.id,
    label: el.label,
    type: el.type,
    attentionRatio: el.attentionRatio,
    center: el.center,
    reason:
      i === 0
        ? `第一眼推估落在「${el.label}」，因其顯著性 ${(el.saliency * 100).toFixed(0)}、面積 ${(el.areaRatio * 100).toFixed(1)}% 與語意權重較高。`
        : `第 ${i + 1} 眼推估為「${el.label}」。`,
  }));
}

function hasRole(texts: TextRegion[], role: TextRegion["role"]) {
  return texts.some((t) => t.role === role && t.text.trim().length > 0);
}

export function readability(texts: TextRegion[], elements: DetectedElement[]): ReadabilityMetrics {
  const levels = new Set(texts.map((t) => Math.round(t.fontRatio * 80)));
  return {
    titlePresent: hasRole(texts, "title") || elements.some((e) => e.type === "title"),
    datePresent: hasRole(texts, "date") || elements.some((e) => e.type === "date"),
    locationPresent: hasRole(texts, "location") || elements.some((e) => e.type === "location"),
    ctaPresent: hasRole(texts, "cta") || elements.some((e) => e.type === "cta"),
    titleContrast: Math.max(0, ...texts.filter((t) => t.role === "title").map((t) => t.contrast), 0),
    overlappingTextCount: texts.filter((t) => t.overlapsFace).length,
    fontSizeLevels: Math.max(1, levels.size),
    crowding: texts.length > 14 ? Math.min(1, (texts.length - 10) / 16) : Math.min(1, texts.length / 28),
    traditionalChineseIssues: texts.filter((t) => t.uncertain).length,
    minTitleFontRatio: Math.max(0, ...texts.filter((t) => t.role === "title" || t.role === "subtitle").map((t) => t.fontRatio), 0),
  };
}

export function mobileMetrics(
  texts: TextRegion[],
  thumbnailEdgeSurvival: number,
): Omit<MobilePreviewMetrics, "igSquare" | "igStory" | "thumbnailWidth"> & {
  thumbnailWidth?: number;
} {
  const unreadable = texts.filter((t) => !t.mobileReadable && t.role !== "body").length;
  return {
    thumbnailEdgeSurvival,
    thumbnailReadable: thumbnailEdgeSurvival > 0.42 && unreadable < 2,
    igPostReadable: texts.filter((t) => t.role === "title").every((t) => t.fontRatio >= 0.035) || texts.length === 0,
    storyReadable: texts.filter((t) => t.role === "title" || t.role === "date").every((t) => t.fontRatio >= 0.028),
    unreadableTextCount: unreadable,
  };
}

function clampScore(n: number, max: number) {
  return Math.max(0, Math.min(max, Math.round(n)));
}

export function scoreAnalysis(
  elements: DetectedElement[],
  texts: TextRegion[],
  read: ReadabilityMetrics,
  composition: AnalysisResult["compositionMetrics"],
  mobile: MobilePreviewMetrics,
  options: AnalyzeOptions,
  order: VisualOrderItem[],
): ScoreBreakdown {
  const hero =
    elements.find((e) => e.id === options.heroElementId) ||
    elements.find((e) => options.heroLabel && e.label.includes(options.heroLabel)) ||
    elements.find((e) => e.type === "deity" || e.type === "product" || e.type === "title" || e.type === "person");

  const first = order[0];
  const firstIsHero = Boolean(
    first &&
      hero &&
      (first.elementId === hero.id ||
        first.type === hero.type ||
        (options.firstGlance && first.label.includes(options.firstGlance))),
  );

  let theme = 12;
  if (hero) theme += hero.attentionRatio * 18;
  if (firstIsHero) theme += 5;
  else theme -= 4;
  if (options.purpose === "religious" && elements.some((e) => e.type === "deity" || e.type === "person")) theme += 2;
  if (options.purpose === "product" && elements.some((e) => e.type === "product")) theme += 2;
  theme = clampScore(theme, 20);

  let hierarchy = 10;
  if (order.length >= 3) hierarchy += 4;
  const titleRank = order.findIndex((o) => o.type === "title");
  if (titleRank === 0) hierarchy += 5;
  else if (titleRank === 1) hierarchy += 3;
  else if (titleRank < 0) hierarchy -= 2;
  const logo = elements.find((e) => e.type === "logo" || e.type === "brand");
  if (logo && options.logoPreference !== "prominent" && logo.attentionRatio > (hero?.attentionRatio ?? 0.2)) hierarchy -= 5;
  if (options.purpose === "event" && order.some((o, i) => i < 3 && (o.type === "date" || o.type === "cta"))) hierarchy += 3;
  hierarchy = clampScore(hierarchy, 20);

  let readabilityScore = 6;
  if (read.titlePresent) readabilityScore += 4;
  if (read.datePresent) readabilityScore += 3;
  if (read.locationPresent) readabilityScore += 2;
  if (read.titleContrast > 0.35) readabilityScore += 3;
  else readabilityScore -= 2;
  readabilityScore -= Math.min(5, read.overlappingTextCount * 2);
  if (read.fontSizeLevels > 6) readabilityScore -= 3;
  if (read.crowding > 0.55) readabilityScore -= 3;
  readabilityScore = clampScore(readabilityScore, 20);

  let compositionScore = 8;
  compositionScore += (1 - Math.min(1, Math.abs(composition.balanceX) * 3)) * 2;
  compositionScore += composition.whitespaceRatio * 3;
  compositionScore -= composition.elementDensity * 4;
  if (composition.thirdsDistance < 0.22) compositionScore += 2;
  if (hero?.outOfSafeArea) compositionScore -= 3;
  compositionScore = clampScore(compositionScore, 15);

  const colorEls = elements.filter((e) => e.type !== "background");
  const meanContrast = colorEls.length ? colorEls.reduce((a, e) => a + e.colorContrast, 0) / colorEls.length : 0.3;
  let color = 6 + meanContrast * 8 + (read.titleContrast > 0.4 ? 2 : 0);
  if (meanContrast < 0.18) color -= 3;
  color = clampScore(color, 15);

  let mobileScore = 3;
  if (mobile.thumbnailReadable) mobileScore += 3;
  if (mobile.igPostReadable) mobileScore += 2;
  mobileScore -= Math.min(4, mobile.unreadableTextCount);
  if (mobile.thumbnailEdgeSurvival < 0.35) mobileScore -= 2;
  mobileScore = clampScore(mobileScore, 10);

  const total = theme + hierarchy + readabilityScore + compositionScore + color + mobileScore;
  return {
    total,
    theme: {
      score: theme,
      max: 20,
      note: firstIsHero ? "主角／第一眼目標與畫面層級一致" : "第一眼推估未落在指定主角或活動主題",
    },
    hierarchy: { score: hierarchy, max: 20, note: titleRank === 0 ? "主標題位於視線前段" : "主標題或日期可能被其他元素壓過" },
    readability: { score: readabilityScore, max: 20, note: read.titlePresent ? "標題可被定位" : "未穩定辨識主標題" },
    composition: { score: compositionScore, max: 15, note: `留白 ${(composition.whitespaceRatio * 100).toFixed(0)}%，密度 ${(composition.elementDensity * 100).toFixed(0)}%` },
    color: { score: color, max: 15, note: `平均色彩對比 ${(meanContrast * 100).toFixed(0)}%` },
    mobile: { score: mobileScore, max: 10, note: mobile.thumbnailReadable ? "縮圖大致可讀" : "縮圖下關鍵文字偏弱" },
  };
}

export function buildIssues(
  elements: DetectedElement[],
  texts: TextRegion[],
  read: ReadabilityMetrics,
  composition: AnalysisResult["compositionMetrics"],
  mobile: MobilePreviewMetrics,
  options: AnalyzeOptions,
  order: VisualOrderItem[],
): Issue[] {
  const issues: Issue[] = [];
  const hero =
    elements.find((e) => e.id === options.heroElementId) ||
    elements.find((e) => options.heroLabel && e.label.includes(options.heroLabel));
  const first = order[0];
  if (hero && first && first.elementId !== hero.id && first.attentionRatio > hero.attentionRatio * 1.15) {
    issues.push({
      id: uid("iss"),
      severity: "critical",
      title: `「${first.label}」正在搶走主角注意力`,
      detail: `${first.label} 推估注意力 ${(first.attentionRatio * 100).toFixed(1)}%，高於主角「${hero.label}」的 ${(hero.attentionRatio * 100).toFixed(1)}%。`,
      elementIds: [first.elementId, hero.id],
    });
  }
  const logo = elements.find((e) => e.type === "logo" || e.type === "brand");
  if (logo && options.logoPreference !== "prominent" && logo.attentionRatio >= 0.18) {
    issues.push({
      id: uid("iss"),
      severity: logo.attentionRatio > 0.26 ? "critical" : "warn",
      title: "Logo／品牌過亮或過大",
      detail: `${logo.label} 佔畫面 ${(logo.areaRatio * 100).toFixed(1)}%，推估注意力 ${(logo.attentionRatio * 100).toFixed(1)}%。`,
      elementIds: [logo.id],
    });
  }
  if (read.overlappingTextCount > 0) {
    const t = texts.find((x) => x.overlapsFace);
    issues.push({
      id: uid("iss"),
      severity: "critical",
      title: "文字壓到人物臉部或主體",
      detail: `${read.overlappingTextCount} 處文字與人臉／主體重疊，手機上更難讀。`,
      elementIds: t ? [t.id] : [],
    });
  }
  if (!read.datePresent && (options.purpose === "event" || options.purpose === "lecture" || options.purpose === "campus" || options.purpose === "religious")) {
    issues.push({
      id: uid("iss"),
      severity: "critical",
      title: "日期／時間不夠顯眼或缺失",
      detail: "以目前 OCR 與語意偵測，觀眾不容易在 3 秒內找到活動時間。",
      elementIds: [],
    });
  }
  if (!read.locationPresent && (options.purpose === "event" || options.purpose === "campus")) {
    issues.push({
      id: uid("iss"),
      severity: "warn",
      title: "地點資訊偏弱",
      detail: "未穩定找到地點文字，或字級過低。",
      elementIds: [],
    });
  }
  if (composition.whitespaceRatio < 0.18) {
    issues.push({
      id: uid("iss"),
      severity: "warn",
      title: "留白不足，畫面偏擠",
      detail: `安靜區域僅 ${(composition.whitespaceRatio * 100).toFixed(0)}%，元素密度 ${(composition.elementDensity * 100).toFixed(0)}%。`,
      elementIds: [],
    });
  }
  if (composition.whitespaceRatio >= 0.22 && composition.elementDensity < 0.18) {
    issues.push({
      id: uid("iss"),
      severity: "ok",
      title: "留白與密度表現良好",
      detail: `留白 ${(composition.whitespaceRatio * 100).toFixed(0)}%，視線有休息處。`,
      elementIds: [],
    });
  }
  if (!mobile.thumbnailReadable) {
    issues.push({
      id: uid("iss"),
      severity: "warn",
      title: "手機縮圖可讀性偏低",
      detail: `縮圖邊緣能量保留 ${mobile.thumbnailEdgeSurvival.toFixed(2)}，有 ${mobile.unreadableTextCount} 處文字在 320px 下可能無法辨識。`,
      elementIds: [],
    });
  }
  const crowdedText = texts.filter((t) => t.role === "body" || t.role === "unknown");
  if (read.fontSizeLevels > 6 || crowdedText.length > 12) {
    issues.push({
      id: uid("iss"),
      severity: "warn",
      title: "字級層級過多或內文過密",
      detail: `偵測到約 ${read.fontSizeLevels} 種字級、${texts.length} 塊文字。`,
      elementIds: [],
    });
  }
  if (hero?.outOfSafeArea) {
    issues.push({
      id: uid("iss"),
      severity: "warn",
      title: "主角過於靠邊",
      detail: `${hero.label} 中心在 (${(hero.center.x * 100).toFixed(0)}%, ${(hero.center.y * 100).toFixed(0)}%)，可能被裁切或忽略。`,
      elementIds: [hero.id],
    });
  }
  return issues;
}

export function buildRecommendations(
  elements: DetectedElement[],
  texts: TextRegion[],
  issues: Issue[],
  options: AnalyzeOptions,
  order: VisualOrderItem[],
  composition: AnalysisResult["compositionMetrics"],
): Recommendation[] {
  const recs: Recommendation[] = [];
  const hero =
    elements.find((e) => e.id === options.heroElementId) ||
    elements.find((e) => options.heroLabel && `${e.label}${e.text ?? ""}`.includes(options.heroLabel));
  const rival = order.find((o) => !hero || o.elementId !== hero.id);

  if (hero && rival && rival.attentionRatio > hero.attentionRatio) {
    const need = Math.round(((rival.attentionRatio - hero.attentionRatio) / Math.max(hero.attentionRatio, 0.08)) * 18);
    const grow = Math.min(40, Math.max(12, need));
    recs.push({
      id: uid("rec"),
      severity: "critical",
      title: `強化主角「${hero.label}」`,
      reason: `${hero.label} 目前佔畫面 ${(hero.areaRatio * 100).toFixed(1)}%，推估注意力 ${(hero.attentionRatio * 100).toFixed(1)}%，低於「${rival.label}」的 ${(rival.attentionRatio * 100).toFixed(1)}%。`,
      action: `建議將「${hero.label}」放大約 ${grow}%～${grow + 8}%，並向畫面中心移動約 ${Math.round((hero.center.x - 0.5) * -80)}px（水平）、${Math.round((hero.center.y - 0.42) * -60)}px（垂直）；同時降低「${rival.label}」亮度或對比約 10%～15%。`,
      elementIds: [hero.id, rival.elementId],
      metric: { name: "attentionRatio", before: hero.attentionRatio, suggested: Math.min(0.4, hero.attentionRatio * (1 + grow / 100)), unit: "ratio" },
    });
  }

  const logo = [...elements].filter((e) => e.type === "logo" || e.type === "brand").sort((a, b) => b.attentionRatio - a.attentionRatio)[0];
  if (logo && options.logoPreference !== "prominent" && logo.attentionRatio > 0.16) {
    const shrink = Math.min(35, Math.max(12, Math.round((logo.attentionRatio - 0.1) * 100)));
    recs.push({
      id: uid("rec"),
      severity: logo.attentionRatio > 0.24 ? "critical" : "warn",
      title: `縮小 ${logo.label}`,
      reason: `${logo.label} 佔畫面 ${(logo.areaRatio * 100).toFixed(1)}%，推估注意力 ${(logo.attentionRatio * 100).toFixed(1)}%，高於多數主標題常見的 18%～22% 區間。`,
      action: `建議縮小約 ${shrink}%～${shrink + 8}%，並移至左下或右下安全區；若需保留識別度，維持對比但降低飽和。`,
      elementIds: [logo.id],
      metric: { name: "areaRatio", before: logo.areaRatio, suggested: logo.areaRatio * (1 - shrink / 100), unit: "ratio" },
    });
  }

  const title = texts.find((t) => t.role === "title") || elements.find((e) => e.type === "title");
  if (title && "fontRatio" in title && title.fontRatio < 0.045) {
    const grow = Math.round((0.05 / Math.max(title.fontRatio, 0.02) - 1) * 100);
    recs.push({
      id: uid("rec"),
      severity: "warn",
      title: "主標題在手機縮圖下偏小",
      reason: `主標題字高約佔畫面短邊 ${(title.fontRatio * 100).toFixed(1)}%，縮圖 320px 時約 ${Math.round(title.fontRatio * 320)}px。`,
      action: `建議字級提高約 ${Math.max(12, grow)}%，並確認與背景對比至少達到目前的 1.3 倍。`,
      elementIds: [title.id],
      metric: { name: "fontRatio", before: title.fontRatio, suggested: 0.05, unit: "ratio" },
    });
  }

  const date = texts.find((t) => t.role === "date");
  if (!date && (options.purpose === "event" || options.purpose === "lecture" || options.purpose === "religious" || options.purpose === "campus")) {
    recs.push({
      id: uid("rec"),
      severity: "critical",
      title: "把日期做成獨立層級",
      reason: "目前無法穩定找到日期／時間，活動文宣的轉換路徑會斷在第一屏。",
      action: "建議以獨立字級放置日期（建議字高至少佔短邊 3.2%），與標題對齊但不重疊人物臉部，並保持高對比。",
      elementIds: [],
    });
  } else if (date && !date.mobileReadable) {
    recs.push({
      id: uid("rec"),
      severity: "warn",
      title: "活動日期在縮圖下辨識度偏低",
      reason: `日期「${date.text}」字高佔短邊 ${(date.fontRatio * 100).toFixed(1)}%，對比 ${date.contrast.toFixed(2)}。`,
      action: `建議字級提高約 18%～24%，必要時改為深底淺字或加上半透明色帶。`,
      elementIds: [date.id],
    });
  }

  const overlap = texts.find((t) => t.overlapsFace);
  if (overlap) {
    recs.push({
      id: uid("rec"),
      severity: "critical",
      title: "文字避開臉部",
      reason: `「${overlap.text.slice(0, 18)}」與人物臉部重疊，標題與主角互相競爭。`,
      action: `建議將該文字上移或下移至少 ${Math.max(24, Math.round(overlap.fontPx * 1.2))}px，保留臉部周圍不小於字高的間距。`,
      elementIds: [overlap.id],
    });
  }

  if (composition.whitespaceRatio < 0.16) {
    recs.push({
      id: uid("rec"),
      severity: "warn",
      title: "增加留白、減少同時發聲的元素",
      reason: `安靜區域僅 ${(composition.whitespaceRatio * 100).toFixed(0)}%，密度 ${(composition.elementDensity * 100).toFixed(0)}%。`,
      action: "建議刪減或合併次要裝飾 1～2 項，並將次要資訊字級降 10%～15%，讓主視覺有呼吸空間。",
      elementIds: [],
    });
  }

  const bgHot = elements
    .filter((e) => e.type === "decoration" || e.type === "other")
    .sort((a, b) => b.saliency - a.saliency)[0];
  const face = elements.find((e) => e.type === "face" || e.type === "person" || e.type === "deity");
  if (bgHot && face && bgHot.saliency > face.saliency * 0.95 && bgHot.attentionRatio > 0.12) {
    recs.push({
      id: uid("rec"),
      severity: "warn",
      title: "背景高亮區正在搶走人臉注意力",
      reason: `${bgHot.label} 顯著性 ${bgHot.saliency.toFixed(2)}，與 ${face.label} 的 ${face.saliency.toFixed(2)} 接近。`,
      action: `建議降低該區亮度或飽和約 12%～20%，或為人物增加輪廓光／暗角，讓臉部對比提升約 0.08。`,
      elementIds: [bgHot.id, face.id],
    });
  }

  if (recs.length < 3) {
    const top = order[0];
    if (top) {
      recs.push({
        id: uid("rec"),
        severity: "ok",
        title: "維持第一眼結構，微調次要層",
        reason: `目前第一眼推估為「${top.label}」，注意力 ${(top.attentionRatio * 100).toFixed(1)}%。`,
        action: "可將日期與地點做成同一資訊帶，字級統一，避免再新增第四個視覺焦點。",
        elementIds: [top.elementId],
      });
    }
  }
  if (recs.length < 3) {
    recs.push({
      id: uid("rec"),
      severity: "ok",
      title: "檢查安全邊界",
      reason: `畫面視覺重心在 (${(composition.visualCenter.x * 100).toFixed(0)}%, ${(composition.visualCenter.y * 100).toFixed(0)}%)。`,
      action: "建議四邊保留至少 5% 安全距，避免限時動態與大頭貼裁切切到標題或臉部。",
      elementIds: [],
    });
  }
  return recs.slice(0, 8);
}

export function applyFeedbackWeights(
  options: AnalyzeOptions,
  adoptedCritical: number,
  rejectedAsFalse: number,
): AnalyzeOptions {
  // Architecture hook only — tiny, capped nudge. Not model training.
  if (rejectedAsFalse > adoptedCritical * 2) {
    return { ...options };
  }
  return options;
}
