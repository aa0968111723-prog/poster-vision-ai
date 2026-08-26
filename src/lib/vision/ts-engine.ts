import { Buffer } from "node:buffer";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import type { CvEngineResult } from "./python-engine.ts";

function decodeRaster(buf: Buffer, mime: string): { width: number; height: number; data: Uint8Array } {
  if (mime === "image/jpeg") {
    const d = jpeg.decode(buf, { maxResolutionInMP: 24, useTArray: true });
    return { width: d.width, height: d.height, data: d.data };
  }
  if (mime === "image/png") {
    const d = PNG.sync.read(buf);
    return { width: d.width, height: d.height, data: d.data };
  }
  throw new Error("TS fallback 僅支援 JPEG／PNG；請改用本機 OpenCV 引擎處理 WebP／GIF");
}

function resizeMax(
  src: { width: number; height: number; data: Uint8Array },
  maxSide: number,
) {
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  if (scale >= 0.999) return { ...src, scale: 1 };
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(src.height - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.width - 1, Math.floor(x / scale));
      const si = (sy * src.width + sx) * 4;
      const di = (y * w + x) * 4;
      data[di] = src.data[si]!;
      data[di + 1] = src.data[si + 1]!;
      data[di + 2] = src.data[si + 2]!;
      data[di + 3] = 255;
    }
  }
  return { width: w, height: h, data, scale };
}

function grayOf(img: { width: number; height: number; data: Uint8Array }) {
  const g = new Float32Array(img.width * img.height);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) {
    g[i] = 0.299 * img.data[p]! + 0.587 * img.data[p + 1]! + 0.114 * img.data[p + 2]!;
  }
  return g;
}

function norm01(arr: Float32Array) {
  let mn = Infinity;
  let mx = -Infinity;
  for (const v of arr) {
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  const out = new Float32Array(arr.length);
  const d = mx - mn || 1;
  for (let i = 0; i < arr.length; i++) out[i] = (arr[i]! - mn) / d;
  return out;
}

function downsample(g: Float32Array, w: number, h: number, nw: number, nh: number) {
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(h - 1, Math.floor((y * h) / nh));
    for (let x = 0; x < nw; x++) {
      const sx = Math.min(w - 1, Math.floor((x * w) / nw));
      out[y * nw + x] = g[sy * w + sx]!;
    }
  }
  return out;
}

function upsample(g: Float32Array, nw: number, nh: number, w: number, h: number) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(nh - 1, Math.floor((y * nh) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(nw - 1, Math.floor((x * nw) / w));
      out[y * w + x] = g[sy * nw + sx]!;
    }
  }
  return out;
}

function boxBlur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    let count = 0;
    for (let x = 0; x < w; x++) {
      acc += src[y * w + x]!;
      count++;
      if (x >= r) {
        acc -= src[y * w + (x - r)]!;
        count--;
      }
      const left = Math.max(0, x - r + 1);
      tmp[y * w + x] = acc / Math.max(1, x - left + 1);
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = 0; y < h; y++) {
      acc += tmp[y * w + x]!;
      if (y >= r) acc -= tmp[(y - r) * w + x]!;
      const top = Math.max(0, y - r + 1);
      out[y * w + x] = acc / Math.max(1, y - top + 1);
    }
  }
  return out;
}

function spectralResidual(gray: Float32Array, w: number, h: number) {
  const n = 64;
  const small = downsample(gray, w, h, n, n);
  // crude amplitude residual via local mean of log luminance as a stand-in
  const loga = new Float32Array(n * n);
  for (let i = 0; i < loga.length; i++) loga[i] = Math.log(small[i]! + 1);
  const avg = boxBlur(loga, n, n, 3);
  const res = new Float32Array(n * n);
  for (let i = 0; i < res.length; i++) res[i] = Math.abs(loga[i]! - avg[i]!);
  const sal = norm01(boxBlur(res, n, n, 2));
  return upsample(sal, n, n, w, h);
}

function colorizePng(sal: Float32Array, w: number, h: number, maxSide = 160): { pngBase64: string; width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const nw = Math.max(8, Math.round(w * scale));
  const nh = Math.max(8, Math.round(h * scale));
  const small = downsample(sal, w, h, nw, nh);
  const png = new PNG({ width: nw, height: nh });
  for (let i = 0; i < small.length; i++) {
    const v = Math.max(0, Math.min(1, small[i]!));
    const r = Math.min(255, Math.round(2 * v * 255));
    const g = Math.min(255, Math.round(Math.max(0, 1.6 - 1.8 * Math.abs(v - 0.35)) * 255));
    const b = Math.round(0.25 * (1 - v) * 255);
    const a = Math.round(Math.min(0.82, v * 1.35) * 255);
    png.data[i * 4] = r;
    png.data[i * 4 + 1] = g;
    png.data[i * 4 + 2] = b;
    png.data[i * 4 + 3] = a;
  }
  const buf = PNG.sync.write(png);
  return { pngBase64: buf.toString("base64"), width: nw, height: nh };
}

export async function runTsEngine(image: Buffer, mime: string): Promise<CvEngineResult> {
  const decoded = decodeRaster(image, mime);
  const work = resizeMax(decoded, 640);
  const gray = grayOf(work);
  const sal = spectralResidual(gray, work.width, work.height);
  const mean = gray.reduce((a, b) => a + b, 0) / gray.length;
  let varsum = 0;
  for (const v of gray) varsum += (v - mean) ** 2;
  const contrast = Math.sqrt(varsum / gray.length) / 128;
  const heat = colorizePng(norm01(sal), work.width, work.height);
  const label = (k: string, t: string) => ({ ...heat, label: t });
  return {
    engine: "ts-fallback/1.0.0",
    imageSize: { width: decoded.width, height: decoded.height },
    localRegions: [],
    saliencyMap: {
      impression: label("i", "1 秒第一印象（AI 推估／降級）"),
      reading: label("r", "3 秒閱讀（AI 推估／降級）"),
      browse: label("b", "5 秒完整瀏覽（AI 推估／降級）"),
    },
    compositionMetrics: {
      visualCenter: { x: 0.5, y: 0.5 },
      balanceX: 0,
      balanceY: 0,
      thirdsDistance: 0.3,
      whitespaceRatio: 0.25,
      elementDensity: 0.2,
      symmetry: 0.5,
      headroom: 0.5,
      edgeSaliency: 0.2,
      leftWeight: 0.5,
      rightWeight: 0.5,
      topWeight: 0.5,
      bottomWeight: 0.5,
    },
    colorStats: { meanBrightness: mean / 255, globalContrast: Math.min(1, contrast), meanSaturation: 0.3 },
    mobilePreviewMetrics: {
      thumbnailEdgeSurvival: 0.5,
      thumbnailWidth: 320,
      igSquare: { width: 1080, height: 1080 },
      igStory: { width: 1080, height: 1920 },
    },
    thumbnailJpegBase64: jpeg.encode(
      { data: Uint8Array.from(work.data), width: work.width, height: work.height },
      70,
    ).data.toString("base64"),
    degraded: [{ component: "opencv", reason: "using TypeScript spectral-residual fallback" }],
    modelVersions: { engine: "ts-fallback/1.0.0", fallback: "spectral-residual-js" },
    elapsedMs: 0,
    disclaimer: "視覺注意力為演算法推估，不能代表真實眼動追蹤。目前以 JS 降級引擎計算。",
  };
}
