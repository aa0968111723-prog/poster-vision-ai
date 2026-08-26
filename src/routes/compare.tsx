import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AppChrome } from "@/components/app-chrome";
import { Button } from "@/components/ui/button";
import type { CompareResult } from "@/lib/vision/types";
import { cn, pct } from "@/lib/utils";

type Search = { before?: string };

export const Route = createFileRoute("/compare")({
  validateSearch: (s: Record<string, unknown>): Search => ({ before: typeof s.before === "string" ? s.before : undefined }),
  component: ComparePage,
});

function ComparePage() {
  const search = Route.useSearch();
  const nav = useNavigate();
  const [beforeId, setBeforeId] = useState(search.before ?? "");
  const [afterId, setAfterId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"side" | "slider" | "heat">("side");
  const [split, setSplit] = useState(50);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cmp, setCmp] = useState<CompareResult | null>(null);

  async function waitDone(id: string) {
    for (let i = 0; i < 120; i++) {
      const job = await fetch(`/api/analyses/${id}`).then((r) => r.json());
      if (job.status === "done") return job;
      if (job.status === "error") throw new Error(job.error || "分析失敗");
      await new Promise((r) => setTimeout(r, 600));
    }
    throw new Error("逾時");
  }

  async function run() {
    setBusy(true);
    setError(null);
    try {
      let aid = afterId;
      if (file) {
        const form = new FormData();
        form.set("beforeId", beforeId);
        form.set("after", file);
        const started = await fetch("/api/compare", { method: "POST", body: form }).then((r) => r.json());
        if (!started.afterId) throw new Error(started.error || "無法啟動比較");
        aid = started.afterId as string;
        await waitDone(aid);
        setAfterId(aid);
      }
      const data = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ beforeId, afterId: aid }),
      }).then((r) => r.json());
      if (data.error) throw new Error(data.error);
      setCmp(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const beforeSrc = useMemo(
    () => (cmp?.before.thumbnailJpegBase64 ? `data:image/jpeg;base64,${cmp.before.thumbnailJpegBase64}` : ""),
    [cmp],
  );
  const afterSrc = useMemo(
    () => (cmp?.after.thumbnailJpegBase64 ? `data:image/jpeg;base64,${cmp.after.thumbnailJpegBase64}` : ""),
    [cmp],
  );

  return (
    <AppChrome>
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <h1 className="font-display text-3xl">修改前後比較</h1>
        <p className="text-sm text-muted">並排、滑桿或熱圖對照分數與注意力變化。熱圖為 AI 推估。</p>
        <div className="grid gap-3 rounded-[var(--radius-lg)] border border-line bg-surface p-4 md:grid-cols-2">
          <label className="text-sm">
            原版分析 ID
            <input className="mt-1 h-11 w-full rounded-[var(--radius-sm)] border border-line bg-paper px-3" value={beforeId} onChange={(e) => setBeforeId(e.target.value)} />
          </label>
          <label className="text-sm">
            修改版分析 ID（可空白，改上傳圖）
            <input className="mt-1 h-11 w-full rounded-[var(--radius-sm)] border border-line bg-paper px-3" value={afterId} onChange={(e) => setAfterId(e.target.value)} />
          </label>
          <label className="text-sm md:col-span-2">
            或上傳修改版
            <input className="mt-1 block w-full text-sm" type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          {error ? <p className="text-sm text-critical md:col-span-2">{error}</p> : null}
          <Button onClick={run} disabled={busy || !beforeId} className="md:col-span-2">
            {busy ? "比較分析中…" : "開始比較"}
          </Button>
        </div>

        {cmp ? (
          <section className="space-y-4">
            <p className="text-sm">{cmp.summary}</p>
            <div className="flex gap-2">
              {(["side", "slider", "heat"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={cn("h-9 rounded-full border px-3 text-xs", mode === m ? "border-cinnabar" : "border-line")}
                >
                  {m === "side" ? "並排" : m === "slider" ? "滑桿" : "熱圖"}
                </button>
              ))}
            </div>
            {mode === "side" ? (
              <div className="grid gap-3 md:grid-cols-2">
                <img src={beforeSrc} alt="原版" className="rounded-[var(--radius-md)]" />
                <img src={afterSrc} alt="修改版" className="rounded-[var(--radius-md)]" />
              </div>
            ) : null}
            {mode === "slider" ? (
              <div className="relative overflow-hidden rounded-[var(--radius-md)]">
                <img src={afterSrc} alt="修改版" className="block w-full" />
                <div className="absolute inset-0 overflow-hidden" style={{ width: `${split}%` }}>
                  <img src={beforeSrc} alt="原版" className="h-full max-w-none" style={{ width: `${10000 / split}%` }} />
                </div>
                <input className="absolute inset-x-4 bottom-3 w-[calc(100%-2rem)]" type="range" min={4} max={96} value={split} onChange={(e) => setSplit(Number(e.target.value))} />
              </div>
            ) : null}
            {mode === "heat" ? (
              <div className="grid gap-3 md:grid-cols-2">
                <Heat title="原版 1 秒" map={cmp.before.saliencyMap.impression} photo={beforeSrc} />
                <Heat title="修改版 1 秒" map={cmp.after.saliencyMap.impression} photo={afterSrc} />
              </div>
            ) : null}
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-[var(--radius-md)] border border-line bg-surface p-4">
                <h3 className="text-sm">改善</h3>
                <ul className="mt-2 list-disc pl-4 text-sm text-moss">{cmp.improved.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
              <div className="rounded-[var(--radius-md)] border border-line bg-surface p-4">
                <h3 className="text-sm">退步</h3>
                <ul className="mt-2 list-disc pl-4 text-sm text-critical">{cmp.regressed.length ? cmp.regressed.map((x) => <li key={x}>{x}</li>) : <li>沒有明顯退步</li>}</ul>
              </div>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-2">元素</th>
                  <th>原版</th>
                  <th>修改版</th>
                  <th>差</th>
                </tr>
              </thead>
              <tbody>
                {cmp.attentionDelta.slice(0, 12).map((row) => (
                  <tr key={row.label} className="border-t border-line">
                    <td className="py-2">{row.label}</td>
                    <td>{pct(row.before, 1)}</td>
                    <td>{pct(row.after, 1)}</td>
                    <td className={row.delta >= 0 ? "text-moss" : "text-critical"}>
                      {row.delta >= 0 ? "+" : ""}
                      {pct(row.delta, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Button variant="secondary" onClick={() => nav({ to: "/workbench/$id", params: { id: cmp.after.id } })}>
              打開修改版工作台
            </Button>
          </section>
        ) : null}
      </main>
    </AppChrome>
  );
}

function Heat({ title, map, photo }: { title: string; map: { pngBase64: string }; photo: string }) {
  return (
    <figure className="relative overflow-hidden rounded-[var(--radius-md)]">
      <img src={photo} alt={title} className="block w-full" />
      {map.pngBase64 ? (
        <img src={`data:image/png;base64,${map.pngBase64}`} alt="" className="absolute inset-0 h-full w-full mix-blend-multiply" />
      ) : null}
      <figcaption className="absolute bottom-2 left-2 text-xs text-paper">{title}（AI 推估）</figcaption>
    </figure>
  );
}
