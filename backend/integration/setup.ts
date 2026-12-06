// Fail closed whenever the PostgreSQL integration config is executed without
// an explicit isolated TEST_POSTGRES_URL, preventing suites with skipIf guards
// from silently turning green on a misconfigured CI or local invocation.
if (!process.env.TEST_POSTGRES_URL) {
    throw new Error(
        'TEST_POSTGRES_URL is required when running vitest.postgres.config.ts; refusing to silently skip PostgreSQL integration suites.',
    );
}
