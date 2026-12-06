import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const yaml = createRequire(import.meta.url)('js-yaml');
const root = resolve(import.meta.dirname, '../..');

const specSource = await readFile(resolve(root, 'docs/openapi.yaml'), 'utf8');
const appSource = await readFile(resolve(root, 'backend/src/app.ts'), 'utf8');
const spec = yaml.load(specSource);

test('docs/openapi.yaml is valid OpenAPI 3.1.0 with session cookie + CSRF security schemes', () => {
    assert.equal(spec.openapi, '3.1.0');
    assert.ok(spec.info?.title && spec.info?.version);
    assert.ok(spec.components?.securitySchemes?.betterAuthSessionCookie);
    assert.ok(spec.components?.securitySchemes?.csrfHeader);
    assert.ok(spec.paths['/health']?.get);
    assert.ok(spec.paths['/ready']?.get);
    assert.ok(spec.paths['/api/capabilities']?.get);
});

test('every mounted /api/* namespace in backend/src/app.ts is documented in docs/openapi.yaml', () => {
    const mountedPrefixes = new Set(
        [...appSource.matchAll(/app\.(?:use|get|post|put|patch|delete|all)\(\s*['"](\/api\/[a-z0-9/_-]+)['"]/g)]
            .map((match) => match[1].replace(/\/:.*$/, '').replace(/\/\*.*$/, '')),
    );
    const documentedPaths = Object.keys(spec.paths ?? {});

    for (const prefix of mountedPrefixes) {
        if (prefix === '/api') continue;
        const covered = documentedPaths.some(
            (docPath) => docPath === prefix || docPath.startsWith(`${prefix}/`),
        );
        assert.ok(covered, `Endpoint namespace "${prefix}" mounted in backend/src/app.ts is missing from docs/openapi.yaml`);
    }
});
