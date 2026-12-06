import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Building2, Save, Loader2, AlertCircle } from 'lucide-react';
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope';

function GagalMuat({ pesan, onCobaLagi }) {
    return (
        <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
                <p>{pesan}</p>
                <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onCobaLagi}>
                    Coba lagi
                </Button>
            </AlertDescription>
        </Alert>
    );
}

export function PreferencesTabContent({
    loading,
    statusMuat,
    onRetry,
    preferences,
    setPreferences,
    saving,
    onSave,
}) {
    return (
        <TabsContent value="preferences" className="mt-0">
            <Card className="border-border/60 shadow-sm">
                <CardHeader className="bg-muted/50 border-b border-border pb-4">
                    <CardTitle className="text-xl text-foreground">Preferensi Pengguna</CardTitle>
                    <CardDescription>
                        Preferensi tersimpan pada akun dan digunakan kembali saat Anda masuk dari perangkat lain.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6 pt-6">
                    {loading ? (
                        <div className="space-y-4">
                            <Skeleton className="h-20 rounded-xl" />
                            <Skeleton className="h-20 rounded-xl" />
                        </div>
                    ) : statusMuat === 'gagal' ? (
                        <GagalMuat
                            pesan="Preferensi belum dapat dimuat, jadi belum dapat diubah. Periksa koneksi Anda, lalu coba lagi."
                            onCobaLagi={onRetry}
                        />
                    ) : (
                        <>
                            <div className="grid gap-6 md:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="preference-theme">Tema</Label>
                                    <Select
                                        value={preferences.theme}
                                        onValueChange={(theme) => setPreferences(current => ({ ...current, theme }))}
                                    >
                                        <SelectTrigger id="preference-theme">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="light">Terang</SelectItem>
                                            <SelectItem value="dark">Gelap</SelectItem>
                                            <SelectItem value="system">Ikuti perangkat</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="preference-language">Bahasa antarmuka</Label>
                                    <Input id="preference-language" value="Bahasa Indonesia" disabled />
                                    <p className="text-xs text-muted-foreground">Antarmuka regulasi saat ini tersedia dalam Bahasa Indonesia.</p>
                                </div>
                            </div>

                            <Separator />

                            <div className="space-y-4">
                                <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
                                    <div>
                                        <p className="font-medium">Notifikasi dalam aplikasi</p>
                                        <p className="text-sm text-muted-foreground">Tampilkan dan perbarui antrean notifikasi pada header aplikasi.</p>
                                    </div>
                                    <Switch
                                        checked={preferences.notificationsEnabled}
                                        onCheckedChange={(checked) => setPreferences(current => ({ ...current, notificationsEnabled: checked }))}
                                        aria-label="Aktifkan notifikasi dalam aplikasi"
                                    />
                                </div>
                                <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
                                    <div>
                                        <p className="font-medium">Notifikasi email</p>
                                        <p className="text-sm text-muted-foreground">Izinkan email pemberitahuan ketika layanan email sistem tersedia.</p>
                                    </div>
                                    <Switch
                                        checked={preferences.emailNotifications}
                                        onCheckedChange={(checked) => setPreferences(current => ({ ...current, emailNotifications: checked }))}
                                        aria-label="Aktifkan notifikasi email"
                                    />
                                </div>
                            </div>

                            <div className="flex justify-end">
                                <Button onClick={onSave} disabled={saving || statusMuat !== 'siap'}>
                                    {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                                    Simpan Preferensi
                                </Button>
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>
        </TabsContent>
    );
}

export function UnitKerjaTabContent({
    loading,
    statusMuat,
    onRetry,
    unitKerjaList,
    selectedUnitKerja,
    onSelectUnitKerja,
    unitKerjaForm,
    setUnitKerjaForm,
    saving,
    onSave,
}) {
    return (
        <TabsContent value="unit-kerja" className="mt-0">
            <div className="grid gap-6 lg:grid-cols-3">
                {/* Unit List */}
                <Card className="lg:col-span-1 border-border/60 shadow-sm hover:shadow-md transition-all duration-200 h-fit">
                    <CardHeader className="bg-muted/50 border-b border-border pb-4">
                        <CardTitle className="text-lg text-foreground">Daftar Unit Kerja</CardTitle>
                    </CardHeader>
                    <CardContent className="p-2">
                        {loading ? (
                            <div className="space-y-2 p-2">
                                {[...Array(5)].map((_, i) => (
                                    <Skeleton key={i} className="h-10 w-full rounded-md" />
                                ))}
                            </div>
                        ) : statusMuat === 'gagal' ? (
                            <div className="p-2">
                                <GagalMuat
                                    pesan="Daftar unit kerja belum dapat dimuat. Periksa koneksi Anda, lalu coba lagi."
                                    onCobaLagi={onRetry}
                                />
                            </div>
                        ) : (
                            <div className="space-y-1 max-h-[500px] overflow-auto pr-1">
                                {unitKerjaList.map((unit) => (
                                    <button
                                        type="button"
                                        key={unit.id}
                                        aria-pressed={selectedUnitKerja?.id === unit.id}
                                        onClick={() => onSelectUnitKerja(unit)}
                                        className={`w-full text-left px-3 py-2.5 rounded-lg text-sm transition-all duration-200 flex items-center justify-between gap-2 group ${selectedUnitKerja?.id === unit.id
                                            ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-medium'
                                            : 'hover:bg-muted/50 text-muted-foreground'
                                            }`}
                                    >
                                        <span className="truncate min-w-0">{unit.name}</span>
                                        <span className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                                            {unit.isUnitPengawas && (
                                                <Badge variant="secondary" className="text-xs px-1.5 py-0.5 h-auto">Pengawas</Badge>
                                            )}
                                            {unit.canReceiveDistribution === false && (
                                                <Badge variant="outline" className="text-xs px-1.5 py-0.5 h-auto">Tanpa distribusi</Badge>
                                            )}
                                            {unit.unitType && (
                                                <Badge
                                                    variant="outline"
                                                    className={`text-xs px-1.5 py-0.5 h-auto ${selectedUnitKerja?.id === unit.id
                                                        ? 'border-blue-200 dark:border-blue-500/30 bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                                                        : 'text-muted-foreground border-border group-hover:border-border'
                                                        }`}
                                                >
                                                    {unit.unitType}
                                                </Badge>
                                            )}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* Unit Details */}
                <Card className="lg:col-span-2 border-border/60 shadow-sm hover:shadow-md transition-all duration-200">
                    <CardHeader className="bg-muted/50 border-b border-border pb-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <CardTitle className="text-lg text-foreground">Detail Unit Kerja</CardTitle>
                                <CardDescription className="text-muted-foreground">
                                    {selectedUnitKerja
                                        ? `Mengedit unit: ${selectedUnitKerja.name}`
                                        : 'Pilih unit kerja untuk mengedit'}
                                </CardDescription>
                            </div>
                            {selectedUnitKerja && (
                                <Badge variant="secondary" className="font-mono text-xs">
                                    ID: {selectedUnitKerja.id}
                                </Badge>
                            )}
                        </div>
                    </CardHeader>
                    <CardContent className="pt-6">
                        {selectedUnitKerja ? (
                            <div className="space-y-6">
                                <div className="space-y-2">
                                    <Label htmlFor="settings-unit-name" className="text-foreground">Nama Unit</Label>
                                    <Input
                                        id="settings-unit-name"
                                        value={unitKerjaForm.name}
                                        onChange={(e) =>
                                            setUnitKerjaForm({ ...unitKerjaForm, name: e.target.value })
                                        }
                                        className="border-border focus:border-blue-400 focus:ring-ring/20"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="settings-unit-desc" className="text-foreground">Deskripsi</Label>
                                    <Textarea
                                        id="settings-unit-desc"
                                        value={unitKerjaForm.description}
                                        onChange={(e) =>
                                            setUnitKerjaForm({ ...unitKerjaForm, description: e.target.value })
                                        }
                                        rows={3}
                                        className="border-border focus:border-blue-400 focus:ring-ring/20 resize-none"
                                    />
                                </div>
                                <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
                                    <div>
                                        <p className="font-medium text-foreground">Unit Pengawas (pencatat terpusat)</p>
                                        <p className="text-sm text-muted-foreground">
                                            Admin unit ini dapat membaca rangkaian surat Ditjen, Sesditjen, dan seluruh direktorat
                                            (node terkendali tetap disamarkan tanpa izin akses). Perubahan dicatat di audit log.
                                        </p>
                                    </div>
                                    <Switch
                                        checked={unitKerjaForm.isUnitPengawas}
                                        onCheckedChange={(checked) => setUnitKerjaForm(current => ({ ...current, isUnitPengawas: checked }))}
                                        aria-label="Unit Pengawas (pencatat terpusat)"
                                    />
                                </div>
                                <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
                                    <div>
                                        <p className="font-medium text-foreground">Dapat menerima distribusi</p>
                                        <p className="text-sm text-muted-foreground">
                                            Unit muncul sebagai tujuan disposisi dan distribusi. Matikan bila unit belum memiliki
                                            admin unit aktif. Perubahan dicatat di audit log.
                                        </p>
                                    </div>
                                    <Switch
                                        checked={unitKerjaForm.canReceiveDistribution}
                                        onCheckedChange={(checked) => setUnitKerjaForm(current => ({ ...current, canReceiveDistribution: checked }))}
                                        aria-label="Dapat menerima distribusi"
                                    />
                                </div>

                                <div className="flex justify-end pt-2">
                                    <Button
                                        onClick={onSave}
                                        disabled={saving}
                                        className="shadow-sm hover:shadow transition-all"
                                    >
                                        {saving ? (
                                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                        ) : (
                                            <Save className="h-4 w-4 mr-2" />
                                        )}
                                        Simpan Perubahan
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div className="flex flex-col items-center justify-center h-64 text-muted-foreground bg-muted/50 rounded-xl border border-dashed border-border">
                                <Building2 className="h-12 w-12 mb-3 text-slate-300" />
                                <p>Pilih unit kerja dari daftar di sebelah kiri</p>
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>
        </TabsContent>
    );
}

export function TemplatesTabContent({
    templateUnitScope,
    templateUnitKerjaId,
    loading,
    statusMuat,
    onRetry,
    templates,
    setTemplates,
    saving,
    onSave,
}) {
    const previewYear = String(new Date().getFullYear());
    return (
        <TabsContent value="templates" className="mt-0">
            <Card className="border-border/60 shadow-sm hover:shadow-md transition-all duration-200">
                <CardHeader className="bg-muted/50 border-b border-border pb-4">
                    <CardTitle className="text-xl text-foreground">Template Nomor Surat</CardTitle>
                    <CardDescription className="text-muted-foreground">
                        Konfigurasi format penomoran surat otomatis
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-8 pt-6">
                    <RequiredUnitKerjaScope scope={templateUnitScope} disabled={saving} />
                    {loading ? (
                        <div className="space-y-6">
                            <Skeleton className="h-24 rounded-xl" />
                            <Skeleton className="h-24 rounded-xl" />
                        </div>
                    ) : statusMuat === 'gagal' ? (
                        <GagalMuat
                            pesan="Template nomor surat unit ini belum dapat dimuat, jadi belum dapat diubah. Periksa koneksi Anda, lalu coba lagi."
                            onCobaLagi={onRetry}
                        />
                    ) : (
                        <>
                            <div className="grid gap-8 md:grid-cols-2">
                                <div className="space-y-4 p-5 rounded-xl border border-border bg-muted/50">
                                    <div className="space-y-2">
                                        <Label htmlFor="template-masuk-format" className="text-foreground font-medium">Format Nomor Surat Masuk</Label>
                                        <Input
                                            id="template-masuk-format"
                                            value={templates.masukFormat}
                                            onChange={(e) =>
                                                setTemplates({ ...templates, masukFormat: e.target.value })
                                            }
                                            placeholder="{noUrut}/SM/{tahun}"
                                            className="font-mono bg-card border-border focus:border-blue-400 focus:ring-ring/20"
                                        />
                                        <p className="text-xs text-muted-foreground flex items-center gap-2 mt-2">
                                            <span className="font-semibold text-muted-foreground">Pratinjau:</span>
                                            <span className="bg-muted px-2 py-0.5 rounded font-mono text-foreground">
                                                {(templates.masukFormat || '{noUrut}/SM/{tahun}')
                                                    .replaceAll('{noUrut}', '001')
                                                    .replaceAll('{tahun}', previewYear)
                                                    .replaceAll('{bulan}', '02')
                                                    .replaceAll('{unitKerja}', (templateUnitKerjaId || 'UNIT').toUpperCase())
                                                    .replaceAll('{naskahDinas}', 'SM')}
                                            </span>
                                        </p>
                                    </div>
                                </div>

                                <div className="space-y-4 p-5 rounded-xl border border-border bg-muted/50">
                                    <div className="space-y-2">
                                        <Label htmlFor="template-keluar-format" className="text-foreground font-medium">Format Nomor Surat Keluar</Label>
                                        <Input
                                            id="template-keluar-format"
                                            value={templates.keluarFormat}
                                            onChange={(e) =>
                                                setTemplates({ ...templates, keluarFormat: e.target.value })
                                            }
                                            placeholder="{noUrut}/{naskahDinas}/{bulan}/{tahun}"
                                            className="font-mono bg-card border-border focus:border-blue-400 focus:ring-ring/20"
                                        />
                                        <p className="text-xs text-muted-foreground flex items-center gap-2 mt-2">
                                            <span className="font-semibold text-muted-foreground">Pratinjau:</span>
                                            <span className="bg-muted px-2 py-0.5 rounded font-mono text-foreground">
                                                {(templates.keluarFormat || '{noUrut}/{naskahDinas}/{bulan}/{tahun}')
                                                    .replaceAll('{noUrut}', '001')
                                                    .replaceAll('{tahun}', previewYear)
                                                    .replaceAll('{bulan}', '02')
                                                    .replaceAll('{unitKerja}', (templateUnitKerjaId || 'UNIT').toUpperCase())
                                                    .replaceAll('{naskahDinas}', 'ND')}
                                            </span>
                                        </p>
                                    </div>
                                </div>
                            </div>

                            <div className="bg-blue-50/50 dark:bg-blue-500/10 border border-blue-100 dark:border-blue-500/30 rounded-xl p-4">
                                <h3 className="text-sm font-semibold text-blue-800 dark:text-blue-300 mb-2">Variabel yang Tersedia</h3>
                                <div className="flex flex-wrap gap-2">
                                    {['{noUrut}', '{tahun}', '{bulan}', '{unitKerja}', '{naskahDinas}'].map((v) => (
                                        <Badge key={v} variant="secondary" className="bg-blue-100/50 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30 font-mono">
                                            {v}
                                        </Badge>
                                    ))}
                                </div>
                                <div className="mt-3 space-y-1 text-xs text-blue-900/80 dark:text-blue-200/80">
                                    <p><code>{'{noUrut}'}</code> (3 digit) dan <code>{'{tahun}'}</code> wajib ada.</p>
                                    <p><code>{'{bulan}'}</code> memakai bulan tanggal surat; <code>{'{unitKerja}'}</code> memakai ID unit; <code>{'{naskahDinas}'}</code> memakai jenis naskah keluar.</p>
                                    <p>Variabel opsional yang kosong dirapikan dari pemisah ganda. Nomor manual dipertahankan; template menjadi fallback bila nomor dikosongkan.</p>
                                </div>
                            </div>

                            <div className="flex justify-end pt-4">
                                <Button
                                    onClick={onSave}
                                    disabled={saving || !templateUnitKerjaId || statusMuat !== 'siap'}
                                    className="shadow-sm hover:shadow transition-all"
                                >
                                    {saving ? (
                                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                    ) : (
                                        <Save className="h-4 w-4 mr-2" />
                                    )}
                                    Simpan Template
                                </Button>
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>
        </TabsContent>
    );
}
