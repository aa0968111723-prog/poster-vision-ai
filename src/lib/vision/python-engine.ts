import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface CvEngineResult {
  engine: string;
  imageSize: { width: number; height: number };
  localRegions: Array<{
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
  }>;
  saliencyMap: {
    impression: { pngBase64: string; width: number; height: number; label: string };
    reading: { pngBase64: string; width: number; height: number; label: string };
    browse: { pngBase64: string; width: number; height: number; label: string };
  };
  compositionMetrics: {
    visualCenter: { x: number; y: number };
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
  };
  colorStats: { meanBrightness: number; globalContrast: number; meanSaturation: number };
  mobilePreviewMetrics: {
    thumbnailEdgeSurvival: number;
    thumbnailWidth: number;
    igSquare: { width: number; height: number };
    igStory: { width: number; height: number };
  };
  thumbnailJpegBase64: string;
  degraded: { component: string; reason: string }[];
  modelVersions: Record<string, string>;
  elapsedMs: number;
  disclaimer: string;
  error?: string;
}

function enginePath() {
  return join(process.cwd(), "engine", "analyze.py");
}

export function runPython(args: string[], onProgress?: (pct: number, msg: string) => void, timeoutMs = 45000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("python3", args, { cwd: process.cwd() });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("python timeout"));
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      stdout += text;
      for (const line of text.split("\n")) {
        const m = line.match(/^PROGRESS\s+(\d+)\s+(.*)$/);
        if (m) onProgress?.(Number(m[1]), m[2]);
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

export async function pythonStatus(): Promise<{ available: boolean; payload?: Record<string, unknown>; error?: string }> {
  try {
    const { code, stdout, stderr } = await runPython([enginePath(), "--status"], undefined, 8000);
    const start = stdout.indexOf("{");
    const end = stdout.lastIndexOf("}");
    const jsonLine = start >= 0 && end > start ? stdout.slice(start, end + 1) : "";
    if (code !== 0) return { available: false, error: stderr || stdout };
    return { available: true, payload: JSON.parse(jsonLine) as Record<string, unknown> };
  } catch (err) {
    return { available: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function runCvEngine(
  image: Buffer,
  ext: string,
  onProgress?: (pct: number, msg: string) => void,
): Promise<CvEngineResult> {
  const dir = await mkdtemp(join(tmpdir(), "pva-"));
  const imgPath = join(dir, `input${ext}`);
  const outPath = join(dir, "out.json");
  try {
    await writeFile(imgPath, image);
    const { code, stdout, stderr } = await runPython(
      [enginePath(), "--image", imgPath, "--out", outPath],
      onProgress,
      50000,
    );
    const raw = await readFile(outPath, "utf8").catch(() => stdout);
    const jsonStart = raw.indexOf("{");
    const parsed = JSON.parse(raw.slice(jsonStart)) as CvEngineResult;
    if (parsed.error || code !== 0) {
      throw new Error(parsed.error || stderr || `cv engine exit ${code}`);
    }
    return parsed;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
