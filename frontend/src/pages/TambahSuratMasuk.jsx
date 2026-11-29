import { CATATAN_LAMPIRAN_OPSIONAL, PETUNJUK_LAMPIRAN_MENYUSUL, buildSuratFormPayload, linkDokumenError } from '@/lib/surat-form-payload'
import { buildSuratArchiveSelection, readSuratArchiveSelection, selectedSuratArchiveRules, validateSuratArchiveSelection } from '@/lib/surat-archive-selection'
import { archiveUploadError } from '@/lib/archive-upload';
import { BATAS_ISIAN_SURAT_MASUK, galatPanjangIsian, PESAN_UNGGAH_DIBATALKAN, unggahDibatalkan } from '@/lib/periksa-isian-surat';
import { JENIS_NASKAH_DINAS } from '@/lib/jenis-naskah';
import { createElement, useCallback, useState, useRef, useEffect } from 'react';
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
import { KemajuanUnggah, StatusDrafIsian } from '@/components/surat/DrafIsianFormulir';
import { IsianDariPdf } from '@/components/surat/IsianDariPdf';
import { useIsianDariPdf } from '@/hooks/use-isian-dari-pdf';
import { PETA_ISIAN_SURAT_MASUK } from '@/lib/isian-dari-pdf';
import { permintaanPulihkanDraf } from '@/lib/draf-isian';
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope';
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope';
import { KlasifikasiPicker } from '@/components/KlasifikasiPicker';
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    CardDescription,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import GagalMuatSurat from '@/components/GagalMuatSurat';
import { useLacakSearch } from '@/hooks/use-lacak-search';
import { useDisposisiOpsi } from '@/hooks/use-disposisi-opsi';
import { ReferensiSection } from '@/components/surat-keluar/ReferensiSection';
import { DisposisiRegistrasiSection } from '@/components/surat-masuk/DisposisiRegistrasiSection';
import { PESAN_TERKENDALI, galatBatasWaktu, hariIniJakarta, isSifatTerkendali } from '@/lib/tindak-lanjut';
import { PETUNJUK_TANGGAL_DITERIMA, galatTanggalDiterima } from '@/lib/tanggal-diterima';
import { gantiPesanPeramban } from '@/lib/pesan-peramban';
import { PESAN_KELAS_TERBATAS_PERAN, PESAN_SURAT_MASUK_PERLU_PERSETUJUAN, adaKelasTersembunyi, bolehMemilihKelas, normalisasiKelas, saringOpsiKelas } from '@/lib/kelas-keamanan';
import {
    PESAN_TAHUN_DI_LUAR_RENTANG, PETUNJUK_NO_AGENDA, TANGGAL_SURAT_MAKS, TANGGAL_SURAT_MIN, catatanPindahTahun, galatNomorUrut,
    konfirmasiNomorJauh, nomorJauhDiAtas, nomorUrutDiketik, tahunDiLuarRentang, tahunUrutanBaru,
} from '@/lib/surat-nomor-urut';
import { dataSudahBerubah, versiDimuat } from '@/lib/data-sudah-berubah';
import { adalahPesanValidasiUmum } from '@/lib/pesan-galat';
import {
    MailOpen,
    ChevronLeft,
    Save,
    Upload,
    FileText,
    Loader2,
    AlertCircle,
    X,
    Link as LinkIcon,
    Lock,
    User,
    Users,
    Calendar,
    Hash,
    FileType,
    Zap,
    FolderOpen,
    Info,
    CheckCircle2,
    Clock
} from 'lucide-react';

// Sifat Surat options with colors. Terbatas, Rahasia, dan Sangat Rahasia adalah
// kelas keamanan; saringOpsiKelas menyembunyikan yang di atas plafon peran.
const SIFAT_SURAT_OPTIONS = [
    { value: 'biasa', label: 'Biasa', color: 'bg-muted text-foreground border-border' },
    { value: 'segera', label: 'Segera', color: 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200' },
    { value: 'sangat_segera', label: 'Sangat Segera', color: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200' },
    { value: 'terbatas', label: 'Terbatas', color: 'bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200' },
    { value: 'rahasia', label: 'Rahasia', color: 'bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-200' },
    { value: 'sangat_rahasia', label: 'Sangat Rahasia', color: 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200' },
    { value: 'undangan', label: 'Undangan', color: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200' },
    { value: 'penting', label: 'Penting', color: 'bg-orange-100 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-200' },
];

// Nilai impor seperti 'Rahasia', 'Sangat Rahasia', atau 'Sangat Segera' dipetakan ke nilai opsi
// agar pilihan tampil terpilih; nilai di luar daftar dibiarkan apa adanya.
const nilaiOpsiSifat = (nilai) => {
    const kunci = String(nilai ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!kunci) return 'biasa';
    return SIFAT_SURAT_OPTIONS.some(opt => opt.value === kunci) ? kunci : nilai;
};

// Keterangan options
const KETERANGAN_OPTIONS = [
    { value: 'penanggung_jawab', label: 'Penanggung Jawab', icon: '👔' },
    { value: 'tembusan', label: 'Tembusan', icon: '📋' },
    { value: 'disposisi_menteri', label: 'Disposisi Menteri', icon: '📜' },
];

// Identitas surat yang perubahannya wajib beralasan bila surat anggota rangkaian (T24-3, F-I1).
const KOLOM_IDENTITAS = ['nomorSurat', 'perihal', 'sifatSurat'];

// Isian server yang namanya berbeda dengan isian formulir.
const ISIAN_FORMULIR = { alasan: 'alasanKoreksi' };

// Galat validasi server membawa pesan per isian (err.details); ringkasannya
// tidak pernah menampilkan teks mentah "Validation failed".
function uraikanGalatSimpan(err) {
    const rincian = Array.isArray(err?.details) ? err.details.filter(detail => detail?.message) : [];
    const perIsian = {};
    for (const detail of rincian) {
        const isian = String(detail.field ?? '').split('.')[0];
        const kunci = ISIAN_FORMULIR[isian] ?? isian;
        if (kunci && !perIsian[kunci]) perIsian[kunci] = detail.message;
    }
    const pesan = [...new Set(rincian.map(detail => detail.message))];
    if (pesan.length > 0) {
        return { ringkasan: `Surat belum dapat disimpan. Periksa isian berikut: ${pesan.join('; ')}`, perIsian };
    }
    const umum = err?.message && !adalahPesanValidasiUmum(err.message) ? err.message : '';
    return { ringkasan: umum || 'Gagal menyimpan surat masuk. Periksa kembali isian Anda, lalu coba lagi.', perIsian };
}

const PesanIsian = ({ id, pesan }) => (pesan ? <p id={id} className="text-sm text-destructive">{pesan}</p> : null);

export default function TambahSuratMasuk() {
    const { id } = useParams(); // Get ID from URL for edit mode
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
    // Edit: data surat gagal dimuat, formulir diganti pesan dengan Coba lagi.
    const [gagalMuat, setGagalMuat] = useState(false);
    const [error, setError] = useState(null);
    const [fieldErrors, setFieldErrors] = useState({});
    const [success, setSuccess] = useState(false);
    const saveLocked = isSubmitting || success;
    const [selectedFile, setSelectedFile] = useState(null);
    // Persen unggah berkas saat menyimpan; null bila tidak ada berkas yang diunggah.
    const [kemajuanUnggah, setKemajuanUnggah] = useState(null);
    // Unggahan yang sedang berjalan dapat dibatalkan sampai berkasnya selesai
    // diunggah; setelah itu surat sedang disimpan dan tidak dapat ditarik lagi.
    const pembatalUnggahRef = useRef(null);
    const [unggahBisaDibatalkan, setUnggahBisaDibatalkan] = useState(false);
    const [existingFile, setExistingFile] = useState(null);
    // Saat mencatat surat baru, isian dibaca dari teks PDF yang dipilih (modul opsional).
    const isiDariPdfAktif = !isEditMode && Boolean(filesEnabled) && capabilities.letterPdfPrefill === true;
    const isianPdf = useIsianDariPdf({ aktif: isiDariPdfAktif, berkas: selectedFile });
    const [isDragging, setIsDragging] = useState(false);
    const [recordUnitKerjaId, setRecordUnitKerjaId] = useState('');
    const [numberPreview, setNumberPreview] = useState(null);
    const [rangkaian, setRangkaian] = useState(null);
    const [alasanKoreksi, setAlasanKoreksi] = useState('');
    const [referensi, setReferensi] = useState(null);
    const [sifatTersimpan, setSifatTersimpan] = useState(null);
    // Edit: tanggal, tahun, dan updatedAt surat saat formulir dimuat.
    const [dimuat, setDimuat] = useState(null);
    const [konflikVersi, setKonflikVersi] = useState(false);
    const originalRef = useRef({ nomorSurat: '', perihal: '', sifatSurat: 'biasa' });
    const unitScope = useRequiredUnitKerjaScope(user, {
        fixedUnitKerjaId: isEditMode ? recordUnitKerjaId : '',
    });
    const resolvedUnitKerjaId = isEditMode ? recordUnitKerjaId : unitScope.unitKerjaId;

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            clearTimeout(navigationTimerRef.current);
            // Halaman ditinggalkan saat berkas masih diunggah: unggahan
            // dihentikan agar surat tidak tersimpan di latar tanpa diketahui.
            pembatalUnggahRef.current?.abort();
        };
    }, []);

    useEffect(() => {
        if (!error || isLoading) return;
        errorRef.current?.focus();
        errorRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }, [error, fieldErrors, isLoading, reducedMotion]);

    // Draf isian di sessionStorage tab ini: bertahan saat sesi berakhir atau
    // halaman dimuat ulang, dihapus saat tersimpan, Batal, atau keluar.
    const { simpanDraf, simpanSekarang, bacaDraf, hapusDraf, tandaiDipulihkan, status: statusDraf } = useDrafIsian({
        userId: user?.id, formulir: 'surat-masuk', idRekod: id,
    });
    const { isDirty, setDirty, resetDirty, dialogTinggalkan } = useUnsavedChanges({ onTinggalkan: hapusDraf });
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi();
    // Draf yang ditawarkan untuk dipulihkan; surat baru memeriksanya saat dibuka,
    // surat yang diubah setelah datanya dimuat.
    const [tawaranDraf, setTawaranDraf] = useState(() => (isEditMode ? null : bacaDraf()));

    // Form state
    const [formData, setFormData] = useState({
        jenisSurat: '',
        sifatSurat: 'biasa',
        nomorSurat: '',
        tanggalSurat: '',
        // Surat baru biasanya diterima hari ini; petugas mengubahnya bila tidak.
        tanggalDiterima: isEditMode ? '' : hariIniJakarta(),
        // No. Agenda; kosong berarti nomor otomatis (hanya saat tambah).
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

    // Sifat surat masuk memuat kelas keamanan; opsi di atas plafon peran pasti
    // ditolak server (403), kecuali sifat yang sudah tersimpan pada rekod ini.
    const opsiSifat = saringOpsiKelas(SIFAT_SURAT_OPTIONS, user?.role, isEditMode ? sifatTersimpan : undefined);
    const sifatDibatasi = adaKelasTersembunyi(SIFAT_SURAT_OPTIONS, user?.role);
    // Draf atau isian awal bisa memuat sifat di luar kewenangan; yang ditampilkan
    // dan dikirim adalah kelas terendah yang diizinkan.
    const sifatDiganti = !isEditMode && Boolean(formData.sifatSurat) && opsiSifat.length > 0
        && !bolehMemilihKelas(user?.role, formData.sifatSurat);
    const sifatSurat = sifatDiganti ? opsiSifat[0].value : formData.sifatSurat;
    // Sifat tersimpan di atas plafon tetap boleh dipertahankan (tidak dikirim ulang),
    // jadi pesan umum "hanya Super Admin" diganti agar tidak bertentangan.
    const sifatDipertahankan = isEditMode && Boolean(sifatTersimpan) && !bolehMemilihKelas(user?.role, sifatTersimpan);
    // Sifat Terbatas ke atas yang baru dipilih membuat surat hanya dapat dibuka
    // lewat persetujuan akses; persetujuan lama terikat pada kelas sebelumnya.
    const sifatPerluPersetujuan = isSifatTerkendali(sifatSurat)
        && (!isEditMode || normalisasiKelas(sifatSurat) !== normalisasiKelas(sifatTersimpan));
    const bantuanSifat = sifatDiganti || sifatDibatasi || sifatPerluPersetujuan;
    const labelSifat = (value) => SIFAT_SURAT_OPTIONS.find(opt => opt.value === value)?.label ?? value;

    const fetchSuratData = useCallback(async () => {
        setIsLoading(true);
        setGagalMuat(false);
        try {
            const data = await suratMasukService.getById(id);
            // getById now succeeds cross-unit and reports how: 'owner' for the
            // owning unit, anything else (e.g. via a rangkaian as pengawas or
            // peserta) is read-only. Never populate the form or write a draft
            // for a record we cannot mutate -- send the reader to the detail
            // page instead.
            if (data.aksesMelalui && data.aksesMelalui !== 'owner') {
                toast({
                    title: 'Tidak dapat diubah',
                    description: 'Surat ini hanya dapat dilihat, tidak dapat diubah.',
                    variant: 'destructive',
                });
                navigate(`/surat/masuk/${id}`);
                return;
            }
            // F5/T24-4: server adalah otoritas atas aksi yang diizinkan.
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
            originalRef.current = {
                nomorSurat: data.nomorSurat || '',
                perihal: data.perihal || '',
                sifatSurat: sifatAwal,
            };
            setSifatTersimpan(sifatAwal);
            setDimuat({
                tanggalSurat: data.tanggalSurat ? data.tanggalSurat.split('T')[0] : '',
                tahun: data.tahun,
                updatedAt: data.updatedAt ?? null,
            });
            // Map fetched data to form fields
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
            // Track existing file info
            if (data.filePath) {
                setExistingFile({
                    path: data.filePath,
                    name: data.fileOriginalName || (data.filePath.startsWith('blob:') || data.filePath.startsWith('gdrive:') ? 'Dokumen Lampiran' : data.filePath.split('/').pop()),
                });
            }
            setTawaranDraf(bacaDraf());
        } catch (err) {
            // Surat berkelas terkendali tanpa persetujuan akses: halaman detail
            // menjelaskan keadaannya dan menyediakan tombol Minta Akses.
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

    // Fetch existing data for edit mode.
    useEffect(() => {
        if (isEditMode && id) {
            void fetchSuratData();
        }
    }, [fetchSuratData, id, isEditMode]);

    // No. Agenda yang diketik dipakai template nomor surat; pratinjau mengikutinya.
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
        }).catch(() => {
            // Creation remains authoritative and allocates the number in its transaction.
        });
        return () => { active = false; };
    }, [formData.tanggalSurat, isEditMode, noAgendaPratinjau, resolvedUnitKerjaId]);

    // Unit tujuan disposisi (D6) & chip instruksi + status jalur akses (§7); tidak dimuat pada edit.
    const { units, instruksi: opsiInstruksi, jalurAksesTerkendali, loading: loadingUnits } = useDisposisiOpsi(isEditMode ? '' : resolvedUnitKerjaId);
    const pisahkanDisposisi = (pilihan = []) => ({
        targets: pilihan.filter((value) => units.some((unit) => unit.id === value)),
        labels: pilihan.filter((value) => !units.some((unit) => unit.id === value)),
    });

    // Peringatan duplikat nomor (§6 Lacak mode cek); tidak aktif pada edit.
    const cekNomor = useLacakSearch(isEditMode ? '' : formData.nomorSurat, { mode: 'cek' });
    const duplikat = cekNomor.data?.kelompok ?? [];

    // Tanggal ke tahun lain: server memindahkan surat ke urutan No. Agenda tahun itu.
    const tahunBaru = isEditMode ? tahunUrutanBaru(dimuat, formData.tanggalSurat) : null;
    // Batas tanggal 2000-2100 seperti server; surat lama di luar rentang tetap dapat diubah tanpa pindah tahun.
    const batasTanggal = !isEditMode || !tahunDiLuarRentang(dimuat?.tanggalSurat);
    // Nomor otomatis berikutnya dari pratinjau, untuk isian No. Agenda.
    const noAgendaOtomatis = !isEditMode && numberPreview?.unitKerjaId === resolvedUnitKerjaId
        && numberPreview?.tanggalSurat === formData.tanggalSurat && Number.isInteger(numberPreview?.nextNumber)
        ? numberPreview.nextNumber : undefined;

    // T24-3: surat bagian rangkaian yang identitasnya berubah wajib disertai alasan koreksi.
    const rangkaianTerkunci = isEditMode && rangkaian?.status === 'diberkaskan';
    const perluAlasanKoreksi = isEditMode && rangkaian != null && (
        formData.nomorSurat !== originalRef.current.nomorSurat
        || formData.perihal !== originalRef.current.perihal
        || formData.sifatSurat !== originalRef.current.sifatSurat
    );

    // Isian yang sudah diubah ditulis ke draf tab ini setelah jeda singkat.
    // Selama tawaran pemulihan terbuka, draf lama tidak ditimpa.
    const namaBerkas = selectedFile?.name ?? null;
    useEffect(() => {
        if (!isDirty || tawaranDraf || saveLocked) return;
        // Surat yang diubah baru punya draf setelah datanya dimuat.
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
        // Versi rekod saat isian mulai diubah: bila surat sudah diubah orang lain
        // sejak itu, server menolak penyimpanan alih-alih menimpanya diam-diam.
        if (isEditMode && data.dimuat && typeof data.dimuat === 'object') setDimuat(data.dimuat);
        setDirty();
        tandaiDipulihkan();
    };

    // Konfirmasi lewat dialog aplikasi; kiriman lain diabaikan selama dialog terbuka.
    const tanya = async (permintaan) => {
        menungguKonfirmasiRef.current = true;
        try {
            return await konfirmasi(permintaan);
        } finally {
            menungguKonfirmasiRef.current = false;
        }
    };

    const batal = () => {
        // Formulir yang sudah diubah ditanya dulu; drafnya dihapus bila ditinggalkan.
        if (!isDirty) hapusDraf();
        navigate('/surat/masuk');
    };

    // Handle input changes
    const handleChange = (field, value) => {
        if (saveLockedRef.current) return;
        setFormData(prev => ({ ...prev, [field]: value }));
        setError(null);
        setFieldErrors(prev => ({ ...prev, [field]: undefined }));
        setDirty();
    };

    // Handle file selection
    const handleFileSelect = (e) => {
        if (saveLockedRef.current) return;
        const file = e.target.files?.[0];
        if (file) {
            const validationError = archiveUploadError(file);
            if (validationError) {
                setError(validationError);
                // Berkas bernama sama (mis. setelah dikecilkan) dapat dipilih lagi.
                e.target.value = '';
                return;
            }
            setSelectedFile(file);
            setError(null);
            setFieldErrors(prev => ({ ...prev, linkDokumen: undefined }));
            setDirty();
        }
    };

    // Remove selected file
    const removeFile = () => {
        if (saveLockedRef.current) return;
        setSelectedFile(null);
        setDirty();
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    // Validate form
    const validateForm = () => {
        if (!resolvedUnitKerjaId) return { message: 'Pilih unit kerja terlebih dahulu' };
        const archiveSelectionError = validateSuratArchiveSelection(formData);
        if (archiveSelectionError) return { message: archiveSelectionError };
        if (!formData.jenisSurat) return { field: 'jenisSurat', message: 'Jenis Surat wajib diisi' };
        if (!formData.tanggalSurat) return { field: 'tanggalSurat', message: 'Tanggal Surat wajib diisi' };
        if ((!isEditMode || tahunBaru !== null) && tahunDiLuarRentang(formData.tanggalSurat)) {
            return { field: 'tanggalSurat', message: PESAN_TAHUN_DI_LUAR_RENTANG };
        }
        const galatDiterima = galatTanggalDiterima(formData.tanggalSurat, formData.tanggalDiterima);
        if (galatDiterima) return { field: 'tanggalDiterima', message: galatDiterima };
        const galatNoAgenda = isEditMode ? null : galatNomorUrut(formData.noUrut, 'No. Agenda');
        if (galatNoAgenda) return { field: 'noUrut', message: galatNoAgenda };
        // Isian hanya-spasi dan isian yang terlalu panjang ditolak di sini,
        // sebelum berkas diunggah, bukan oleh server sesudahnya.
        if (!formData.perihal?.trim()) return { field: 'perihal', message: 'Perihal wajib diisi' };
        if (!formData.dari?.trim()) return { field: 'dari', message: 'Pengirim (Dari) wajib diisi' };
        if (!formData.kepada?.trim()) return { field: 'kepada', message: 'Penerima (Kepada) wajib diisi' };
        const galatPanjang = galatPanjangIsian(formData, BATAS_ISIAN_SURAT_MASUK);
        if (galatPanjang) return galatPanjang;
        // Lampiran opsional; link yang diketik tetap harus berupa alamat lengkap.
        const galatLink = filesEnabled ? linkDokumenError(formData.linkDokumen) : null;
        if (galatLink) return { field: 'linkDokumen', message: galatLink };
        if (perluAlasanKoreksi && alasanKoreksi.trim().length < 10) {
            return { field: 'alasanKoreksi', message: 'Alasan koreksi wajib diisi, minimal 10 karakter' };
        }
        if (!isEditMode) {
            const { targets } = pisahkanDisposisi(formData.disposisi);
            if (targets.length > 0 && isSifatTerkendali(sifatSurat) && !jalurAksesTerkendali) {
                return { field: 'disposisi', message: PESAN_TERKENDALI };
            }
            const galatBatas = targets.length > 0 ? galatBatasWaktu(formData.disposisiBatasWaktu) : null;
            if (galatBatas) return { field: 'disposisiBatasWaktu', message: galatBatas };
        }
        return null;
    };

    // Pesan aplikasi menggantikan balon peramban untuk isian tanggal yang dibatasi min/max.
    const pesanAplikasi = (field, galatUntuk) => gantiPesanPeramban(galatUntuk, (galat) => {
        setError(galat);
        setFieldErrors(prev => ({ ...prev, [field]: galat }));
    });

    // Handle form submission
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saveLockedRef.current || menungguKonfirmasiRef.current) return;
        // Isian terakhir ikut tersimpan di draf bila sesi ternyata sudah berakhir.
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
        // Nomor jauh di atas urutan otomatis tidak dapat diturunkan lagi setelah tersimpan.
        if (!isEditMode && nomorJauhDiAtas(nomorUrutDiketik(formData.noUrut), noAgendaOtomatis)) {
            const lanjut = await tanya({
                judul: 'Simpan dengan nomor ini?',
                pesan: konfirmasiNomorJauh(noAgendaOtomatis),
                aksi: 'Simpan dengan nomor ini',
                batal: 'Ubah nomor',
            });
            if (!lanjut || !mountedRef.current) return;
        }

        // Lock synchronously: consecutive submit events can precede React's next render.
        saveLockedRef.current = true;
        setIsSubmitting(true);
        setError(null);
        setFieldErrors({});
        setKonflikVersi(false);
        const berkasDiunggah = filesEnabled && selectedFile ? selectedFile : null;
        setKemajuanUnggah(berkasDiunggah ? 0 : null);
        // Opsi unggah hanya dikirim bila ada berkas; tanpa berkas pemanggilan layanan tetap tiga argumen.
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

            if (isEditMode) {
                // F-I1: nomor/perihal/sifat hanya dikirim bila pengguna mengubahnya.
                // Nilai lama yang tidak ternormalisasi (sifat NULL, spasi ganda dari
                // impor) jangan sampai terbaca server sebagai koreksi identitas.
                const identitasBerubah = Object.fromEntries(Object.entries(dasar)
                    .filter(([kolom]) => !KOLOM_IDENTITAS.includes(kolom) || formData[kolom] !== originalRef.current[kolom]))
                // Tahun tidak dikirim: server mengikutkannya pada tanggal surat.
                // Versi yang dimuat mencegah perubahan orang lain tertimpa diam-diam.
                await suratMasukService.update(id, {
                    ...identitasBerubah,
                    disposisi: pilihan,
                    ...(perluAlasanKoreksi ? { alasan: alasanKoreksi.trim() } : {}),
                    ...versiDimuat(dimuat?.updatedAt),
                }, berkasDiunggah, ...opsiUnggah);
            } else {
                // Create new surat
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
                await suratMasukService.create({
                    ...dasar,
                    disposisi,
                    ...(referensi ? { referensi: { jenis: 'surat_keluar', id: referensi.suratId } } : {}),
                    ...(noUrut !== undefined ? { noUrut } : {}),
                    tahun: Number(formData.tanggalSurat.slice(0, 4)) || new Date().getFullYear(),
                }, berkasDiunggah, ...opsiUnggah);
            }
            if (!mountedRef.current) return;
            resetDirty();
            hapusDraf();
            setSuccess(true);

            navigationTimerRef.current = setTimeout(() => {
                navigate('/surat/masuk', {
                    state: { message: isEditMode ? 'Surat masuk berhasil diperbarui' : 'Surat masuk berhasil ditambahkan' }
                });
            }, 1500);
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

    // Data diubah orang lain: muat ulang dari server; isian di formulir ini dibuang.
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

    const formatFileSize = (bytes) => {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    };

    // Section Header Component
    const SectionHeader = ({ icon, title, description, step }) => (
        <div className="flex items-start gap-3 pb-4 border-b border-border/50">
            <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                {createElement(icon, { className: 'h-4 w-4 text-primary', 'aria-hidden': true })}
            </div>

            <div className="flex-1">
                <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-foreground">{title}</h3>
                    {step && (
                        <Badge variant="outline" className="text-xs">
                            Langkah {step}
                        </Badge>
                    )}
                </div>
                {description && (
                    <p className="text-sm text-muted-foreground mt-0.5">{description}</p>
                )}
            </div>
        </div>
    );

    // Scroll to top on mount
    useEffect(() => {
        window.scrollTo(0, 0);
    }, []);

    // Progress Scroll Indicator
    const [scrollProgress, setScrollProgress] = useState(0);
    useEffect(() => {
        const handleScroll = () => {
            const totalScroll = document.documentElement.scrollTop;
            const windowHeight = document.documentElement.scrollHeight - document.documentElement.clientHeight;
            const scroll = `${totalScroll / windowHeight}`;
            setScrollProgress(Number(scroll));
        }
        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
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
        <div className="max-w-4xl mx-auto space-y-6 pb-24 relative">
            {/* Sticky Progress Bar */}
            <div className="fixed top-0 left-0 right-0 h-1 bg-muted z-50">
                <div
                    className="h-full bg-primary transition-all duration-150"
                    style={{ width: `${scrollProgress * 100}%` }}
                />
            </div>

            {/* Header */}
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

            {/* Error/Success Alerts */}
            {error && (
                <Alert ref={errorRef} tabIndex={-1} variant="destructive" className="animate-in slide-in-from-top-2">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                        <p>{error}</p>
                        {konflikVersi && (
                            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={muatUlangData}>
                                Muat ulang
                            </Button>
                        )}
                    </AlertDescription>
                </Alert>
            )}

            {success && (
                <Alert className="border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 animate-in slide-in-from-top-2">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertDescription>
                        <p><span className="font-medium">Berhasil!</span> Surat masuk telah disimpan ke sistem.</p>
                    </AlertDescription>
                </Alert>
            )}

            {/* Form */}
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
                {/* Section 1: Jenis & Klasifikasi Surat */}
                <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-6 space-y-5">
                        <SectionHeader
                            icon={FileType}
                            title="Jenis & Sifat Surat"
                            description="Tentukan kategori dan prioritas surat"
                            step={1}
                        />

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            <div className="space-y-2">
                                <Label htmlFor="jenis-surat" className="text-sm font-medium flex items-center gap-2">
                                    <FileText className="h-4 w-4 text-muted-foreground" />
                                    Jenis Surat <span className="text-destructive">*</span>
                                </Label>
                                <SearchableSelect
                                    id="jenis-surat"
                                    ariaLabel="Jenis surat"
                                    aria-invalid={Boolean(fieldErrors.jenisSurat)}
                                    aria-describedby={fieldErrors.jenisSurat ? 'jenis-surat-error' : undefined}
                                    disabled={saveLocked}
                                    options={JENIS_NASKAH_DINAS}
                                    value={formData.jenisSurat}
                                    onValueChange={(v) => handleChange('jenisSurat', v)}
                                    placeholder="Pilih jenis naskah dinas..."
                                    searchPlaceholder="Cari jenis surat..."
                                />
                                {fieldErrors.jenisSurat && <p id="jenis-surat-error" className="text-sm text-destructive">{fieldErrors.jenisSurat}</p>}
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="sifat-surat" className="text-sm font-medium flex items-center gap-2">
                                    <Zap className="h-4 w-4 text-muted-foreground" />
                                    Sifat Surat <span className="text-destructive">*</span>
                                </Label>
                                <SearchableSelect
                                    id="sifat-surat"
                                    ariaLabel="Sifat surat"
                                    aria-invalid={Boolean(fieldErrors.sifatSurat)}
                                    aria-describedby={[bantuanSifat && 'sifat-surat-bantuan', fieldErrors.sifatSurat && 'sifat-surat-error'].filter(Boolean).join(' ') || undefined}
                                    disabled={saveLocked || rangkaianTerkunci}
                                    options={opsiSifat.map(opt => ({ value: opt.value, label: opt.label }))}
                                    value={sifatSurat}
                                    onValueChange={(v) => handleChange('sifatSurat', v)}
                                    placeholder="Pilih sifat surat..."
                                    searchPlaceholder="Cari sifat surat..."
                                />
                                <PesanIsian id="sifat-surat-error" pesan={fieldErrors.sifatSurat} />
                                {bantuanSifat && (
                                    <div id="sifat-surat-bantuan" className="space-y-1">
                                        {sifatDiganti && (
                                            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                                                {`Sifat ${labelSifat(formData.sifatSurat)} tidak dapat Anda pilih, sehingga diganti menjadi ${labelSifat(sifatSurat)}.`}
                                            </p>
                                        )}
                                        {sifatDibatasi && (
                                            <p className="text-xs text-muted-foreground flex items-center gap-1">
                                                <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
                                                {sifatDipertahankan
                                                    ? `Sifat ${labelSifat(sifatTersimpan)} yang sudah tersimpan boleh dipertahankan. Bila diganti lalu disimpan, sifat ini hanya dapat dipilih kembali oleh Super Admin.`
                                                    : PESAN_KELAS_TERBATAS_PERAN}
                                            </p>
                                        )}
                                        {sifatPerluPersetujuan && (
                                            <p className="text-xs text-amber-700 dark:text-amber-300 flex items-start gap-1">
                                                <Info className="h-3 w-3 mt-0.5 shrink-0" aria-hidden="true" />
                                                {PESAN_SURAT_MASUK_PERLU_PERSETUJUAN}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                {/* Section 2: Identitas Surat */}
                <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-6 space-y-5">
                        <SectionHeader
                            icon={Hash}
                            title="Identitas Surat"
                            description="Nomor, tanggal, dan perihal surat"
                            step={2}
                        />

                        {rangkaianTerkunci && (
                            <p className="text-xs font-medium text-amber-700 dark:text-amber-300 flex items-center gap-1">
                                <Lock className="h-3 w-3" aria-hidden="true" />
                                Dikunci karena rangkaian sudah diberkaskan
                            </p>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            <div className="space-y-2">
                                <Label htmlFor="nomor-surat" className="text-sm font-medium flex items-center gap-2">
                                    <Hash className="h-4 w-4 text-muted-foreground" />
                                    Nomor Surat
                                </Label>
                                <Input
                                    id="nomor-surat"
                                    aria-invalid={Boolean(fieldErrors.nomorSurat)}
                                    aria-describedby={fieldErrors.nomorSurat ? 'nomor-surat-error' : undefined}
                                    value={formData.nomorSurat}
                                    onChange={(e) => handleChange('nomorSurat', e.target.value)}
                                    placeholder="Kosongkan untuk nomor otomatis"
                                    disabled={rangkaianTerkunci}
                                    className="h-11 focus-visible:ring-primary"
                                />
                                <PesanIsian id="nomor-surat-error" pesan={fieldErrors.nomorSurat} />
                                <p className="text-xs text-muted-foreground flex items-center gap-1">
                                    <Info className="h-3 w-3" />
                                    Nomor eksternal tetap dipakai bila diisi; jika kosong, template unit diterapkan saat penyimpanan.
                                </p>
                                {numberPreview?.unitKerjaId === resolvedUnitKerjaId
                                    && numberPreview?.tanggalSurat === formData.tanggalSurat
                                    && numberPreview?.noUrut === noAgendaPratinjau
                                    && numberPreview?.nomorSurat && (
                                    <p className="text-xs text-primary">Preview nomor otomatis: <code>{numberPreview.nomorSurat}</code></p>
                                )}
                                {duplikat.length > 0 && (
                                    <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                                        {duplikat[0].rangkaian ? `Nomor sudah terdaftar / terkait ${duplikat[0].rangkaian.kode}` : 'Nomor sudah terdaftar'}
                                    </p>
                                )}
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="tanggal-surat" className="text-sm font-medium flex items-center gap-2">
                                    <Calendar className="h-4 w-4 text-muted-foreground" />
                                    Tanggal Surat <span className="text-destructive">*</span>
                                </Label>
                                <Input
                                    id="tanggal-surat"
                                    type="date"
                                    required
                                    min={batasTanggal ? TANGGAL_SURAT_MIN : undefined}
                                    max={batasTanggal ? TANGGAL_SURAT_MAKS : undefined}
                                    onInvalid={pesanAplikasi('tanggalSurat', v => (v && tahunDiLuarRentang(v) ? PESAN_TAHUN_DI_LUAR_RENTANG : null))}
                                    aria-invalid={Boolean(fieldErrors.tanggalSurat)}
                                    aria-describedby={[fieldErrors.tanggalSurat && 'tanggal-surat-error', tahunBaru && 'tanggal-surat-tahun'].filter(Boolean).join(' ') || undefined}
                                    value={formData.tanggalSurat}
                                    onChange={(e) => handleChange('tanggalSurat', e.target.value)}
                                    className="h-11 focus-visible:ring-primary"
                                />
                                <PesanIsian id="tanggal-surat-error" pesan={fieldErrors.tanggalSurat} />
                                {tahunBaru && (
                                    <p id="tanggal-surat-tahun" className="text-xs font-medium text-amber-700 dark:text-amber-300 flex items-start gap-1">
                                        <Info className="h-3 w-3 mt-0.5 shrink-0" aria-hidden="true" />
                                        {catatanPindahTahun(tahunBaru, 'nomor agenda')}
                                    </p>
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            <div className="space-y-2">
                                <Label htmlFor="tanggal-diterima" className="text-sm font-medium flex items-center gap-2">
                                    <Calendar className="h-4 w-4 text-muted-foreground" />
                                    Tanggal Diterima
                                </Label>
                                <Input
                                    id="tanggal-diterima"
                                    type="date"
                                    min={formData.tanggalSurat || undefined}
                                    max={hariIniJakarta()}
                                    onInvalid={pesanAplikasi('tanggalDiterima', v => galatTanggalDiterima(formData.tanggalSurat, v))}
                                    aria-invalid={Boolean(fieldErrors.tanggalDiterima)}
                                    aria-describedby={[fieldErrors.tanggalDiterima && 'tanggal-diterima-error', 'tanggal-diterima-bantuan'].filter(Boolean).join(' ')}
                                    value={formData.tanggalDiterima ?? ''}
                                    onChange={(e) => handleChange('tanggalDiterima', e.target.value)}
                                    className="h-11 focus-visible:ring-primary"
                                />
                                <PesanIsian id="tanggal-diterima-error" pesan={fieldErrors.tanggalDiterima} />
                                <p id="tanggal-diterima-bantuan" className="text-xs text-muted-foreground flex items-start gap-1">
                                    <Info className="h-3 w-3 mt-0.5 shrink-0" aria-hidden="true" />
                                    {PETUNJUK_TANGGAL_DITERIMA}
                                </p>
                            </div>
                            {!isEditMode && (
                                <div className="space-y-2">
                                    <Label htmlFor="no-agenda" className="text-sm font-medium flex items-center gap-2">
                                        <Hash className="h-4 w-4 text-muted-foreground" />
                                        No. Agenda
                                    </Label>
                                    <Input
                                        id="no-agenda"
                                        inputMode="numeric"
                                        autoComplete="off"
                                        maxLength={6}
                                        aria-invalid={Boolean(fieldErrors.noUrut)}
                                        aria-describedby={[fieldErrors.noUrut && 'no-agenda-error', 'no-agenda-bantuan', noAgendaOtomatis && 'no-agenda-otomatis'].filter(Boolean).join(' ')}
                                        value={formData.noUrut ?? ''}
                                        onChange={(e) => handleChange('noUrut', e.target.value)}
                                        placeholder="Otomatis"
                                        className="h-11 focus-visible:ring-primary"
                                    />
                                    <PesanIsian id="no-agenda-error" pesan={fieldErrors.noUrut} />
                                    <p id="no-agenda-bantuan" className="text-xs text-muted-foreground flex items-start gap-1">
                                        <Info className="h-3 w-3 mt-0.5 shrink-0" aria-hidden="true" />
                                        {PETUNJUK_NO_AGENDA}
                                    </p>
                                    {noAgendaOtomatis && (
                                        <p id="no-agenda-otomatis" className="text-xs text-primary">{`Nomor otomatis berikutnya: ${noAgendaOtomatis}`}</p>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="perihal-surat" className="text-sm font-medium">
                                Perihal <span className="text-destructive">*</span>
                            </Label>
                            <Textarea
                                id="perihal-surat"
                                required
                                aria-invalid={Boolean(fieldErrors.perihal)}
                                aria-describedby={fieldErrors.perihal ? 'perihal-surat-error' : undefined}
                                value={formData.perihal}
                                onChange={(e) => handleChange('perihal', e.target.value)}
                                placeholder="Tuliskan perihal/hal surat..."
                                rows={3}
                                disabled={rangkaianTerkunci}
                                className="resize-none focus-visible:ring-primary"
                            />
                            <PesanIsian id="perihal-surat-error" pesan={fieldErrors.perihal} />
                        </div>

                        {perluAlasanKoreksi && (
                            <div className="space-y-2">
                                <Label htmlFor="alasan-koreksi" className="text-sm font-medium">
                                    Alasan koreksi <span className="text-destructive">*</span>
                                </Label>
                                <Textarea
                                    id="alasan-koreksi"
                                    required
                                    value={alasanKoreksi}
                                    onChange={(e) => {
                                        setAlasanKoreksi(e.target.value);
                                        setError(null);
                                        setFieldErrors(prev => ({ ...prev, alasanKoreksi: undefined }));
                                        setDirty();
                                    }}
                                    placeholder="Jelaskan perubahan nomor/perihal/sifat surat ini..."
                                    rows={3}
                                    aria-invalid={Boolean(fieldErrors.alasanKoreksi)}
                                    aria-describedby={fieldErrors.alasanKoreksi ? 'alasan-koreksi-error' : undefined}
                                    className="resize-none focus-visible:ring-primary"
                                />
                                <p className="text-xs text-muted-foreground">
                                    Surat ini bagian dari rangkaian; perubahan nomor/perihal/sifat dicatat.
                                </p>
                                {fieldErrors.alasanKoreksi && <p id="alasan-koreksi-error" className="text-sm text-destructive">{fieldErrors.alasanKoreksi}</p>}
                            </div>
                        )}
                    </CardContent>
                </Card>

                {!isEditMode && (
                    <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                        <CardContent className="p-6 space-y-5">
                            <SectionHeader
                                icon={LinkIcon}
                                title="Nomor Referensi (surat kita)"
                                description="Isi bila surat ini membalas surat keluar kita (opsional)"
                            />
                            <ReferensiSection
                                referensi={referensi}
                                jenisFilter="surat_keluar"
                                label="Nomor Referensi (surat kita)"
                                relasiTetap
                                onPilih={(pilihan) => { setReferensi({ ...pilihan, jenisRelasi: 'merujuk' }); setDirty(); }}
                                onHapus={() => { setReferensi(null); setDirty(); }}
                                onUbahRelasi={() => undefined}
                                disabled={saveLocked || !resolvedUnitKerjaId}
                            />
                        </CardContent>
                    </Card>
                )}

                {/* Section 3: Pengirim & Penerima */}
                <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-6 space-y-5">
                        <SectionHeader
                            icon={Users}
                            title="Pengirim & Penerima"
                            description="Informasi asal dan tujuan surat"
                            step={3}
                        />

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            <div className="space-y-2">
                                <Label htmlFor="pengirim-surat" className="text-sm font-medium flex items-center gap-2">
                                    <User className="h-4 w-4 text-muted-foreground" />
                                    Dari (Pengirim) <span className="text-destructive">*</span>
                                </Label>
                                <Input
                                    id="pengirim-surat"
                                    required
                                    aria-invalid={Boolean(fieldErrors.dari)}
                                    aria-describedby={fieldErrors.dari ? 'pengirim-surat-error' : undefined}
                                    value={formData.dari}
                                    onChange={(e) => handleChange('dari', e.target.value)}
                                    placeholder="Instansi/nama pengirim surat"
                                    className="h-11 focus-visible:ring-primary"
                                />
                                <PesanIsian id="pengirim-surat-error" pesan={fieldErrors.dari} />
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="penerima-surat" className="text-sm font-medium flex items-center gap-2">
                                    <Users className="h-4 w-4 text-muted-foreground" />
                                    Kepada (Penerima) <span className="text-destructive">*</span>
                                </Label>
                                <Input
                                    id="penerima-surat"
                                    required
                                    aria-invalid={Boolean(fieldErrors.kepada)}
                                    aria-describedby={fieldErrors.kepada ? 'penerima-surat-error' : undefined}
                                    value={formData.kepada}
                                    onChange={(e) => handleChange('kepada', e.target.value)}
                                    placeholder="Unit kerja/pejabat penerima"
                                    className="h-11 focus-visible:ring-primary"
                                />
                                <PesanIsian id="penerima-surat-error" pesan={fieldErrors.kepada} />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            <div className="space-y-2">
                                <Label htmlFor="keterangan-surat" className="text-sm font-medium flex items-center gap-2">
                                    <Info className="h-4 w-4 text-muted-foreground" />
                                    Keterangan
                                </Label>
                                <Select
                                    value={formData.keterangan}
                                    onValueChange={(v) => handleChange('keterangan', v)}
                                >
                                    <SelectTrigger id="keterangan-surat" className="h-11 focus-visible:ring-primary">
                                        <SelectValue placeholder="Pilih keterangan..." />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {KETERANGAN_OPTIONS.map(opt => (
                                            <SelectItem key={opt.value} value={opt.value}>
                                                <span className="flex items-center gap-2">
                                                    <span>{opt.icon}</span>
                                                    {opt.label}
                                                </span>
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                <PesanIsian id="keterangan-surat-error" pesan={fieldErrors.keterangan} />
                            </div>

                            <div className="space-y-2 md:col-span-2">
                                <DisposisiRegistrasiSection
                                    isEditMode={isEditMode}
                                    units={units}
                                    value={formData.disposisi}
                                    onChange={(val) => {
                                        handleChange('disposisi', val);
                                        if (!val.includes(formData.disposisiPj)) handleChange('disposisiPj', '');
                                    }}
                                    penanggungJawab={formData.disposisiPj}
                                    onPenanggungJawab={(unitId) => handleChange('disposisiPj', unitId)}
                                    batasWaktu={formData.disposisiBatasWaktu}
                                    onBatasWaktu={(value) => handleChange('disposisiBatasWaktu', value)}
                                    errorBatasWaktu={fieldErrors.disposisiBatasWaktu}
                                    onBatasWaktuInvalid={pesanAplikasi('disposisiBatasWaktu', v => galatBatasWaktu(v))}
                                    instruksi={formData.disposisiInstruksi}
                                    onInstruksi={(value) => handleChange('disposisiInstruksi', value)}
                                    opsiInstruksi={opsiInstruksi}
                                    disabled={saveLocked || (!isEditMode && loadingUnits)}
                                    error={fieldErrors.disposisi}
                                />
                                {!isEditMode && referensi?.unitKerjaId && units.some((unit) => unit.id === referensi.unitKerjaId)
                                    && !formData.disposisi.includes(referensi.unitKerjaId) && (
                                    <Button type="button" variant="outline" size="sm"
                                        onClick={() => handleChange('disposisi', [...formData.disposisi, referensi.unitKerjaId])}>
                                        {`Disposisikan ke ${referensi.unitNama}`}
                                    </Button>
                                )}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                {/* Section 4: Klasifikasi & Arsip */}
                <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-6 space-y-5">
                        <SectionHeader
                            icon={FolderOpen}
                            title="Klasifikasi Arsip"
                            description="Pengelompokan untuk kebutuhan kearsipan (opsional)"
                            step={4}
                        />

                        <div className="space-y-2">
                            <Label htmlFor="klasifikasi-arsip" className="text-sm font-medium flex items-center gap-2">
                                <FolderOpen className="h-4 w-4 text-muted-foreground" />
                                Klasifikasi
                            </Label>
                            <KlasifikasiPicker
                                id="klasifikasi-arsip"
                                value={formData.klasifikasiKode}
                                selectedClassification={archiveRules.classification}
                                selectedRetention={archiveRules.retention}
                                disabled={saveLocked}
                                onChange={(kode, klasifikasi, jra) => {
                                    if (saveLockedRef.current) return;
                                    setFormData(prev => ({
                                        ...prev,
                                        ...buildSuratArchiveSelection(kode, klasifikasi, jra),
                                    }));
                                    setError(null);
                                    setDirty();
                                }}
                                label="Klik untuk memilih klasifikasi arsip..."
                            />
                            <PesanIsian
                                id="klasifikasi-arsip-error"
                                pesan={fieldErrors.klasifikasiItemId || fieldErrors.jraItemId || fieldErrors.klasifikasiKode || fieldErrors.klasifikasiUraian}
                            />
                            <p className="text-xs text-muted-foreground">
                                Pilih pasangan klasifikasi dan JRA. Pilihan ini diteruskan saat surat diberkaskan menjadi arsip; perhitungan retensi mengikuti pemicu yang dicatat pada siklus hidup arsip.
                            </p>
                        </div>
                    </CardContent>
                </Card>

                {/* Section 5: Lampiran Dokumen */}
                {filesEnabled && (
                <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-6 space-y-5">
                        <SectionHeader
                            icon={Upload}
                            title="Lampiran Dokumen"
                            description="Unggah berkas atau masukkan link dokumen (opsional)"
                            step={5}
                        />

                        <div className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="link-dokumen" className="text-sm font-medium flex items-center gap-2">
                                    <LinkIcon className="h-4 w-4 text-muted-foreground" />
                                    Link Dokumen
                                </Label>
                                <Input
                                    id="link-dokumen"
                                    aria-invalid={Boolean(fieldErrors.linkDokumen)}
                                    aria-describedby={fieldErrors.linkDokumen ? 'link-dokumen-error' : undefined}
                                    value={formData.linkDokumen}
                                    onChange={(e) => handleChange('linkDokumen', e.target.value)}
                                    placeholder="https://drive.google.com/..."
                                    className="h-11 focus-visible:ring-primary"
                                />
                            </div>

                            {fieldErrors.linkDokumen && <p id="link-dokumen-error" className="text-sm text-destructive">{fieldErrors.linkDokumen}</p>}
                            <div className="relative">
                                <div className="absolute inset-0 flex items-center">
                                    <span className="w-full border-t border-border/50" />
                                </div>
                                <div className="relative flex justify-center text-xs uppercase">
                                    <span className="bg-card px-2 text-muted-foreground">atau</span>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="berkas-surat-masuk" className="text-sm font-medium flex items-center gap-2">
                                    <Upload className="h-4 w-4 text-muted-foreground" />
                                    Upload Berkas
                                </Label>
                                <div
                                    className={`relative border-2 border-dashed rounded-xl p-8 text-center transition-all ${selectedFile
                                        ? 'cursor-default border-emerald-400 bg-emerald-50/50'
                                        : isDragging
                                            ? 'cursor-pointer border-primary bg-primary/5 scale-[1.02] shadow-lg'
                                            : 'cursor-pointer border-border hover:border-primary/50 hover:bg-muted/30 group'
                                        }`}
                                    onClick={() => !selectedFile && fileInputRef.current?.click()}
                                    role={selectedFile ? undefined : 'button'}
                                    tabIndex={selectedFile || saveLocked ? undefined : 0}
                                    aria-label={selectedFile ? undefined : 'Pilih berkas untuk diunggah'}
                                    aria-disabled={saveLocked}
                                    onKeyDown={selectedFile ? undefined : (e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            fileInputRef.current?.click();
                                        }
                                    }}
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                    }}
                                    onDragEnter={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setIsDragging(true);
                                    }}
                                    onDragLeave={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setIsDragging(false);
                                    }}
                                    onDrop={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setIsDragging(false);
                                        handleFileSelect({ target: { files: e.dataTransfer.files } });
                                    }}
                                >
                                    <input
                                        id="berkas-surat-masuk"
                                        ref={fileInputRef}
                                        type="file"
                                        accept=".pdf,application/pdf"
                                        onChange={handleFileSelect}
                                        className="hidden"
                                    />
                                    {selectedFile ? (
                                        <div className="flex flex-wrap items-center justify-center gap-3">
                                            <div className="p-2 bg-emerald-100 dark:bg-emerald-500/15 rounded-lg">
                                                <FileText className="h-6 w-6 text-emerald-600" />
                                            </div>
                                            <div className="text-left">
                                                <p className="font-medium text-emerald-700 dark:text-emerald-300">{selectedFile.name}</p>
                                                <p className="text-sm text-emerald-600">{formatFileSize(selectedFile.size)}</p>
                                            </div>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => fileInputRef.current?.click()}
                                            >
                                                Ganti berkas
                                            </Button>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                className="ml-2 hover:bg-red-100 dark:hover:bg-red-500/15 hover:text-red-600"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    removeFile();
                                                }}
                                            >
                                                <X className="h-4 w-4" />
                                                <span className="sr-only">Hapus berkas {selectedFile.name}</span>
                                            </Button>
                                        </div>
                                    ) : isDragging ? (
                                        <div className="space-y-2">
                                            <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center animate-pulse">
                                                <Upload className="h-6 w-6 text-primary" />
                                            </div>
                                            <div>
                                                <p className="text-sm font-semibold text-primary">
                                                    Lepaskan file di sini
                                                </p>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            <div className="mx-auto w-12 h-12 rounded-full bg-muted group-hover:bg-primary/10 flex items-center justify-center transition-colors">
                                                <Upload className="h-6 w-6 text-muted-foreground group-hover:text-primary transition-colors" />
                                            </div>
                                            <div>
                                                <p className="text-sm font-medium text-foreground">
                                                    Seret file ke sini atau klik untuk memilih berkas
                                                </p>
                                                <p className="text-xs text-muted-foreground mt-1">
                                                    PDF (maks. 10 MiB)
                                                </p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="flex items-start gap-2 p-3 rounded-lg bg-blue-50 dark:bg-blue-500/15 border border-blue-100">
                                <Info className="h-4 w-4 text-blue-500 flex-shrink-0 mt-0.5" />
                                <p className="text-xs text-blue-700 dark:text-blue-300">
                                    <strong>Catatan:</strong> {CATATAN_LAMPIRAN_OPSIONAL}
                                    {!formData.linkDokumen && !selectedFile && !existingFile && ` ${PETUNJUK_LAMPIRAN_MENYUSUL}`}
                                </p>
                            </div>
                        </div>
                    </CardContent>
                </Card>
                )}

                </fieldset>

                {/* Floating Action Bar: di luar fieldset agar Batalkan unggah tetap dapat ditekan saat menyimpan. */}
                <div className="fixed bottom-0 left-0 right-0 p-4 bg-card/80 backdrop-blur-md border-t border-border/50 z-40 flex items-center justify-between sm:justify-end gap-3 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)]">
                    <div className="mr-auto flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
                        <div className="hidden sm:block">
                            <StatusDrafIsian status={statusDraf} />
                        </div>
                        <KemajuanUnggah persen={kemajuanUnggah} />
                    </div>

                    {unggahBisaDibatalkan ? (
                        <Button type="button" variant="outline" size="lg" onClick={batalkanUnggah} className="rounded-full px-6">
                            Batalkan unggah
                        </Button>
                    ) : (
                        <Button type="button" variant="outline" size="lg" disabled={saveLocked} onClick={batal} className="rounded-full px-6">
                            Batal
                        </Button>
                    )}
                    <Button
                        type="submit"
                        size="lg"
                        disabled={saveLocked || !resolvedUnitKerjaId || unitScope.loading}
                        className="min-w-[140px] bg-primary hover:bg-primary/90 rounded-full px-8 shadow-lg shadow-primary/20 hover:shadow-primary/40 transition-all"
                    >
                        {isSubmitting ? (
                            <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                {kemajuanUnggah !== null && kemajuanUnggah < 100 ? `Mengunggah ${kemajuanUnggah}%` : 'Menyimpan...'}
                            </>
                        ) : (
                            <>
                                <Save className="h-4 w-4 mr-2" />
                                {success ? 'Tersimpan' : isEditMode ? 'Perbarui' : 'Simpan'}
                            </>
                        )}
                    </Button>
                </div>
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
