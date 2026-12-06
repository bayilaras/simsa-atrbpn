import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { scanFileContent, scanRepository } from './secret-scan.mjs';

test('mendeteksi file env nyata, kunci privat, dan pola token rahasia', () => {
    assert.equal(scanFileContent('deploy/neon/neon-setup.env', 'DATABASE_URL=x').some(f => f.ruleId === 'ENV_FILE'), true);
    assert.equal(scanFileContent('deploy/neon/neon-setup.env.example', 'DATABASE_URL=x').length, 0);
    assert.equal(scanFileContent('certs/server.pem', 'data').some(f => f.ruleId === 'PRIVATE_KEY_FILE'), true);
    assert.equal(scanFileContent('src/leak.js', '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----').some(f => f.ruleId === 'PRIVATE_KEY_BLOCK'), true);
    assert.equal(scanFileContent('src/leak.js', `const tok = 'ghp_${'A'.repeat(36)}';`).some(f => f.ruleId === 'GITHUB_TOKEN'), true);
    assert.equal(scanFileContent('src/leak.js', 'const k = "' + 'AKIA' + '1234567890ABCDEF";').some(f => f.ruleId === 'AWS_ACCESS_KEY'), true);
    assert.equal(
        scanFileContent('src/leak.js', 'postgresql://' + 'simsa_api:RealSuperSecret9876@' + 'ep-proud-wave-12345.ap-southeast-1.aws.neon.tech/neondb')
            .some(f => f.ruleId === 'NEON_CONNECTION_SECRET'),
        true,
    );
});

test('mengabaikan public PGP key dan fixture sintetis pada berkas uji', () => {
    assert.equal(scanFileContent('.github/keys/pgdg.asc', '-----BEGIN PGP PUBLIC KEY BLOCK-----').length, 0);
    assert.equal(
        scanFileContent('scripts/demo.test.mjs', 'postgresql://simsa_api:synthetic-password@ep-test.region.aws.neon.tech/neondb').length,
        0,
    );
});

test('repositori saat ini bersih dari file atau pola secret yang ter-commit', () => {
    const rootDir = resolve(import.meta.dirname, '..', '..');
    const result = scanRepository(rootDir);
    assert.ok(result.scannedFiles > 100);
    assert.deepEqual(result.findings, []);
});
