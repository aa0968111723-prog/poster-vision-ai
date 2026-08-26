import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppChrome } from "@/components/app-chrome";

export const Route = createFileRoute("/history")({ component: HistoryPage });

interface Item {
  id: string;
  createdAt: string;
  purpose: string;
  total: number;
  status: string;
  thumbnailJpegBase64?: string;
}

function HistoryPage() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    fetch("/api/analyses")
      .then((r) => r.json())
      .then((d) => setItems(d.items ?? []));
  }, []);
  return (
    <AppChrome>
      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="font-display text-3xl">分析紀錄</h1>
        <p className="mt-2 text-sm text-muted">預設不保存原圖。可刪除單筆紀錄。回饋只累積規則權重線索，尚未自我訓練。</p>
        <ul className="mt-6 space-y-3">
          {items.map((it) => (
            <li key={it.id} className="flex items-center gap-3 rounded-[var(--radius-md)] border border-line bg-surface p-3">
              <div className="size-14 overflow-hidden rounded-[var(--radius-sm)] bg-paper-2">
                {it.thumbnailJpegBase64 ? <img src={`data:image/jpeg;base64,${it.thumbnailJpegBase64}`} alt="" className="h-full w-full object-cover" /> : null}
              </div>
              <div className="flex-1 text-sm">
                <div className="font-medium">{it.purpose} · {it.total} 分</div>
                <div className="text-xs text-muted">{new Date(it.createdAt).toLocaleString("zh-TW")} · {it.id}</div>
              </div>
              <Link to="/workbench/$id" params={{ id: it.id }} className="text-sm text-cinnabar">
                打開
              </Link>
              <button
                type="button"
                className="text-sm text-muted"
                onClick={async () => {
                  await fetch(`/api/analyses/${it.id}`, { method: "DELETE" });
                  setItems((xs) => xs.filter((x) => x.id !== it.id));
                }}
              >
                刪除
              </button>
            </li>
          ))}
          {!items.length ? <li className="text-sm text-muted">還沒有紀錄。</li> : null}
        </ul>
      </main>
    </AppChrome>
  );
}
