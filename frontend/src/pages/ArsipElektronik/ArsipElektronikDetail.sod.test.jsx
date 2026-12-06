import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    user: { id: 'admin-2', role: 'admin_unit', unitKerjaId: 'sesditjen' },
    capabilities: { advancedArchiveWorkflows: true },
}));

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: state.capabilities }) }));
vi.mock('@/components/arsip-elektronik/PreservationHistory', () => ({ default: () => <div>Riwayat Preservasi</div> }));
vi.mock('@/components/arsip-elektronik/PreservationActionForm', () => ({ default: () => <div>Form Preservasi</div> }));

import ArsipElektronikDetail from './ArsipElektronikDetail';

const BASE_ITEM = {
    id: 'ae-1',
    registrationCode: 'AE-2026-001',
    formatFile: 'PDF/A',
    ukuranFile: 204800,
    resolusiDPI: 300,
    jumlahHalaman: 12,
    mediaAsal: 'Kertas',
    mediaTujuan: 'PDF/A',
    versiDokumen: 1,
    sourceType: 'scan',
    colorDepth: 24,
    qcStatus: 'passed',
    hashSHA256: 'a'.repeat(64),
    statusVerifikasi: 'pending',
    didigitalisasiOleh: 'admin-1',
};

describe('ArsipElektronikDetail Separation of Duties & QC Gate', () => {
    beforeEach(() => {
        state.user = { id: 'admin-2', role: 'admin_unit', unitKerjaId: 'sesditjen' };
    });
    afterEach(cleanup);

    it('menampilkan peringatan Pemisahan Tugas dan menyembunyikan tombol verifikasi bila pemakai adalah petugas digitalisasi sendiri', () => {
        state.user = { id: 'admin-1', role: 'admin_unit', unitKerjaId: 'sesditjen' };
        const onVerify = vi.fn();

        render(
            <ArsipElektronikDetail
                open
                onOpenChange={vi.fn()}
                selectedItem={BASE_ITEM}
                verifyNote=""
                setVerifyNote={vi.fn()}
                onVerify={onVerify}
            />,
        );

        expect(screen.getByText(/Pemisahan tugas: pemeriksa verifikasi wajib berbeda/i)).toBeVisible();
        expect(screen.getByText(BASE_ITEM.hashSHA256)).toBeVisible();
        expect(screen.queryByRole('button', { name: /Verifikasi/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Tolak/i })).not.toBeInTheDocument();
    });

    it('menonaktifkan tombol Verifikasi saat qcStatus bukan passed, lalu mengaktifkan & memanggil onVerify saat passed', () => {
        const onVerify = vi.fn();
        const setVerifyNote = vi.fn();

        const { rerender } = render(
            <ArsipElektronikDetail
                open
                onOpenChange={vi.fn()}
                selectedItem={{ ...BASE_ITEM, qcStatus: 'pending' }}
                verifyNote=""
                setVerifyNote={setVerifyNote}
                onVerify={onVerify}
            />,
        );

        expect(screen.getByRole('button', { name: /Verifikasi/i })).toBeDisabled();
        expect(screen.getByRole('button', { name: /Tolak/i })).toBeEnabled();

        rerender(
            <ArsipElektronikDetail
                open
                onOpenChange={vi.fn()}
                selectedItem={{ ...BASE_ITEM, qcStatus: 'passed' }}
                verifyNote="Lolos kendali mutu"
                setVerifyNote={setVerifyNote}
                onVerify={onVerify}
            />,
        );

        const verifyBtn = screen.getByRole('button', { name: /Verifikasi/i });
        expect(verifyBtn).toBeEnabled();
        fireEvent.click(verifyBtn);
        expect(onVerify).toHaveBeenCalledWith('verified');

        fireEvent.click(screen.getByRole('button', { name: /Tolak/i }));
        expect(onVerify).toHaveBeenCalledWith('rejected');
    });
});
