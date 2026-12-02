// Lightweight wrapper for storage with chrome.storage.sync + localStorage fallback.
// Mirrors writes to both so localStorage remains a fast cache for synchronous callers.

type ChromeStorageSync = {
    get: (keys: string | string[]) => Promise<Record<string, unknown>>;
    set: (items: Record<string, unknown>) => Promise<void>;
    remove: (keys: string | string[]) => Promise<void>;
};

const getChromeSync = (): ChromeStorageSync | undefined => {
    try {
        const sync = (typeof chrome !== 'undefined'
            ? (chrome as unknown as { storage?: { sync?: ChromeStorageSync } })?.storage?.sync
            : undefined);
        return sync;
    } catch {
        return undefined;
    }
};

const isChromeStorageSyncAvailable = () => !!getChromeSync();

const setLocalValue = (key: string, value: unknown) => {
    try {
        if (typeof value === 'string') {
            localStorage.setItem(key, value);
        } else {
            localStorage.setItem(key, JSON.stringify(value));
        }
    } catch {
        /* ignore quota or serialization errors */
    }
};

const readLocalValue = <T>(key: string, fallback: T): { value: T; found: boolean } => {
    try {
        const raw = localStorage.getItem(key);
        if (raw === null || raw === undefined) return { value: fallback, found: false };

        try {
            return { value: JSON.parse(raw) as T, found: true };
        } catch {
            return { value: raw as unknown as T, found: true };
        }
    } catch {
        return { value: fallback, found: false };
    }
};

const keyVersions = new Map<string, number>();

const getKeyVersion = (key: string): number => keyVersions.get(key) ?? 0;

const bumpKeyVersion = (key: string): number => {
    const next = getKeyVersion(key) + 1;
    keyVersions.set(key, next);
    return next;
};

export async function setStoredValue<T>(key: string, value: T): Promise<void> {
    bumpKeyVersion(key);
    setLocalValue(key, value);

    const sync = getChromeSync();
    if (!sync) return;

    try {
        await sync.set({ [key]: value });
    } catch {
        // 如果同步失败，至少本地已有缓存
    }
}

export async function getStoredValue<T>(key: string, fallback: T): Promise<T> {
    const { value: localValue, found } = readLocalValue<T>(key, fallback);

    // 如果本地已有值，直接信任本地，避免旧的 sync 覆盖刚导入的新配置
    if (found) return localValue;

    const sync = getChromeSync();
    if (!sync) return localValue;

    try {
        const result = await sync.get(key);
        if (result && Object.prototype.hasOwnProperty.call(result, key)) {
            const value = result[key] as T;
            // 保持本地缓存最新
            setLocalValue(key, value);
            return value;
        }
        return localValue;
    } catch {
        return localValue;
    }
}

export function setLocalCacheValue(key: string, value: unknown): void {
    bumpKeyVersion(key);
    setLocalValue(key, value);
}

export function removeLocalCacheValue(key: string): void {
    bumpKeyVersion(key);
    try {
        localStorage.removeItem(key);
    } catch {
        /* ignore */
    }
}

/**
 * 优先从 chrome.storage.sync 读取权威值并同步到本地缓存；
 * 当 sync 不可用或不包含该键时回退到本地缓存与默认值（不会主动写入默认值）。
 * 若读取期间该键发生过本地写入或 sync 变更，则丢弃过期的读取结果。
 */
export async function getSyncedValue<T>(key: string, fallback: T): Promise<T> {
    const startVersion = getKeyVersion(key);
    const { value: localValue, found } = readLocalValue<T>(key, fallback);

    const sync = getChromeSync();
    if (!sync) return localValue;

    try {
        const result = await sync.get(key);
        if (getKeyVersion(key) !== startVersion) {
            return readLocalValue<T>(key, fallback).value;
        }
        if (result && Object.prototype.hasOwnProperty.call(result, key) && result[key] !== undefined) {
            const value = result[key] as T;
            setLocalValue(key, value);
            return value;
        }
        return found ? localValue : fallback;
    } catch {
        return readLocalValue<T>(key, fallback).value;
    }
}

type ChromeStorageChange = {
    oldValue?: unknown;
    newValue?: unknown;
};

type ChromeStorageOnChanged = {
    addListener: (listener: (changes: Record<string, ChromeStorageChange>, areaName: string) => void) => void;
    removeListener: (listener: (changes: Record<string, ChromeStorageChange>, areaName: string) => void) => void;
};

const getChromeStorageOnChanged = (): ChromeStorageOnChanged | undefined => {
    try {
        return (typeof chrome !== 'undefined'
            ? (chrome as unknown as { storage?: { onChanged?: ChromeStorageOnChanged } })?.storage?.onChanged
            : undefined);
    } catch {
        return undefined;
    }
};

export function subscribeSyncStorageChange(
    key: string,
    onChange: (change: { exists: boolean; value: unknown }) => void
): () => void {
    const onChanged = getChromeStorageOnChanged();
    if (!onChanged?.addListener || !onChanged?.removeListener) {
        return () => undefined;
    }

    const listener = (changes: Record<string, ChromeStorageChange>, areaName: string) => {
        if (areaName !== 'sync' || !changes || !Object.prototype.hasOwnProperty.call(changes, key)) {
            return;
        }
        const entry = changes[key];
        const exists = entry !== undefined && entry.newValue !== undefined;
        if (exists) {
            setLocalCacheValue(key, entry.newValue);
        } else {
            removeLocalCacheValue(key);
        }
        onChange({ exists, value: entry?.newValue });
    };

    onChanged.addListener(listener);
    return () => {
        onChanged.removeListener(listener);
    };
}

export async function removeStoredValue(key: string): Promise<void> {
    bumpKeyVersion(key);
    try {
        localStorage.removeItem(key);
    } catch {
        /* ignore */
    }

    const sync = getChromeSync();
    if (!sync) return;

    try {
        await sync.remove(key);
    } catch {
        /* ignore */
    }
}

/**
 * 将现有 localStorage 数据迁移到 chrome.storage.sync（如果 sync 中不存在）。
 */
export async function migrateLocalStorageToSync(keys: string[]): Promise<void> {
    const sync = getChromeSync();
    if (!sync) return;

    try {
        const existing = await sync.get(keys);

        for (const key of keys) {
            if (Object.prototype.hasOwnProperty.call(existing, key)) continue;

            const raw = localStorage.getItem(key);
            if (raw === null || raw === undefined) continue;

            let value: unknown = raw;
            try {
                value = JSON.parse(raw);
            } catch {
                // raw 是纯字符串
            }

            try {
                await sync.set({ [key]: value });
            } catch {
                // ignore individual set failure
            }
        }
    } catch {
        // ignore migration failure entirely
    }
}
