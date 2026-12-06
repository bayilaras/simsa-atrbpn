type ShutdownHook = () => Promise<void> | void;

const hooks = new Set<ShutdownHook>();
const backgroundTasks = new Set<Promise<unknown>>();
let shuttingDownState = false;

export function markShuttingDown(): void {
    shuttingDownState = true;
}

export function isShuttingDown(): boolean {
    return shuttingDownState;
}

export function resetShuttingDownForTests(): void {
    shuttingDownState = false;
}

export function registerShutdownHook(hook: ShutdownHook): () => void {
    hooks.add(hook);
    return () => {
        hooks.delete(hook);
    };
}

export function trackBackgroundTask<T>(task: Promise<T>): Promise<T> {
    backgroundTasks.add(task);
    void task.finally(() => {
        backgroundTasks.delete(task);
    });
    return task;
}

export async function drainBackgroundTasks(timeoutMs = 5_000): Promise<void> {
    if (backgroundTasks.size === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([
            Promise.allSettled([...backgroundTasks]),
            new Promise<void>((resolve) => {
                timer = setTimeout(resolve, timeoutMs);
                timer.unref?.();
            }),
        ]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export async function runShutdownHooks(timeoutMs = 5_000): Promise<void> {
    if (hooks.size === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([
            Promise.allSettled([...hooks].map((hook) => Promise.resolve().then(hook))),
            new Promise<void>((resolve) => {
                timer = setTimeout(resolve, timeoutMs);
                timer.unref?.();
            }),
        ]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}
