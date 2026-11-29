import { beforeEach, describe, expect, it, vi } from 'vitest';

const resultQueue: any[] = [];
let transactionCommits = 0;
let transactionRollbacks = 0;

const auditMocks = vi.hoisted(() => ({
    logActionOrThrow: vi.fn(),
}));
const terjagaContextMocks = vi.hoisted(() => ({ lockTerjagaContext: vi.fn(), lockTerjagaArchiveContext: vi.fn(), terjagaReportService: {} }));

const mockChain: any = new Proxy({}, {
    get(_target, prop) {
        if (prop === 'then') {
            const value = resultQueue.shift() ?? [];
            return (resolve: (result: any) => void) => resolve(value);
        }
        return (..._args: any[]) => mockChain;
    },
});

const mockDb: any = {
    select: vi.fn(() => mockChain),
    insert: vi.fn(() => mockChain),
    update: vi.fn(() => mockChain),
    delete: vi.fn(() => mockChain),
    transaction: vi.fn(async (callback: (tx: any) => Promise<any>) => {
        try {
            const result = await callback(mockDb);
            transactionCommits += 1;
            return result;
        } catch (error) {
            transactionRollbacks += 1;
            throw error;
        }
    }),
};

vi.mock('../config/database', () => ({ db: mockDb }));
vi.mock('../services/audit-log.service.js', () => ({ default: auditMocks }));
vi.mock('../services/terjaga-report.service', () => terjagaContextMocks);

const { arsipVitalService } = await import('../services/arsip-vital.service.js');
const { arsipTerjagaService } = await import('../services/arsip-terjaga.service.js');

const auditContext = {
    userId: 'user-1',
    userEmail: 'user@example.test',
    ipAddress: '127.0.0.1',
};

describe('Arsip Vital and Arsip Terjaga transactional audit', () => {
    beforeEach(() => {
        resultQueue.length = 0;
        transactionCommits = 0;
        transactionRollbacks = 0;
        vi.clearAllMocks();
        auditMocks.logActionOrThrow.mockResolvedValue(undefined);
    });

    it('rolls back a vital designation when critical audit storage fails', async () => {
        const created = {
            id: 'vital-1',
            arsipId: 'arsip-1',
            unitKerjaId: 'unit-1',
            kategoriVital: 'aset',
        };
        // No existing designation for the archive, then the inserted row.
        resultQueue.push([], [created]);
        auditMocks.logActionOrThrow.mockRejectedValueOnce(new Error('audit unavailable'));

        await expect(arsipVitalService.create({
            arsipId: 'arsip-1',
            unitKerjaId: 'unit-1',
            kategoriVital: 'aset',
            tingkatKekritisan: 'kritis',
        } as any, auditContext)).rejects.toThrow('audit unavailable');

        expect(transactionCommits).toBe(0);
        expect(transactionRollbacks).toBe(1);
        expect(auditMocks.logActionOrThrow).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'create',
                entityType: 'arsip',
                entityId: 'arsip-1',
            }),
            mockDb,
        );
    });

    it('rolls back a terjaga metadata change when critical audit storage fails', async () => {
        const existing = {
            id: 'terjaga-1',
            arsipId: 'arsip-1',
            unitKerjaId: 'unit-1',
            statusPelaporan: 'belum_dilaporkan',
        };
        const updated = {
            ...existing,
            catatan: 'Catatan baru',
        };
        terjagaContextMocks.lockTerjagaContext.mockResolvedValueOnce({ designation: existing });
        resultQueue.push([updated]);
        auditMocks.logActionOrThrow.mockRejectedValueOnce(new Error('audit unavailable'));

        await expect(arsipTerjagaService.update(
            'terjaga-1',
            { catatan: 'Catatan baru' },
            'unit-1',
            auditContext,
        )).rejects.toThrow('audit unavailable');

        expect(transactionCommits).toBe(0);
        expect(transactionRollbacks).toBe(1);
        expect(auditMocks.logActionOrThrow).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'update',
                entityType: 'arsip',
                entityId: 'arsip-1',
            }),
            mockDb,
        );
    });
});
