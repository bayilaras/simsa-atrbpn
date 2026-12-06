import { PETUNJUK_LAMPIRAN_MENYUSUL_KELUAR, buildSuratFormPayload, linkDokumenError } from '@/lib/surat-form-payload';
import { buildSuratArchiveSelection, readSuratArchiveSelection, selectedSuratArchiveRules, validateSuratArchiveSelection } from '@/lib/surat-archive-selection';
import { archiveUploadError } from '@/lib/archive-upload';
import { BATAS_ISIAN_SURAT_KELUAR, galatPanjangIsian, PESAN_UNGGAH_DIBATALKAN, unggahDibatalkan } from '@/lib/periksa-isian-surat';
import { JENIS_NASKAH_DINAS } from '@/lib/jenis-naskah';
import { useCallback, useState, useRef, useEffect } from 'react';
import { Link, useNavigate, useParams, useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAppConfig } from '@/context/app-config-context';
import { useToast } from '@/hooks/use-toast';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { suratKeluarService } from '@/services/surat-keluar.service';
import { suratMasukService } from '@/services/surat-masuk.service';
import { rekamanPerluPersetujuan } from '@/lib/akses-rekaman';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { useDrafIsian } from '@/hooks/use-draf-isian';
import { useKonfirmasi } from '@/hooks/use-konfirmasi';
import { DialogKonfirmasi } from '@/components/DialogKonfirmasi';
import { IsianDariPdf } from '@/components/surat/IsianDariPdf';
import { useIsianDariPdf } from '@/hooks/use-isian-dari-pdf';
import { PETA_ISIAN_SURAT_KELUAR } from '@/lib/isian-dari-pdf';
import { permintaanPulihkanDraf } from '@/lib/draf-isian';
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope';
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope';
import { buildOutgoingNumberingPayload } from '@/lib/surat-numbering';
import { toTindakLanjutPayload } from '@/lib/tindak-lanjut';
import { adaKelasTersembunyi, bolehMemilihKelas, saringOpsiKelas } from '@/lib/kelas-keamanan';
import {
    PESAN_TAHUN_DI_LUAR_RENTANG, galatNomorUrut,
    konfirmasiNomorJauh, nomorJauhDiAtas, nomorUrutDiketik, tahunDiLuarRentang, tahunUrutanBaru,
} from '@/lib/surat-nomor-urut';
import { dataSudahBerubah, versiDimuat } from '@/lib/data-sudah-berubah';
import { useLacakSearch } from '@/hooks/use-lacak-search';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { IndikatorGulir } from '@/components/surat/KerangkaFormulirSurat';
import { AlertHasilFormulirSurat, BilahSimpanSurat } from '@/components/surat/BilahSimpanSurat';
import { LampiranDokumenSection } from '@/components/surat/LampiranDokumenSection';
import {
    IdentitasSuratKeluarSection,
    TujuanKlasifikasiSuratKeluarSection,
} from '@/components/surat-keluar/FormulirSuratKeluarSections';
import { gantiPesanPeramban } from '@/lib/pesan-peramban';
import { Alert, AlertDescription } from '@/components/ui/alert';
import GagalMuatSurat from '@/components/GagalMuatSurat';
import { AlertCircle, ChevronLeft, Clock, Loader2, Send } from 'lucide-react';

const KLASIFIKASI_KEAMANAN_OPTIONS = [
    { value: 'biasa', label: 'Biasa / Terbuka' },
    { value: 'terbatas', label: 'Terbatas' },
    { value: 'rahasia', label: 'Rahasia' },
    { value: 'sangat_rahasia', label: 'Sangat Rahasia' },
];

function bacaRujukanDariNavigasi(state, isEditMode) {
    if (isEditMode || !state) return null;
    const tindakLanjut = state.tindakLanjut ?? (state.replyTo ? {
        jenis: 'surat_masuk', suratId: state.replyTo.id, nomorSurat: state.replyTo.nomorSurat,
        perihal: state.replyTo.perihal, jenisRelasi: 'balasan', terkunci: true,
    } : null);
    if (!tindakLanjut) return null;
    const preset = state.preset ?? (state.replyTo ? { perihal: `Balasan: ${state.replyTo.perihal || ''}`, kepada: state.replyTo.dari || '' } : {});
    return { tindakLanjut, preset };
}

export default function TambahSuratKeluar({ mode: modeProp } = {}) {
    const { id } = useParams();
    const isEditMode = Boolean(id);
    const { user } = useAuth();
    const { capabilities } = useAppConfig();
    const { toast } = useToast();
    const reducedMotion = useReducedMotion();
    const filesEnabled = capabilities.letterFileUploads ?? capabilities.fileUploads;
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams] = useSearchParams();
    const mode = modeProp === 'inisiatif' ? 'inisiatif' : undefined;
    const naskahDariQuery = mode === 'inisiatif' && JENIS_NASKAH_DINAS.includes(searchParams.get('naskah') || '')
        ? searchParams.get('naskah') : '';
    const fileInputRef = useRef(null);
    const errorRef = useRef(null);
    const saveLockedRef = useRef(false);
    const navigationTimerRef = useRef(null);
    const mountedRef = useRef(true);
    const menungguKonfirmasiRef = useRef(false);

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [gagalMuat, setGagalMuat] = useState(false);
    const [error, setError] = useState(null);
    const [fieldErrors, setFieldErrors] = useState({});
    const [success, setSuccess] = useState(false);
    const saveLocked = isSubmitting || success;
    const [selectedFile, setSelectedFile] = useState(null);
    const [kemajuanUnggah, setKemajuanUnggah] = useState(null);
    const pembatalUnggahRef = useRef(null);
    const [unggahBisaDibatalkan, setUnggahBisaDibatalkan] = useState(false);
    const [existingFile, setExistingFile] = useState(null);
    const isiDariPdfAktif = !isEditMode && Boolean(filesEnabled) && capabilities.letterPdfPrefill === true;
    const isianPdf = useIsianDariPdf({ aktif: isiDariPdfAktif, berkas: selectedFile });
    const [recordUnitKerjaId, setRecordUnitKerjaId] = useState('');
    const [numberPreview, setNumberPreview] = useState(null);
    const [editLocked, setEditLocked] = useState(false);
    const [kelasTersimpan, setKelasTersimpan] = useState(null);
    const [dimuat, setDimuat] = useState(null);
    const [konflikVersi, setKonflikVersi] = useState(false);
    const unitScope = useRequiredUnitKerjaScope(user, {
        fixedUnitKerjaId: isEditMode ? recordUnitKerjaId : '',
    });
    const resolvedUnitKerjaId = isEditMode ? recordUnitKerjaId : unitScope.unitKerjaId;
    const rujukanAwal = bacaRujukanDariNavigasi(location.state, isEditMode);
    const { simpanDraf, simpanSekarang, bacaDraf, hapusDraf, tandaiDipulihkan, status: statusDraf } = useDrafIsian({
        userId: user?.id, formulir: mode === 'inisiatif' ? 'surat-keluar-inisiatif' : 'surat-keluar', idRekod: id,
    });
    const { isDirty, setDirty, resetDirty, dialogTinggalkan } = useUnsavedChanges({
        onTinggalkan: hapusDraf,
        initialDirty: Boolean(rujukanAwal),
    });
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi();
    const [tawaranDraf, setTawaranDraf] = useState(() => (isEditMode ? null : bacaDraf()));

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            clearTimeout(navigationTimerRef.current);
            pembatalUnggahRef.current?.abort();
        };
    }, []);

    useEffect(() => {
        if (!error || isLoading) return;
        errorRef.current?.focus();
        errorRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }, [error, fieldErrors, isLoading, reducedMotion]);

    const [referensi, setReferensi] = useState(() => rujukanAwal?.tindakLanjut ?? null);

    const [formData, setFormData] = useState(() => ({
        naskahDinas: naskahDariQuery,
        sifatSurat: 'biasa',
        nomorSurat: '',
        tanggalSurat: '',
        noUrut: '',
        perihal: '',
        kepada: '',
        klasifikasiFasilitatif: '',
        klasifikasiFasilitatifKode: '',
        klasifikasiSubstantif: '',
        klasifikasiSubstantifKode: '',
        ...readSuratArchiveSelection(),
        klasifikasiKeamanan: 'biasa',
        linkDokumen: '',
        balasanUntuk: null,
        ...(rujukanAwal?.preset ?? {}),
    }));
    const [prevLocationState, setPrevLocationState] = useState(location.state);
    if (prevLocationState !== location.state) {
        setPrevLocationState(location.state);
        const rujukanBaru = bacaRujukanDariNavigasi(location.state, isEditMode);
        if (rujukanBaru) {
            setReferensi(rujukanBaru.tindakLanjut);
            setFormData(prev => ({ ...prev, ...rujukanBaru.preset }));
            setDirty();
        }
    }
    const archiveRules = selectedSuratArchiveRules(formData);

    const opsiKelas = saringOpsiKelas(KLASIFIKASI_KEAMANAN_OPTIONS, user?.role, isEditMode ? kelasTersimpan : undefined);
    const kelasDibatasi = adaKelasTersembunyi(KLASIFIKASI_KEAMANAN_OPTIONS, user?.role);
    const kelasDiganti = !isEditMode && Boolean(formData.klasifikasiKeamanan) && opsiKelas.length > 0
        && !bolehMemilihKelas(user?.role, formData.klasifikasiKeamanan);
    const klasifikasiKeamanan = kelasDiganti ? opsiKelas[0].value : formData.klasifikasiKeamanan;
    const kelasDipertahankan = isEditMode && Boolean(kelasTersimpan) && !bolehMemilihKelas(user?.role, kelasTersimpan);
    const labelKelas = (value) => KLASIFIKASI_KEAMANAN_OPTIONS.find(opt => opt.value === value)?.label ?? value;

    const fetchSuratData = useCallback(async () => {
        setIsLoading(true);
        setGagalMuat(false);
        try {
            const data = await suratKeluarService.getById(id);
            if (data.aksesMelalui && data.aksesMelalui !== 'owner') {
                toast({
                    title: 'Tidak dapat diubah',
                    description: 'Surat ini hanya dapat dilihat, tidak dapat diubah.',
                    variant: 'destructive',
                });
                navigate(`/surat/keluar/${id}`);
                return;
            }
            if (!['draft', 'rejected'].includes(data.approvalStatus || 'draft')) {
                setEditLocked(true);
                return;
            }
            if (Array.isArray(data.aksiDiizinkan) && !data.aksiDiizinkan.includes('edit')) {
                toast({
                    title: 'Tidak dapat diubah',
                    description: 'Surat ini tidak dapat diubah dari unit Anda',
                    variant: 'destructive',
                });
                navigate(`/surat/keluar/${id}`, { replace: true });
                return;
            }
            setRecordUnitKerjaId(data.unitKerjaId || '');
            setKelasTersimpan(data.klasifikasiKeamanan || 'terbatas');
            setDimuat({
                tanggalSurat: data.tanggalSurat ? data.tanggalSurat.split('T')[0] : '',
                tahun: data.tahun,
                updatedAt: data.updatedAt ?? null,
            });
            setFormData({
                naskahDinas: data.naskahDinas || '',
                sifatSurat: data.sifatSurat || '',
                nomorSurat: data.nomorSurat || '',
                tanggalSurat: data.tanggalSurat ? data.tanggalSurat.split('T')[0] : '',
                perihal: data.perihal || '',
                kepada: data.kepada || '',
                klasifikasiFasilitatif: data.klasifikasiFasilitatif || '',
                klasifikasiFasilitatifKode: data.klasifikasiFasilitatifKode || '',
                klasifikasiSubstantif: data.klasifikasiSubstantif || '',
                klasifikasiSubstantifKode: data.klasifikasiSubstantifKode || '',
                ...readSuratArchiveSelection(data),
                klasifikasiKeamanan: data.klasifikasiKeamanan || 'terbatas',
                linkDokumen: data.linkDokumen || '',
                balasanUntuk: data.balasanUntuk || null,
            });
            if (data.filePath) {
                setExistingFile({
                    path: data.filePath,
                    name: data.fileOriginalName || (data.filePath.startsWith('blob:') || data.filePath.startsWith('gdrive:') ? 'Dokumen Lampiran' : data.filePath.split('/').pop()),
                });
            }
            setTawaranDraf(bacaDraf());
            if (data.balasanUntuk) {
                try {
                    const suratMasuk = await suratMasukService.getById(data.balasanUntuk);
                    setReferensi({
                        jenis: 'surat_masuk', suratId: suratMasuk.id, nomorSurat: suratMasuk.nomorSurat,
                        perihal: suratMasuk.perihal, jenisRelasi: 'balasan', terkunci: true,
                    });
                } catch (err) {
                    console.error('Error fetching related surat masuk:', err);
                }
            }
        } catch (err) {
            if (rekamanPerluPersetujuan(err, 'surat_keluar', id)) {
                navigate(`/surat/keluar/${id}`, { replace: true });
                return;
            }
            console.error('Error fetching surat data:', err);
            setGagalMuat(true);
        } finally {
            setIsLoading(false);
        }
    }, [bacaDraf, id, navigate, toast]);

    useEffect(() => {
        if (isEditMode && id) {
            const run = async () => {
                await fetchSuratData();
            };
            void run();
        }
    }, [fetchSuratData, id, isEditMode]);

    const noUrutPratinjau = isEditMode ? undefined : nomorUrutDiketik(formData.noUrut);

    useEffect(() => {
        if (isEditMode || !resolvedUnitKerjaId || !formData.tanggalSurat || !formData.naskahDinas) return;
        let active = true;
        suratKeluarService.getNextNumber({
            unitKerjaId: resolvedUnitKerjaId,
            tahun: Number(formData.tanggalSurat.slice(0, 4)),
            tanggalSurat: formData.tanggalSurat,
            naskahDinas: formData.naskahDinas,
            noUrut: noUrutPratinjau,
        }).then((preview) => {
            if (!active) return;
            setNumberPreview({
                ...preview,
                unitKerjaId: resolvedUnitKerjaId,
                tanggalSurat: formData.tanggalSurat,
                naskahDinas: formData.naskahDinas,
                noUrut: noUrutPratinjau,
            });
        }).catch(() => {});
        return () => { active = false; };
    }, [formData.naskahDinas, formData.tanggalSurat, isEditMode, noUrutPratinjau, resolvedUnitKerjaId]);

    const cekNomor = useLacakSearch(isEditMode ? '' : formData.nomorSurat, { mode: 'cek', jenis: 'surat_keluar' });
    const duplikat = cekNomor.data?.kelompok ?? [];

    const tahunBaru = isEditMode ? tahunUrutanBaru(dimuat, formData.tanggalSurat) : null;
    const batasTanggal = !isEditMode || !tahunDiLuarRentang(dimuat?.tanggalSurat);
    const noUrutOtomatis = !isEditMode && numberPreview?.unitKerjaId === resolvedUnitKerjaId
        && numberPreview?.tanggalSurat === formData.tanggalSurat && numberPreview?.naskahDinas === formData.naskahDinas
        && Number.isInteger(numberPreview?.nextNumber) ? numberPreview.nextNumber : undefined;

    const namaBerkas = selectedFile?.name ?? null;
    useEffect(() => {
        if (!isDirty || tawaranDraf || saveLocked) return;
        if (isEditMode && !dimuat) return;
        simpanDraf({ formData, referensi, namaBerkas, ...(isEditMode ? { dimuat } : {}) });
    }, [dimuat, formData, isDirty, isEditMode, namaBerkas, referensi, saveLocked, simpanDraf, tawaranDraf]);

    const jawabTawaranDraf = (pulihkan) => {
        const data = tawaranDraf?.data;
        setTawaranDraf(null);
        if (!pulihkan || !data) {
            hapusDraf();
            return;
        }
        if (data.formData && typeof data.formData === 'object') setFormData(prev => ({ ...prev, ...data.formData }));
        if (!isEditMode && mode !== 'inisiatif') setReferensi(rujukanAwal?.tindakLanjut ?? data.referensi ?? null);
        if (isEditMode && data.dimuat && typeof data.dimuat === 'object') setDimuat(data.dimuat);
        setDirty();
        tandaiDipulihkan();
    };

    const tanya = async (permintaan) => {
        menungguKonfirmasiRef.current = true;
        try {
            return await konfirmasi(permintaan);
        } finally {
            menungguKonfirmasiRef.current = false;
        }
    };

    const batal = () => {
        if (!isDirty) hapusDraf();
        navigate('/surat/keluar');
    };

    const handleChange = (field, value) => {
        if (saveLockedRef.current) return;
        setFormData(prev => ({ ...prev, [field]: value }));
        setError(null);
        setFieldErrors(prev => ({ ...prev, [field]: undefined }));
        setDirty();
    };

    const handleFileSelect = (e) => {
        if (saveLockedRef.current) return;
        const file = e.target.files?.[0];
        if (file) {
            const validationError = archiveUploadError(file);
            if (validationError) {
                setError(validationError);
                e.target.value = '';
                return;
            }
            setSelectedFile(file);
            setError(null);
            setFieldErrors(prev => ({ ...prev, linkDokumen: undefined }));
            setDirty();
        }
    };

    const removeFile = () => {
        if (saveLockedRef.current) return;
        setSelectedFile(null);
        setDirty();
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const pesanAplikasi = (field, galatUntuk) => gantiPesanPeramban(galatUntuk, (galat) => {
        setError(galat);
        setFieldErrors(prev => ({ ...prev, [field]: galat }));
    });

    const validateForm = () => {
        if (!resolvedUnitKerjaId) return { message: 'Pilih unit kerja terlebih dahulu' };
        const archiveSelectionError = validateSuratArchiveSelection(formData);
        if (archiveSelectionError) return { message: archiveSelectionError };
        if (!formData.naskahDinas) return { field: 'naskahDinas', message: 'Naskah Dinas wajib diisi' };
        if (!formData.tanggalSurat) return { field: 'tanggalSurat', message: 'Tanggal Surat wajib diisi' };
        if ((!isEditMode || tahunBaru !== null) && tahunDiLuarRentang(formData.tanggalSurat)) {
            return { field: 'tanggalSurat', message: PESAN_TAHUN_DI_LUAR_RENTANG };
        }
        const galatNoUrut = isEditMode ? null : galatNomorUrut(formData.noUrut, 'No. Urut');
        if (galatNoUrut) return { field: 'noUrut', message: galatNoUrut };
        if (!formData.perihal?.trim()) return { field: 'perihal', message: 'Perihal wajib diisi' };
        if (!formData.kepada?.trim()) return { field: 'kepada', message: 'Kepada wajib diisi' };
        const galatPanjang = galatPanjangIsian(formData, BATAS_ISIAN_SURAT_KELUAR, { kepada: 'Kepada' });
        if (galatPanjang) return galatPanjang;
        const galatLink = filesEnabled ? linkDokumenError(formData.linkDokumen) : null;
        if (galatLink) return { field: 'linkDokumen', message: galatLink };
        return null;
    };

    const handleSubmit = async (e, { lanjutAjukan = false } = {}) => {
        e?.preventDefault?.();
        if (saveLockedRef.current || menungguKonfirmasiRef.current) return;
        simpanSekarang();

        const validationError = validateForm();
        if (validationError) {
            setError(validationError.message);
            setFieldErrors(validationError.field ? { [validationError.field]: validationError.message } : {});
            return;
        }
        if (!isEditMode && nomorJauhDiAtas(nomorUrutDiketik(formData.noUrut), noUrutOtomatis)) {
            const lanjut = await tanya({
                judul: 'Simpan dengan nomor ini?',
                pesan: konfirmasiNomorJauh(noUrutOtomatis),
                aksi: 'Simpan dengan nomor ini',
                batal: 'Ubah nomor',
            });
            if (!lanjut || !mountedRef.current) return;
        }

        saveLockedRef.current = true;
        setIsSubmitting(true);
        setError(null);
        setFieldErrors({});
        setKonflikVersi(false);
        const berkasDiunggah = filesEnabled && selectedFile ? selectedFile : null;
        setKemajuanUnggah(berkasDiunggah ? 0 : null);
        const pembatal = berkasDiunggah ? new AbortController() : null;
        pembatalUnggahRef.current = pembatal;
        setUnggahBisaDibatalkan(Boolean(pembatal));
        const opsiUnggah = berkasDiunggah ? [{
            onProgress: ({ percentage } = {}) => {
                if (mountedRef.current) setKemajuanUnggah(Math.min(100, Math.max(0, Math.round(Number(percentage) || 0))));
            },
            signal: pembatal.signal,
            onUnggahSelesai: () => {
                if (mountedRef.current) setUnggahBisaDibatalkan(false);
            },
        }] : [];

        try {
            const dataToSubmit = {
                ...buildSuratFormPayload({ ...formData, klasifikasiKeamanan }, resolvedUnitKerjaId, filesEnabled),
                sifatSurat: formData.sifatSurat || undefined,
            };

            const { balasanUntuk: _balasanLama, noUrut: noUrutIsian, ...tanpaBalasan } = dataToSubmit;
            let createdId = null;
            if (isEditMode) {
                await suratKeluarService.update(id, { ...tanpaBalasan, ...versiDimuat(dimuat?.updatedAt) }, berkasDiunggah, ...opsiUnggah);
            } else {
                const noUrut = nomorUrutDiketik(noUrutIsian);
                const created = await suratKeluarService.create({
                    ...tanpaBalasan,
                    ...buildOutgoingNumberingPayload(formData.nomorSurat),
                    ...(noUrut !== undefined ? { noUrut } : {}),
                    tahun: Number(formData.tanggalSurat?.slice(0, 4)) || new Date().getFullYear(),
                    ...(referensi && mode !== 'inisiatif' ? { tindakLanjut: toTindakLanjutPayload(referensi) } : { asalNaskah: 'inisiatif' }),
                }, berkasDiunggah, ...opsiUnggah);
                createdId = created?.data?.id ?? created?.id ?? null;
            }
            if (!mountedRef.current) return;
            resetDirty();
            hapusDraf();
            setSuccess(true);

            const keAjukan = !isEditMode && lanjutAjukan && Boolean(createdId);
            navigationTimerRef.current = setTimeout(() => {
                if (keAjukan) {
                    navigate(`/surat/keluar/${createdId}`, {
                        state: {
                            message: 'Draf surat keluar tersimpan. Pilih penyetuju untuk mengajukan persetujuan.',
                            bukaAjukanPersetujuan: true,
                        },
                    });
                    return;
                }
                navigate('/surat/keluar', {
                    state: { message: isEditMode ? 'Surat keluar berhasil diperbarui' : 'Surat keluar berhasil ditambahkan' }
                });
            }, keAjukan ? 600 : 1500);
        } catch (err) {
            if (!mountedRef.current) return;
            saveLockedRef.current = false;
            if (unggahDibatalkan(err)) {
                setError(PESAN_UNGGAH_DIBATALKAN);
                setFieldErrors({});
                return;
            }
            const rincian = Array.isArray(err?.details) ? err.details.filter(detail => detail?.message) : [];
            setError(rincian.map(detail => detail.message).join('; ') || err.message || 'Gagal menyimpan surat keluar');
            setFieldErrors(Object.fromEntries(rincian.filter(detail => detail.field).map(detail => [detail.field, detail.message])));
            setKonflikVersi(dataSudahBerubah(err));
        } finally {
            if (pembatalUnggahRef.current === pembatal) pembatalUnggahRef.current = null;
            if (mountedRef.current) {
                setIsSubmitting(false);
                setKemajuanUnggah(null);
                setUnggahBisaDibatalkan(false);
            }
        }
    };

    const batalkanUnggah = () => pembatalUnggahRef.current?.abort();

    const muatUlangData = () => {
        hapusDraf();
        setKonflikVersi(false);
        setError(null);
        setFieldErrors({});
        setSelectedFile(null);
        setExistingFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        resetDirty();
        void fetchSuratData();
    };

    useEffect(() => {
        window.scrollTo(0, 0);
    }, []);

    if (isEditMode && isLoading) {
        return (
            <div role="status" aria-live="polite" className="flex min-h-[40vh] items-center justify-center gap-3 text-muted-foreground">
                <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
                Memuat data surat keluar…
            </div>
        );
    }

    if (isEditMode && editLocked) {
        return (
            <div className="mx-auto max-w-xl space-y-4 py-12 text-center">
                <Alert>
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                        Surat yang sedang atau telah disetujui bersifat terkunci. Buka halaman detail untuk melihat alur persetujuan.
                    </AlertDescription>
                </Alert>
                <Button asChild>
                    <Link to={`/surat/keluar/${id}`}>Kembali ke Detail Surat</Link>
                </Button>
            </div>
        );
    }

    if (isEditMode && gagalMuat) {
        return (
            <GagalMuatSurat
                onCobaLagi={() => { void fetchSuratData(); }}
                kembaliKe="/surat/keluar"
                labelKembali="Kembali ke daftar surat keluar"
            />
        );
    }

    return (
        <div className="max-w-4xl mx-auto space-y-6 relative">
            <IndikatorGulir warna="emerald" />

            <div className="flex items-center gap-4 pt-4">
                <Button asChild variant="ghost" size="icon" className="rounded-full hover:bg-emerald-500/10">
                    <Link to="/surat/keluar" aria-label="Kembali ke daftar surat keluar">
                        <ChevronLeft className="h-5 w-5" />
                    </Link>
                </Button>
                <div className="flex-1">
                    <div className="flex items-center gap-3">
                        <div className="p-2 rounded-xl bg-gradient-to-br from-emerald-500/20 to-emerald-500/5 border border-emerald-500/20">
                            <Send className="h-6 w-6 text-emerald-600" />
                        </div>
                        <div>
                            <h1 className="text-2xl font-bold tracking-tight">
                                {isEditMode ? 'Edit Surat Keluar' : 'Tambah Surat Keluar'}
                            </h1>
                            <p className="text-muted-foreground text-sm">
                                {isEditMode ? 'Ubah data surat keluar' : 'Registrasi surat keluar baru ke sistem'}
                            </p>
                        </div>
                    </div>
                </div>
                <Badge variant="outline" className="hidden sm:flex gap-1 text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                </Badge>
            </div>

            <RequiredUnitKerjaScope
                scope={unitScope}
                disabled={isEditMode || saveLocked}
            />

            <AlertHasilFormulirSurat
                error={error}
                errorRef={errorRef}
                konflikVersi={konflikVersi}
                onMuatUlang={muatUlangData}
                success={success}
                pesanSukses="Surat keluar telah disimpan ke sistem."
            />

            <form onSubmit={handleSubmit} className="space-y-6">
                <fieldset disabled={saveLocked} className="min-w-0 space-y-6">
                    {isiDariPdfAktif && (
                        <IsianDariPdf
                            status={isianPdf.status}
                            terbaca={isianPdf.terbaca}
                            peta={PETA_ISIAN_SURAT_KELUAR}
                            formData={formData}
                            namaBerkas={selectedFile?.name}
                            onPilihBerkas={() => fileInputRef.current?.click()}
                            onIsi={handleChange}
                            disabled={saveLocked}
                        />
                    )}

                    <IdentitasSuratKeluarSection
                        mode={mode}
                        isEditMode={isEditMode}
                        referensi={referensi}
                        onPilihReferensi={(pilihan) => { if (saveLockedRef.current) return; setReferensi(pilihan); setDirty(); }}
                        onHapusReferensi={() => { if (saveLockedRef.current) return; setReferensi(null); setDirty(); }}
                        onUbahRelasiReferensi={(jenisRelasi) => setReferensi(prev => (prev ? { ...prev, jenisRelasi } : prev))}
                        autoOpenReferensi={!isEditMode && searchParams.get('pilih') === 'referensi'}
                        formData={formData}
                        fieldErrors={fieldErrors}
                        numberPreview={numberPreview}
                        resolvedUnitKerjaId={resolvedUnitKerjaId}
                        noUrutPratinjau={noUrutPratinjau}
                        noUrutOtomatis={noUrutOtomatis}
                        duplikat={duplikat}
                        batasTanggal={batasTanggal}
                        tahunBaru={tahunBaru}
                        saveLocked={saveLocked}
                        pesanAplikasi={pesanAplikasi}
                        onChange={handleChange}
                    />

                    <TujuanKlasifikasiSuratKeluarSection
                        formData={formData}
                        fieldErrors={fieldErrors}
                        archiveRules={archiveRules}
                        klasifikasiKeamanan={klasifikasiKeamanan}
                        opsiKelas={opsiKelas}
                        kelasDiganti={kelasDiganti}
                        kelasDibatasi={kelasDibatasi}
                        kelasDipertahankan={kelasDipertahankan}
                        kelasTersimpan={kelasTersimpan}
                        labelKelas={labelKelas}
                        saveLocked={saveLocked}
                        onChange={handleChange}
                        onArchiveRuleChange={(kode, klasifikasi, jra) => {
                            if (saveLockedRef.current) return;
                            setFormData(prev => ({
                                ...prev,
                                ...buildSuratArchiveSelection(kode, klasifikasi, jra, 'keluar'),
                            }));
                            setError(null);
                            setDirty();
                        }}
                    />

                    {filesEnabled && (
                        <LampiranDokumenSection
                            warna="emerald"
                            step={5}
                            idLink="link-dokumen-keluar"
                            idBerkas="berkas-surat-keluar"
                            fileInputRef={fileInputRef}
                            linkDokumen={formData.linkDokumen}
                            linkError={fieldErrors.linkDokumen}
                            selectedFile={selectedFile}
                            existingFile={existingFile}
                            saveLocked={saveLocked}
                            catatanMenyusul={PETUNJUK_LAMPIRAN_MENYUSUL_KELUAR}
                            onLinkChange={(val) => handleChange('linkDokumen', val)}
                            onFileSelect={handleFileSelect}
                            onRemoveFile={removeFile}
                        />
                    )}
                </fieldset>

                <BilahSimpanSurat
                    statusDraf={statusDraf}
                    kemajuanUnggah={kemajuanUnggah}
                    unggahBisaDibatalkan={unggahBisaDibatalkan}
                    onBatalkanUnggah={batalkanUnggah}
                    onBatal={batal}
                    saveLocked={saveLocked}
                    submitDisabled={saveLocked || !resolvedUnitKerjaId || unitScope.loading}
                    isSubmitting={isSubmitting}
                    success={success}
                    isEditMode={isEditMode}
                    labelSimpanDanLanjut="Simpan & Ajukan Persetujuan"
                    onSimpanDanLanjut={() => void handleSubmit(null, { lanjutAjukan: true })}
                    ikonSimpanDanLanjut={Send}
                    kelasTombolSimpan="min-w-[140px] rounded-full px-8 shadow-lg shadow-primary/20 hover:shadow-primary/40 transition-all"
                />
            </form>

            <DialogKonfirmasi
                terbuka={Boolean(tawaranDraf)}
                wajibMemilih
                permintaan={permintaanPulihkanDraf(tawaranDraf)}
                onJawab={jawabTawaranDraf}
            />
            {dialogKonfirmasi}
            {dialogTinggalkan}
        </div>
    );
}
