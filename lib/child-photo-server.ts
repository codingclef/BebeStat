import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { CHILD_PHOTO_BYTES as PHOTO_BYTES, CHILD_PHOTO_EDGE as PHOTO_EDGE, CHILD_PHOTO_GENERATION, CHILD_PHOTO_EXPECTED_GENERATION } from "./child-photo";
import { getServerConfig, readBearerToken } from "./supabase-server";

const BUCKET = "bebestat-child-photos";
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const NO_CACHE = {
  "Cache-Control": "private, no-store, max-age=0",
  "Pragma": "no-cache",
  "Vary": "Authorization",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

type Scope = { family: string; baby: string };
type PhotoAccess = { revision: string | null; can_edit: boolean; generation: string };
export function photoScope(family: unknown, baby: unknown): Scope | null {
  return typeof family === "string" && typeof baby === "string" && idPattern.test(family) && idPattern.test(baby)
    ? { family, baby } : null;
}
function objectKey(scope: Scope, revision: string) {
  if (!idPattern.test(revision)) throw new Error("PHOTO_FAILED");
  return `${scope.family}/${scope.baby}/${revision}.jpg`;
}
function response(status: number, photo?: Blob, generation?: string) {
  return new Response(photo ?? null, {
    status,
    headers: { ...NO_CACHE, ...(photo ? { "Content-Type": "image/jpeg" } : {}), ...(generation ? { [CHILD_PHOTO_GENERATION]: generation } : {}) },
  });
}

export async function sanitizePhoto(request: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  const n = request.headers.get("Content-Length");
  if (request.headers.get("Content-Type") !== "image/jpeg" || !request.body ||
      (n !== null && (!/^\d+$/.test(n) || +n < 4 || +n > PHOTO_BYTES))) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Bound streaming bodies, including when Content-Length is omitted.
  const timer = setTimeout(() => { void reader.cancel().catch(() => undefined); }, 5000);
  const stop = () => { void reader.cancel().catch(() => undefined); };
  request.signal.addEventListener("abort", stop, { once: true });
  const start = performance.now();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (request.signal.aborted || performance.now() - start >= 5000) return null;
      if (done) break;
      size += value.byteLength;
      if (size > PHOTO_BYTES) {
        stop();
        return null;
      }
      chunks.push(value);
    }
    if (size < 4 || (n !== null && size !== +n)) return null;
    const pipeline = sharp(Buffer.concat(chunks, size), { failOn: "warning", limitInputPixels: PHOTO_EDGE * PHOTO_EDGE, pages: 1 });
    const m = await pipeline.metadata();
    if (m.format !== "jpeg" || m.width !== PHOTO_EDGE || m.height !== PHOTO_EDGE ||
        (m.pages ?? 1) !== 1) return null;
    const circle = Buffer.from('<svg width="256" height="256" xmlns="http://www.w3.org/2000/svg"><circle cx="128" cy="128" r="128" fill="white"/></svg>');
    const masked = await pipeline.toColourspace("srgb").ensureAlpha().composite([{ input: circle, blend: "dest-in" }]).png().toBuffer();
    const clean = await sharp(masked).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
    return clean.byteLength <= PHOTO_BYTES ? new Uint8Array(clean) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener("abort", stop);
    reader.releaseLock();
  }
}

export interface ChildPhotoBackend {
  verify(token: string): Promise<string | null>;
  view(user: string, scope: Scope): Promise<PhotoAccess | null>;
  reserve(user: string, scope: Scope, generation: string): Promise<string>;
  beginUpload(user: string, scope: Scope, revision: string): Promise<void>;
  upload(scope: Scope, revision: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  publish(user: string, scope: Scope, revision: string): Promise<void>;
  download(scope: Scope, revision: string): Promise<Blob>;
  clear(user: string, scope: Scope, generation: string): Promise<void>;
}

export async function handleChildPhoto(request: Request, scope: Scope | null, backend: ChildPhotoBackend | null) {
  if (!scope || !backend) return response(404);
  try {
    const token = readBearerToken(request);
    if (!token || token.length > 8192 || request.signal.aborted) return response(401);
    const user = await backend.verify(token);
    if (!user) return response(401);
    const access = await backend.view(user, scope);
    if (!access) return response(403);
    if (request.method === "GET") {
      if (!access.revision) return response(204, undefined, access.generation);
      // Authenticated revalidation; do not let browser or CDN serve it.
      // The marker is accepted only after current membership was checked.
      if (request.headers.get("X-BebeStat-Known-Generation") === access.generation) {
        return response(204, undefined, access.generation);
      }
      const photo = await backend.download(scope, access.revision);
      // A revoke/removal/replacement during Storage I/O never returns bytes.
      const current = await backend.view(user, scope);
      if (request.signal.aborted) return response(404);
      if (!current) return response(403);
      if (current.revision !== access.revision || current.generation !== access.generation) return response(409);
      if (photo.size < 4 || photo.size > PHOTO_BYTES) return response(503);
      return response(200, photo, access.generation);
    }
    if (!access.can_edit) return response(403);
    if (request.method !== "DELETE" && request.method !== "PUT") return response(405);
    const expected = request.headers.get(CHILD_PHOTO_EXPECTED_GENERATION);
    if (!expected || !/^\d{1,19}$/.test(expected)) return response(428);
    if (expected !== access.generation) return response(409);
    if (request.method === "DELETE") {
      if (request.signal.aborted) return response(409);
      await backend.clear(user, scope, expected);
      return response(204);
    }
    const bytes = await sanitizePhoto(request);
    if (!bytes) return response(422);
    const revision = await backend.reserve(user, scope, expected);
    if (request.signal.aborted) return response(409);
    await backend.beginUpload(user, scope, revision);
    if (request.signal.aborted) return response(409);
    await backend.upload(scope, revision, bytes);
    if (request.signal.aborted) return response(409);
    // SQL checks active child, live family parent membership and expected previous revision
    // transactionally; uncommitted storage objects are never delivered.
    await backend.publish(user, scope, revision);
    return response(204);
  } catch (reason) {
    if (reason instanceof Error) {
      if (reason.message === "PHOTO_FORBIDDEN") return response(403);
      if (reason.message === "PHOTO_BUSY" || reason.message === "PHOTO_CONFLICT") return response(409);
    }
    return response(503);
  }
}

function photoSupabase(deadline?: AbortSignal) {
  const config = getServerConfig();
  if (!config) return null;
  return createClient(config.supabaseUrl, config.serviceRoleKey, {
    db: { retry: false, timeout: 8000 },
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => fetch(input, {
        ...init, cache: "no-store", redirect: "error",
        signal: AbortSignal.any([
          AbortSignal.timeout(8000),
          ...(init?.signal ? [init.signal] : []),
          ...(deadline ? [deadline] : []),
        ]),
      }),
    },
  });
}

export function createPhotoBackend(deadline?: AbortSignal): ChildPhotoBackend | null {
  const client = photoSupabase(deadline);
  if (!client) return null;
  const store = client.storage.from(BUCKET);
  function args(user: string, scope: Scope) {
    return { p_user: user, p_family: scope.family, p_baby: scope.baby };
  }
  return {
    async verify(token) {
      const { data, error } = await client.auth.getUser(token);
      return error || !data.user || data.user.is_anonymous ? null : data.user.id;
    },
    async view(user, scope) {
      const { data, error } = await client.rpc("bebestat_child_photo_view", args(user, scope)).maybeSingle<PhotoAccess>();
      if (error) throw new Error("PHOTO_FAILED");
      return data;
    },
    async reserve(user, scope, generation) {
      const { data, error } = await client.rpc("bebestat_child_photo_reserve", { ...args(user, scope), p_generation: generation });
      if (error || typeof data !== "string") throw new Error(error?.message ?? "PHOTO_FAILED");
      return data;
    },
    async beginUpload(user, scope, revision) {
      const { error } = await client.rpc("bebestat_child_photo_begin_upload", { ...args(user, scope), p_revision: revision });
      if (error) throw new Error(error.message);
    },
    async upload(scope, revision, bytes) {
      const { error } = await store.upload(objectKey(scope, revision), bytes, {
        cacheControl: "0", upsert: false, contentType: "image/jpeg",
      });
      if (error) throw new Error("PHOTO_FAILED");
    },
    async publish(user, scope, revision) {
      const { error } = await client.rpc("bebestat_child_photo_publish", { ...args(user, scope), p_revision: revision });
      if (error) throw new Error(error.message);
    },
    async download(scope, revision) {
      const { data, error } = await store.download(objectKey(scope, revision));
      if (error || !data) throw new Error("PHOTO_FAILED");
      return data;
    },
    async clear(user, scope, generation) {
      const { error } = await client.rpc("bebestat_child_photo_clear", { ...args(user, scope), p_generation: generation });
      if (error) throw new Error(error.message);
    },
  };
}

type CleanupClient = NonNullable<ReturnType<typeof photoSupabase>>;
type CleanupRow = { family_id: string; baby_id: string; revision: string };

async function cleanupBucketIdentity(client: CleanupClient) {
  const { data, error } = await client.storage.getBucket(BUCKET);
  if (error || !data || data.id !== BUCKET || data.public !== false ||
      data.file_size_limit !== PHOTO_BYTES || data.allowed_mime_types?.length !== 1 ||
      data.allowed_mime_types[0] !== "image/jpeg" || !data.created_at || !data.updated_at ||
      data.versioning_status !== "DISABLED") {
    throw new Error("PHOTO_CLEANUP_FAILED");
  }
  return JSON.stringify([data.created_at, data.updated_at]);
}

function objectIsAbsent(error: unknown) {
  if (!error || typeof error !== "object" || !("status" in error)) return false;
  const code = "code" in error ? error.code : undefined;
  // Storage can wrap its typed object-missing 404 response in HTTP 400.
  const wrappedNotFound = error.status === 400 && "statusCode" in error && error.statusCode === "404";
  if (wrappedNotFound) return code === "NoSuchKey";
  return error.status === 404 && (code === undefined || code === "NoSuchKey" || code === "not_found");
}

export async function purgeRetiredChildPhotos(deadline = AbortSignal.timeout(14_000)) {
  deadline.throwIfAborted();
  const client = photoSupabase(deadline);
  if (!client) throw new Error("PHOTO_CLEANUP_FAILED");
  // Keep time for the second bucket check and finish RPC even when one
  // Storage request uses its whole deadline.
  const probeDeadline = AbortSignal.any([deadline, AbortSignal.timeout(9_000)]);
  const probe = photoSupabase(probeDeadline);
  if (!probe) throw new Error("PHOTO_CLEANUP_FAILED");
  const initialBucket = await cleanupBucketIdentity(probe);
  const claim = crypto.randomUUID();
  const { data, error } = await probe.rpc("bebestat_child_photo_claim_cleanup", { p_claim: claim });
  if (error || !Array.isArray(data) || data.length > 8) throw new Error("PHOTO_CLEANUP_FAILED");
  const rows: CleanupRow[] = data;
  if (!rows.length) return 0;
  const files = rows.map(row => {
    const scope = photoScope(row.family_id, row.baby_id);
    if (!scope) throw new Error("PHOTO_CLEANUP_FAILED");
    return { ...row, key: objectKey(scope, row.revision) };
  });

  const store = probe.storage.from(BUCKET);
  const removal = await store.remove(files.map(({ key }) => key));
  if (removal.error || !Array.isArray(removal.data)) throw new Error("PHOTO_CLEANUP_FAILED");
  const removedKeys = new Set(removal.data.map(({ name }) => name));
  const absent: string[] = [];
  for (let offset = 0; offset < files.length && !probeDeadline.aborted; offset += 4) {
    const batch = files.slice(offset, offset + 4);
    const checks = await Promise.allSettled(batch.map(file => store.download(file.key)));
    for (const [index, check] of checks.entries()) {
      const file = batch[index];
      if (check.status !== "fulfilled" || !objectIsAbsent(check.value.error)) continue;
      absent.push(file.revision);
    }
  }
  const observed = files.filter(file => removedKeys.has(file.key)).map(file => file.revision);
  if (!observed.length && !absent.length) return 0;
  const attestation = photoSupabase(AbortSignal.any([deadline, AbortSignal.timeout(2_000)]));
  if (!attestation || await cleanupBucketIdentity(attestation) !== initialBucket) throw new Error("PHOTO_CLEANUP_FAILED");
  deadline.throwIfAborted();
  const finish = await client.rpc("bebestat_child_photo_finish_cleanup", {
    p_claim: claim, p_observed: observed, p_absent: absent,
  });
  if (finish.error || typeof finish.data !== "number") throw new Error("PHOTO_CLEANUP_FAILED");
  return finish.data;
}
