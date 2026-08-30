type StorageManagerLike = {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
};

let persistenceRequest: Promise<boolean | null> | null = null;

export function requestPersistentStorage(storage?: StorageManagerLike) {
  const target = storage ?? (typeof navigator === "undefined" ? undefined : navigator.storage);
  if (persistenceRequest) return persistenceRequest;
  persistenceRequest = (async () => {
    if (!target?.persist) return null;
    try {
      if (target.persisted && await target.persisted()) return true;
      return await target.persist();
    } catch {
      return null;
    }
  })();
  return persistenceRequest;
}

export function resetPersistentStorageRequestForTests() {
  persistenceRequest = null;
}
