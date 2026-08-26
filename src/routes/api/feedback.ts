import { createFileRoute } from "@tanstack/react-router";
import { uid } from "@/lib/utils";
import { addFeedback, feedbackCounts, listFeedback } from "@/lib/vision/store";
import type { FeedbackAction } from "@/lib/vision/types";

const ACTIONS: FeedbackAction[] = ["adopted", "rejected", "partial", "not-a-problem", "misidentified"];

export const Route = createFileRoute("/api/feedback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const analysisId = url.searchParams.get("analysisId") ?? undefined;
        const [items, counts] = await Promise.all([listFeedback(analysisId), feedbackCounts()]);
        return Response.json({
          items,
          counts,
          note: "回饋只用於日後微調規則權重，系統尚未自我訓練完成。",
        });
      },
      POST: async ({ request }) => {
        const body = (await request.json()) as {
          analysisId?: string;
          recommendationId?: string;
          action?: FeedbackAction;
          note?: string;
        };
        if (!body.analysisId || !body.recommendationId || !body.action || !ACTIONS.includes(body.action)) {
          return Response.json({ error: "需要 analysisId、recommendationId 與合法 action" }, { status: 400 });
        }
        const record = {
          id: uid("fb"),
          analysisId: body.analysisId,
          recommendationId: body.recommendationId,
          action: body.action,
          note: body.note,
          createdAt: new Date().toISOString(),
        };
        await addFeedback(record);
        return Response.json({ ok: true, record, trained: false });
      },
    },
  },
});
