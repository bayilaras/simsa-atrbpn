import { describe, expect, it } from 'vitest';
import { testerSeedRefusal } from '../db/seed-tester-guard.js';

const LOCAL = 'postgresql://simsa:local-password@localhost:5432/simsa';
const REMOTE = 'postgresql://owner:remote-password@ep-example-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';

describe('tester seed guard', () => {
    it.each([
        ['localhost URL', { DATABASE_URL: LOCAL }],
        ['loopback URL', { DATABASE_URL: 'postgresql://simsa:x@127.0.0.1:5433/simsa', NODE_ENV: 'development' }],
        ['IPv6 loopback URL', { DATABASE_URL: 'postgresql://simsa:x@[::1]:5432/simsa', NODE_ENV: 'test' }],
        ['local DB_HOST', { DB_HOST: 'localhost', DB_USER: 'simsa', DB_NAME: 'simsa', DB_PASSWORD: 'x' }],
    ])('allows a local database (%s)', (_label, env) => {
        expect(testerSeedRefusal(env)).toBeNull();
    });

    it.each([
        ['remote URL with NODE_ENV unset', { DATABASE_URL: REMOTE }],
        ['remote URL in development', { DATABASE_URL: REMOTE, NODE_ENV: 'development' }],
        ['remote host in the URL host parameter', { DATABASE_URL: 'postgresql://simsa:x@localhost/simsa?host=db.example.test' }],
        ['remote DB_HOST', { DB_HOST: 'db.example.test', DB_USER: 'simsa', DB_NAME: 'simsa', DB_PASSWORD: 'x' }],
        ['local URL with NODE_ENV=production', { DATABASE_URL: LOCAL, NODE_ENV: 'production' }],
        ['local URL on Vercel', { DATABASE_URL: LOCAL, VERCEL: '1' }],
        ['no database configured', {}],
        ['unparseable URL', { DATABASE_URL: 'not a url' }],
    ])('refuses (%s)', (_label, env) => {
        expect(testerSeedRefusal(env)).toEqual(expect.any(String));
    });
});
