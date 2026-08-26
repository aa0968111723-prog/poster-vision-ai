import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ImagePlus, LoaderCircle, ShieldCheck } from "lucide-react";
import { AppChrome } from "@/components/app-chrome";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session-store";
import { PURPOSES, type LogoPreference, type PurposeId } from "@/lib/vision/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({ component: Home });

const SAMPLES = [
  { src: "/samples/demo-event.png", label: "活動招生範例", purpose: "event" as PurposeId, first: "活動名稱", hero: "人物" },
  { src: "/samples/demo-product.png", label: "商品範例", purpose: "product" as PurposeId, first: "產品", hero: "葡萄王" },
  { src: "/samples/demo-campus.png", label: "無人物校園範例", purpose: "campus" as PurposeId, first: "活動名稱", hero: "校園社團週" },
];

function Home() {
  const nav = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const { imageDataUrl, fileName, options, setImage, setOptions } = useSession();
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ pct: 0, msg: "" });
  const [models, setModels] = useState<string>("");

  useEffect(() => {
    fetch("/api/models/status")
      .then((r) => r.json())
      .then((d) => {
        const bits = [
          d.opencv?.available ? `OpenCV ${d.opencv.version}` : "OpenCV 降級",
          d.xai?.available ? "Grok Vision" : "無語意模型",
          d.yunetFace?.available ? "YuNet 人臉" : "無人臉模型",
        ];
        setModels(bits.join(" · "));
      })
      .catch(() => setModels("模型狀態讀取失敗"));
  }, []);

  function onFile(file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("請上傳圖片檔");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError("檔案需小於 8MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setImage(String(reader.result), file.name);
    reader.readAsDataURL(file);
  }

  async function loadSample(src: string, purpose: PurposeId, first: string, hero: string) {
    const res = await fetch(src);
    const blob = await res.blob();
    const file = new File([blob], src.split("/").pop() ?? "sample.png", { type: blob.type || "image/png" });
    setOptions({ purpose, firstGlance: first, heroLabel: hero });
    onFile(file);
  }

  async function analyze() {
    if (!imageDataUrl) {
      setError("請先上傳文宣");
      return;
    }
    setBusy(true);
    setError(null);
    setProgress({ pct: 8, msg: "上傳並開始幾何分析" });
    const tick = window.setInterval(() => {
      setProgress((p) => {
        if (p.pct >= 88) return p;
        const next = Math.min(88, p.pct + 3);
        const msg =
          next < 25 ? "解碼圖像" : next < 50 ? "顯著性與構圖" : next < 72 ? "人臉／文字區域" : "語意辨識與 OCR（AI 推估）";
        return { pct: next, msg };
      });
    }, 900);
    try {
      const blob = await (await fetch(imageDataUrl)).blob();
      const form = new FormData();
      form.set("file", blob, fileName ?? "poster.png");
      form.set("purpose", options.purpose);
      if (options.firstGlance) form.set("firstGlance", options.firstGlance);
      if (options.heroLabel) form.set("heroLabel", options.heroLabel);
      if (options.secondaryLabel) form.set("secondaryLabel", options.secondaryLabel);
      form.set("logoPreference", options.logoPreference ?? "subtle");
      form.set("saveImage", options.saveImage ? "true" : "false");
      const res = await fetch("/api/analyze", { method: "POST", body: form });
      const data = (await res.json()) as { id?: string; error?: string; status?: string };
      if (!res.ok || !data.id) throw new Error(data.error || "分析啟動失敗");
      if (data.status === "done") {
        useSession.getState().setResult(data as never);
        nav({ to: "/workbench/$id", params: { id: data.id } });
        return;
      }
      let guard = 0;
      while (guard++ < 120) {
        const job = await fetch(`/api/analyses/${data.id}`).then((r) => r.json());
        setProgress({ pct: job.progress ?? 10, msg: job.progressMessage ?? "分析中" });
        if (job.status === "done") {
          useSession.getState().setResult(job);
          nav({ to: "/workbench/$id", params: { id: data.id } });
          return;
        }
        if (job.status === "error") throw new Error(job.error || "分析失敗");
        await new Promise((r) => setTimeout(r, 600));
      }
      throw new Error("分析逾時，請改用較小的圖片");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      window.clearInterval(tick);
      setBusy(false);
    }
  }

  return (
    <AppChrome>
      <main className="mx-auto grid max-w-6xl gap-8 px-4 py-10 lg:grid-cols-[1.1fr_0.9fr] lg:py-16">
        <section className="space-y-6">
          <p className="text-xs font-medium tracking-[0.18em] text-cinnabar">POSTER VISION AI</p>
          <h1 className="font-display text-4xl leading-[1.15] tracking-tight text-ink md:text-5xl">
            文宣視覺
            <br />
            檢測中心
          </h1>
          <p className="max-w-md text-ink-soft">
            上傳海報、活動文宣或 IG 貼文，系統會用實際像素運算面積與顯著性，再用 AI 推估第一眼到第三眼可能看到的位置。
          </p>
          <p className="text-xs text-muted">注意力熱圖與視線順序標示為 AI 推估，不能代表真實眼動追蹤。{models ? ` · ${models}` : ""}</p>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const f = e.dataTransfer.files[0];
              if (f) onFile(f);
            }}
            className={cn(
              "relative overflow-hidden rounded-[var(--radius-xl)] border border-dashed border-line-strong bg-surface p-4",
              drag && "border-cinnabar",
            )}
          >
            {imageDataUrl ? (
              <img src={imageDataUrl} alt="上傳的文宣預覽" className="mx-auto max-h-80 rounded-[var(--radius-lg)] object-contain" />
            ) : (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="flex min-h-56 w-full flex-col items-center justify-center gap-3 text-ink-soft"
              >
                <ImagePlus className="size-8 text-cinnabar" />
                <span className="text-sm">拖曳或點擊上傳 JPEG／PNG／WebP，上限 8MB</span>
              </button>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
              }}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {SAMPLES.map((s) => (
              <button
                key={s.src}
                type="button"
                className="rounded-full border border-line bg-surface px-3 py-2 text-xs text-ink-soft hover:border-line-strong"
                onClick={() => loadSample(s.src, s.purpose, s.first, s.hero)}
              >
                {s.label}
              </button>
            ))}
            {imageDataUrl ? (
              <button type="button" className="rounded-full px-3 py-2 text-xs text-muted" onClick={() => inputRef.current?.click()}>
                更換圖片
              </button>
            ) : null}
          </div>
        </section>

        <section className="rounded-[var(--radius-xl)] border border-line bg-surface p-5 shadow-[0_20px_50px_-36px_rgba(26,22,18,0.45)] md:p-6">
          <h2 className="font-display text-xl">分析設定</h2>
          <p className="mt-1 text-sm text-muted">評分會依文宣目的調整，不會套用同一套死標準。</p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            {PURPOSES.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setOptions({ purpose: p.id })}
                className={cn(
                  "rounded-[var(--radius-md)] border px-3 py-3 text-left",
                  options.purpose === p.id ? "border-cinnabar bg-paper" : "border-line bg-paper/40",
                )}
              >
                <div className="text-sm font-medium">{p.label}</div>
                <div className="mt-1 text-[11px] leading-snug text-muted">{p.hint}</div>
              </button>
            ))}
          </div>
          <label className="mt-5 block text-sm">
            希望第一眼看到
            <input
              value={options.firstGlance ?? ""}
              onChange={(e) => setOptions({ firstGlance: e.target.value })}
              placeholder="例如：活動名稱、藥師佛、產品"
              className="mt-1 h-11 w-full rounded-[var(--radius-sm)] border border-line bg-paper px-3"
            />
          </label>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              主角
              <input
                value={options.heroLabel ?? ""}
                onChange={(e) => setOptions({ heroLabel: e.target.value })}
                placeholder="天官、講者、商品"
                className="mt-1 h-11 w-full rounded-[var(--radius-sm)] border border-line bg-paper px-3"
              />
            </label>
            <label className="block text-sm">
              次要元素
              <input
                value={options.secondaryLabel ?? ""}
                onChange={(e) => setOptions({ secondaryLabel: e.target.value })}
                placeholder="日期、贊助"
                className="mt-1 h-11 w-full rounded-[var(--radius-sm)] border border-line bg-paper px-3"
              />
            </label>
          </div>
          <fieldset className="mt-4">
            <legend className="text-sm">Logo 應該</legend>
            <div className="mt-2 flex gap-2">
              {(
                [
                  ["subtle", "低調"],
                  ["balanced", "適中"],
                  ["prominent", "明顯"],
                ] as [LogoPreference, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setOptions({ logoPreference: id })}
                  className={cn(
                    "h-10 flex-1 rounded-full border text-sm",
                    options.logoPreference === id ? "border-cinnabar bg-paper" : "border-line",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="mt-4 flex items-center gap-2 text-sm text-ink-soft">
            <input
              type="checkbox"
              checked={Boolean(options.saveImage)}
              onChange={(e) => setOptions({ saveImage: e.target.checked })}
            />
            保存縮圖到分析紀錄（預設不永久保存原圖）
          </label>
          <div className="mt-3 flex items-start gap-2 text-xs text-muted">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" />
            檔案會驗證 MIME 與檔頭。分析結束後原圖暫存即刪，除非你勾選保存縮圖。
          </div>
          {error ? <p className="mt-3 text-sm text-critical">{error}</p> : null}
          {busy ? (
            <div className="mt-4 rounded-[var(--radius-md)] bg-paper p-3 text-sm">
              <div className="flex items-center gap-2">
                <LoaderCircle className="size-4 animate-spin text-cinnabar" />
                {progress.msg || "分析中"}
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-2">
                <div className="h-full bg-cinnabar transition-[width] duration-300" style={{ width: `${progress.pct}%` }} />
              </div>
            </div>
          ) : null}
          <Button className="mt-5 w-full" size="lg" onClick={analyze} disabled={busy}>
            {busy ? "分析進行中…" : "開始視覺分析"}
          </Button>
        </section>
      </main>
    </AppChrome>
  );
}
