import { createPhotoBackend, handleChildPhoto, photoScope } from "@/lib/child-photo-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function route(request: Request) {
  const enabled = process.env.BEBESTAT_CHILD_PHOTOS_ENABLED === "true";
  const scope = photoScope(request.headers.get("X-BebeStat-Family"), request.headers.get("X-BebeStat-Child"));
  const deadline = AbortSignal.any([request.signal, AbortSignal.timeout(24_000)]);
  return handleChildPhoto(request, scope, enabled && scope ? createPhotoBackend(deadline) : null);
}

export { route as GET, route as PUT, route as DELETE };
