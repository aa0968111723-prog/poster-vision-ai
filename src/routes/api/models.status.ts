import { createFileRoute } from "@tanstack/react-router";
import { pythonStatus } from "@/lib/vision/python-engine";
import { sqliteAvailable } from "@/lib/vision/store";

export const Route = createFileRoute("/api/models/status")({
  server: {
    handlers: {
      GET: async () => {
        const py = await pythonStatus();
        const sqlite = await sqliteAvailable();
        const payload = (py.payload ?? {}) as {
          opencv?: { available?: boolean; version?: string };
          yunetFace?: { available?: boolean };
          engine?: string;
        };
        return Response.json({
          python: py.available,
          opencv: payload.opencv ?? { available: false },
          yunetFace: payload.yunetFace ?? { available: false },
          xai: {
            available: Boolean(process.env.XAI_API_KEY),
            model: process.env.XAI_API_KEY ? "grok-4.5" : undefined,
          },
          sqlite: { available: sqlite },
          tsFallback: { available: true },
          engine: payload.engine ?? "unknown",
          notes: [
            py.available ? "OpenCV 幾何引擎可用" : `Python 引擎不可用：${py.error ?? ""}`,
            process.env.XAI_API_KEY ? "Grok Vision 可用" : "Grok Vision 未設定，將降級",
            "視覺注意力為 AI 推估，非真實眼動",
          ],
        });
      },
    },
  },
});
