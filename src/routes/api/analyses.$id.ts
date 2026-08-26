import { createFileRoute } from "@tanstack/react-router";
import { rescore, getJob } from "@/lib/vision/pipeline";
import { deleteAnalysis, getAnalysis } from "@/lib/vision/store";
import type { AnalyzeOptions } from "@/lib/vision/types";

export const Route = createFileRoute("/api/analyses/$id")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const job = getJob(params.id) ?? (await getAnalysis(params.id));
        if (!job) return Response.json({ error: "找不到這筆分析" }, { status: 404 });
        return Response.json(job);
      },
      POST: async ({ params, request }) => {
        const job = getJob(params.id) ?? (await getAnalysis(params.id));
        if (!job) return Response.json({ error: "找不到這筆分析" }, { status: 404 });
        const body = (await request.json()) as {
          options?: Partial<AnalyzeOptions>;
          rename?: { id: string; label: string; type?: string };
          addElement?: { label: string; bboxNorm: [number, number, number, number] };
        };
        let current = job;
        if (body.addElement) {
          const n = body.addElement.bboxNorm;
          const el = {
            id: `custom_${crypto.randomUUID().slice(0, 8)}`,
            type: "custom" as const,
            label: body.addElement.label || "自訂元素",
            bbox: {
              x: n[0] * current.imageSize.width,
              y: n[1] * current.imageSize.height,
              w: n[2] * current.imageSize.width,
              h: n[3] * current.imageSize.height,
            },
            bboxNorm: n,
            areaRatio: n[2] * n[3],
            attentionRatio: 0,
            attentionNote: "",
            center: { x: n[0] + n[2] / 2, y: n[1] + n[3] / 2 },
            sharpness: 0.45,
            brightness: 0.5,
            contrast: 0.4,
            colorContrast: 0.4,
            saliency: 0.42,
            occluded: false,
            occludedBy: [] as string[],
            outOfSafeArea: n[0] < 0.05 || n[1] < 0.05,
            confidence: 1,
            source: "user",
            userRenamed: true,
          };
          current = { ...current, detectedElements: [...current.detectedElements, el] };
        }
        if (body.rename) {
          current = {
            ...current,
            detectedElements: current.detectedElements.map((e) =>
              e.id === body.rename!.id
                ? { ...e, label: body.rename!.label, type: (body.rename!.type as typeof e.type) ?? e.type, userRenamed: true }
                : e,
            ),
          };
        }
        const next = await rescore(current, { ...current.options, ...body.options });
        return Response.json(next);
      },
      DELETE: async ({ params }) => {
        await deleteAnalysis(params.id);
        return Response.json({ ok: true });
      },
    },
  },
});
