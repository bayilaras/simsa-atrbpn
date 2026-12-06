import { PETUNJUK_LAMPIRAN_MENYUSUL, buildSuratFormPayload } from '@/lib/surat-form-payload';
import { buildSuratArchiveSelection, readSuratArchiveSelection, selectedSuratArchiveRules } from '@/lib/surat-archive-selection';
import { archiveUploadError } from '@/lib/archive-upload';
import { PESAN_UNGGAH_DIBATALKAN, unggahDibatalkan } from '@/lib/periksa-isian-surat';
import { useCallback, useState, useRef, useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAppConfig } from '@/context/app-config-context';
import { useToast } from '@/hooks/use-toast';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { suratMasukService } from '@/services/surat-masuk.service';
import { rekamanPerluPersetujuan } from '@/lib/akses-rekaman';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { useDrafIsian } from '@/hooks/use-draf-isian';
import { useKonfirmasi } from '@/hooks/use-konfirmasi';
import { DialogKonfirmasi } from '@/components/DialogKonfirmasi';
import { IsianDariPdf } from '@/components/surat/IsianDariPdf';
import { useIsianDariPdf } from '@/hooks/use-isian-dari-pdf';
import { PETA_ISIAN_SURAT_MASUK } from '@/lib/isian-dari-pdf';
import { permintaanPulihkanDraf } from '@/lib/draf-isian';
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope';
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { IndikatorGulir } from '@/components/surat/KerangkaFormulirSurat';
import { AlertHasilFormulirSurat, BilahSimpanSurat } from '@/components/surat/BilahSimpanSurat';
import { LampiranDokumenSection } from '@/components/surat/LampiranDokumenSection';
import {
    IdentitasSuratMasukSection,
    JenisSifatSuratMasukSection,
    PengirimDisposisiSuratMasukSection,
} from '@/components/surat-masuk/FormulirSuratMasukSections';
import {
    KOLOM_IDENTITAS,
    SIFAT_SURAT_OPTIONS,
    nilaiOpsiSifat,
    uraikanGalatSimpan,
    validasiFormulirSuratMasuk,
} from '@/components/surat-masuk/surat-masuk-form-helpers';
import GagalMuatSurat from '@/components/GagalMuatSurat';
import { useLacakSearch } from '@/hooks/use-lacak-search';
import { useDisposisiOpsi } from '@/hooks/use-disposisi-opsi';
import { hariIniJakarta, isSifatTerkendali } from '@/lib/tindak-lanjut';
import { gantiPesanPeramban } from '@/lib/pesan-peramban';
import { adaKelasTersembunyi, bolehMemilihKelas, normalisasiKelas, saringOpsiKelas } from '@/lib/kelas-keamanan';
import {
    konfirmasiNomorJauh, nomorJauhDiAtas, nomorUrutDiketik, tahunDiLuarRentang, tahunUrutanBaru,
} from '@/lib/surat-nomor-urut';
import { dataSudahBerubah, versiDimuat } from '@/lib/data-sudah-berubah';
import { ChevronLeft, Clock, Loader2, MailOpen } from 'lucide-react';

export default function TambahSuratMasuk() {
    const { id } = useParams();
    const isEditMode = Boolean(id);
    const { user } = useAuth();
    const { capabilities } = useAppConfig();
    const { toast } = useToast();
    const reducedMotion = useReducedMotion();
    const filesEnabled = capabilities.letterFileUploads ?? capabilities.fileUploads;
    const navigate = useNavigate();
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
    const [rangkaian, setRangkaian] = useState(null);
    const [alasanKoreksi, setAlasanKoreksi] = useState('');
    const [referensi, setReferensi] = useState(null);
    const [sifatTersimpan, setSifatTersimpan] = useState(null);
    const [dimuat, setDimuat] = useState(null);
    const [konflikVersi, setKonflikVersi] = useState(false);
    const [originalIdentitas, setOriginalIdentitas] = useState({ nomorSurat: '', perihal: '', sifatSurat: 'biasa' });
    const unitScope = useRequiredUnitKerjaScope(user, {
        fixedUnitKerjaId: isEditMode ? recordUnitKerjaId : '',
    });
    const resolvedUnitKerjaId = isEditMode ? recordUnitKerjaId : unitScope.unitKerjaId;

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

    const { simpanDraf, simpanSekarang, bacaDraf, hapusDraf, tandaiDipulihkan, status: statusDraf } = useDrafIsian({
        userId: user?.id, formulir: 'surat-masuk', idRekod: id,
    });
    const { isDirty, setDirty, resetDirty, dialogTinggalkan } = useUnsavedChanges({ onTinggalkan: hapusDraf });
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi();
    const [tawaranDraf, setTawaranDraf] = useState(() => (isEditMode ? null : bacaDraf()));

    const [formData, setFormData] = useState({
        jenisSurat: '',
        sifatSurat: 'biasa',
        nomorSurat: '',
        tanggalSurat: '',
        tanggalDiterima: isEditMode ? '' : hariIniJakarta(),
        noUrut: '',
        perihal: '',
        dari: '',
        kepada: '',
        klasifikasiKode: '',
        klasifikasiUraian: '',
        ...readSuratArchiveSelection(),
        keterangan: '',
        disposisi: [],
        disposisiPj: '',
        disposisiBatasWaktu: '',
        disposisiInstruksi: '',
        linkDokumen: '',
    });
    const archiveRules = selectedSuratArchiveRules(formData);

    const opsiSifat = saringOpsiKelas(SIFAT_SURAT_OPTIONS, user?.role, isEditMode ? sifatTersimpan : undefined);
    const sifatDibatasi = adaKelasTersembunyi(SIFAT_SURAT_OPTIONS, user?.role);
    const sifatDiganti = !isEditMode && Boolean(formData.sifatSurat) && opsiSifat.length > 0
        && !bolehMemilihKelas(user?.role, formData.sifatSurat);
    const sifatSurat = sifatDiganti ? opsiSifat[0].value : formData.sifatSurat;
    const sifatDipertahankan = isEditMode && Boolean(sifatTersimpan) && !bolehMemilihKelas(user?.role, sifatTersimpan);
    const sifatPerluPersetujuan = isSifatTerkendali(sifatSurat)
        && (!isEditMode || normalisasiKelas(sifatSurat) !== normalisasiKelas(sifatTersimpan));
    const bantuanSifat = sifatDiganti || sifatDibatasi || sifatPerluPersetujuan;

    const fetchSuratData = useCallback(async () => {
        setIsLoading(true);
        setGagalMuat(false);
        try {
            const data = await suratMasukService.getById(id);
            if (data.aksesMelalui && data.aksesMelalui !== 'owner') {
                toast({
                    title: 'Tidak dapat diubah',
                    description: 'Surat ini hanya dapat dilihat, tidak dapat diubah.',
                    variant: 'destructive',
                });
                navigate(`/surat/masuk/${id}`);
                return;
            }
            if (Array.isArray(data.aksiDiizinkan) && !data.aksiDiizinkan.includes('edit')) {
                toast({
                    title: 'Tidak dapat diubah',
                    description: 'Surat ini tidak dapat diubah dari unit Anda',
                    variant: 'destructive',
                });
                navigate(`/surat/masuk/${id}`, { replace: true });
                return;
            }
            setRecordUnitKerjaId(data.unitKerjaId || '');
            setRangkaian(data.rangkaian || null);
            const sifatAwal = nilaiOpsiSifat(data.sifatSurat);
            setOriginalIdentitas({
                nomorSurat: data.nomorSurat || '',
                perihal: data.perihal || '',
                sifatSurat: sifatAwal,
            });
            setSifatTersimpan(sifatAwal);
            setDimuat({
                tanggalSurat: data.tanggalSurat ? data.tanggalSurat.split('T')[0] : '',
                tahun: data.tahun,
                updatedAt: data.updatedAt ?? null,
            });
            setFormData({
                jenisSurat: data.jenisSurat || '',
                sifatSurat: sifatAwal,
                nomorSurat: data.nomorSurat || '',
                tanggalSurat: data.tanggalSurat ? data.tanggalSurat.split('T')[0] : '',
                tanggalDiterima: data.tanggalDiterima ? data.tanggalDiterima.split('T')[0] : '',
                perihal: data.perihal || '',
                dari: data.dari || '',
                kepada: data.kepada || '',
                klasifikasiKode: data.klasifikasiKode || '',
                klasifikasiUraian: data.klasifikasiUraian || '',
                ...readSuratArchiveSelection(data),
                keterangan: data.keterangan || '',
                disposisi: Array.isArray(data.disposisi) ? data.disposisi : (data.disposisi ? [data.disposisi] : []),
                linkDokumen: data.linkDokumen || '',
            });
            if (data.filePath) {
                setExistingFile({
                    path: data.filePath,
                    name: data.fileOriginalName || (data.filePath.startsWith('blob:') || data.filePath.startsWith('gdrive:') ? 'Dokumen Lampiran' : data.filePath.split('/').pop()),
                });
            }
            setTawaranDraf(bacaDraf());
        } catch (err) {
            if (rekamanPerluPersetujuan(err, 'surat_masuk', id)) {
                navigate(`/surat/masuk/${id}`, { replace: true });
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

    const noAgendaPratinjau = isEditMode ? undefined : nomorUrutDiketik(formData.noUrut);

    useEffect(() => {
        if (isEditMode || !resolvedUnitKerjaId || !formData.tanggalSurat) return;
        let active = true;
        suratMasukService.getNextNumber({
            unitKerjaId: resolvedUnitKerjaId,
            tahun: Number(formData.tanggalSurat.slice(0, 4)),
            tanggalSurat: formData.tanggalSurat,
            noUrut: noAgendaPratinjau,
        }).then((preview) => {
            if (active) setNumberPreview({
                ...preview,
                unitKerjaId: resolvedUnitKerjaId,
                tanggalSurat: formData.tanggalSurat,
                noUrut: noAgendaPratinjau,
            });
        }).catch(() => {});
        return () => { active = false; };
    }, [formData.tanggalSurat, isEditMode, noAgendaPratinjau, resolvedUnitKerjaId]);

    const { units, instruksi: opsiInstruksi, jalurAksesTerkendali, loading: loadingUnits } = useDisposisiOpsi(isEditMode ? '' : resolvedUnitKerjaId);
    const pisahkanDisposisi = (pilihan = []) => ({
        targets: pilihan.filter((value) => units.some((unit) => unit.id === value)),
        labels: pilihan.filter((value) => !units.some((unit) => unit.id === value)),
    });

    const cekNomor = useLacakSearch(isEditMode ? '' : formData.nomorSurat, { mode: 'cek' });
    const duplikat = cekNomor.data?.kelompok ?? [];

    const tahunBaru = isEditMode ? tahunUrutanBaru(dimuat, formData.tanggalSurat) : null;
    const batasTanggal = !isEditMode || !tahunDiLuarRentang(dimuat?.tanggalSurat);
    const noAgendaOtomatis = !isEditMode && numberPreview?.unitKerjaId === resolvedUnitKerjaId
        && numberPreview?.tanggalSurat === formData.tanggalSurat && Number.isInteger(numberPreview?.nextNumber)
        ? numberPreview.nextNumber : undefined;

    const rangkaianTerkunci = isEditMode && rangkaian?.status === 'diberkaskan';
    const perluAlasanKoreksi = isEditMode && rangkaian != null && (
        formData.nomorSurat !== originalIdentitas.nomorSurat
        || formData.perihal !== originalIdentitas.perihal
        || formData.sifatSurat !== originalIdentitas.sifatSurat
    );

    const namaBerkas = selectedFile?.name ?? null;
    useEffect(() => {
        if (!isDirty || tawaranDraf || saveLocked) return;
        if (isEditMode && !dimuat) return;
        simpanDraf({ formData, alasanKoreksi, referensi, namaBerkas, ...(isEditMode ? { dimuat } : {}) });
    }, [alasanKoreksi, dimuat, formData, isDirty, isEditMode, namaBerkas, referensi, saveLocked, simpanDraf, tawaranDraf]);

    const jawabTawaranDraf = (pulihkan) => {
        const data = tawaranDraf?.data;
        setTawaranDraf(null);
        if (!pulihkan || !data) {
            hapusDraf();
            return;
        }
        if (data.formData && typeof data.formData === 'object') setFormData(prev => ({ ...prev, ...data.formData }));
        if (typeof data.alasanKoreksi === 'string') setAlasanKoreksi(data.alasanKoreksi);
        if (!isEditMode) setReferensi(data.referensi ?? null);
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
        navigate('/surat/masuk');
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

    const validateForm = () => validasiFormulirSuratMasuk({
        resolvedUnitKerjaId,
        formData,
        isEditMode,
        tahunBaru,
        filesEnabled,
        perluAlasanKoreksi,
        alasanKoreksi,
        pisahkanDisposisi,
        sifatSurat,
        jalurAksesTerkendali,
    });

    const pesanAplikasi = (field, galatUntuk) => gantiPesanPeramban(galatUntuk, (galat) => {
        setError(galat);
        setFieldErrors(prev => ({ ...prev, [field]: galat }));
    });

    const handleSubmit = async (e, { lanjutArsipkan = false } = {}) => {
        e?.preventDefault?.();
        if (saveLockedRef.current || menungguKonfirmasiRef.current) return;
        simpanSekarang();

        const validationError = validateForm();
        if (validationError) {
            setError(validationError.message);
            setFieldErrors(validationError.field ? { [validationError.field]: validationError.message } : {});
            return;
        }
        if (!formData.disposisi || formData.disposisi.length === 0) {
            const tanpaDisposisi = await tanya({
                judul: 'Simpan tanpa disposisi?',
                pesan: 'Surat belum didisposisikan. Simpan tanpa disposisi?',
                aksi: 'Simpan tanpa disposisi',
                batal: 'Kembali ke formulir',
            });
            if (!mountedRef.current) return;
            if (!tanpaDisposisi) {
                setError('Disposisi wajib diisi');
                setFieldErrors({ disposisi: 'Disposisi wajib diisi' });
                return;
            }
        }
        if (!isEditMode && nomorJauhDiAtas(nomorUrutDiketik(formData.noUrut), noAgendaOtomatis)) {
            const lanjut = await tanya({
                judul: 'Simpan dengan nomor ini?',
                pesan: konfirmasiNomorJauh(noAgendaOtomatis),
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
            const dataToSubmit = buildSuratFormPayload({ ...formData, sifatSurat }, resolvedUnitKerjaId, filesEnabled);
            const { disposisiPj, disposisiBatasWaktu, disposisiInstruksi, disposisi: pilihan, noUrut: noAgenda, ...dasar } = dataToSubmit;

            let createdId = null;
            if (isEditMode) {
                const identitasBerubah = Object.fromEntries(Object.entries(dasar)
                    .filter(([kolom]) => !KOLOM_IDENTITAS.includes(kolom) || formData[kolom] !== originalIdentitas[kolom]));
                await suratMasukService.update(id, {
                    ...identitasBerubah,
                    disposisi: pilihan,
                    ...(perluAlasanKoreksi ? { alasan: alasanKoreksi.trim() } : {}),
                    ...versiDimuat(dimuat?.updatedAt),
                }, berkasDiunggah, ...opsiUnggah);
            } else {
                const { targets, labels } = pisahkanDisposisi(pilihan);
                const disposisi = targets.length > 0 ? {
                    targets: targets.map((unitKerjaId) => ({
                        unitKerjaId,
                        penanggungJawab: unitKerjaId === disposisiPj,
                        ...(disposisiBatasWaktu ? { batasWaktu: disposisiBatasWaktu } : {}),
                    })),
                    instruksi: disposisiInstruksi?.trim() || null,
                    labelTambahan: labels,
                } : labels;
                const noUrut = nomorUrutDiketik(noAgenda);
                const created = await suratMasukService.create({
                    ...dasar,
                    disposisi,
                    ...(referensi ? { referensi: { jenis: 'surat_keluar', id: referensi.suratId } } : {}),
                    ...(noUrut !== undefined ? { noUrut } : {}),
                    tahun: Number(formData.tanggalSurat.slice(0, 4)) || new Date().getFullYear(),
                }, berkasDiunggah, ...opsiUnggah);
                createdId = created?.data?.id ?? created?.id ?? null;
            }
            if (!mountedRef.current) return;
            resetDirty();
            hapusDraf();
            setSuccess(true);

            const keArsipkan = !isEditMode && lanjutArsipkan && Boolean(createdId);
            navigationTimerRef.current = setTimeout(() => {
                if (keArsipkan) {
                    navigate(`/surat/masuk/${createdId}`, {
                        state: {
                            message: 'Surat masuk tersimpan. Lengkapi metadata arsip untuk mengarsipkan.',
                            bukaArsipkan: true,
                        },
                    });
                    return;
                }
                navigate('/surat/masuk', {
                    state: { message: isEditMode ? 'Surat masuk berhasil diperbarui' : 'Surat masuk berhasil ditambahkan' }
                });
            }, keArsipkan ? 600 : 1500);
        } catch (err) {
            if (!mountedRef.current) return;
            saveLockedRef.current = false;
            if (unggahDibatalkan(err)) {
                setError(PESAN_UNGGAH_DIBATALKAN);
                setFieldErrors({});
                return;
            }
            const { ringkasan, perIsian } = uraikanGalatSimpan(err);
            setError(ringkasan);
            setFieldErrors(perIsian);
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
        setAlasanKoreksi('');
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
                Memuat data surat masuk…
            </div>
        );
    }

    if (isEditMode && gagalMuat) {
        return (
            <GagalMuatSurat
                onCobaLagi={() => { void fetchSuratData(); }}
                kembaliKe="/surat/masuk"
                labelKembali="Kembali ke daftar surat masuk"
            />
        );
    }

    return (
        <div className="max-w-4xl mx-auto space-y-6 relative">
            <IndikatorGulir />

            <div className="flex items-center gap-4 pt-4">
                <Button asChild variant="ghost" size="icon" className="rounded-full hover:bg-primary/10">
                    <Link to="/surat/masuk" aria-label="Kembali ke daftar surat masuk">
                        <ChevronLeft className="h-5 w-5" />
                    </Link>
                </Button>
                <div className="flex-1">
                    <div className="flex items-center gap-3">
                        <div className="p-2 rounded-xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/20">
                            <MailOpen className="h-6 w-6 text-primary" />
                        </div>
                        <div>
                            <h1 className="text-2xl font-bold tracking-tight">
                                {isEditMode ? 'Edit Surat Masuk' : 'Tambah Surat Masuk'}
                            </h1>
                            <p className="text-muted-foreground text-sm">
                                {isEditMode ? 'Ubah data surat masuk' : 'Registrasi surat masuk baru ke sistem'}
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
                pesanSukses="Surat masuk telah disimpan ke sistem."
            />

            <form onSubmit={handleSubmit} className="space-y-6">
                <fieldset disabled={saveLocked} className="min-w-0 space-y-6">
                    {isiDariPdfAktif && (
                        <IsianDariPdf
                            status={isianPdf.status}
                            terbaca={isianPdf.terbaca}
                            peta={PETA_ISIAN_SURAT_MASUK}
                            formData={formData}
                            namaBerkas={selectedFile?.name}
                            onPilihBerkas={() => fileInputRef.current?.click()}
                            onIsi={handleChange}
                            disabled={saveLocked}
                        />
                    )}

                    <JenisSifatSuratMasukSection
                        formData={formData}
                        sifatSurat={sifatSurat}
                        opsiSifat={opsiSifat}
                        bantuanSifat={bantuanSifat}
                        sifatDiganti={sifatDiganti}
                        sifatDibatasi={sifatDibatasi}
                        sifatDipertahankan={sifatDipertahankan}
                        sifatTersimpan={sifatTersimpan}
                        sifatPerluPersetujuan={sifatPerluPersetujuan}
                        fieldErrors={fieldErrors}
                        saveLocked={saveLocked}
                        rangkaianTerkunci={rangkaianTerkunci}
                        onChange={handleChange}
                    />

                    <IdentitasSuratMasukSection
                        isEditMode={isEditMode}
                        formData={formData}
                        fieldErrors={fieldErrors}
                        rangkaianTerkunci={rangkaianTerkunci}
                        numberPreview={numberPreview}
                        resolvedUnitKerjaId={resolvedUnitKerjaId}
                        noAgendaPratinjau={noAgendaPratinjau}
                        noAgendaOtomatis={noAgendaOtomatis}
                        duplikat={duplikat}
                        batasTanggal={batasTanggal}
                        tahunBaru={tahunBaru}
                        perluAlasanKoreksi={perluAlasanKoreksi}
                        alasanKoreksi={alasanKoreksi}
                        onAlasanKoreksiChange={(val) => {
                            setAlasanKoreksi(val);
                            setError(null);
                            setFieldErrors(prev => ({ ...prev, alasanKoreksi: undefined }));
                            setDirty();
                        }}
                        referensi={referensi}
                        onPilihReferensi={(pilihan) => { setReferensi({ ...pilihan, jenisRelasi: 'merujuk' }); setDirty(); }}
                        onHapusReferensi={() => { setReferensi(null); setDirty(); }}
                        saveLocked={saveLocked}
                        pesanAplikasi={pesanAplikasi}
                        onChange={handleChange}
                    />

                    <PengirimDisposisiSuratMasukSection
                        isEditMode={isEditMode}
                        formData={formData}
                        fieldErrors={fieldErrors}
                        units={units}
                        loadingUnits={loadingUnits}
                        opsiInstruksi={opsiInstruksi}
                        referensi={referensi}
                        archiveRules={archiveRules}
                        saveLocked={saveLocked}
                        pesanAplikasi={pesanAplikasi}
                        onChange={handleChange}
                        onArchiveRuleChange={(kode, klasifikasi, jra) => {
                            if (saveLockedRef.current) return;
                            setFormData(prev => ({
                                ...prev,
                                ...buildSuratArchiveSelection(kode, klasifikasi, jra),
                            }));
                            setError(null);
                            setDirty();
                        }}
                    />

                    {filesEnabled && (
                        <LampiranDokumenSection
                            warna="primary"
                            step={5}
                            idLink="link-dokumen"
                            idBerkas="berkas-surat-masuk"
                            fileInputRef={fileInputRef}
                            linkDokumen={formData.linkDokumen}
                            linkError={fieldErrors.linkDokumen}
                            selectedFile={selectedFile}
                            existingFile={existingFile}
                            saveLocked={saveLocked}
                            catatanMenyusul={PETUNJUK_LAMPIRAN_MENYUSUL}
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
                    labelSimpanDanLanjut="Simpan & Arsipkan"
                    onSimpanDanLanjut={() => void handleSubmit(null, { lanjutArsipkan: true })}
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
