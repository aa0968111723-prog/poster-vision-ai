import assert from "node:assert/strict";
import { test } from "node:test";
import { sniffMime, validateUpload } from "./security.ts";

test("rejects empty and oversized buffers", () => {
  assert.equal(validateUpload(new Uint8Array()).ok, false);
  const huge = new Uint8Array(8 * 1024 * 1024 + 1);
  huge[0] = 0xff;
  huge[1] = 0xd8;
  huge[2] = 0xff;
  assert.equal(validateUpload(huge).ok, false);
});

test("sniffs jpeg/png magic and rejects exe disguised as image", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  assert.equal(sniffMime(jpeg), "image/jpeg");
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(sniffMime(png), "image/png");
  const exe = new Uint8Array([0x4d, 0x5a, 0, 0, 0, 0, 0, 0]);
  const result = validateUpload(exe, "image/png");
  assert.equal(result.ok, false);
});
