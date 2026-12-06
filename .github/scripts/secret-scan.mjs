#!/usr/bin/env node
// Pemindai secret otomatis untuk repositori Git publik (tanpa dependensi eksternal).
// Memeriksa seluruh berkas tracked di Git terhadap berkas sensitif terlarang
// (.env nyata, kunci privat, dump) serta pola token/kunci rahasia berkeyakinan tinggi.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_SCAN_FILE_BYTES = 2 * 1024 * 1024;

export const FORBIDDEN_TRACKED_PATHS = [
    { id: 'ENV_FILE', pattern: /(?:^|\/)(?:\.env(?:\.[^/]+)?|[^/]+\.env)$/i, allow: /\.example$/i },
    { id: 'PRIVATE_KEY_FILE', pattern: /(?:^|\/)(?:id_rsa|id_ed25519|.*\.(?:pem|key|p12|pfx|jks|p8))$/i },
    { id: 'CREDENTIAL_JSON_FILE', pattern: /(?:^|\/)(?:service-account[^/]*|client_secret[^/]*)\.json$/i },
    { id: 'BACKUP_DUMP_FILE', pattern: /\.(?:dump|aesgcm|enc|gpg|age)$/i },
];

export const SECRET_CONTENT_RULES = [
    {
        id: 'PRIVATE_KEY_BLOCK',
        pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY-----/g,
    },
    {
        id: 'GITHUB_TOKEN',
        pattern: /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/g,
    },
    {
        id: 'AWS_ACCESS_KEY',
        pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    },
    {
        id: 'GOOGLE_API_KEY',
        pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    },
    {
        id: 'SLACK_TOKEN',
        pattern: /\bxox[baprs]-[0-9A-Za-z-]{20,}\b/g,
    },
    {
        id: 'STRIPE_LIVE_KEY',
        pattern: /\b[rs]k_live_[0-9A-Za-z]{20,}\b/g,
    },
    {
        id: 'VERCEL_BLOB_TOKEN',
        pattern: /\bvercel_blob_rw_[A-Za-z0-9]{8,}_[A-Za-z0-9_-]{16,}\b/g,
        isSynthetic: (match, filePath) => /(?:test|spec|fixture|example)/i.test(filePath)
            || /(?:synthetic|example|dummy|placeholder|fake|test|store|000000|aaaaaa)/i.test(match),
    },
    {
        id: 'NEON_CONNECTION_SECRET',
        pattern: /postgres(?:ql)?:\/\/[^:\s'"`]+:[^@\s'"`]{12,}@ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech/gi,
        isSynthetic: (match) => /(?:ep-xxx|ep-test|ep-preview|ep-prod|ep-branch|ep-example|ep-replace-me|synthetic|replace_|password|example)/i.test(match),
    },
];

export function scanFileContent(filePath, content) {
    const findings = [];
    for (const rule of FORBIDDEN_TRACKED_PATHS) {
        if (rule.pattern.test(filePath) && !(rule.allow && rule.allow.test(filePath))) {
            findings.push({ filePath, line: 1, ruleId: rule.id });
        }
    }
    if (content.includes('\0')) return findings;
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
        const lineText = lines[i];
        if (lineText.includes('secret-scan:allow-synthetic')) continue;
        for (const rule of SECRET_CONTENT_RULES) {
            rule.pattern.lastIndex = 0;
            let match;
            while ((match = rule.pattern.exec(lineText)) !== null) {
                if (rule.isSynthetic?.(match[0], filePath)) continue;
                findings.push({ filePath, line: i + 1, ruleId: rule.id });
            }
        }
    }
    return findings;
}

export function scanRepository(rootDir) {
    const trackedRaw = execFileSync('git', ['ls-files', '-z'], {
        cwd: rootDir,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
    });
    const files = trackedRaw.split('\0').filter(Boolean);
    const findings = [];
    for (const relativePath of files) {
        for (const rule of FORBIDDEN_TRACKED_PATHS) {
            if (rule.pattern.test(relativePath) && !(rule.allow && rule.allow.test(relativePath))) {
                findings.push({ filePath: relativePath, line: 1, ruleId: rule.id });
            }
        }
        const fullPath = resolve(rootDir, relativePath);
        let size = 0;
        try {
            const st = statSync(fullPath);
            if (!st.isFile()) continue;
            size = st.size;
        } catch {
            continue;
        }
        if (size === 0 || size > MAX_SCAN_FILE_BYTES) continue;
        const content = readFileSync(fullPath, 'utf8');
        if (content.includes('\0')) continue;
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
            const lineText = lines[i];
            if (lineText.includes('secret-scan:allow-synthetic')) continue;
            for (const rule of SECRET_CONTENT_RULES) {
                rule.pattern.lastIndex = 0;
                let match;
                while ((match = rule.pattern.exec(lineText)) !== null) {
                    if (rule.isSynthetic?.(match[0], relativePath)) continue;
                    findings.push({ filePath: relativePath, line: i + 1, ruleId: rule.id });
                }
            }
        }
    }
    return { scannedFiles: files.length, findings };
}

function main() {
    const rootDir = resolve(import.meta.dirname, '..', '..');
    const { scannedFiles, findings } = scanRepository(rootDir);
    if (findings.length > 0) {
        for (const finding of findings) {
            console.error(`SECRET SCAN BLOKIR [${finding.ruleId}]: ${finding.filePath}:${finding.line}`);
        }
        console.error(`Pemindaian secret GAGAL: ditemukan ${findings.length} potensi kebocoran dari ${scannedFiles} berkas.`);
        return 1;
    }
    console.log(`Pemindaian secret lulus: 0 temuan pada ${scannedFiles} berkas tracked.`);
    return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    process.exitCode = main();
}
