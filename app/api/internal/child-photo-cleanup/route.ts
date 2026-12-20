import { createHash, timingSafeEqual } from "node:crypto";
import { purgeRetiredChildPhotos } from "@/lib/child-photo-server";

export const runtime = "nodejs";
export const maxDuration = 20;

function json(status: number, body: { ok: boolean; removed?: number }) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function digest(value: string) {
  return createHash("sha256").update(value, "utf8").digest();
}

export async function POST(request: Request) {
  const secret = process.env.BEBESTAT_CHILD_PHOTO_CLEANUP_SECRET;
  if (!secret || secret.length < 32) return json(503, { ok: false });
  const value = request.headers.get("authorization");
  if (!value || value.length > 1024 || !timingSafeEqual(digest(value), digest(`Bearer ${secret}`))) {
    return json(401, { ok: false });
  }
  try {
    const deadline = AbortSignal.any([request.signal, AbortSignal.timeout(14_000)]);
    return json(200, { ok: true, removed: await purgeRetiredChildPhotos(deadline) });
  } catch {
    return json(503, { ok: false });
  }
}
