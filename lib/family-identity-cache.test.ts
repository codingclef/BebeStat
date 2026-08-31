import { describe, expect, it } from "vitest";
import { clearCachedFamilyIdentity, readCachedFamilyIdentity, writeCachedFamilyIdentity } from "./family-identity-cache";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

describe("family identity cache", () => {
  it("restores the last verified family identity for an offline launch", () => {
    const storage = memoryStorage();
    writeCachedFamilyIdentity(storage, {
      userId: "user-owner",
      email: "owner@example.com",
      familyId: "family-1",
      role: "owner",
      members: [{ userId: "user-owner", role: "owner" }, { userId: "user-parent", role: "parent" }],
    });

    expect(readCachedFamilyIdentity(storage)).toMatchObject({
      version: 1,
      userId: "user-owner",
      familyId: "family-1",
      role: "owner",
      members: [{ userId: "user-owner", role: "owner" }, { userId: "user-parent", role: "parent" }],
    });
  });

  it("rejects malformed values and clears the identity on logout", () => {
    const storage = memoryStorage();
    storage.setItem("haruwa-family-identity-v1", JSON.stringify({ version: 1, familyId: "family-1" }));
    expect(readCachedFamilyIdentity(storage)).toBeNull();

    clearCachedFamilyIdentity(storage);
    expect(readCachedFamilyIdentity(storage)).toBeNull();
  });
});
