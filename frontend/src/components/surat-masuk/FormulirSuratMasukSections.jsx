import { JENIS_NASKAH_DINAS } from '@/lib/jenis-naskah';
import { PESAN_KELAS_TERBATAS_PERAN, PESAN_SURAT_MASUK_PERLU_PERSETUJUAN } from '@/lib/kelas-keamanan';
import {
    PESAN_TAHUN_DI_LUAR_RENTANG, PETUNJUK_NO_AGENDA, TANGGAL_SURAT_MAKS, TANGGAL_SURAT_MIN, catatanPindahTahun, tahunDiLuarRentang,
} from '@/lib/surat-nomor-urut';
import { PETUNJUK_TANGGAL_DITERIMA, galatTanggalDiterima } from '@/lib/tanggal-diterima';
import { galatBatasWaktu, hariIniJakarta } from '@/lib/tindak-lanjut';
import { KlasifikasiPicker } from '@/components/KlasifikasiPicker';
import { ReferensiSection } from '@/components/surat-keluar/ReferensiSection';
import { DisposisiRegistrasiSection } from '@/components/surat-masuk/DisposisiRegistrasiSection';
import { KepalaBagian } from '@/components/surat/KerangkaFormulirSurat';
import { KETERANGAN_OPTIONS, SIFAT_SURAT_OPTIONS } from './surat-masuk-form-helpers';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
    Calendar, FileText, FileType, FolderOpen, Hash, Info, Link as LinkIcon, Lock, User, Users, Zap,
} from 'lucide-react';

const PesanIsian = ({ id, pesan }) => (pesan ? <p id={id} className="text-sm text-destructive">{pesan}</p> : null);
const labelSifat = (value) => SIFAT_SURAT_OPTIONS.find(opt => opt.value === value)?.label ?? value;

export function JenisSifatSuratMasukSection({
    formData,
    sifatSurat,
    opsiSifat,
    bantuanSifat,
    sifatDiganti,
    sifatDibatasi,
    sifatDipertahankan,
    sifatTersimpan,
    sifatPerluPersetujuan,
    fieldErrors,
    saveLocked,
    rangkaianTerkunci,
    onChange,
}) {
    return (
        <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
            <CardContent className="p-6 space-y-5">
                <KepalaBagian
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
                            onValueChange={(v) => onChange('jenisSurat', v)}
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
                            onValueChange={(v) => onChange('sifatSurat', v)}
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
    );
}

export function IdentitasSuratMasukSection({
    isEditMode,
    formData,
    fieldErrors,
    rangkaianTerkunci,
    numberPreview,
    resolvedUnitKerjaId,
    noAgendaPratinjau,
    noAgendaOtomatis,
    duplikat,
    batasTanggal,
    tahunBaru,
    perluAlasanKoreksi,
    alasanKoreksi,
    onAlasanKoreksiChange,
    referensi,
    onPilihReferensi,
    onHapusReferensi,
    saveLocked,
    pesanAplikasi,
    onChange,
}) {
    return (
        <>
            <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                <CardContent className="p-6 space-y-5">
                    <KepalaBagian
                        icon={Hash}
                        title="Identitas Surat"
                        description="Nomor, tanggal, dan perihal surat"
                        step={2}
                    />

                    {rangkaianTerkunci && (
                        <p className="text-xs font-medium text-amber-700 dark:text-amber-300 flex items-center gap-1">
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            Dikunci karena alur surat sudah diberkaskan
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
                                onChange={(e) => onChange('nomorSurat', e.target.value)}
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
                                onChange={(e) => onChange('tanggalSurat', e.target.value)}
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
                                onChange={(e) => onChange('tanggalDiterima', e.target.value)}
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
                                    onChange={(e) => onChange('noUrut', e.target.value)}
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
                            onChange={(e) => onChange('perihal', e.target.value)}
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
                                onChange={(e) => onAlasanKoreksiChange(e.target.value)}
                                placeholder="Jelaskan perubahan nomor/perihal/sifat surat ini..."
                                rows={3}
                                aria-invalid={Boolean(fieldErrors.alasanKoreksi)}
                                aria-describedby={fieldErrors.alasanKoreksi ? 'alasan-koreksi-error' : undefined}
                                className="resize-none focus-visible:ring-primary"
                            />
                            <p className="text-xs text-muted-foreground">
                                Surat ini bagian dari alur surat; perubahan nomor/perihal/sifat dicatat.
                            </p>
                            {fieldErrors.alasanKoreksi && <p id="alasan-koreksi-error" className="text-sm text-destructive">{fieldErrors.alasanKoreksi}</p>}
                        </div>
                    )}
                </CardContent>
            </Card>

            {!isEditMode && (
                <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-6 space-y-5">
                        <KepalaBagian
                            icon={LinkIcon}
                            title="Nomor Referensi (surat kita)"
                            description="Isi bila surat ini membalas surat keluar kita (opsional)"
                        />
                        <ReferensiSection
                            referensi={referensi}
                            jenisFilter="surat_keluar"
                            label="Nomor Referensi (surat kita)"
                            relasiTetap
                            onPilih={onPilihReferensi}
                            onHapus={onHapusReferensi}
                            onUbahRelasi={() => undefined}
                            disabled={saveLocked || !resolvedUnitKerjaId}
                        />
                    </CardContent>
                </Card>
            )}
        </>
    );
}

export function PengirimDisposisiSuratMasukSection({
    isEditMode,
    formData,
    fieldErrors,
    units,
    loadingUnits,
    opsiInstruksi,
    referensi,
    archiveRules,
    saveLocked,
    pesanAplikasi,
    onChange,
    onArchiveRuleChange,
}) {
    return (
        <>
            <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                <CardContent className="p-6 space-y-5">
                    <KepalaBagian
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
                                onChange={(e) => onChange('dari', e.target.value)}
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
                                onChange={(e) => onChange('kepada', e.target.value)}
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
                                onValueChange={(v) => onChange('keterangan', v)}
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
                                    onChange('disposisi', val);
                                    if (!val.includes(formData.disposisiPj)) onChange('disposisiPj', '');
                                }}
                                penanggungJawab={formData.disposisiPj}
                                onPenanggungJawab={(unitId) => onChange('disposisiPj', unitId)}
                                batasWaktu={formData.disposisiBatasWaktu}
                                onBatasWaktu={(value) => onChange('disposisiBatasWaktu', value)}
                                errorBatasWaktu={fieldErrors.disposisiBatasWaktu}
                                onBatasWaktuInvalid={pesanAplikasi('disposisiBatasWaktu', v => galatBatasWaktu(v))}
                                instruksi={formData.disposisiInstruksi}
                                onInstruksi={(value) => onChange('disposisiInstruksi', value)}
                                opsiInstruksi={opsiInstruksi}
                                disabled={saveLocked || (!isEditMode && loadingUnits)}
                                error={fieldErrors.disposisi}
                            />
                            {!isEditMode && referensi?.unitKerjaId && units.some((unit) => unit.id === referensi.unitKerjaId)
                                && !formData.disposisi.includes(referensi.unitKerjaId) && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => onChange('disposisi', [...formData.disposisi, referensi.unitKerjaId])}
                                >
                                    {`Disposisikan ke ${referensi.unitNama}`}
                                </Button>
                            )}
                        </div>
                    </div>
                </CardContent>
            </Card>

            <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
                <CardContent className="p-6 space-y-5">
                    <KepalaBagian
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
                            onChange={onArchiveRuleChange}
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
        </>
    );
}
