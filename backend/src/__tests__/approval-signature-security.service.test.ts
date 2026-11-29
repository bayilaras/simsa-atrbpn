import { beforeEach, describe, expect, it, vi } from 'vitest';

const resultQueue: any[] = [];
const emailMocks = vi.hoisted(() => ({
    sendApprovalNotification: vi.fn(),
}));
function enqueue(...results: any[]) {
    resultQueue.push(...results);
}

const mockChain: any = new Proxy({}, {
    get(_target, prop) {
        if (prop === 'then') {
            const value = resultQueue.shift() ?? [];
            return (resolve: any) => resolve(value);
        }
        return (..._args: any[]) => mockChain;
    },
});

const mockDb: any = {
    select: vi.fn(() => mockChain),
    insert: vi.fn(() => mockChain),
    update: vi.fn(() => mockChain),
    delete: vi.fn(() => mockChain),
    execute: vi.fn().mockResolvedValue([]),
    transaction: vi.fn(async (callback: any) => callback(mockDb)),
};

vi.mock('../config/database.js', () => ({ db: mockDb }));
const hookMocks = vi.hoisted(() => ({
    afterSuratKeluarChanged: vi.fn(async () => undefined),
}));
vi.mock('../services/rangkaian/tindak-lanjut.hook.js', () => hookMocks);
vi.mock('../services/email.service.js', () => ({
    emailService: emailMocks,
}));
vi.mock('../utils/logger.js', () => ({
    createLogger: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));
// Gerbang baca penyetuju diuji dengan basis data nyata di
// approval-atas-nama-massal.integration.test.ts; di sini selalu lolos.
const readMocks = vi.hoisted(() => ({
    checkRead: vi.fn(async () => ({ exists: true, allowed: true, masked: false })),
    checkMany: vi.fn(async (_user: unknown, refs: Array<{ type: string; id: string }>) => new Map(
        refs.map(ref => [`${ref.type}:${ref.id.toLowerCase()}`, { exists: true, allowed: ref.id !== 'surat-rahasia', masked: false }]),
    )),
}));
vi.mock('../services/record-access.service.js', async (importOriginal) => {
    const actual: any = await importOriginal();
    return {
        ...actual,
        recordAccessService: { ...actual.recordAccessService, checkRead: readMocks.checkRead, checkMany: readMocks.checkMany },
    };
});

const { ApprovalService, buildApprovalReviewUrl } = await import('../services/approval.service.js');

const staff = {
    id: 'staff-1',
    role: 'staff',
    unitKerjaId: 'unit-a',
    isActive: true,
};
const adminDirjen = {
    id: 'admin-1',
    role: 'admin_dirjen',
    unitKerjaId: null,
    isActive: true,
};
const unitAdmin = {
    id: 'super-unit-a',
    role: 'super_admin',
    unitKerjaId: 'unit-a',
    isActive: true,
};

describe('approval service security', () => {
    let approvalService: InstanceType<typeof ApprovalService>;

    beforeEach(() => {
        vi.clearAllMocks();
        resultQueue.length = 0;
        approvalService = new ApprovalService();
        emailMocks.sendApprovalNotification.mockResolvedValue({ sent: true, status: 'sent' });
    });

    it('builds approval links only from the configured frontend origin', () => {
        expect(buildApprovalReviewUrl(
            'https://simsa.example.test/',
            '550e8400-e29b-41d4-a716-446655440001',
        )).toBe(
            'https://simsa.example.test/surat/keluar/550e8400-e29b-41d4-a716-446655440001',
        );
        expect(() => buildApprovalReviewUrl('javascript:alert(1)', 'surat-1'))
            .toThrow('HTTP(S)');
        expect(() => buildApprovalReviewUrl('https://simsa.example.test/subpath', 'surat-1'))
            .toThrow('without credentials, path');
    });

    it('sends approval email only after the target user explicitly opts in', async () => {
        const surat = { id: 'surat-1', nomorSurat: 'SK-1' };
        const target = { id: 'approver-1', email: 'approver@example.test' };
        const requester = { id: 'requester-1', name: 'Pemohon' };

        enqueue([surat], [target], [requester], []);
        await (approvalService as any).sendNotification(surat.id, target.id, requester.id);
        expect(emailMocks.sendApprovalNotification).not.toHaveBeenCalled();

        enqueue([surat], [target], [requester], [{ emailNotifications: true }]);
        await (approvalService as any).sendNotification(surat.id, target.id, requester.id);
        expect(emailMocks.sendApprovalNotification).toHaveBeenCalledTimes(1);
    });

    it('waits for post-commit notification work before submit and approve return', async () => {
        let releaseSubmit!: () => void;
        const submitGate = new Promise<void>((resolve) => { releaseSubmit = resolve; });
        const notify = vi.spyOn(approvalService as any, 'sendNotification')
            .mockReturnValueOnce(submitGate);
        mockDb.transaction.mockResolvedValueOnce({
            request: { id: 'request-submit' },
            notifyUserId: 'approver-1',
        });

        let submitSettled = false;
        const submitPromise = approvalService.submit(
            'surat-1', unitAdmin, 'approver-1', 'unit-a',
        ).then((result) => {
            submitSettled = true;
            return result;
        });
        await Promise.resolve();
        expect(submitSettled).toBe(false);
        releaseSubmit();
        await expect(submitPromise).resolves.toMatchObject({ id: 'request-submit' });

        let releaseApproval!: () => void;
        const approvalGate = new Promise<void>((resolve) => { releaseApproval = resolve; });
        notify.mockReturnValueOnce(approvalGate);
        mockDb.transaction.mockResolvedValueOnce({
            notifyUserId: 'approver-2',
            requesterId: 'requester-1',
        });

        let approvalSettled = false;
        const approvalPromise = approvalService.approve(
            'surat-1', unitAdmin, 'unit-a', undefined, 'approver-2',
        ).then((result) => {
            approvalSettled = true;
            return result;
        });
        await Promise.resolve();
        expect(approvalSettled).toBe(false);
        releaseApproval();
        await expect(approvalPromise).resolves.toEqual({ success: true });
        expect(notify).toHaveBeenCalledTimes(2);
    });

    it('fails closed when submit cannot find the surat in the caller unit scope', async () => {
        enqueue(
            [
                staff,
                { id: 'admin-2', role: 'super_admin', unitKerjaId: null, isActive: true },
            ],
            [],
        );

        await expect(approvalService.submit(
            'surat-foreign',
            staff,
            'admin-2',
            'unit-a',
        )).rejects.toThrow('Surat keluar tidak ditemukan');

        expect(mockDb.insert).not.toHaveBeenCalled();
        expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('allows only the source owner to submit a surat', async () => {
        enqueue(
            [
                unitAdmin,
                { id: 'admin-2', role: 'super_admin', unitKerjaId: null, isActive: true },
            ],
            [{
                id: 'surat-1',
                unitKerjaId: 'unit-a',
                createdBy: 'different-owner',
                approvalStatus: 'draft',
                isArchived: false,
                isDeleted: false,
                isSigned: false,
            }],
        );

        await expect(approvalService.submit(
            'surat-1',
            unitAdmin,
            'admin-2',
            'unit-a',
        )).rejects.toThrow('Hanya pembuat surat');

        expect(mockDb.insert).not.toHaveBeenCalled();
        expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('blocks read-only staff from submitting even when they own the surat', async () => {
        enqueue(
            [
                staff,
                { id: 'admin-2', role: 'super_admin', unitKerjaId: null, isActive: true },
            ],
            [{
                id: 'surat-1',
                unitKerjaId: 'unit-a',
                createdBy: staff.id,
                approvalStatus: 'draft',
                isArchived: false,
                isDeleted: false,
                isSigned: false,
            }],
        );

        await expect(approvalService.submit(
            'surat-1',
            staff,
            'admin-2',
            'unit-a',
        )).rejects.toThrow('tidak memiliki kewenangan mengajukan');

        expect(mockDb.insert).not.toHaveBeenCalled();
        expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('lists only active eligible approvers and excludes the maker', async () => {
        enqueue(
            [{
                id: 'surat-1',
                unitKerjaId: 'unit-a',
                createdBy: unitAdmin.id,
                approvalStatus: 'draft',
            }],
            [
                { id: unitAdmin.id, name: 'Maker', role: 'super_admin', isActive: true },
                { id: 'super-2', name: 'Reviewer', role: 'super_admin', isActive: true },
                { id: 'unit-approver', name: 'Unit reviewer', role: 'admin_unit', unitKerjaId: 'unit-a', isActive: true },
                { id: 'other-unit-approver', name: 'Other unit', role: 'admin_unit', unitKerjaId: 'unit-b', isActive: true },
            ],
        );

        await expect(approvalService.listEligibleApprovers(
            'surat-1', unitAdmin, 'unit-a',
        )).resolves.toEqual([
            expect.objectContaining({ id: 'super-2', name: 'Reviewer' }),
            expect.objectContaining({ id: 'unit-approver', name: 'Unit reviewer' }),
        ]);
    });

    it('returns only pending steps assigned to the authenticated actor', async () => {
        enqueue([
            { suratId: 'surat-1', requestId: 'request-1', nomorSurat: 'ND-1', perihal: 'Terbaca' },
            { suratId: 'surat-rahasia', requestId: 'request-2', nomorSurat: 'ND-2', perihal: 'Tidak terbaca' },
        ]);

        await expect(approvalService.getPending(adminDirjen)).resolves.toEqual([
            { suratId: 'surat-1', requestId: 'request-1', nomorSurat: 'ND-1', perihal: 'Terbaca', masked: false },
            { suratId: 'surat-rahasia', requestId: 'request-2', nomorSurat: null, perihal: null, masked: true },
        ]);
        expect(readMocks.checkMany).toHaveBeenCalledWith(adminDirjen, [
            { type: 'surat_keluar', id: 'surat-1' }, { type: 'surat_keluar', id: 'surat-rahasia' },
        ]);
        await expect(approvalService.getPending(staff)).rejects.toThrow('tidak memiliki kewenangan');
    });

    it('rejects a staff user selected as approver even in the same unit', async () => {
        enqueue(
            [
                unitAdmin,
                { id: 'staff-approver', role: 'staff', unitKerjaId: 'unit-a', isActive: true },
            ],
            [{
                id: 'surat-1',
                unitKerjaId: 'unit-a',
                createdBy: unitAdmin.id,
                approvalStatus: 'draft',
                isArchived: false,
                isDeleted: false,
                isSigned: false,
            }],
        );

        await expect(approvalService.submit(
            'surat-1',
            unitAdmin,
            'staff-approver',
            'unit-a',
        )).rejects.toThrow('Penyetuju harus administrator aktif');

        expect(mockDb.insert).not.toHaveBeenCalled();
        expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('uses the transaction-fresh actor mandate instead of the middleware snapshot', async () => {
        enqueue(
            [
                { ...unitAdmin, role: 'staff' },
                { id: 'admin-2', role: 'super_admin', unitKerjaId: null, isActive: true },
            ],
            [{
                id: 'surat-1',
                unitKerjaId: 'unit-a',
                createdBy: unitAdmin.id,
                approvalStatus: 'draft',
                isArchived: false,
                isDeleted: false,
                isSigned: false,
            }],
        );

        await expect(approvalService.submit(
            'surat-1',
            unitAdmin,
            'admin-2',
            null,
        )).rejects.toThrow('tidak memiliki kewenangan mengajukan');

        expect(mockDb.execute).toHaveBeenCalledOnce();
        expect(mockDb.execute.mock.invocationCallOrder[0])
            .toBeLessThan(mockDb.select.mock.invocationCallOrder[0]);
        expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('revalidates approve and reject actors while the shared mandate gate is held', async () => {
        const staleStaff = { ...adminDirjen, role: 'staff' };
        const surat = {
            id: 'surat-1',
            unitKerjaId: 'ditjen',
            approvalStatus: 'pending',
            currentApproverId: adminDirjen.id,
            isArchived: false,
            isDeleted: false,
            isSigned: false,
        };

        enqueue([staleStaff], [surat]);
        await expect(approvalService.approve('surat-1', adminDirjen, 'ditjen'))
            .rejects.toThrow('Hanya pejabat administrator');

        enqueue([{ ...adminDirjen, isActive: false }]);
        await expect(approvalService.reject('surat-1', adminDirjen, 'ditjen', 'Tidak sesuai'))
            .rejects.toThrow('mandat persetujuan telah dicabut');

        expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('rejects self-forwarding before opening a transaction or taking a user lock', async () => {
        await expect(approvalService.approve(
            'surat-1',
            adminDirjen,
            'ditjen',
            undefined,
            adminDirjen.id,
        )).rejects.toThrow('berbeda dari penyetuju saat ini');

        expect(mockDb.transaction).not.toHaveBeenCalled();
        expect(mockDb.execute).not.toHaveBeenCalled();
        expect(mockDb.select).not.toHaveBeenCalled();
    });

    it('blocks staff and out-of-unit administrators from approval actions', async () => {
        enqueue(
            [staff],
            [{
                id: 'surat-1',
                unitKerjaId: 'unit-a',
                approvalStatus: 'pending',
                currentApproverId: staff.id,
                isArchived: false,
                isDeleted: false,
                isSigned: false,
            }],
        );
        await expect(approvalService.approve('surat-1', staff, 'unit-a'))
            .rejects.toThrow('Hanya pejabat administrator');

        enqueue(
            [adminDirjen],
            [{
                id: 'surat-2',
                unitKerjaId: 'unit-b',
                approvalStatus: 'pending',
                currentApproverId: adminDirjen.id,
                isArchived: false,
                isDeleted: false,
                isSigned: false,
            }],
        );
        await expect(approvalService.reject('surat-2', adminDirjen, null, 'Tidak sesuai'))
            .rejects.toThrow('unit kerja yang dimandatkan');

        expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('fails closed when a conditional approval step update loses a race', async () => {
        enqueue(
            [adminDirjen],
            [{
                id: 'surat-1',
                unitKerjaId: 'ditjen',
                approvalStatus: 'pending',
                currentApproverId: adminDirjen.id,
                isArchived: false,
                isDeleted: false,
                isSigned: false,
            }],
            [{
                id: 'request-1',
                requesterId: 'requester-1',
                currentStepOrder: 1,
                status: 'pending',
            }],
            [{
                id: 'step-1',
                approverId: adminDirjen.id,
                status: 'pending',
            }],
            [],
        );

        await expect(approvalService.approve('surat-1', adminDirjen, 'ditjen'))
            .rejects.toThrow('Langkah persetujuan telah diproses');

        expect(mockDb.insert).not.toHaveBeenCalled();
    });

    describe('status turunan rangkaian (Task 12)', () => {
        const suratPending = {
            id: 'surat-1',
            unitKerjaId: 'ditjen',
            approvalStatus: 'pending',
            currentApproverId: adminDirjen.id,
            isArchived: false,
            isDeleted: false,
            isSigned: false,
        };
        const requestPending = { id: 'request-1', requesterId: 'requester-1', currentStepOrder: 1, status: 'pending' };
        const stepPending = { id: 'step-1', approverId: adminDirjen.id, status: 'pending' };
        const antreanSampaiSurat = () => enqueue(
            [adminDirjen], [suratPending], [requestPending], [stepPending],
            [{ id: 'step-1' }], [{ id: 'request-1' }], [{ id: 'surat-1' }],
        );

        it('persetujuan final memanggil hook di transaksi yang sama setelah status surat diperbarui', async () => {
            antreanSampaiSurat();
            await expect(approvalService.approve('surat-1', adminDirjen, 'ditjen')).resolves.toEqual({ success: true });
            expect(hookMocks.afterSuratKeluarChanged).toHaveBeenCalledTimes(1);
            expect(hookMocks.afterSuratKeluarChanged).toHaveBeenCalledWith(mockDb, 'surat-1', { userId: adminDirjen.id });
            const hookOrder = hookMocks.afterSuratKeluarChanged.mock.invocationCallOrder[0];
            const lastUpdate = mockDb.update.mock.invocationCallOrder.at(-1)!;
            expect(hookOrder).toBeGreaterThan(lastUpdate);
        });

        it('meneruskan ke penyetuju berikutnya tidak memicu hook (surat belum disetujui)', async () => {
            vi.spyOn(approvalService as any, 'sendNotification').mockResolvedValueOnce(undefined);
            const nextApprover = { id: 'admin-2', role: 'admin_dirjen', unitKerjaId: null, isActive: true };
            enqueue(
                [adminDirjen, nextApprover], [suratPending], [requestPending], [stepPending],
                [{ id: 'step-1' }], [], [{ id: 'request-1' }], [{ id: 'surat-1' }],
            );
            await expect(approvalService.approve('surat-1', adminDirjen, 'ditjen', undefined, 'admin-2'))
                .resolves.toEqual({ success: true });
            expect(hookMocks.afterSuratKeluarChanged).not.toHaveBeenCalled();
        });

        it('penolakan memanggil hook di transaksi yang sama', async () => {
            enqueue(
                [adminDirjen], [suratPending], [requestPending], [stepPending],
                [{ id: 'step-1' }], [{ id: 'request-1' }], [{ id: 'surat-1' }],
            );
            await expect(approvalService.reject('surat-1', adminDirjen, 'ditjen', 'Tidak sesuai'))
                .resolves.toEqual({ success: true });
            expect(hookMocks.afterSuratKeluarChanged).toHaveBeenCalledTimes(1);
            expect(hookMocks.afterSuratKeluarChanged).toHaveBeenCalledWith(mockDb, 'surat-1', { userId: adminDirjen.id });
        });

        it('hook tidak dipanggil bila pembaruan bersyarat surat kalah balapan', async () => {
            enqueue(
                [adminDirjen], [suratPending], [requestPending], [stepPending],
                [{ id: 'step-1' }], [{ id: 'request-1' }], [],
            );
            await expect(approvalService.approve('surat-1', adminDirjen, 'ditjen'))
                .rejects.toThrow('Status surat telah berubah.');
            expect(hookMocks.afterSuratKeluarChanged).not.toHaveBeenCalled();
        });

        it.each(['approve', 'reject'] as const)('%s mengulang transaksi sekali setelah deadlock (C-4)', async (aksi) => {
            mockDb.transaction.mockRejectedValueOnce(Object.assign(new Error('Failed query'), { cause: { code: '40P01' } }));
            antreanSampaiSurat();
            const hasil = aksi === 'approve'
                ? approvalService.approve('surat-1', adminDirjen, 'ditjen')
                : approvalService.reject('surat-1', adminDirjen, 'ditjen', 'Tidak sesuai');
            await expect(hasil).resolves.toEqual({ success: true });
            expect(mockDb.transaction).toHaveBeenCalledTimes(2);
            expect(hookMocks.afterSuratKeluarChanged).toHaveBeenCalledTimes(1);
        });
    });
});
