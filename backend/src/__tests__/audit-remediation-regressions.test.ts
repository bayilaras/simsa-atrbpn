import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { describe, expect, it, vi } from 'vitest';
import { globalErrorHandler } from '../app.js';
import { ARCHIVE_UPLOAD_MAX_BYTES, assertExecutionEvidenceUpload } from '../config/archive-upload.js';
import { signInGlobalAccountKey } from '../middlewares/rate-limit-key.js';
import { sanitizeInput, sanitizeMultiBaris, sanitizeSatuBaris } from '../middlewares/sanitize.middleware.js';
import { sanitizeAuditChanges } from '../services/audit-log.service.js';
import { SrikandiDeliveryError, SrikandiHttpAdapter } from '../services/srikandi-http.adapter.js';
import { PayloadTooLargeError, ValidationError } from '../utils/errors.js';
import { createSuratMasukSchema } from '../validators/schemas.js';

describe('Audit remediation regressions', () => {
    describe('sanitizeInput signed protocol exemption (BIZ-01)', () => {
        it('leaves POST /api/client-upload payload untouched so HMAC/token verification succeeds', () => {
            const payload = {
                type: 'blob.upload-completed',
                payload: {
                    blob: { url: 'https://store.private.blob.vercel-storage.com/doc.pdf?sig=a&b=c' },
                    tokenPayload: '{"uploadId":"u1","expectedContentType":"application/pdf"}',
                },
            };
            const req = {
                method: 'POST',
                originalUrl: '/api/client-upload?vercel_blob_ callback=1',
                path: '/api/client-upload',
                body: structuredClone(payload),
                query: {},
                params: {},
            } as unknown as Request;
            const next = vi.fn();

            sanitizeInput(req, {} as Response, next as unknown as NextFunction);

            expect(next).toHaveBeenCalledOnce();
            expect(req.body).toEqual(payload);
        });

        it('strips HTML tags on ordinary routes while sanitizeMultiBaris preserves newlines', () => {
            const req = {
                method: 'POST',
                originalUrl: '/api/surat-masuk',
                path: '/api/surat-masuk',
                body: { perihal: '<b>Undangan</b>\nBaris kedua' },
                query: {},
                params: {},
            } as unknown as Request;
            const next = vi.fn();

            sanitizeInput(req, {} as Response, next as unknown as NextFunction);

            expect(next).toHaveBeenCalledOnce();
            expect(req.body.perihal).toBe('Undangan\nBaris kedua');
            expect(sanitizeSatuBaris('<b>Baris 1</b>\r\nBaris 2')).toBe('Baris 1 Baris 2');
            expect(sanitizeMultiBaris('<b>Baris 1</b>\r\n<script>x</script>Baris 2')).toBe('Baris 1\nBaris 2');
        });
    });

    describe('assertExecutionEvidenceUpload magic-byte & size validation (BIZ-02 / SEC-02)', () => {
        it('accepts valid PDF, JPEG, and PNG headers within 10 MiB', () => {
            expect(() => assertExecutionEvidenceUpload(
                'berita-acara.pdf',
                'application/pdf',
                1024,
                Buffer.from('%PDF-1.7\n'),
            )).not.toThrow();

            expect(() => assertExecutionEvidenceUpload(
                'dokumentasi.jpg',
                'image/jpeg',
                2048,
                Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
            )).not.toThrow();

            expect(() => assertExecutionEvidenceUpload(
                'dokumentasi.png',
                'image/png',
                4096,
                Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
            )).not.toThrow();
        });

        it('rejects disguised executables, mismatched extensions, and oversized files', () => {
            expect(() => assertExecutionEvidenceUpload(
                'palsu.pdf',
                'application/pdf',
                1024,
                Buffer.from('MZ\x90\x00\x03\x00\x00\x00'),
            )).toThrow(ValidationError);

            expect(() => assertExecutionEvidenceUpload(
                'dokumentasi.pdf',
                'image/png',
                1024,
                Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
            )).toThrow(ValidationError);

            expect(() => assertExecutionEvidenceUpload(
                'terlalu-besar.pdf',
                'application/pdf',
                ARCHIVE_UPLOAD_MAX_BYTES + 1,
                Buffer.from('%PDF-1.7\n'),
            )).toThrow(PayloadTooLargeError);
        });
    });

    describe('globalErrorHandler MulterError mapping (OBS-01)', () => {
        it('maps LIMIT_FILE_SIZE to 413 PAYLOAD_TOO_LARGE and other Multer errors to 400 VALIDATION_ERROR', () => {
            const makeRes = () => {
                const res: Record<string, any> = {
                    headersSent: false,
                    locals: { requestId: 'req-multer-test' },
                    statusCode: 200,
                    payload: null as unknown,
                    status(code: number) {
                        this.statusCode = code;
                        return this;
                    },
                    json(body: unknown) {
                        this.payload = body;
                        return this;
                    },
                };
                return res;
            };

            const res413 = makeRes();
            globalErrorHandler(
                new multer.MulterError('LIMIT_FILE_SIZE', 'file'),
                { method: 'POST', originalUrl: '/api/upload' } as Request,
                res413 as unknown as Response,
                vi.fn() as unknown as NextFunction,
            );
            expect(res413.statusCode).toBe(413);
            expect(res413.payload).toMatchObject({
                success: false,
                code: 'PAYLOAD_TOO_LARGE',
                requestId: 'req-multer-test',
            });

            const res400 = makeRes();
            globalErrorHandler(
                new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'extra'),
                { method: 'POST', originalUrl: '/api/upload' } as Request,
                res400 as unknown as Response,
                vi.fn() as unknown as NextFunction,
            );
            expect(res400.statusCode).toBe(400);
            expect(res400.payload).toMatchObject({
                success: false,
                code: 'VALIDATION_ERROR',
                requestId: 'req-multer-test',
            });
        });
    });

    describe('OWASP API Security Top 10 regressions', () => {
        it('normalizes signInGlobalAccountKey independently of client IP (OWASP-05)', () => {
            const reqIp1 = {
                ip: '198.51.100.10',
                body: JSON.stringify({ email: ' Admin.User@ATRBPN.go.id ', password: 'x' }),
            } as unknown as Request;
            const reqIp2 = {
                ip: '203.0.113.99',
                body: { email: 'admin.user@atrbpn.go.id', password: 'y' },
            } as unknown as Request;

            expect(signInGlobalAccountKey(reqIp1)).toBe('acct:admin.user@atrbpn.go.id');
            expect(signInGlobalAccountKey(reqIp2)).toBe('acct:admin.user@atrbpn.go.id');
            expect(signInGlobalAccountKey({ ip: '127.0.0.1', body: '{}' } as unknown as Request)).toBeNull();
        });

        it('redacts sensitive isi/internal keys and controlled text in audit_log snapshots (OWASP-08)', () => {
            const cleaned = sanitizeAuditChanges('surat_masuk', {
                before: {
                    id: '30000000-0000-4000-8000-000000000002',
                    sifatSurat: 'Rahasia',
                    nomorSurat: 'R-01/2026',
                    perihal: 'Substansi rahasia negara',
                    linkDokumen: 'https://private.example/doc.pdf',
                    filePath: 'blob:https://store.private.blob.vercel-storage.com/doc.pdf',
                },
                after: {
                    id: '30000000-0000-4000-8000-000000000002',
                    sifatSurat: 'Rahasia',
                    nomorSurat: 'R-01/2026',
                    perihal: 'Substansi rahasia negara revisi',
                    driveFolderId: 'folder-secret-123',
                },
            }) as Record<string, any>;

            expect(cleaned.before.perihal).toBe('[Dirahasiakan]');
            expect(cleaned.after.perihal).toBe('[Dirahasiakan]');
            expect(cleaned.before.nomorSurat).toBe('R-01/2026');
            expect(cleaned.before.linkDokumen).toBeUndefined();
            expect(cleaned.before.filePath).toBeUndefined();
            expect(cleaned.after.driveFolderId).toBeUndefined();
        });

        it('blocks status mass-assignment and unsafe linkDokumen schemes on surat masuk creation (OWASP-09 / OWASP-14)', () => {
            const baseInput = {
                unitKerjaId: 'sesditjen',
                tanggalSurat: '2026-10-01',
                nomorSurat: 'SM-10/2026',
                perihal: 'Permohonan data',
                dari: 'Kanwil BPN',
            };

            const validDefault = createSuratMasukSchema.safeParse(baseInput);
            expect(validDefault.success).toBe(true);
            if (validDefault.success) {
                expect(validDefault.data.status).toBe('belum_dibalas');
            }

            expect(createSuratMasukSchema.safeParse({
                ...baseInput,
                status: 'sudah_dibalas',
            }).success).toBe(false);

            for (const badUrl of [
                'javascript:alert(1)',
                'data:text/html;base64,PHNjcmlwdD4=',
                'file:///etc/passwd',
                'https://user:secret@docs.example.go.id/dokumen.pdf',
            ]) {
                expect(createSuratMasukSchema.safeParse({
                    ...baseInput,
                    linkDokumen: badUrl,
                }).success).toBe(false);
            }

            expect(createSuratMasukSchema.safeParse({
                ...baseInput,
                linkDokumen: 'https://docs.google.com/document/d/example-id',
            }).success).toBe(true);
        });

        it('rejects prototype-chain field lookups and deeply nested JSON in SRIKANDI responses (OWASP-15)', async () => {
            const config = {
                enabled: true,
                ready: true,
                baseUrl: 'https://srikandi.example.go.id',
                syncPath: '/api/v1/sync',
                authHeaderName: 'Authorization',
                authScheme: 'Bearer',
                authToken: 'secret-token-value',
                contractVersion: 'v1',
                timeoutMs: 5000,
                ackField: 'toString',
                ackExpectedValue: '[object Object]',
                remoteIdField: 'id',
                maxAttempts: 3,
                backoffBaseSeconds: 10,
                backoffMaxSeconds: 300,
            } as any;

            const message = {
                id: '70000000-0000-4000-8000-000000000001',
                idempotencyKey: 'simsa:test:0001',
                contractVersion: 'v1',
                eventType: 'surat_masuk.created',
                unitKerjaId: 'sesditjen',
                sourceEntityType: 'surat_masuk',
                sourceEntityId: '30000000-0000-4000-8000-000000000001',
                payload: { ok: true },
                createdAt: new Date(),
            };

            const protoAdapter = new SrikandiHttpAdapter(
                config,
                vi.fn(async () => new globalThis.Response(JSON.stringify({ id: 'REMOTE-1' }), { status: 200 })) as any,
            );
            await expect(protoAdapter.send(message)).rejects.toThrow(SrikandiDeliveryError);

            let deep: Record<string, unknown> = { leaf: true };
            for (let i = 0; i < 20; i += 1) deep = { nested: deep };
            const deepAdapter = new SrikandiHttpAdapter(
                { ...config, ackField: 'ack', ackExpectedValue: 'ok' },
                vi.fn(async () => new globalThis.Response(JSON.stringify(deep), { status: 200 })) as any,
            );
            await expect(deepAdapter.send(message)).rejects.toThrow(SrikandiDeliveryError);
        });
    });
});
