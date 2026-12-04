const SESSION_TAB_ID_KEY = "lifeos-tab-storage-id-v1";
const MIGRATION_MARKER_KEY = "lifeos-tab-storage-migrated-v1";
const STORAGE_PREFIX = "lifeos:tab:v1:";
const CHANNEL_NAME = "lifeos-tab-storage-identity-v1";
const isLocalDevelopmentHost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";

let activeTabId = "";
let initialized = false;
let initialization: Promise<void> | null = null;
let identityChannel: BroadcastChannel | null = null;
const runtimeId = globalThis.crypto.randomUUID();

function sessionTabId() {
  let id = window.sessionStorage.getItem(SESSION_TAB_ID_KEY);
  if (!id) {
    id = globalThis.crypto.randomUUID();
    window.sessionStorage.setItem(SESSION_TAB_ID_KEY, id);
  }
  return id;
}

function storagePrefix() {
  return `${STORAGE_PREFIX}${activeTabId || sessionTabId()}:`;
}

function migrateLegacyStorage(tabId: string) {
  const store = window.localStorage;
  if (store.getItem(MIGRATION_MARKER_KEY)) return;

  const oldEntries: Array<[string, string]> = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (!key || key === MIGRATION_MARKER_KEY || key.startsWith(STORAGE_PREFIX)) continue;
    const value = store.getItem(key);
    if (value !== null) oldEntries.push([key, value]);
  }

  const prefix = `${STORAGE_PREFIX}${tabId}:`;
  for (const [key, value] of oldEntries) store.setItem(`${prefix}${key}`, value);
  store.setItem(MIGRATION_MARKER_KEY, tabId);
}

export function initializeTabStorage() {
  if (isLocalDevelopmentHost) {
    initialized = true;
    return Promise.resolve();
  }
  if (initialized) return Promise.resolve();
  if (initialization) return initialization;

  initialization = (async () => {
    let tabId = sessionTabId();
    let duplicateDetected = false;

    if (typeof BroadcastChannel !== "undefined") {
      identityChannel = new BroadcastChannel(CHANNEL_NAME);
      identityChannel.addEventListener("message", (event: MessageEvent) => {
        const message = event.data as { type?: string; tabId?: string; runtimeId?: string; targetRuntimeId?: string };
        if (message.tabId !== tabId || message.runtimeId === runtimeId) return;
        if (message.type === "probe") {
          identityChannel?.postMessage({ type: "collision", tabId, runtimeId, targetRuntimeId: message.runtimeId });
        } else if (message.type === "collision" && message.targetRuntimeId === runtimeId) {
          duplicateDetected = true;
        }
      });

      identityChannel.postMessage({ type: "probe", tabId, runtimeId });
      await new Promise((resolve) => window.setTimeout(resolve, 150));
      if (duplicateDetected) {
        tabId = globalThis.crypto.randomUUID();
        window.sessionStorage.setItem(SESSION_TAB_ID_KEY, tabId);
      }
    }

    activeTabId = tabId;
    const migrate = () => migrateLegacyStorage(tabId);
    if (navigator.locks?.request) {
      await navigator.locks.request("lifeos-tab-storage-migration-v1", migrate);
    } else {
      migrate();
    }
    initialized = true;
  })().catch(() => {
    activeTabId = sessionTabId();
    initialized = true;
  });

  return initialization;
}

function scopedKeys() {
  const prefix = storagePrefix();
  const keys: string[] = [];
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (key?.startsWith(prefix)) keys.push(key.slice(prefix.length));
  }
  return keys;
}

export const tabStorage = {
  get length() {
    return isLocalDevelopmentHost ? window.localStorage.length : scopedKeys().length;
  },
  clear() {
    if (isLocalDevelopmentHost) {
      window.localStorage.clear();
      return;
    }
    const prefix = storagePrefix();
    for (const key of scopedKeys()) window.localStorage.removeItem(`${prefix}${key}`);
  },
  getItem(key: string) {
    return window.localStorage.getItem(isLocalDevelopmentHost ? String(key) : `${storagePrefix()}${String(key)}`);
  },
  key(index: number) {
    return isLocalDevelopmentHost ? window.localStorage.key(index) : scopedKeys()[index] ?? null;
  },
  removeItem(key: string) {
    window.localStorage.removeItem(isLocalDevelopmentHost ? String(key) : `${storagePrefix()}${String(key)}`);
  },
  setItem(key: string, value: string) {
    window.localStorage.setItem(isLocalDevelopmentHost ? String(key) : `${storagePrefix()}${String(key)}`, String(value));
  },
};
