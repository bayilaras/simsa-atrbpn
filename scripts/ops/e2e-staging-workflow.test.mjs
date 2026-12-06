import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const yaml = createRequire(import.meta.url)('js-yaml');
const source = await readFile(resolve(import.meta.dirname, '../../.github/workflows/e2e-staging.yml'), 'utf8');
const workflow = yaml.load(source);

test('e2e-staging is manual, read-only, isolated from production hosts, and uses pinned actions', () => {
    assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
    assert.deepEqual(workflow.permissions, { contents: 'read' });
    assert.equal(workflow.concurrency['cancel-in-progress'], false);

    const job = workflow.jobs['e2e-staging'];
    assert.equal(job.environment, 'staging-e2e');
    assert.ok(job['timeout-minutes'] >= 10 && job['timeout-minutes'] <= 30);
    assert.match(workflow.env.PLAYWRIGHT_PACKAGE, /^@playwright\/test@\d+\.\d+\.\d+$/);

    for (const step of job.steps) {
        if (step.uses) {
            assert.match(step.uses, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `Unpinned action: ${step.uses}`);
        }
        if (step.uses?.startsWith('actions/checkout@')) {
            assert.equal(step.with['persist-credentials'], false);
        }
        assert.doesNotMatch(step.run ?? '', /\$\{\{/, `Shell interpolation in step: ${step.name}`);
    }

    const combinedRun = job.steps.map((s) => s.run ?? '').join('\n');
    assert.match(combinedRun, /simsa-frontend\.vercel\.app/);
    assert.match(combinedRun, /e2e\/playwright\.config\.mjs/);
    assert.doesNotMatch(source, /DATABASE_URL|NEON_|VERCEL_TOKEN/);
});
