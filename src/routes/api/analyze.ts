import { createFileRoute } from "@tanstack/react-router";
import { startAnalysis } from "@/lib/vision/pipeline";
import { validateUpload } from "@/lib/vision/security";
import type { AnalyzeOptions, PurposeId } from "@/lib/vision/types";

const PURPOSES: PurposeId[] = ["event", "lecture", "product", "social", "campus", "religious", "custom"];

export const Route = createFileRoute("/api/analyze")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const contentType = request.headers.get("content-type") ?? "";
        let fileBuf: Uint8Array | null = null;
        let declared: string | null = null;
        let options: AnalyzeOptions = { purpose: "event" };

        if (contentType.includes("multipart/form-data")) {
          const form = await request.formData();
          const file = form.get("file") ?? form.get("image");
          if (!(file instanceof File)) {
            return Response.json({ error: "請上傳 image / file 欄位" }, { status: 400 });
          }
          fileBuf = new Uint8Array(await file.arrayBuffer());
          declared = file.type;
          options = parseOptions(form);
        } else {
          const body = (await request.json()) as {
            imageBase64?: string;
            mime?: string;
            options?: Partial<AnalyzeOptions>;
          };
          if (!body.imageBase64) {
            return Response.json({ error: "缺少 imageBase64" }, { status: 400 });
          }
          fileBuf = Uint8Array.from(Buffer.from(body.imageBase64, "base64"));
          declared = body.mime ?? "image/jpeg";
          options = { purpose: "event", ...body.options };
        }

        const check = validateUpload(fileBuf, declared);
        if (!check.ok) return Response.json({ error: check.error }, { status: 400 });
        if (!PURPOSES.includes(options.purpose)) options.purpose = "event";

        const job = await startAnalysis(Buffer.from(fileBuf), check.mime, options);
        return Response.json(job);
      },
    },
  },
});

function parseOptions(form: FormData): AnalyzeOptions {
  const purpose = String(form.get("purpose") ?? "event") as PurposeId;
  return {
    purpose: PURPOSES.includes(purpose) ? purpose : "event",
    firstGlance: String(form.get("firstGlance") ?? "") || undefined,
    heroLabel: String(form.get("heroLabel") ?? "") || undefined,
    secondaryLabel: String(form.get("secondaryLabel") ?? "") || undefined,
    logoPreference: (String(form.get("logoPreference") ?? "balanced") as AnalyzeOptions["logoPreference"]) || "balanced",
    customNotes: String(form.get("customNotes") ?? "") || undefined,
    saveImage: String(form.get("saveImage") ?? "") === "true",
  };
}
