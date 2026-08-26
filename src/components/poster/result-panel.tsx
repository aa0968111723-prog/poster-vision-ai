import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { AnalysisResult, DetectedElement, FeedbackAction, Recommendation } from "@/lib/vision/types";
import { typeLabel } from "@/lib/vision/scoring";
import { cn, pct } from "@/lib/utils";

const FEEDBACK: { id: FeedbackAction; label: string }[] = [
  { id: "adopted", label: "採用" },
  { id: "partial", label: "部分採用" },
  { id: "rejected", label: "不採用" },
  { id: "not-a-problem", label: "這不是問題" },
  { id: "misidentified", label: "系統辨識錯誤" },
];

export function ResultPanel({
  result,
  selected,
  onHero,
  onRename,
  onRescore,
}: {
  result: AnalysisResult;
  selected?: DetectedElement;
  onHero: (id: string) => void;
  onRename: (id: string, label: string) => void;
  onRescore: () => void;
}) {
  const topIssues = [...result.issues].sort((a, b) => sevRank(a.severity) - sevRank(b.severity));
  const headline = topIssues.filter((i) => i.severity !== "ok").slice(0, 3);
  const rest = topIssues.slice(headline.length);

  return (
    <div className="flex flex-col gap-4">
      <ScoreCard result={result} />
      <section className="rounded-[var(--radius-lg)] border border-line bg-surface p-4">
        <h3 className="text-sm font-medium">最重要的問題</h3>
        <ul className="mt-3 space-y-2">
          {headline.length ? headline.map((iss) => <IssueRow key={iss.id} title={iss.title} detail={iss.detail} sev={iss.severity} />) : <li className="text-sm text-moss">沒有需要優先處理的紅燈問題。</li>}
        </ul>
        {rest.length ? (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-muted">其他 {rest.length} 項</summary>
            <ul className="mt-2 space-y-2">
              {rest.map((iss) => (
                <IssueRow key={iss.id} title={iss.title} detail={iss.detail} sev={iss.severity} />
              ))}
            </ul>
          </details>
        ) : null}
      </section>
      <section className="rounded-[var(--radius-lg)] border border-line bg-surface p-4">
        <h3 className="text-sm font-medium">注意力比重（AI 推估）</h3>
        <ol className="mt-3 space-y-2">
          {[...result.detectedElements]
            .sort((a, b) => b.attentionRatio - a.attentionRatio)
            .slice(0, 8)
            .map((el, i) => (
              <li key={el.id} className="grid grid-cols-[1.2rem_1fr_auto] items-center gap-2 text-sm">
                <span className="stamp text-muted">{i + 1}</span>
                <span>
                  {el.label}
                  <span className="ml-2 text-xs text-muted">{typeLabel(el.type)}</span>
                </span>
                <span className="stamp text-xs">{pct(el.attentionRatio, 1)}</span>
                <div className="col-span-3 h-1 rounded-full bg-paper-2">
                  <div className="h-full rounded-full bg-cinnabar" style={{ width: pct(el.attentionRatio) }} />
                </div>
              </li>
            ))}
        </ol>
      </section>
      <section className="rounded-[var(--radius-lg)] border border-line bg-surface p-4">
        <h3 className="text-sm font-medium">修改建議</h3>
        <div className="mt-3 space-y-2">
          {result.recommendations.map((rec) => (
            <RecCard key={rec.id} rec={rec} analysisId={result.id} />
          ))}
        </div>
      </section>
      <MobilePreview result={result} />
      {selected ? (
        <ElementCard el={selected} onHero={onHero} onRename={onRename} onRescore={onRescore} />
      ) : null}
      <section className="rounded-[var(--radius-lg)] border border-line bg-surface p-4 text-xs text-muted">
        <p>分析可信度 {(result.confidence.overall * 100).toFixed(0)}% · 幾何 {(result.confidence.geometric * 100).toFixed(0)}% · 語意 {(result.confidence.semantic * 100).toFixed(0)}% · OCR {(result.confidence.ocr * 100).toFixed(0)}%</p>
        <p className="mt-1">{result.confidence.note}</p>
        {result.degraded.length ? <p className="mt-1 text-amber">降級：{result.degraded.map((d) => d.component).join("、")}</p> : null}
      </section>
    </div>
  );
}

function sevRank(s: string) {
  return s === "critical" ? 0 : s === "warn" ? 1 : 2;
}

function IssueRow({ title, detail, sev }: { title: string; detail: string; sev: string }) {
  return (
    <li className="rounded-[var(--radius-sm)] border border-line p-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <span className={cn("size-2 rounded-full", sev === "critical" ? "bg-critical" : sev === "warn" ? "bg-warn" : "bg-ok")} />
        {title}
      </div>
      <p className="mt-1 text-xs text-muted">{detail}</p>
    </li>
  );
}

function ScoreCard({ result }: { result: AnalysisResult }) {
  const s = result.scores;
  const rows = [
    ["主題辨識", s.theme],
    ["視覺層級", s.hierarchy],
    ["文字可讀性", s.readability],
    ["構圖平衡", s.composition],
    ["色彩與對比", s.color],
    ["手機適配", s.mobile],
  ] as const;
  return (
    <section className="rounded-[var(--radius-lg)] border border-line bg-surface p-4">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs tracking-[0.16em] text-muted">COMPOSITE</p>
          <p className="font-display stamp text-5xl leading-none">{s.total}</p>
          <p className="mt-1 text-xs text-muted">／ 100 · 依「{purposeLabel(result.purpose)}」計分</p>
        </div>
        <div className="size-16 rounded-full border-4 border-cinnabar/30" style={{ background: `conic-gradient(var(--color-cinnabar) ${s.total * 3.6}deg, var(--color-paper-2) 0)` }} />
      </div>
      <ul className="mt-4 space-y-2">
        {rows.map(([name, row]) => (
          <li key={name}>
            <div className="flex justify-between text-xs">
              <span>{name}</span>
              <span className="stamp">
                {row.score}/{row.max}
              </span>
            </div>
            <div className="mt-1 h-1 rounded-full bg-paper-2">
              <div className="h-full rounded-full bg-ink" style={{ width: `${(row.score / row.max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function purposeLabel(id: string) {
  return (
    {
      event: "活動招生",
      lecture: "演講宣傳",
      product: "商品宣傳",
      social: "社群貼文",
      campus: "校園社團",
      religious: "宗教文化活動",
      custom: "自訂",
    } as Record<string, string>
  )[id] ?? id;
}

function RecCard({ rec, analysisId }: { rec: Recommendation; analysisId: string }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  async function send(action: FeedbackAction) {
    await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ analysisId, recommendationId: rec.id, action }),
    });
    setSaved(action);
  }
  return (
    <article className="rounded-[var(--radius-sm)] border border-line">
      <button type="button" className="flex w-full items-start gap-2 p-3 text-left" onClick={() => setOpen((v) => !v)}>
        <span className={cn("mt-1 size-2 shrink-0 rounded-full", rec.severity === "critical" ? "bg-critical" : rec.severity === "warn" ? "bg-warn" : "bg-ok")} />
        <span className="flex-1 text-sm font-medium">{rec.title}</span>
        <ChevronDown className={cn("size-4 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="space-y-2 border-t border-line px-3 pb-3 pt-2 text-xs text-ink-soft">
          <p>{rec.reason}</p>
          <p className="text-ink">{rec.action}</p>
          <div className="flex flex-wrap gap-1 pt-1">
            {FEEDBACK.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => send(f.id)}
                className={cn("rounded-full border px-2 py-1", saved === f.id ? "border-cinnabar" : "border-line")}
              >
                {f.label}
              </button>
            ))}
          </div>
          {saved ? <p className="text-muted">已記錄回饋，尚未進行模型訓練。</p> : null}
        </div>
      ) : null}
    </article>
  );
}

function MobilePreview({ result }: { result: AnalysisResult }) {
  const src = result.thumbnailJpegBase64 ? `data:image/jpeg;base64,${result.thumbnailJpegBase64}` : "";
  return (
    <section className="rounded-[var(--radius-lg)] border border-line bg-surface p-4">
      <h3 className="text-sm font-medium">手機縮圖預覽</h3>
      <div className="mt-3 flex gap-3 overflow-x-auto">
        <figure className="w-24 shrink-0">
          <div className="aspect-square overflow-hidden rounded-[var(--radius-sm)] bg-ink">
            {src ? <img src={src} alt="IG 貼文" className="h-full w-full object-cover" /> : null}
          </div>
          <figcaption className="mt-1 text-[11px] text-muted">IG 貼文 {result.mobilePreviewMetrics.igPostReadable ? "可讀" : "偏弱"}</figcaption>
        </figure>
        <figure className="w-16 shrink-0">
          <div className="aspect-[9/16] overflow-hidden rounded-[var(--radius-sm)] bg-ink">
            {src ? <img src={src} alt="限時動態" className="h-full w-full object-cover" /> : null}
          </div>
          <figcaption className="mt-1 text-[11px] text-muted">限動 {result.mobilePreviewMetrics.storyReadable ? "可讀" : "偏弱"}</figcaption>
        </figure>
        <figure className="w-16 shrink-0">
          <div className="h-16 overflow-hidden rounded-[var(--radius-sm)] bg-ink">
            {src ? <img src={src} alt="縮圖" className="h-full w-full object-cover" /> : null}
          </div>
          <figcaption className="mt-1 text-[11px] text-muted">縮圖 {result.mobilePreviewMetrics.thumbnailReadable ? "可讀" : "偏弱"}</figcaption>
        </figure>
      </div>
    </section>
  );
}

function ElementCard({
  el,
  onHero,
  onRename,
  onRescore,
}: {
  el: DetectedElement;
  onHero: (id: string) => void;
  onRename: (id: string, label: string) => void;
  onRescore: () => void;
}) {
  const [label, setLabel] = useState(el.label);
  return (
    <section className="rounded-[var(--radius-lg)] border border-line bg-surface p-4">
      <h3 className="text-sm font-medium">元素數據</h3>
      <input className="mt-2 h-10 w-full rounded-[var(--radius-sm)] border border-line bg-paper px-2 text-sm" value={label} onChange={(e) => setLabel(e.target.value)} />
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div>面積 {pct(el.areaRatio, 1)}</div>
        <div>注意力 {pct(el.attentionRatio, 1)}</div>
        <div>顯著性 {el.saliency.toFixed(2)}</div>
        <div>對比 {el.colorContrast.toFixed(2)}</div>
        <div>清晰 {el.sharpness.toFixed(2)}</div>
        <div>亮度 {el.brightness.toFixed(2)}</div>
        <div>遮擋 {el.occluded ? "是" : "否"}</div>
        <div>安全區 {el.outOfSafeArea ? "超出" : "內"}</div>
      </dl>
      <div className="mt-3 flex gap-2">
        <button type="button" className="h-9 rounded-[var(--radius-sm)] border border-line px-3 text-xs" onClick={() => onHero(el.id)}>
          設為主角並重算
        </button>
        <button
          type="button"
          className="h-9 rounded-[var(--radius-sm)] bg-ink px-3 text-xs text-paper"
          onClick={() => {
            onRename(el.id, label);
            onRescore();
          }}
        >
          重新命名
        </button>
      </div>
    </section>
  );
}
