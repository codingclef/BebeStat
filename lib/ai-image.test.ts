import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";

import { parseAiImageInput } from "@/lib/ai-image";

function jpegDataUrl(width: number, height: number) {
  const bytes = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
    height >> 8, height & 0xff, width >> 8, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
    0xff, 0xd9,
  ]);
  return `data:image/jpeg;base64,${bytes.toString("base64")}`;
}

describe("AI image input boundary", () => {
  it("accepts one bounded JPEG data URL and reads dimensions from its bytes", () => {
    expect(parseAiImageInput({ dataUrl: jpegDataUrl(800, 600) })).toMatchObject({
      width: 800,
      height: 600,
      byteLength: 23,
    });
  });

  it("rejects a claimed JPEG with invalid bytes", () => {
    expect(() => parseAiImageInput({ dataUrl: "data:image/jpeg;base64,aGVsbG8=" }))
      .toThrowError(expect.objectContaining({ code: "AI_INVALID_REQUEST" }));
  });

  it("rejects decoded dimensions beyond the product limit", () => {
    expect(() => parseAiImageInput({ dataUrl: jpegDataUrl(2_049, 10) }))
      .toThrowError(expect.objectContaining({ code: "AI_INVALID_REQUEST" }));
  });
});
