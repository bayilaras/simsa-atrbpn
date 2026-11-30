import { useCallback, useEffect } from 'react';
import { useKonfirmasi } from '@/hooks/use-konfirmasi';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';

const PERMINTAAN_BUANG_ISIAN = Object.freeze({
    judul: 'Buang isian?',
    pesan: 'Isian formulir ini belum disimpan. Bila dialog ditutup, isian tersebut hilang.',
    aksi: 'Buang isian',
    batal: 'Lanjut mengisi',
    berbahaya: true,
});

/**
 * Peringatan isian belum disimpan untuk formulir di dalam dialog.
 *
 * Memakai useUnsavedChanges (pindah rute, tutup/muat ulang tab) dan menambah
 * pertanyaan saat dialog hendak ditutup lewat Batal, Esc, atau klik di luar.
 *
 *   const { tandaiDiubah, bolehTutup, dialogPeringatan } = useIsianDialog({ open });
 *   const handleOpenChange = async (val) => {
 *       if (!val && !(await bolehTutup())) return;
 *       onOpenChange(val);
 *   };
 *   return <>{<Dialog ...>}{dialogPeringatan}</>;
 *
 * Tanda "diubah" hilang sendiri saat dialog tertutup, termasuk sesudah simpan.
 */
export function useIsianDialog({ open }) {
    const { isDirty, setDirty, resetDirty, dialogTinggalkan } = useUnsavedChanges();
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi();

    useEffect(() => {
        if (!open) resetDirty();
    }, [open, resetDirty]);

    const bolehTutup = useCallback(async () => {
        if (isDirty && !(await konfirmasi(PERMINTAAN_BUANG_ISIAN))) return false;
        resetDirty();
        return true;
    }, [isDirty, konfirmasi, resetDirty]);

    return { tandaiDiubah: setDirty, bolehTutup, dialogPeringatan: [dialogTinggalkan, dialogKonfirmasi] };
}

export default useIsianDialog;
