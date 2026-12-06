export interface BoundedTtlCacheOptions {
    ttlMs: number;
    maxEntries?: number;
    /**
     * When false (default), caching is bypassed while NODE_ENV === 'test' so
     * integration tests that mutate database rows directly via raw SQL between
     * assertions never observe stale cached values.
     */
    allowInTest?: boolean;
}

interface CacheEntry<T> {
    value: T;
    expiresAt: number;
}

export class BoundedTtlCache<T = unknown> {
    private readonly store = new Map<string, CacheEntry<T>>();
    private readonly inflight = new Map<string, Promise<T>>();
    private readonly ttlMs: number;
    private readonly maxEntries: number;
    private readonly allowInTest: boolean;

    constructor(options: BoundedTtlCacheOptions) {
        this.ttlMs = Math.max(1, options.ttlMs);
        this.maxEntries = Math.max(1, options.maxEntries ?? 500);
        this.allowInTest = options.allowInTest === true;
    }

    private isDisabled(): boolean {
        return !this.allowInTest && process.env.NODE_ENV === 'test';
    }

    get(key: string): T | undefined {
        if (this.isDisabled()) return undefined;
        const entry = this.store.get(key);
        if (!entry) return undefined;
        if (Date.now() >= entry.expiresAt) {
            this.store.delete(key);
            return undefined;
        }
        // Refresh recency for LRU eviction.
        this.store.delete(key);
        this.store.set(key, entry);
        return entry.value;
    }

    set(key: string, value: T, ttlMs = this.ttlMs): void {
        if (this.isDisabled()) return;
        if (this.store.has(key)) {
            this.store.delete(key);
        } else if (this.store.size >= this.maxEntries) {
            const oldestKey = this.store.keys().next().value;
            if (oldestKey !== undefined) {
                this.store.delete(oldestKey);
            }
        }
        this.store.set(key, {
            value,
            expiresAt: Date.now() + Math.max(1, ttlMs),
        });
    }

    async getOrLoad<V extends T = T>(
        key: string,
        loader: () => Promise<V>,
        ttlMs = this.ttlMs,
    ): Promise<V> {
        if (this.isDisabled()) {
            return loader();
        }
        const cached = this.get(key);
        if (cached !== undefined) {
            return cached as V;
        }
        const pending = this.inflight.get(key);
        if (pending) {
            return pending as Promise<V>;
        }
        const promise = loader()
            .then((value) => {
                this.set(key, value, ttlMs);
                return value;
            })
            .finally(() => {
                this.inflight.delete(key);
            });
        this.inflight.set(key, promise);
        return promise;
    }

    invalidate(key: string): void {
        this.store.delete(key);
        this.inflight.delete(key);
    }

    invalidatePrefix(prefix: string): void {
        for (const key of [...this.store.keys()]) {
            if (key.startsWith(prefix)) {
                this.store.delete(key);
            }
        }
        for (const key of [...this.inflight.keys()]) {
            if (key.startsWith(prefix)) {
                this.inflight.delete(key);
            }
        }
    }

    clear(): void {
        this.store.clear();
        this.inflight.clear();
    }

    get size(): number {
        return this.store.size;
    }
}

export const unitKerjaCache = new BoundedTtlCache<any>({
    ttlMs: 5 * 60 * 1000,
    maxEntries: 200,
});

export const regulatoryCatalogCache = new BoundedTtlCache<any>({
    ttlMs: 10 * 60 * 1000,
    maxEntries: 300,
});

export const notificationCache = new BoundedTtlCache<any>({
    ttlMs: 15 * 1000,
    maxEntries: 500,
});

export const dashboardCache = new BoundedTtlCache<any>({
    ttlMs: 15 * 1000,
    maxEntries: 200,
});

export function invalidateUnitKerjaCache(): void {
    unitKerjaCache.clear();
}

export function invalidateRegulatoryCatalogCache(): void {
    regulatoryCatalogCache.clear();
}

export function invalidateNotificationCache(userId?: string): void {
    if (userId) {
        notificationCache.invalidatePrefix(`${userId}:`);
    } else {
        notificationCache.clear();
    }
}

export function invalidateDashboardCache(): void {
    dashboardCache.clear();
}
