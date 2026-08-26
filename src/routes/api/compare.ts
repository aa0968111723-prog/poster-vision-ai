import { createFileRoute } from "@tanstack/react-router";
import { compareAnalyses } from "@/lib/vision/compare";
import { getJob } from "@/lib/vision/pipeline";
import { getAnalysis } from "@/lib/vision/store";
import { startAnalysis } from "@/lib/vision/pipeline";
import { validateUpload } from "@/lib/vision/security";
import type { AnalyzeOptions, PurposeId } from "@/lib/vision/types";

async function load(id: string) {
  return getJob(id) ?? (await getAnalysis(id));
}

export const Route = createFileRoute("/api/compare")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const contentType = request.headers.get("content-type") ?? "";
        if (contentType.includes("multipart/form-data")) {
          const form = await request.formData();
          const beforeId = String(form.get("beforeId") ?? "");
          const afterFile = form.get("after");
          const purpose = String(form.get("purpose") ?? "event") as PurposeId;
          const before = beforeId ? await load(beforeId) : null;
          if (!before) return Response.json({ error: "找不到原版分析" }, { status: 400 });
          if (!(afterFile instanceof File)) return Response.json({ error: "請上傳修改版 after" }, { status: 400 });
          const buf = new Uint8Array(await afterFile.arrayBuffer());
          const check = validateUpload(buf, afterFile.type);
          if (!check.ok) return Response.json({ error: check.error }, { status: 400 });
          const options: AnalyzeOptions = { ...before.options, purpose: purpose || before.purpose };
          const job = await startAnalysis(Buffer.from(buf), check.mime, options);
          return Response.json({ beforeId: before.id, afterId: job.id, status: "processing" });
        }
        const body = (await request.json()) as { beforeId?: string; afterId?: string };
        if (!body.beforeId || !body.afterId) {
          return Response.json({ error: "需要 beforeId 與 afterId" }, { status: 400 });
        }
        const before = await load(body.beforeId);
        const after = await load(body.afterId);
        if (!before || !after) return Response.json({ error: "找不到分析紀錄" }, { status: 404 });
        if (before.status !== "done" || after.status !== "done") {
          return Response.json({ error: "兩筆分析都需完成", before: before.status, after: after.status }, { status: 409 });
        }
        return Response.json(compareAnalyses(before, after));
      },
    },
  },
});
