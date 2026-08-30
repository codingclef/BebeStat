import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestPersistentStorage, resetPersistentStorageRequestForTests } from "./storage-persistence";

describe("persistent browser storage", () => {
  beforeEach(resetPersistentStorageRequestForTests);

  it("does not request persistence twice when it is already granted", async () => {
    const persist = vi.fn();
    await expect(requestPersistentStorage({ persisted: vi.fn().mockResolvedValue(true), persist })).resolves.toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it("requests persistence once per runtime", async () => {
    const persist = vi.fn().mockResolvedValue(true);
    const storage = { persisted: vi.fn().mockResolvedValue(false), persist };
    await expect(requestPersistentStorage(storage)).resolves.toBe(true);
    await expect(requestPersistentStorage(storage)).resolves.toBe(true);
    expect(persist).toHaveBeenCalledOnce();
  });
});
