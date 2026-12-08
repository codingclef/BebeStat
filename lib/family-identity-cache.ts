import type { FamilyRecorder, FamilyRole } from "./domain";

// Old releases must clear the same offline identity on logout.
const FAMILY_IDENTITY_CACHE_KEY = "haruwa-family-identity-v1";

export type CachedFamilyIdentity = {
  version: 1;
  userId: string;
  email: string;
  familyId: string;
  role: FamilyRole;
  members: FamilyRecorder[];
  savedAt: string;
};

function isRole(value: unknown): value is FamilyRole {
  return value === "owner" || value === "parent";
}

function isRecorder(value: unknown): value is FamilyRecorder {
  if (!value || typeof value !== "object") return false;
  const recorder = value as Partial<FamilyRecorder>;
  return typeof recorder.userId === "string" && recorder.userId.length > 0 && isRole(recorder.role);
}

export function readCachedFamilyIdentity(storage: Pick<Storage, "getItem">): CachedFamilyIdentity | null {
  try {
    const raw = storage.getItem(FAMILY_IDENTITY_CACHE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CachedFamilyIdentity>;
    if (
      value.version !== 1
      || typeof value.userId !== "string"
      || typeof value.email !== "string"
      || typeof value.familyId !== "string"
      || !isRole(value.role)
      || !Array.isArray(value.members)
      || !value.members.every(isRecorder)
      || typeof value.savedAt !== "string"
    ) return null;
    return value as CachedFamilyIdentity;
  } catch {
    return null;
  }
}

export function writeCachedFamilyIdentity(
  storage: Pick<Storage, "setItem">,
  identity: Omit<CachedFamilyIdentity, "version" | "savedAt">,
) {
  const value: CachedFamilyIdentity = {
    ...identity,
    version: 1,
    savedAt: new Date().toISOString(),
  };
  storage.setItem(FAMILY_IDENTITY_CACHE_KEY, JSON.stringify(value));
}

export function clearCachedFamilyIdentity(storage: Pick<Storage, "removeItem">) {
  storage.removeItem(FAMILY_IDENTITY_CACHE_KEY);
}
