import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        globals: true,
        environment: 'node',
        setupFiles: ['./integration/setup.ts'],
        include: ['integration/**/*.test.ts'],
        fileParallelism: false,
    },
});
