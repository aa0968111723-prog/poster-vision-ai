import type { AnalyzeOptions, ElementType } from "./types.ts";

export interface VisionElement {
  type: ElementType;
  label: string;
  text?: string;
  bboxNorm: [number, number, number, number];
  confidence: number;
  role?: string;
}

export interface VisionOcr {
  text: string;
  bboxNorm: [number, number, number, number];
  confidence: number;
  role: "title" | "subtitle" | "date" | "location" | "cta" | "body" | "unknown";
  uncertain?: boolean;
}

export interface VisionSemantic {
  available: boolean;
  model?: string;
  elements: VisionElement[];
  ocr: VisionOcr[];
  sceneSummary: string;
  error?: string;
}

const SYSTEM = `你是海報／文宣視覺分析師。只輸出 JSON，不要 markdown。
bboxNorm 為 [x, y, w, h]，皆為 0 到 1 相對整張圖。
若不確定物件名稱，label 用中文保守描述，confidence 降到 0.45 以下。
繁中 OCR 若可能辨識錯誤，uncertain=true。
type 只能是: person, face, title, subtitle, date, location, cta, text, logo, brand, product, deity, mascot, decoration, background, other。`;

function visionPrompt(options: AnalyzeOptions) {
  return `分析這張文宣／海報／社群圖。文宣目的：${options.purpose}。
希望第一眼看到：${options.firstGlance || "未指定"}。
主角：${options.heroLabel || "未指定"}。次要：${options.secondaryLabel || "未指定"}。
Logo 偏好：${options.logoPreference || "balanced"}。

請偵測人物、人臉、主標題、副標題、日期、地點、報名／CTA、Logo／品牌、產品、佛像／主尊、吉祥物、裝飾。
回傳：
{
  "sceneSummary": "40字內中文",
  "elements": [{"type":"...","label":"...","text":"","bboxNorm":[0,0,0.2,0.1],"confidence":0.0}],
  "ocr": [{"text":"...","bboxNorm":[0,0,0.2,0.05],"confidence":0.0,"role":"title","uncertain":false}]
}`;
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fence ? fence[1] : trimmed;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no json object");
  return JSON.parse(raw.slice(start, end + 1));
}

const MODELS = ["grok-4.5", "grok-4.6", "grok-4.3"];

export async function runXaiVision(
  imageBase64: string,
  mime: string,
  options: AnalyzeOptions,
): Promise<VisionSemantic> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) {
    return { available: false, elements: [], ocr: [], sceneSummary: "", error: "XAI_API_KEY missing" };
  }
  const dataUrl = `data:${mime};base64,${imageBase64}`;
  let lastErr = "unknown";
  for (const model of MODELS) {
    try {
      const res = await fetch("https://api.x.ai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: 3500,
          messages: [
            { role: "system", content: SYSTEM },
            {
              role: "user",
              content: [
                { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
                { type: "text", text: visionPrompt(options) },
              ],
            },
          ],
        }),
      });
      if (!res.ok) {
        lastErr = `xAI ${res.status} ${await res.text().catch(() => "")}`.slice(0, 240);
        continue;
      }
      const body = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = body.choices?.[0]?.message?.content ?? "";
      const parsed = extractJson(content) as {
        sceneSummary?: string;
        elements?: VisionElement[];
        ocr?: VisionOcr[];
      };
      return {
        available: true,
        model,
        elements: Array.isArray(parsed.elements) ? parsed.elements : [],
        ocr: Array.isArray(parsed.ocr) ? parsed.ocr : [],
        sceneSummary: parsed.sceneSummary ?? "",
      };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  return { available: false, elements: [], ocr: [], sceneSummary: "", error: lastErr };
}
