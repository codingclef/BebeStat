export function legacyDeviceStorageKey(key: string) {
  return key.replace(/^bebestat-/, "haruwa-");
}

export function readDeviceStorageKey(storage: Pick<Storage, "getItem">, key: string) {
  return storage.getItem(key) ?? storage.getItem(legacyDeviceStorageKey(key));
}

export function clearDeviceStorageKey(storage: Pick<Storage, "removeItem">, key: string) {
  storage.removeItem(legacyDeviceStorageKey(key));
  storage.removeItem(key);
}
