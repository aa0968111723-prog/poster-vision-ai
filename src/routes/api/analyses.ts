import { createFileRoute } from "@tanstack/react-router";
import { listAnalyses } from "@/lib/vision/store";

export const Route = createFileRoute("/api/analyses")({
  server: {
    handlers: {
      GET: async () => {
        const items = await listAnalyses(40);
        return Response.json({
          items: items.map((a) => ({
            id: a.id,
            createdAt: a.createdAt,
            purpose: a.purpose,
            total: a.scores.total,
            status: a.status,
            thumbnailJpegBase64: a.thumbnailJpegBase64,
          })),
        });
      },
    },
  },
});
