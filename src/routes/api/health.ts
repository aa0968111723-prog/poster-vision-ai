import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () =>
        Response.json({
          ok: true,
          service: "poster-vision-ai",
          time: new Date().toISOString(),
        }),
    },
  },
});
