import { Buffer } from "node:buffer";

import { AI_RUNTIME_LIMITS, AiRuntimeError, isExactObject } from "@/lib/ai-runtime";

export type AiImageInput = {
  dataUrl: string;
  byteLength: number;
  width: number;
  height: number;
};

function jpegDimensions(bytes: Buffer) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || marker === 0xda || offset + 1 >= bytes.length) break;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return null;
    const isStartOfFrame = marker >= 0xc0 && marker <= 0xcf
      && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isStartOfFrame) {
      if (length < 7) return null;
      return { height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) };
    }
    offset += length;
  }
  return null;
}

export function parseAiImageInput(value: unknown): AiImageInput | null {
  if (value === undefined) return null;
  if (!isExactObject(value, ["dataUrl"]) || typeof value.dataUrl !== "string") {
    throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
  }
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value.dataUrl);
  if (!match || match[1].length % 4 !== 0) throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.length < 4 || bytes.length > AI_RUNTIME_LIMITS.imageBytes
    || bytes.toString("base64") !== match[1]) {
    throw new AiRuntimeError("AI_INVALID_REQUEST", 413);
  }
  const dimensions = jpegDimensions(bytes);
  if (!dimensions || dimensions.width < 1 || dimensions.height < 1
    || Math.max(dimensions.width, dimensions.height) > AI_RUNTIME_LIMITS.imageLongEdge
    || dimensions.width * dimensions.height > AI_RUNTIME_LIMITS.imagePixels) {
    throw new AiRuntimeError("AI_INVALID_REQUEST", 400);
  }
  return { dataUrl: value.dataUrl, byteLength: bytes.length, ...dimensions };
}
