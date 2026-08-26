export const PURPOSES = [
  { id: "event", label: "活動招生", hint: "活動名稱、日期與報名路徑要先被看到" },
  { id: "lecture", label: "演講宣傳", hint: "講者臉孔與講題標題並重" },
  { id: "product", label: "商品宣傳", hint: "產品本體應壓過代言人或裝飾" },
  { id: "social", label: "社群貼文", hint: "第一眼與手機縮圖優先" },
  { id: "campus", label: "校園社團", hint: "活動名、時間地點要在吵雜畫面中站得住" },
  { id: "religious", label: "宗教文化活動", hint: "主尊／主角優先，Logo 應低調" },
  { id: "custom", label: "自訂", hint: "依你指定的第一眼與主角評分" },
] as const;

export type PurposeId = (typeof PURPOSES)[number]["id"];

export type ElementType =
  | "person"
  | "face"
  | "title"
  | "subtitle"
  | "date"
  | "location"
  | "cta"
  | "text"
  | "logo"
  | "brand"
  | "product"
  | "deity"
  | "mascot"
  | "decoration"
  | "background"
  | "custom"
  | "other";

export type IssueSeverity = "critical" | "warn" | "ok";

export type FeedbackAction =
  | "adopted"
  | "rejected"
  | "partial"
  | "not-a-problem"
  | "misidentified";

export type LogoPreference = "subtle" | "balanced" | "prominent";

export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface AnalyzeOptions {
  purpose: PurposeId;
  firstGlance?: string;
  heroLabel?: string;
  secondaryLabel?: string;
  logoPreference?: LogoPreference;
  customNotes?: string;
  saveImage?: boolean;
  heroElementId?: string;
}

export interface ElementMetrics {
  areaRatio: number;
  center: Point;
  sharpness: number;
  brightness: number;
  contrast: number;
  saliency: number;
  colorContrast: number;
  outOfSafeArea: boolean;
}

export interface DetectedElement {
  id: string;
  type: ElementType;
  label: string;
  bbox: BBox;
  bboxNorm: [number, number, number, number];
  areaRatio: number;
  attentionRatio: number;
  attentionNote: string;
  center: Point;
  sharpness: number;
  brightness: number;
  contrast: number;
  colorContrast: number;
  saliency: number;
  occluded: boolean;
  occludedBy: string[];
  outOfSafeArea: boolean;
  confidence: number;
  source: string;
  text?: string;
  ocrUncertain?: boolean;
  userRenamed?: boolean;
}

export interface TextRegion {
  id: string;
  text: string;
  bbox: BBox;
  bboxNorm: [number, number, number, number];
  fontPx: number;
  fontRatio: number;
  contrast: number;
  role: "title" | "subtitle" | "date" | "location" | "cta" | "body" | "unknown";
  confidence: number;
  uncertain: boolean;
  overlapsFace: boolean;
  mobileReadable: boolean;
}

export interface HeatmapPayload {
  pngBase64: string;
  width: number;
  height: number;
  label: string;
}

export interface VisualOrderItem {
  rank: number;
  elementId: string;
  label: string;
  type: ElementType;
  reason: string;
  attentionRatio: number;
  center: Point;
}

export interface CompositionMetrics {
  visualCenter: Point;
  balanceX: number;
  balanceY: number;
  thirdsDistance: number;
  whitespaceRatio: number;
  elementDensity: number;
  symmetry: number;
  headroom: number;
  edgeSaliency: number;
  leftWeight: number;
  rightWeight: number;
  topWeight: number;
  bottomWeight: number;
}

export interface ReadabilityMetrics {
  titlePresent: boolean;
  datePresent: boolean;
  locationPresent: boolean;
  ctaPresent: boolean;
  titleContrast: number;
  overlappingTextCount: number;
  fontSizeLevels: number;
  crowding: number;
  traditionalChineseIssues: number;
  minTitleFontRatio: number;
}

export interface MobilePreviewMetrics {
  thumbnailEdgeSurvival: number;
  thumbnailReadable: boolean;
  igPostReadable: boolean;
  storyReadable: boolean;
  unreadableTextCount: number;
  thumbnailWidth: number;
  igSquare: { width: number; height: number };
  igStory: { width: number; height: number };
}

export interface ScoreBreakdown {
  total: number;
  theme: { score: number; max: number; note: string };
  hierarchy: { score: number; max: number; note: string };
  readability: { score: number; max: number; note: string };
  composition: { score: number; max: number; note: string };
  color: { score: number; max: number; note: string };
  mobile: { score: number; max: number; note: number | string };
}

export interface Issue {
  id: string;
  severity: IssueSeverity;
  title: string;
  detail: string;
  elementIds: string[];
}

export interface Recommendation {
  id: string;
  severity: IssueSeverity;
  title: string;
  reason: string;
  action: string;
  elementIds: string[];
  metric?: { name: string; before: number; suggested?: number; unit?: string };
}

export interface ModelVersions {
  engine: string;
  opencv?: string;
  yunet?: string;
  xai?: string;
  fallback?: string;
  numpy?: string;
}

export interface AnalysisResult {
  id: string;
  createdAt: string;
  purpose: PurposeId;
  options: AnalyzeOptions;
  imageSize: { width: number; height: number };
  thumbnailJpegBase64?: string;
  detectedElements: DetectedElement[];
  textRegions: TextRegion[];
  areaRatios: Record<string, number>;
  attentionRatios: Record<string, number>;
  saliencyMap: {
    impression: HeatmapPayload;
    reading: HeatmapPayload;
    browse: HeatmapPayload;
  };
  visualOrder: VisualOrderItem[];
  compositionMetrics: CompositionMetrics;
  readabilityMetrics: ReadabilityMetrics;
  mobilePreviewMetrics: MobilePreviewMetrics;
  issues: Issue[];
  recommendations: Recommendation[];
  scores: ScoreBreakdown;
  confidence: {
    overall: number;
    geometric: number;
    semantic: number;
    ocr: number;
    note: string;
  };
  modelVersions: ModelVersions;
  degraded: { component: string; reason: string }[];
  disclaimer: string;
  saveImage: boolean;
  status: "queued" | "processing" | "done" | "error";
  progress: number;
  progressMessage: string;
  error?: string;
}

export interface CompareResult {
  id: string;
  before: AnalysisResult;
  after: AnalysisResult;
  scoreDelta: Record<string, number>;
  attentionDelta: { label: string; before: number; after: number; delta: number }[];
  improved: string[];
  regressed: string[];
  summary: string;
}

export interface FeedbackRecord {
  id: string;
  analysisId: string;
  recommendationId: string;
  action: FeedbackAction;
  note?: string;
  createdAt: string;
}

export interface ModelsStatus {
  python: boolean;
  opencv: { available: boolean; version?: string };
  yunetFace: { available: boolean };
  xai: { available: boolean; model?: string };
  sqlite: { available: boolean };
  tsFallback: { available: boolean };
  engine: string;
  notes: string[];
}
