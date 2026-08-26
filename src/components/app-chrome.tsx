import { Link } from "@tanstack/react-router";
import { ScanEye } from "lucide-react";

export function AppChrome({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4">
          <Link to="/" className="flex items-center gap-2 text-ink">
            <ScanEye className="size-5 text-cinnabar" />
            <span className="font-display text-base tracking-tight">Poster Vision AI</span>
            <span className="hidden text-xs text-muted sm:inline">文宣視覺檢測中心</span>
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            <Link to="/" className="rounded-[var(--radius-sm)] px-3 py-2 text-ink-soft hover:bg-paper-2">
              分析
            </Link>
            <Link to="/compare" className="rounded-[var(--radius-sm)] px-3 py-2 text-ink-soft hover:bg-paper-2">
              比較
            </Link>
            <Link to="/history" className="rounded-[var(--radius-sm)] px-3 py-2 text-ink-soft hover:bg-paper-2">
              紀錄
            </Link>
          </nav>
        </div>
      </header>
      {children}
    </div>
  );
}
