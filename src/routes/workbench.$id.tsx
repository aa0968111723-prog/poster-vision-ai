import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AppChrome } from "@/components/app-chrome";
import { OverlayStage, OverlayToggles } from "@/components/poster/overlay-stage";
import { ResultPanel } from "@/components/poster/result-panel";
import { useSession } from "@/lib/session-store";
import type { AnalysisResult } from "@/lib/vision/types";

export const Route = createFileRoute("/workbench/$id")({ component: Workbench });

function Workbench() {
  const { id } = Route.useParams();
  const imageDataUrl = useSession((s) => s.imageDataUrl);
  const [result, setResult] = useState<AnalysisResult | null>(useSession.getState().result?.id === id ? useSession.getState().result! : null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>();
  const [overlays, setOverlays] = useState({ boxes: true, heat: true, gaze: true, safe: false });
  const [heatKey, setHeatKey] = useState<"impression" | "reading" | "browse">("impression");
  const [heatOpacity, setHeatOpacity] = useState(0.55);
  const [drawing, setDrawing] = useState(false);

  useEffect(() => {
    let stop = false;
    async function tick() {
      const res = await fetch(`/api/analyses/${id}`);
      const data = await res.json();
      if (stop) return;
      if (!res.ok) {
        const cached = useSession.getState().result;
        if (cached?.id === id && cached.status === "done") {
          setResult(cached);
          return;
        }
        setError(data.error || "找不到分析");
        return;
      }
      setResult(data);
      useSession.getState().setResult(data);
      if (data.status === "processing" || data.status === "queued") {
        setTimeout(tick, 500);
      }
    }
    tick();
    return () => {
      stop = true;
    };
  }, [id]);

  const selected = useMemo(() => result?.detectedElements.find((e) => e.id === selectedId), [result, selectedId]);
  const src = imageDataUrl ?? (result?.thumbnailJpegBase64 ? `data:image/jpeg;base64,${result.thumbnailJpegBase64}` : undefined);

  async function patch(body: unknown) {
    const res = await fetch(`/api/analyses/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setResult(data);
    useSession.getState().setResult(data);
  }

  if (error) {
    return (
      <AppChrome>
        <main className="p-8 text-sm text-critical">{error}</main>
      </AppChrome>
    );
  }
  if (!result || result.status !== "done") {
    return (
      <AppChrome>
        <main className="mx-auto max-w-lg px-4 py-20 text-center">
          <p className="font-display text-2xl">分析中</p>
          <p className="mt-2 text-sm text-muted">{result?.progressMessage ?? "載入中"}</p>
          <div className="mx-auto mt-4 h-1.5 max-w-xs overflow-hidden rounded-full bg-paper-2">
            <div className="h-full bg-cinnabar" style={{ width: `${result?.progress ?? 8}%` }} />
          </div>
        </main>
      </AppChrome>
    );
  }

  return (
    <AppChrome>
      <main className="mx-auto grid max-w-[1400px] gap-4 px-3 py-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.8fr)]">
        <section className="flex min-h-0 flex-col gap-3">
          <OverlayToggles
            overlays={overlays}
            setOverlays={setOverlays}
            heatKey={heatKey}
            setHeatKey={setHeatKey}
            heatOpacity={heatOpacity}
            setHeatOpacity={setHeatOpacity}
            drawing={drawing}
            setDrawing={setDrawing}
          />
          <OverlayStage
            result={result}
            imageSrc={src}
            selectedId={selectedId}
            onSelect={setSelectedId}
            drawing={drawing}
            overlays={overlays}
            heatKey={heatKey}
            heatOpacity={heatOpacity}
            onDraw={async (norm) => {
              await patch({ addElement: { label: "自訂元素", bboxNorm: norm } });
              setDrawing(false);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Link to="/compare" search={{ before: id }} className="inline-flex h-10 items-center rounded-[var(--radius-md)] border border-line px-3 text-sm">
              與修改版比較
            </Link>
            <button
              type="button"
              className="h-10 rounded-[var(--radius-md)] border border-line px-3 text-sm"
              onClick={() => fetch(`/api/analyses/${id}`, { method: "DELETE" })}
            >
              刪除這筆紀錄
            </button>
          </div>
        </section>
        <aside className="max-h-[calc(100dvh-5.5rem)] overflow-y-auto pb-8">
          <ResultPanel
            result={result}
            selected={selected}
            onHero={(hid) => patch({ options: { ...result.options, heroElementId: hid } })}
            onRename={(eid, label) => patch({ rename: { id: eid, label } })}
            onRescore={() => patch({ options: result.options })}
          />
        </aside>
      </main>
    </AppChrome>
  );
}
