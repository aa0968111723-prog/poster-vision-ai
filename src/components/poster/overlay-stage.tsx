import { useEffect, useMemo, useRef, useState } from "react";
import type { AnalysisResult, DetectedElement } from "@/lib/vision/types";
import { cn } from "@/lib/utils";

type OverlayKey = "boxes" | "heat" | "gaze" | "safe";

export function OverlayStage({
  result,
  imageSrc,
  selectedId,
  onSelect,
  drawing,
  onDraw,
  overlays,
  heatKey,
  heatOpacity,
}: {
  result: AnalysisResult;
  imageSrc?: string;
  selectedId?: string;
  onSelect: (id: string) => void;
  drawing: boolean;
  onDraw: (norm: [number, number, number, number]) => void;
  overlays: Record<OverlayKey, boolean>;
  heatKey: "impression" | "reading" | "browse";
  heatOpacity: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; panX: number; panY: number; box?: { x: number; y: number } } | null>(null);
  const [draft, setDraft] = useState<[number, number, number, number] | null>(null);

  const heat = result.saliencyMap[heatKey];
  const heatUrl = useMemo(
    () => (heat?.pngBase64 ? `data:image/png;base64,${heat.pngBase64}` : ""),
    [heat?.pngBase64],
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.min(4, Math.max(0.5, z + (e.deltaY > 0 ? -0.08 : 0.08))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  function rel(e: React.PointerEvent) {
    const img = wrapRef.current?.querySelector("img[data-poster]") as HTMLImageElement | null;
    if (!img) return null;
    const r = img.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }

  return (
    <div className="flex h-full min-h-[320px] flex-col">
      <div
        ref={wrapRef}
        className="relative flex-1 overflow-hidden rounded-[var(--radius-lg)] bg-ink/90"
        onPointerDown={(e) => {
          const p = rel(e);
          if (!p) return;
          if (drawing) {
            drag.current = { x: e.clientX, y: e.clientY, panX: 0, panY: 0, box: p };
            setDraft([p.x, p.y, 0, 0]);
            return;
          }
          drag.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          if (drawing && drag.current.box) {
            const p = rel(e);
            if (!p) return;
            const x = Math.min(drag.current.box.x, p.x);
            const y = Math.min(drag.current.box.y, p.y);
            setDraft([x, y, Math.abs(p.x - drag.current.box.x), Math.abs(p.y - drag.current.box.y)]);
            return;
          }
          setPan({ x: drag.current.panX + e.clientX - drag.current.x, y: drag.current.panY + e.clientY - drag.current.y });
        }}
        onPointerUp={() => {
          if (drawing && draft && draft[2] > 0.02 && draft[3] > 0.02) onDraw(draft);
          drag.current = null;
          setDraft(null);
        }}
        onPointerLeave={() => {
          drag.current = null;
        }}
      >
        <div
          className="absolute left-1/2 top-1/2 origin-center"
          style={{ transform: `translate(-50%, -50%) translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
        >
          <div className="relative inline-block">
            {imageSrc ? (
              <img data-poster src={imageSrc} alt="文宣原圖" className="max-h-[70dvh] max-w-[min(100%,920px)] select-none" draggable={false} />
            ) : result.thumbnailJpegBase64 ? (
              <img
                data-poster
                src={`data:image/jpeg;base64,${result.thumbnailJpegBase64}`}
                alt="文宣縮圖"
                className="max-h-[70dvh] max-w-[min(100%,920px)]"
              />
            ) : (
              <div className="flex h-72 w-72 items-center justify-center text-sm text-paper">無影像</div>
            )}
            {overlays.heat && heatUrl ? (
              <img
                src={heatUrl}
                alt={heat.label}
                className="pointer-events-none absolute inset-0 h-full w-full"
                style={{ opacity: heatOpacity, mixBlendMode: "multiply" }}
              />
            ) : null}
            <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1000 1000" preserveAspectRatio="none">
              {overlays.safe ? <rect x="50" y="50" width="900" height="900" fill="none" stroke="#fffdf8" strokeDasharray="8 8" strokeWidth="2" opacity="0.7" /> : null}
              {overlays.boxes
                ? result.detectedElements
                    .filter((el) => el.type !== "background")
                    .map((el) => (
                    <ElementBox key={el.id} el={el} selected={selectedId === el.id} onSelect={onSelect} />
                  ))
                : null}
              {draft ? (
                <rect
                  x={draft[0] * 1000}
                  y={draft[1] * 1000}
                  width={draft[2] * 1000}
                  height={draft[3] * 1000}
                  fill="rgba(194,59,34,0.12)"
                  stroke="#c23b22"
                  strokeWidth="3"
                />
              ) : null}
              {overlays.gaze
                ? result.visualOrder.slice(0, 4).map((g) => (
                    <g key={g.elementId}>
                      <circle cx={g.center.x * 1000} cy={g.center.y * 1000} r="28" fill="#1a1612" />
                      <text x={g.center.x * 1000} y={g.center.y * 1000 + 10} textAnchor="middle" fill="#fffdf8" fontSize="28" fontFamily="serif">
                        {g.rank}
                      </text>
                    </g>
                  ))
                : null}
            </svg>
          </div>
        </div>
        <p className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-paper/80">{result.disclaimer}</p>
      </div>
    </div>
  );
}

function ElementBox({
  el,
  selected,
  onSelect,
}: {
  el: DetectedElement;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const [x, y, w, h] = el.bboxNorm;
  return (
    <g className="cursor-pointer" onClick={() => onSelect(el.id)}>
      <rect
        x={x * 1000}
        y={y * 1000}
        width={w * 1000}
        height={h * 1000}
        fill={selected ? "rgba(194,59,34,0.16)" : "transparent"}
        stroke={selected ? "#c23b22" : "#fffdf8"}
        strokeWidth={selected ? 4 : 2}
        opacity={0.9}
      />
      <text x={x * 1000 + 8} y={y * 1000 + 28} fill="#fffdf8" fontSize="22">
        {el.label.slice(0, 12)}
      </text>
    </g>
  );
}

export function OverlayToggles({
  overlays,
  setOverlays,
  heatKey,
  setHeatKey,
  heatOpacity,
  setHeatOpacity,
  drawing,
  setDrawing,
}: {
  overlays: Record<OverlayKey, boolean>;
  setOverlays: (v: Record<OverlayKey, boolean>) => void;
  heatKey: "impression" | "reading" | "browse";
  setHeatKey: (k: "impression" | "reading" | "browse") => void;
  heatOpacity: number;
  setHeatOpacity: (n: number) => void;
  drawing: boolean;
  setDrawing: (v: boolean) => void;
}) {
  const items: [OverlayKey, string][] = [
    ["boxes", "偵測框"],
    ["heat", "熱圖"],
    ["gaze", "視線"],
    ["safe", "安全範圍"],
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {items.map(([k, label]) => (
        <button
          key={k}
          type="button"
          onClick={() => setOverlays({ ...overlays, [k]: !overlays[k] })}
          className={cn(
            "h-9 rounded-full border px-3 text-xs",
            overlays[k] ? "border-cinnabar bg-surface" : "border-line bg-surface/70 text-muted",
          )}
        >
          {label}
        </button>
      ))}
      <button
        type="button"
        onClick={() => setDrawing(!drawing)}
        className={cn("h-9 rounded-full border px-3 text-xs", drawing ? "border-cinnabar bg-paper" : "border-line")}
      >
        手動框選
      </button>
      <div className="flex gap-1">
        {(
          [
            ["impression", "1秒"],
            ["reading", "3秒"],
            ["browse", "5秒"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setHeatKey(k)}
            className={cn("h-9 rounded-full px-2 text-xs", heatKey === k ? "bg-ink text-paper" : "text-muted")}
          >
            {l}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-xs text-muted">
        透明度
        <input type="range" min={0.15} max={0.9} step={0.05} value={heatOpacity} onChange={(e) => setHeatOpacity(Number(e.target.value))} />
      </label>
    </div>
  );
}
