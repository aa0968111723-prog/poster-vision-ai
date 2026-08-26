const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const MAGIC: { mime: string; test: (b: Uint8Array) => boolean }[] = [
  { mime: "image/jpeg", test: (b) => b.length > 2 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", test: (b) => b.length > 7 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: "image/gif", test: (b) => b.length > 5 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 },
  {
    mime: "image/webp",
    test: (b) =>
      b.length > 11 &&
      b[0] === 0x52 &&
      b[1] === 0x49 &&
      b[2] === 0x46 &&
      b[3] === 0x46 &&
      b[8] === 0x57 &&
      b[9] === 0x45 &&
      b[10] === 0x42 &&
      b[11] === 0x50,
  },
];

export function sniffMime(buf: Uint8Array): string | null {
  return MAGIC.find((m) => m.test(buf))?.mime ?? null;
}

export function validateUpload(buf: Uint8Array, declared?: string | null): { ok: true; mime: string } | { ok: false; error: string } {
  if (buf.byteLength === 0) return { ok: false, error: "檔案是空的" };
  if (buf.byteLength > MAX_BYTES) return { ok: false, error: "檔案超過 8MB 上限" };
  const mime = sniffMime(buf);
  if (!mime) return { ok: false, error: "只接受 JPEG、PNG、WebP 或 GIF，且必須通過檔頭驗證" };
  if (declared && declared !== "application/octet-stream" && !ALLOWED.has(declared) && declared !== mime) {
    return { ok: false, error: `副檔名／MIME（${declared}）與實際檔頭不符` };
  }
  return { ok: true, mime };
}

export const UPLOAD_LIMITS = {
  maxBytes: MAX_BYTES,
  types: [...ALLOWED],
};
