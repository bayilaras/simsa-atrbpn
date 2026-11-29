import { Readable } from 'node:stream';
import { get as httpGet, type Server } from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    select: vi.fn(),
    accessCheck: vi.fn(),
    accessCheckRead: vi.fn(),
    markGrantUsed: vi.fn(),
    downloadFile: vi.fn(),
    audit: vi.fn(),
    auditLogAction: vi.fn(),
}));

vi.mock('../../config/database.js', () => ({
    db: { select: mocks.select },
}));

vi.mock('../../middlewares/auth.middleware.js', () => ({
    authMiddleware: (req: any, _res: any, next: any) => {
        req.user = {
            id: '10000000-0000-4000-8000-000000000001',
            email: 'reader@example.test',
            role: 'staff',
            unitKerjaId: 'unit-test',
        };
        next();
    },
}));

vi.mock('../../middlewares/validate.middleware.js', () => ({
    validateIdParam: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../../services/record-access.service.js', () => ({
    recordAccessService: {
        check: mocks.accessCheck,
        checkRead: mocks.accessCheckRead,
        markGrantUsed: mocks.markGrantUsed,
    },
}));

vi.mock('../../services/blob-storage.service.js', () => ({
    blobStorageService: { downloadFile: mocks.downloadFile },
}));

vi.mock('../../services/audit-log.service.js', () => ({
    auditLogService: { logActionOrThrow: mocks.audit, logAction: mocks.auditLogAction },
}));

const { default: fileAccessRouter } = await import('../file-access.routes.js');

const app = express();
app.use('/api/files', fileAccessRouter);

const locator = 'https://store.private.blob.vercel-storage.com/surat-masuk/final.pdf';
const generation: string | null = null;
const privateBlobLocator = 'https://store.private.blob.vercel-storage.com/surat/record.pdf';
const attachment = {
    id: '20000000-0000-4000-8000-000000000001',
    entityType: 'surat_masuk',
    entityId: '30000000-0000-4000-8000-000000000001',
    fileName: 'final.pdf',
    fileUrl: locator,
    objectGeneration: generation,
    driveFileId: null,
    storageAccess: 'private',
    sha256: 'a'.repeat(64),
    integrityStatus: 'verified',
    malwareScanStatus: 'clean',
};

function limitedRows(rows: unknown[]) {
    return {
        from: () => ({
            where: () => ({
                limit: async () => rows,
            }),
        }),
    };
}

function unrestrictedRows(rows: unknown[]) {
    return {
        from: () => ({
            where: async () => rows,
        }),
    };
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

async function listen() {
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing test listener');
    return { server, url: `http://127.0.0.1:${address.port}/api/files/attachment/${attachment.id}` };
}

async function closeServer(server: Server) {
    await new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        server.closeAllConnections();
    });
}

describe('authorized private file access', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.accessCheck.mockResolvedValue({
            exists: true,
            allowed: true,
            grantId: null,
        });
        mocks.audit.mockResolvedValue(undefined);
        mocks.downloadFile.mockResolvedValue({
            stream: Readable.from([Buffer.from('%PDF-generation-pinned')]),
            mimeType: 'application/pdf',
            fileName: 'final.pdf',
        });
        mocks.accessCheckRead.mockImplementation((...args: unknown[]) => mocks.accessCheck(...args));
    });

    it('downloads an attachment through its recorded private locator', async () => {
        mocks.select.mockReturnValueOnce(limitedRows([attachment]));

        await request(app)
            .get(`/api/files/attachment/${attachment.id}`)
            .expect(200);

        expect(mocks.downloadFile).toHaveBeenCalledWith(locator, { generation: undefined, abortSignal: expect.any(AbortSignal) });
    });

    it('downloads a surat file through its matching released registration', async () => {
        mocks.select
            .mockReturnValueOnce(limitedRows([{
                filePath: `blob:${locator}`,
                fileName: 'final.pdf',
            }]))
            .mockReturnValueOnce(unrestrictedRows([attachment]));

        await request(app)
            .get(`/api/files/surat_masuk/${attachment.entityId}`)
            .expect(200);

        expect(mocks.downloadFile).toHaveBeenCalledWith(locator, { generation: undefined, abortSignal: expect.any(AbortSignal) });
    });

    it.each([
        ['view', 403],
        ['manage', 403],
        ['download', 200],
    ] as const)('menolak unduhan surat lewat izin mode %s sesuai tanda berkasHanyaTayang', async (grantAccessMode, status) => {
        mocks.select
            .mockReturnValueOnce(limitedRows([{ filePath: `blob:${locator}`, fileName: 'final.pdf' }]))
            .mockReturnValueOnce(unrestrictedRows([attachment]));
        mocks.accessCheckRead.mockResolvedValueOnce({ exists: true, allowed: true, grantId: 'grant-1', grantAccessMode, via: 'owner', rangkaianId: null });
        mocks.markGrantUsed.mockResolvedValue(true);
        await request(app).get(`/api/files/surat_masuk/${attachment.entityId}?download=1`).expect(status);
        expect(mocks.downloadFile).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
    });

    it.each([['not_scanned', 'pending'], ['infected', 'blocked'], ['scan_error', 'blocked']])('retains archive %s quarantine guidance without reading bytes', async (malwareScanStatus, expected) => {
        mocks.select.mockReturnValueOnce(limitedRows([{ ...attachment, entityType: 'arsip', malwareScanStatus }]));
        const response = await request(app).get(`/api/files/attachment/${attachment.id}`).expect(423);
        expect(response.body.scanState).toBe(expected);
        expect(JSON.stringify(response.body)).not.toContain(locator);
        expect(mocks.downloadFile).not.toHaveBeenCalled();
    });

    it.each(['surat_masuk', 'surat_keluar'])('quarantines private Blob %s attachments until the scan releases them', async entityType => {
        for (const [pending, scanState] of [
            [{ malwareScanStatus: 'not_scanned', integrityStatus: 'baseline_recorded' }, 'pending'],
            [{ malwareScanStatus: 'not_required', integrityStatus: 'not_required', sha256: null }, 'pending'],
            [{ malwareScanStatus: 'infected', integrityStatus: 'verified' }, 'blocked'],
        ] as const) {
            mocks.select.mockReturnValueOnce(limitedRows([{ ...attachment, entityType, fileUrl: privateBlobLocator, objectGeneration: null, ...pending }]));
            const response = await request(app).get(`/api/files/attachment/${attachment.id}`).expect(423);
            expect(response.body.scanState).toBe(scanState);
        }
        expect(mocks.downloadFile).not.toHaveBeenCalled();
    });

    it.each(['surat_masuk', 'surat_keluar'])('previews and downloads released private Blob %s attachments', async entityType => {
        for (const download of ['', '?download=1']) {
            mocks.select.mockReturnValueOnce(limitedRows([{ ...attachment, entityType, fileUrl: privateBlobLocator, objectGeneration: null }]));
            mocks.downloadFile.mockResolvedValueOnce({ stream: Readable.from([Buffer.from('%PDF-direct')]), mimeType: 'application/pdf', fileName: 'final.pdf' });
            const response = await request(app).get(`/api/files/attachment/${attachment.id}${download}`).expect(200);
            expect(response.headers['content-disposition']).toMatch(download ? /^attachment;/ : /^inline;/);
            expect(response.headers['cache-control']).toContain('private');
        }
        expect(mocks.downloadFile).toHaveBeenCalledTimes(2);
    });

    it('serves files whose stored name has characters outside Latin-1', async () => {
        // Word puts an en dash in titles; Node refuses such characters in a raw header value.
        const name = 'Surat Edaran – 2026 “final”.pdf';
        const encoded = "filename*=UTF-8''Surat%20Edaran%20%E2%80%93%202026%20%E2%80%9Cfinal%E2%80%9D.pdf";
        mocks.select.mockReturnValueOnce(limitedRows([{ ...attachment, fileName: name }]));
        const response = await request(app).get(`/api/files/attachment/${attachment.id}?download=1`).expect(200);
        expect(response.headers['content-disposition']).toBe(`attachment; filename="Surat Edaran _ 2026 _final_.pdf"; ${encoded}`);

        mocks.select
            .mockReturnValueOnce(limitedRows([{ filePath: `blob:${locator}`, fileName: name }]))
            .mockReturnValueOnce(unrestrictedRows([attachment]));
        const letter = await request(app).get(`/api/files/surat_masuk/${attachment.entityId}`).expect(200);
        expect(letter.headers['content-disposition']).toBe(`inline; filename="Surat Edaran _ 2026 _final_.pdf"; ${encoded}`);
    });

    it('keeps a pending letter attachment private when the record ACL denies access', async () => {
        mocks.select.mockReturnValueOnce(limitedRows([{ ...attachment, fileUrl: privateBlobLocator, objectGeneration: null, malwareScanStatus: 'not_scanned', sha256: null }]));
        mocks.accessCheck.mockResolvedValue({ exists: true, allowed: false });
        const response = await request(app).get(`/api/files/attachment/${attachment.id}`).expect(404);
        expect(response.body).not.toHaveProperty('scanState');
        expect(mocks.downloadFile).not.toHaveBeenCalled();
    });

    it('records the rangkaian path when a participant streams a letter attachment', async () => {
        mocks.select.mockReturnValueOnce(limitedRows([attachment]));
        mocks.accessCheckRead.mockResolvedValueOnce({ exists: true, allowed: true, grantId: null, via: 'peserta', rangkaianId: '50000000-0000-4000-8000-000000000001' });
        await request(app).get(`/api/files/attachment/${attachment.id}`).expect(200);
        expect(mocks.accessCheckRead).toHaveBeenCalledWith(expect.anything(), 'surat_masuk', attachment.entityId);
        expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
            entityId: attachment.id,
            changes: expect.objectContaining({ via: 'peserta', rangkaianId: '50000000-0000-4000-8000-000000000001' }),
        }));
    });

    it('records the rangkaian path for a direct supervised letter stream', async () => {
        mocks.select
            .mockReturnValueOnce(limitedRows([{ filePath: `blob:${locator}`, fileName: 'final.pdf' }]))
            .mockReturnValueOnce(unrestrictedRows([attachment]));
        mocks.accessCheckRead.mockResolvedValueOnce({ exists: true, allowed: true, grantId: null, via: 'pengawas', rangkaianId: null });
        await request(app).get(`/api/files/surat_masuk/${attachment.entityId}`).expect(200);
        expect(mocks.accessCheck).not.toHaveBeenCalled();
        expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
            changes: expect.objectContaining({ via: 'pengawas', rangkaianId: null }),
        }));
    });

    it('keeps archive attachments on the owner-only check', async () => {
        mocks.select.mockReturnValueOnce(limitedRows([{ ...attachment, entityType: 'arsip' }]));
        await request(app).get(`/api/files/attachment/${attachment.id}`).expect(200);
        expect(mocks.accessCheck).toHaveBeenCalledWith(expect.anything(), 'arsip', attachment.entityId);
        expect(mocks.accessCheckRead).not.toHaveBeenCalled();
    });

    it('keeps owner audit payloads free of rangkaian fields', async () => {
        mocks.select.mockReturnValueOnce(limitedRows([attachment]));
        await request(app).get(`/api/files/attachment/${attachment.id}`).expect(200);
        expect(mocks.audit.mock.calls[0][0].changes).not.toHaveProperty('via');
    });

    it('blocks the response with no body or stream when audit fails for a cross-unit read', async () => {
        const stream = Readable.from([Buffer.from('%PDF-cross-unit-must-not-leak')]);
        const destroy = vi.spyOn(stream, 'destroy');
        mocks.select.mockReturnValueOnce(limitedRows([attachment]));
        mocks.accessCheckRead.mockResolvedValueOnce({ exists: true, allowed: true, grantId: null, via: 'peserta', rangkaianId: '50000000-0000-4000-8000-000000000001' });
        mocks.downloadFile.mockResolvedValueOnce({ stream, mimeType: 'application/pdf', fileName: 'final.pdf' });
        mocks.audit.mockRejectedValueOnce(new Error('audit unavailable'));

        const response = await request(app).get(`/api/files/attachment/${attachment.id}`).expect(500);

        expect(response.body).not.toHaveProperty('data');
        // response.body is a raw Buffer here (Content-Type stayed application/pdf,
        // so supertest never parses it as JSON) -- JSON.stringify on a Buffer emits
        // {"type":"Buffer","data":[...]} and can never contain this ASCII substring,
        // making that assertion pass unconditionally. Decode it first so a real leak
        // would actually fail the test.
        expect(Buffer.from(response.body).toString()).not.toContain('%PDF-cross-unit-must-not-leak');
        expect(destroy).toHaveBeenCalledOnce();
        expect(mocks.auditLogAction).not.toHaveBeenCalled();
    });

    it('keeps the private registration guard for the matching surat locator', async () => {
        mocks.select.mockReturnValueOnce(limitedRows([{ filePath: `blob:${privateBlobLocator}`, fileName: 'final.pdf' }]))
            .mockReturnValueOnce(unrestrictedRows([
                { ...attachment, fileUrl: 'https://store.private.blob.vercel-storage.com/surat-masuk/another.pdf', malwareScanStatus: 'not_scanned' },
                { ...attachment, fileUrl: privateBlobLocator, objectGeneration: null, storageAccess: 'public' },
            ]));
        const response = await request(app).get(`/api/files/surat_masuk/${attachment.entityId}`).expect(423);
        expect(response.body.scanState).toBe('blocked');
        expect(mocks.downloadFile).not.toHaveBeenCalled();
    });

    it.each(['surat_masuk', 'surat_keluar'])('does not open the matching legacy %s registration without inspection evidence', async entityType => {
        mocks.select.mockReturnValueOnce(limitedRows([{ filePath: `blob:${privateBlobLocator}`, fileName: 'final.pdf' }]))
            .mockReturnValueOnce(unrestrictedRows([{ ...attachment, entityType, fileUrl: privateBlobLocator, objectGeneration: null, sha256: null, malwareScanStatus: 'not_required', integrityStatus: 'not_required' }]));
        const response = await request(app).get(`/api/files/${entityType}/${attachment.entityId}`).expect(423);
        expect(response.body.scanState).toBe('pending');
        expect(mocks.downloadFile).not.toHaveBeenCalled();
    });

    it.each(['surat_masuk', 'surat_keluar'])('opens the matching %s registration once it is released', async entityType => {
        mocks.select.mockReturnValueOnce(limitedRows([{ filePath: `blob:${privateBlobLocator}`, fileName: 'final.pdf' }]))
            .mockReturnValueOnce(unrestrictedRows([{ ...attachment, entityType, fileUrl: privateBlobLocator, objectGeneration: null }]));
        await request(app).get(`/api/files/${entityType}/${attachment.entityId}`).expect(200);
        expect(mocks.downloadFile).toHaveBeenCalledWith(privateBlobLocator, { generation: undefined, abortSignal: expect.any(AbortSignal) });
    });

    it('does not release an unregistered locator merely because it is in a surat record', async () => {
        mocks.select.mockReturnValueOnce(limitedRows([{ filePath: `blob:${privateBlobLocator}`, fileName: 'final.pdf' }]))
            .mockReturnValueOnce(unrestrictedRows([]));
        await request(app).get(`/api/files/surat_masuk/${attachment.entityId}`).expect(423);
        expect(mocks.downloadFile).not.toHaveBeenCalled();
    });

    it.each(['surat_masuk', 'surat_keluar'])('preserves %s inspection before quarantined bytes can be opened', async entityType => {
        mocks.select.mockReturnValueOnce(limitedRows([{ ...attachment, entityType, malwareScanStatus: 'not_scanned' }]));
        const response = await request(app).get(`/api/files/attachment/${attachment.id}`).expect(423);
        expect(response.body.scanState).toBe('pending');
        expect(mocks.downloadFile).not.toHaveBeenCalled();
    });

    it('fails closed and destroys the provider stream when audit persistence fails', async () => {
        const stream = Readable.from([Buffer.from('%PDF-must-not-leak')]);
        const destroy = vi.spyOn(stream, 'destroy');
        mocks.select.mockReturnValueOnce(limitedRows([attachment]));
        mocks.downloadFile.mockResolvedValueOnce({
            stream,
            mimeType: 'application/pdf',
            fileName: 'final.pdf',
        });
        mocks.audit.mockRejectedValueOnce(new Error('audit unavailable'));

        await request(app)
            .get(`/api/files/attachment/${attachment.id}`)
            .expect(500);

        expect(destroy).toHaveBeenCalledOnce();
    });

    it('aborts an in-flight provider request and destroys its late stream after client disconnect', async () => {
        mocks.select.mockReturnValueOnce(limitedRows([attachment]));
        const started = deferred<{ abortSignal?: AbortSignal }>();
        const pending = deferred<{ stream: Readable; mimeType: string; fileName: string }>();
        const stream = new Readable({ read() {} });
        mocks.downloadFile.mockImplementationOnce((_url, options) => {
            started.resolve(options);
            return pending.promise;
        });
        const { server, url } = await listen();
        const client = httpGet(url);
        client.on('error', () => {});
        try {
            const options = await started.promise;
            const closed = new Promise<void>(resolve => client.once('close', () => resolve()));
            client.destroy();
            await closed;
            await vi.waitFor(() => expect(options.abortSignal?.aborted).toBe(true));
            pending.resolve({ stream, mimeType: 'application/pdf', fileName: 'final.pdf' });
            await vi.waitFor(() => expect(stream.destroyed).toBe(true));
            expect(mocks.audit).not.toHaveBeenCalled();
        } finally {
            pending.resolve({ stream, mimeType: 'application/pdf', fileName: 'final.pdf' });
            stream.destroy();
            client.destroy();
            await closeServer(server);
        }
    });

    it('closes the provider stream when the browser stops an active download', async () => {
        mocks.select.mockReturnValueOnce(limitedRows([attachment]));
        const stream = new Readable({ read() { this.push(Buffer.alloc(64 * 1024, 42)); } });
        mocks.downloadFile.mockResolvedValueOnce({ stream, mimeType: 'application/pdf', fileName: 'final.pdf' });
        const { server, url } = await listen();
        const received = deferred<void>();
        const client = httpGet(url, response => {
            response.on('error', () => {});
            response.once('data', () => {
                response.destroy();
                client.destroy();
                received.resolve();
            });
        });
        client.on('error', () => {});
        try {
            await received.promise;
            await vi.waitFor(() => expect(stream.destroyed).toBe(true));
            expect(mocks.downloadFile.mock.calls[0][1].abortSignal.aborted).toBe(true);
            expect(mocks.audit).toHaveBeenCalledOnce();
        } finally {
            stream.destroy();
            client.destroy();
            await closeServer(server);
        }
    });

    it('destroys the unopened stream if the browser disconnects while audit is pending', async () => {
        mocks.select.mockReturnValueOnce(limitedRows([attachment]));
        const stream = new Readable({ read() { throw new Error('Bytes must not flow before audit'); } });
        mocks.downloadFile.mockResolvedValueOnce({ stream, mimeType: 'application/pdf', fileName: 'final.pdf' });
        const auditStarted = deferred<void>();
        const audited = deferred<void>();
        mocks.audit.mockImplementationOnce(() => { auditStarted.resolve(); return audited.promise; });
        const { server, url } = await listen();
        const client = httpGet(url);
        client.on('error', () => {});
        try {
            await auditStarted.promise;
            client.destroy();
            await vi.waitFor(() => expect(stream.destroyed).toBe(true));
            expect(mocks.downloadFile.mock.calls[0][1].abortSignal.aborted).toBe(true);
            audited.resolve();
        } finally {
            audited.resolve();
            stream.destroy();
            client.destroy();
            await closeServer(server);
        }
    });

    it('streams every byte of a 10 MiB private Blob only after the download grant and audit succeed', async () => {
        const privateLocator = 'https://teststore.private.blob.vercel-storage.com/surat-masuk/final-abc.pdf';
        mocks.select.mockReturnValueOnce(limitedRows([{ ...attachment, fileUrl: privateLocator, objectGeneration: null }]));
        mocks.accessCheck.mockResolvedValueOnce({ exists: true, allowed: true, grantId: 'approved-download', grantAccessMode: 'download' });
        mocks.markGrantUsed.mockResolvedValueOnce(true);
        const payload = Buffer.alloc(10 * 1024 * 1024, 0x61);
        payload.write('%PDF-1.7\n');
        const stream = Readable.from((function* () {
            for (let offset = 0; offset < payload.length; offset += 64 * 1024) yield payload.subarray(offset, offset + 64 * 1024);
        })());
        mocks.downloadFile.mockResolvedValueOnce({ stream, mimeType: 'application/pdf', fileName: 'final.pdf' });
        const auditStarted = deferred<void>();
        const audited = deferred<void>();
        mocks.audit.mockImplementationOnce(() => { auditStarted.resolve(); return audited.promise; });
        const chunks: Buffer[] = [];
        const { server, url } = await listen();
        let gotResponse = false;
        let responseStatus: number | undefined;
        let cacheControl: string | undefined;
        let disposition: string | undefined;
        const complete = deferred<void>();
        const client = httpGet(`${url}?download=1`, response => {
            gotResponse = true;
            responseStatus = response.statusCode;
            cacheControl = response.headers['cache-control'];
            disposition = response.headers['content-disposition'];
            response.on('data', chunk => chunks.push(chunk));
            response.on('end', () => complete.resolve());
        });
        client.on('error', () => {});
        try {
            await auditStarted.promise;
            expect(gotResponse).toBe(false);
            expect(chunks).toHaveLength(0);
            audited.resolve();
            await complete.promise;
            expect(responseStatus).toBe(200);
            expect(cacheControl).toContain('no-store');
            expect(disposition).toMatch(/^attachment;/);
            const actual = Buffer.concat(chunks);
            expect(actual.length).toBe(10 * 1024 * 1024);
            expect(createHash('sha256').update(actual).digest('hex')).toBe(createHash('sha256').update(payload).digest('hex'));
            expect(mocks.markGrantUsed).toHaveBeenCalledWith('approved-download');
            expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'download', entityId: attachment.id }));
        } finally {
            audited.resolve();
            stream.destroy();
            client.destroy();
            await closeServer(server);
        }
    });
});
