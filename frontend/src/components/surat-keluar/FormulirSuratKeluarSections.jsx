import { JENIS_NASKAH_DINAS } from '@/lib/jenis-naskah';
import { PESAN_KELAS_TERBATAS_PERAN } from '@/lib/kelas-keamanan';
import { sifatSuratKeluarOptions } from '@/lib/sifat-surat-keluar';
import {
    PESAN_TAHUN_DI_LUAR_RENTANG, PETUNJUK_NO_URUT, TANGGAL_SURAT_MAKS, TANGGAL_SURAT_MIN, catatanPindahTahun, tahunDiLuarRentang,
} from '@/lib/surat-nomor-urut';
import { KlasifikasiPicker } from '@/components/KlasifikasiPicker';
import { ReferensiSection } from '@/components/surat-keluar/ReferensiSection';
import { KepalaBagian } from '@/components/surat/KerangkaFormulirSurat';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
    Calendar, FileText, FileType, FolderOpen, Hash, Info, Reply, Users, Zap,
} from 'lucide-react';

export function IdentitasSuratKeluarSection({
    mode,
    isEditMode,
    referensi,
    onPilihReferensi,
    onHapusReferensi,
    onUbahRelasiReferensi,
    autoOpenReferensi,
    formData,
    fieldErrors,
    numberPreview,
    resolvedUnitKerjaId,
    noUrutPratinjau,
    noUrutOtomatis,
    duplikat,
    batasTanggal,
    tahunBaru,
    saveLocked,
    pesanAplikasi,
    onChange,
}) {
    return (
        <>
            <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                <CardContent className="p-6 space-y-5">
                    <KepalaBagian
                        warna="emerald"
                        icon={Reply}
                        title={mode === 'inisiatif' ? 'Asal Naskah' : 'Nomor Referensi'}
                        description={mode === 'inisiatif'
                            ? 'Surat inisiatif memulai alur surat baru'
                            : 'Kaitkan dengan surat masuk atau surat keluar yang ditindaklanjuti (opsional)'}
                    />
                    <ReferensiSection
                        mode={mode}
                        referensi={referensi}
                        onPilih={onPilihReferensi}
                        onHapus={onHapusReferensi}
                        onUbahRelasi={onUbahRelasiReferensi}
                        disabled={saveLocked || isEditMode || !resolvedUnitKerjaId}
                        autoOpen={autoOpenReferensi}
                    />
                </CardContent>
            </Card>

            <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                <CardContent className="p-6 space-y-5">
                    <KepalaBagian
                        warna="emerald"
                        icon={FileType}
                        title="Jenis Naskah Dinas"
                        description="Pilih jenis naskah dinas yang akan dikirim"
                        step={1}
                    />

                    <div className="space-y-2">
                        <Label htmlFor="naskah-dinas" className="text-sm font-medium flex items-center gap-2">
                            <FileText className="h-4 w-4 text-muted-foreground" />
                            Naskah Dinas <span className="text-destructive">*</span>
                        </Label>
                        <SearchableSelect
                            id="naskah-dinas"
                            ariaLabel="Jenis naskah dinas"
                            aria-invalid={Boolean(fieldErrors.naskahDinas)}
                            aria-describedby={fieldErrors.naskahDinas ? 'naskah-dinas-error' : undefined}
                            disabled={saveLocked}
                            options={JENIS_NASKAH_DINAS}
                            value={formData.naskahDinas}
                            onValueChange={(v) => onChange('naskahDinas', v)}
                            placeholder="Pilih jenis naskah dinas..."
                            searchPlaceholder="Cari jenis naskah dinas..."
                        />
                        {fieldErrors.naskahDinas && <p id="naskah-dinas-error" className="text-sm text-destructive">{fieldErrors.naskahDinas}</p>}
                    </div>
                </CardContent>
            </Card>

            <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                <CardContent className="p-6 space-y-5">
                    <KepalaBagian
                        warna="emerald"
                        icon={Hash}
                        title="Identitas Surat"
                        description="Nomor, tanggal, dan perihal surat keluar"
                        step={2}
                    />

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <div className="space-y-2">
                            <Label htmlFor="nomor-surat-keluar" className="text-sm font-medium flex items-center gap-2">
                                <Hash className="h-4 w-4 text-muted-foreground" />
                                Nomor Surat
                            </Label>
                            <Input
                                id="nomor-surat-keluar"
                                aria-invalid={Boolean(fieldErrors.nomorSurat)}
                                aria-describedby={fieldErrors.nomorSurat ? 'nomor-surat-keluar-error' : undefined}
                                value={formData.nomorSurat}
                                onChange={(e) => onChange('nomorSurat', e.target.value)}
                                placeholder="Kosongkan untuk nomor otomatis"
                                className="h-11 focus-visible:ring-emerald-500"
                            />
                            {fieldErrors.nomorSurat && <p id="nomor-surat-keluar-error" className="text-sm text-destructive">{fieldErrors.nomorSurat}</p>}
                            <p className="text-xs text-muted-foreground flex items-center gap-1">
                                <Info className="h-3 w-3" />
                                Jika kosong, nomor dibuat dari template unit di dalam transaksi; nomor manual tetap dipertahankan.
                            </p>
                            {numberPreview?.unitKerjaId === resolvedUnitKerjaId
                                && numberPreview?.tanggalSurat === formData.tanggalSurat
                                && numberPreview?.naskahDinas === formData.naskahDinas
                                && numberPreview?.noUrut === noUrutPratinjau
                                && numberPreview?.nomorSurat && (
                                <p className="text-xs text-emerald-700 dark:text-emerald-300">Preview dari template unit: <code>{numberPreview.nomorSurat}</code></p>
                            )}
                            {duplikat.length > 0 && (
                                <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                                    {duplikat[0].rangkaian ? `Nomor sudah terdaftar / terkait ${duplikat[0].rangkaian.kode}` : 'Nomor sudah terdaftar'}
                                </p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="tanggal-surat-keluar" className="text-sm font-medium flex items-center gap-2">
                                <Calendar className="h-4 w-4 text-muted-foreground" />
                                Tanggal Surat <span className="text-destructive">*</span>
                            </Label>
                            <Input
                                id="tanggal-surat-keluar"
                                type="date"
                                required
                                onInvalid={pesanAplikasi('tanggalSurat', v => (v && tahunDiLuarRentang(v) ? PESAN_TAHUN_DI_LUAR_RENTANG : null))}
                                min={batasTanggal ? TANGGAL_SURAT_MIN : undefined}
                                max={batasTanggal ? TANGGAL_SURAT_MAKS : undefined}
                                aria-invalid={Boolean(fieldErrors.tanggalSurat)}
                                aria-describedby={[fieldErrors.tanggalSurat && 'tanggal-surat-keluar-error', tahunBaru && 'tanggal-surat-keluar-tahun'].filter(Boolean).join(' ') || undefined}
                                value={formData.tanggalSurat}
                                onChange={(e) => onChange('tanggalSurat', e.target.value)}
                                className="h-11 focus-visible:ring-emerald-500"
                            />
                            {fieldErrors.tanggalSurat && <p id="tanggal-surat-keluar-error" className="text-sm text-destructive">{fieldErrors.tanggalSurat}</p>}
                            {tahunBaru && (
                                <p id="tanggal-surat-keluar-tahun" className="text-xs font-medium text-amber-700 dark:text-amber-300 flex items-start gap-1">
                                    <Info className="h-3 w-3 mt-0.5 shrink-0" aria-hidden="true" />
                                    {catatanPindahTahun(tahunBaru, 'nomor urut')}
                                </p>
                            )}
                        </div>
                    </div>

                    {!isEditMode && (
                        <div className="space-y-2 md:max-w-xs">
                            <Label htmlFor="no-urut-keluar" className="text-sm font-medium flex items-center gap-2">
                                <Hash className="h-4 w-4 text-muted-foreground" />
                                No. Urut
                            </Label>
                            <Input
                                id="no-urut-keluar"
                                inputMode="numeric"
                                autoComplete="off"
                                maxLength={6}
                                aria-invalid={Boolean(fieldErrors.noUrut)}
                                aria-describedby={[fieldErrors.noUrut && 'no-urut-keluar-error', 'no-urut-keluar-bantuan', noUrutOtomatis && 'no-urut-keluar-otomatis'].filter(Boolean).join(' ')}
                                value={formData.noUrut ?? ''}
                                onChange={(e) => onChange('noUrut', e.target.value)}
                                placeholder="Otomatis"
                                className="h-11 focus-visible:ring-emerald-500"
                            />
                            {fieldErrors.noUrut && <p id="no-urut-keluar-error" className="text-sm text-destructive">{fieldErrors.noUrut}</p>}
                            <p id="no-urut-keluar-bantuan" className="text-xs text-muted-foreground flex items-start gap-1">
                                <Info className="h-3 w-3 mt-0.5 shrink-0" aria-hidden="true" />
                                {PETUNJUK_NO_URUT}
                            </p>
                            {noUrutOtomatis && (
                                <p id="no-urut-keluar-otomatis" className="text-xs text-emerald-700 dark:text-emerald-300">{`Nomor otomatis berikutnya: ${noUrutOtomatis}`}</p>
                            )}
                        </div>
                    )}

                    <div className="space-y-2">
                        <Label htmlFor="perihal-surat-keluar" className="text-sm font-medium">
                            Perihal <span className="text-destructive">*</span>
                        </Label>
                        <Textarea
                            id="perihal-surat-keluar"
                            required
                            aria-invalid={Boolean(fieldErrors.perihal)}
                            aria-describedby={fieldErrors.perihal ? 'perihal-surat-keluar-error' : undefined}
                            value={formData.perihal}
                            onChange={(e) => onChange('perihal', e.target.value)}
                            placeholder="Tuliskan perihal/hal surat..."
                            rows={3}
                            className="resize-none focus-visible:ring-emerald-500"
                        />
                        {fieldErrors.perihal && <p id="perihal-surat-keluar-error" className="text-sm text-destructive">{fieldErrors.perihal}</p>}
                    </div>

                    <div className="space-y-2 md:max-w-xs">
                        <Label htmlFor="sifat-surat-keluar" className="text-sm font-medium flex items-center gap-2">
                            <Zap className="h-4 w-4 text-muted-foreground" />
                            Sifat Surat
                        </Label>
                        <SearchableSelect
                            id="sifat-surat-keluar"
                            ariaLabel="Sifat surat keluar"
                            disabled={saveLocked}
                            options={sifatSuratKeluarOptions(formData.sifatSurat)}
                            value={formData.sifatSurat}
                            onValueChange={(v) => onChange('sifatSurat', v)}
                            placeholder="Belum tercatat"
                            searchPlaceholder="Cari sifat surat..."
                        />
                    </div>
                </CardContent>
            </Card>
        </>
    );
}

export function TujuanKlasifikasiSuratKeluarSection({
    formData,
    fieldErrors,
    archiveRules,
    klasifikasiKeamanan,
    opsiKelas,
    kelasDiganti,
    kelasDibatasi,
    kelasDipertahankan,
    kelasTersimpan,
    labelKelas,
    saveLocked,
    onChange,
    onArchiveRuleChange,
}) {
    return (
        <>
            <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                <CardContent className="p-6 space-y-5">
                    <KepalaBagian
                        warna="emerald"
                        icon={Users}
                        title="Tujuan Surat"
                        description="Penerima surat keluar"
                        step={3}
                    />

                    <div className="space-y-2">
                        <Label htmlFor="penerima-surat-keluar" className="text-sm font-medium flex items-center gap-2">
                            <Users className="h-4 w-4 text-muted-foreground" />
                            Kepada <span className="text-destructive">*</span>
                        </Label>
                        <Input
                            id="penerima-surat-keluar"
                            required
                            aria-invalid={Boolean(fieldErrors.kepada)}
                            aria-describedby={fieldErrors.kepada ? 'penerima-surat-keluar-error' : undefined}
                            value={formData.kepada}
                            onChange={(e) => onChange('kepada', e.target.value)}
                            placeholder="Instansi/nama penerima surat"
                            className="h-11 focus-visible:ring-emerald-500"
                        />
                        {fieldErrors.kepada && <p id="penerima-surat-keluar-error" className="text-sm text-destructive">{fieldErrors.kepada}</p>}
                    </div>
                </CardContent>
            </Card>

            <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                <CardContent className="p-6 space-y-5">
                    <KepalaBagian
                        warna="emerald"
                        icon={FolderOpen}
                        title="Klasifikasi Arsip"
                        description="Pengelompokan untuk kebutuhan kearsipan (opsional)"
                        step={4}
                    />

                    <div className="grid gap-5 md:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="klasifikasi-surat-keluar" className="text-sm font-medium flex items-center gap-2">
                                <FolderOpen className="h-4 w-4 text-muted-foreground" />
                                Klasifikasi
                            </Label>
                            <KlasifikasiPicker
                                id="klasifikasi-surat-keluar"
                                value={formData.klasifikasiFasilitatifKode || formData.klasifikasiSubstantifKode}
                                selectedClassification={archiveRules.classification}
                                selectedRetention={archiveRules.retention}
                                disabled={saveLocked}
                                onChange={onArchiveRuleChange}
                                label="Klik untuk memilih klasifikasi arsip..."
                            />
                            <p className="text-xs text-muted-foreground">
                                Pilih pasangan klasifikasi dan JRA. Pilihan ini diteruskan saat surat diberkaskan menjadi arsip; perhitungan retensi mengikuti pemicu yang dicatat pada siklus hidup arsip.
                            </p>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="klasifikasi-keamanan-surat-keluar" className="text-sm font-medium">
                                Klasifikasi Keamanan <span className="text-destructive">*</span>
                            </Label>
                            <Select
                                value={klasifikasiKeamanan}
                                onValueChange={(value) => onChange('klasifikasiKeamanan', value)}
                            >
                                <SelectTrigger
                                    id="klasifikasi-keamanan-surat-keluar"
                                    aria-label="Klasifikasi keamanan"
                                    aria-describedby="klasifikasi-keamanan-bantuan"
                                    className="h-11"
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {opsiKelas.map(opt => (
                                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <div id="klasifikasi-keamanan-bantuan" className="space-y-1">
                                {kelasDiganti && (
                                    <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                                        {`Klasifikasi ${labelKelas(formData.klasifikasiKeamanan)} tidak dapat Anda pilih, sehingga diganti menjadi ${labelKelas(klasifikasiKeamanan)}.`}
                                    </p>
                                )}
                                <p className="text-xs text-muted-foreground">
                                    Rekod Terbatas atau lebih tinggi memerlukan persetujuan akses berjangka sebelum dapat ditayangkan atau dikelola.
                                </p>
                                {kelasDibatasi && (
                                    <p className="text-xs text-muted-foreground">
                                        {kelasDipertahankan
                                            ? `Kelas ${labelKelas(kelasTersimpan)} yang sudah tersimpan boleh dipertahankan. Bila diganti lalu disimpan, kelas ini hanya dapat dipilih kembali oleh Super Admin.`
                                            : PESAN_KELAS_TERBATAS_PERAN}
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>
        </>
    );
}
