import { useCallback, useRef, useState, useEffect } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/context/AuthContext';
import { settingsService } from '@/services/settings.service';
import { useTheme } from '@/context/theme-context';
import { User, Building2, FileText, Save, Loader2, Settings2, Palette, AlertCircle } from 'lucide-react';
import { CONTOH_FOTO_PROFIL, PESAN_FOTO_PROFIL_DITOLAK, fotoProfilAman } from '@/lib/foto-profil';
import { PageHeader } from '@/components/PageHeader';
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope';
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope';
import { ChangePasswordCard } from '@/components/ChangePasswordCard';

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

export default function Settings() {
    const { user, canWrite, refreshUser } = useAuth();
    const { toast } = useToast();
    const { setTheme } = useTheme();
    const isAdmin = canWrite();
    const isSuperAdmin = user?.role === 'super_admin';
    const templateUnitScope = useRequiredUnitKerjaScope(user);
    const templateUnitKerjaId = templateUnitScope.unitKerjaId;

    const [activeTab, setActiveTab] = useState('profile');
    const [saving, setSaving] = useState(false);
    // Data yang tampil di tab hanya boleh disimpan bila berasal dari server
    // untuk kunci yang sama (tab, dan unit pada tab Template). Tanpa itu, nilai
    // bawaan halaman atau template unit sebelumnya dapat tersimpan ke unit ini.
    const kunciMuat = activeTab === 'templates' ? `templates:${templateUnitKerjaId || ''}` : activeTab;
    const [muat, setMuat] = useState({ kunci: null, status: 'diam' });
    const urutanMuat = useRef(0);
    const statusMuat = muat.kunci === kunciMuat ? muat.status : 'memuat';
    const loading = statusMuat === 'memuat';

    // Profile state
    const [profile, setProfile] = useState({
        name: '',
        email: '',
        image: '',
    });

    // Unit Kerja state
    const [unitKerjaList, setUnitKerjaList] = useState([]);
    const [selectedUnitKerja, setSelectedUnitKerja] = useState(null);
    const [unitKerjaForm, setUnitKerjaForm] = useState({
        name: '',
        description: '',
        isUnitPengawas: false,
        canReceiveDistribution: true,
    });

    // Surat Templates state
    const [templates, setTemplates] = useState({
        masukFormat: '{noUrut}/SM/{tahun}',
        keluarFormat: '{noUrut}/{naskahDinas}/{bulan}/{tahun}',
    });

    const [preferences, setPreferences] = useState({
        theme: 'light',
        language: 'id',
        notificationsEnabled: true,
        emailNotifications: false,
    });

    const loadTabData = useCallback(async () => {
        // Jawaban permintaan yang sudah disusul (tab atau unit berganti) diabaikan.
        const urutan = ++urutanMuat.current;
        const terkini = () => urutanMuat.current === urutan;
        const perluMuat = (activeTab === 'unit-kerja' && isSuperAdmin)
            || (activeTab === 'templates' && Boolean(templateUnitKerjaId))
            || activeTab === 'preferences';
        if (!perluMuat) {
            setMuat({ kunci: kunciMuat, status: 'diam' });
            return;
        }
        setMuat({ kunci: kunciMuat, status: 'memuat' });
        try {
            switch (activeTab) {
                case 'unit-kerja': {
                    // The general unit directory is intentionally shared by
                    // distribution and notification pickers. Settings asks the
                    // API for the narrower set this admin may actually edit.
                    const units = await settingsService.getAllUnitKerja({ editable: true });
                    if (!terkini()) return;
                    setUnitKerjaList(units);
                    break;
                }
                case 'templates': {
                    const tmpl = await settingsService.getSuratTemplates(templateUnitKerjaId);
                    if (!terkini()) return;
                    setTemplates(tmpl);
                    break;
                }
                case 'preferences': {
                    const prefs = await settingsService.getPreferences();
                    if (!terkini()) return;
                    setPreferences(prefs);
                    setTheme(prefs.theme);
                    break;
                }
            }
            setMuat({ kunci: kunciMuat, status: 'siap' });
        } catch (error) {
            if (!terkini()) return;
            console.error('Error loading settings:', error);
            setMuat({ kunci: kunciMuat, status: 'gagal' });
        }
    }, [activeTab, isSuperAdmin, kunciMuat, setTheme, templateUnitKerjaId]);

    // Load data based on tab
    useEffect(() => {
        loadTabData();
    }, [loadTabData]);

    // Initialize with user data
    useEffect(() => {
        if (user) {
            setProfile({
                name: user.name || '',
                email: user.email || '',
                // Alamat lama di luar foto akun Google tidak ditampilkan dan
                // tidak ikut dikirim ulang saat profil disimpan.
                image: fotoProfilAman(user.image) || '',
            });
        }
    }, [user]);

    const handleSaveProfile = async () => {
        const name = profile.name.trim();
        if (!name) {
            toast({
                title: 'Nama wajib diisi',
                description: 'Isi Nama Lengkap sebelum menyimpan profil.',
                variant: 'destructive',
            });
            return;
        }
        const image = profile.image.trim();
        if (image && !fotoProfilAman(image)) {
            toast({
                title: 'URL foto profil tidak dapat dipakai',
                description: PESAN_FOTO_PROFIL_DITOLAK,
                variant: 'destructive',
            });
            return;
        }
        setSaving(true);
        try {
            await settingsService.updateProfile({
                name,
                image,
            });
            setProfile((current) => ({ ...current, name, image }));
            // Header membaca nama dan foto dari AuthContext.
            refreshUser?.({ name, image: image || null });
            toast({
                title: 'Berhasil',
                description: 'Profil berhasil diperbarui',
            });
        } catch (error) {
            console.error('Profile update error:', error);
            toast({
                title: 'Gagal',
                description: error?.message || 'Gagal memperbarui profil. Silakan coba lagi.',
                variant: 'destructive',
            });
        } finally {
            setSaving(false);
        }
    };

    const handleSelectUnitKerja = (unit) => {
        setSelectedUnitKerja(unit);
        setUnitKerjaForm({
            name: unit.name || '',
            description: unit.description || '',
            isUnitPengawas: unit.isUnitPengawas === true,
            canReceiveDistribution: unit.canReceiveDistribution !== false,
        });
    };

    const handleSaveUnitKerja = async () => {
        if (!isSuperAdmin || !selectedUnitKerja) return;
        setSaving(true);
        try {
            // Penanda pengawas dan distribusi hanya dikirim bila berubah, agar
            // penggantian nama tidak mengotori jejak audit keduanya (D5).
            const { isUnitPengawas, canReceiveDistribution, ...payload } = unitKerjaForm;
            if (isUnitPengawas !== (selectedUnitKerja.isUnitPengawas === true)) payload.isUnitPengawas = isUnitPengawas;
            if (canReceiveDistribution !== (selectedUnitKerja.canReceiveDistribution !== false)) payload.canReceiveDistribution = canReceiveDistribution;
            await settingsService.updateUnitKerja(selectedUnitKerja.id, payload);
            setSelectedUnitKerja((current) => (current ? { ...current, ...payload } : current));
            toast({
                title: 'Berhasil',
                description: 'Unit kerja berhasil diperbarui',
            });
            loadTabData();
        } catch (error) {
            toast({
                title: 'Gagal',
                description: error?.message || 'Gagal memperbarui unit kerja',
                variant: 'destructive',
            });
        } finally {
            setSaving(false);
        }
    };

    const handleSaveTemplates = async () => {
        if (templateUnitKerjaId && statusMuat !== 'siap') return;
        if (!templateUnitKerjaId) {
            toast({
                title: 'Pilih unit kerja',
                description: 'Template hanya dapat dimuat dan disimpan untuk satu unit kerja.',
                variant: 'destructive',
            });
            return;
        }
        setSaving(true);
        try {
            await settingsService.updateSuratTemplates(templateUnitKerjaId, templates);
            toast({
                title: 'Berhasil',
                description: 'Template surat berhasil diperbarui',
            });
        } catch (error) {
            toast({
                title: 'Gagal',
                description: error?.message || 'Gagal memperbarui template',
                variant: 'destructive',
            });
        } finally {
            setSaving(false);
        }
    };

    const handleSavePreferences = async () => {
        if (statusMuat !== 'siap') return;
        setSaving(true);
        try {
            const updated = await settingsService.updatePreferences(preferences);
            setPreferences(updated);
            setTheme(updated.theme);
            toast({ title: 'Berhasil', description: 'Preferensi pengguna berhasil disimpan' });
        } catch (error) {
            toast({
                title: 'Gagal',
                description: error?.message || 'Gagal menyimpan preferensi',
                variant: 'destructive',
            });
        } finally {
            setSaving(false);
        }
    };

    const getInitials = (name) => {
        return name?.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || 'U';
    };

    return (
        <div className="space-y-6">
            <PageHeader
                icon={Settings2}
                title="Pengaturan"
                description="Kelola profil, preferensi, unit kerja, dan template surat"
            />

            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
                <TabsList className={`bg-card/50 backdrop-blur-sm border border-border/60 p-1 h-auto rounded-xl shadow-sm grid w-full gap-1 ${isSuperAdmin ? 'grid-cols-4' : isAdmin ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    <TabsTrigger
                        value="profile"
                        className="data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm rounded-lg py-2.5 transition-all duration-200"
                    >
                        <User className="h-4 w-4 mr-2" />
                        <span>Profil</span>
                    </TabsTrigger>
                    <TabsTrigger
                        value="preferences"
                        className="data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm rounded-lg py-2.5 transition-all duration-200"
                    >
                        <Palette className="h-4 w-4 mr-2" />
                        <span>Preferensi</span>
                    </TabsTrigger>
                    {isAdmin && (
                        <>
                            {isSuperAdmin && <TabsTrigger
                                value="unit-kerja"
                                className="data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm rounded-lg py-2.5 transition-all duration-200"
                            >
                                <Building2 className="h-4 w-4 mr-2" />
                                <span>Unit Kerja</span>
                            </TabsTrigger>}
                            <TabsTrigger
                                value="templates"
                                className="data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm rounded-lg py-2.5 transition-all duration-200"
                            >
                                <FileText className="h-4 w-4 mr-2" />
                                <span>Template</span>
                            </TabsTrigger>
                        </>
                    )}
                </TabsList>

                {/* Profile Tab */}
                <TabsContent value="profile" className="mt-0 space-y-6">
                    <Card className="border-border/60 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden">
                        <CardHeader className="bg-muted/50 border-b border-border pb-4">
                            <CardTitle className="text-xl text-foreground">Profil Pengguna</CardTitle>
                            <CardDescription className="text-muted-foreground">
                                Kelola informasi profil dan foto Anda
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-6">
                            <div className="flex items-center gap-6">
                                <Avatar className="h-20 w-20">
                                    <AvatarImage src={profile.image} alt={profile.name} />
                                    <AvatarFallback className="text-lg">
                                        {getInitials(profile.name)}
                                    </AvatarFallback>
                                </Avatar>
                                <div className="flex-1 space-y-2">
                                    <Label htmlFor="image">URL Foto Profil</Label>
                                    <Input
                                        id="image"
                                        placeholder={CONTOH_FOTO_PROFIL}
                                        maxLength={2048}
                                        aria-describedby="image-petunjuk"
                                        value={profile.image}
                                        onChange={(e) => setProfile({ ...profile, image: e.target.value })}
                                    />
                                    <p id="image-petunjuk" className="text-xs text-muted-foreground">
                                        Hanya alamat foto akun Google. Kosongkan untuk memakai inisial nama.
                                    </p>
                                </div>
                            </div>

                            <Separator />

                            <div className="grid gap-4 md:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="name">Nama Lengkap</Label>
                                    <Input
                                        id="name"
                                        required
                                        maxLength={255}
                                        value={profile.name}
                                        onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="email">Email</Label>
                                    <Input
                                        id="email"
                                        value={profile.email}
                                        disabled
                                        className="bg-muted"
                                    />
                                    <p className="text-xs text-muted-foreground">
                                        Email tidak dapat diubah (dari Google)
                                    </p>
                                </div>
                            </div>

                            <div className="flex justify-end">
                                <Button onClick={handleSaveProfile} disabled={saving}>
                                    {saving ? (
                                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                    ) : (
                                        <Save className="h-4 w-4 mr-2" />
                                    )}
                                    Simpan Profil
                                </Button>
                            </div>
                        </CardContent>
                    </Card>

                    <ChangePasswordCard owner={user} />
                </TabsContent>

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
                                    onCobaLagi={loadTabData}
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
                                            <Label>Bahasa antarmuka</Label>
                                            <Input value="Bahasa Indonesia" disabled />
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
                                        <Button onClick={handleSavePreferences} disabled={saving || statusMuat !== 'siap'}>
                                            {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                                            Simpan Preferensi
                                        </Button>
                                    </div>
                                </>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* Unit Kerja Tab (Super Admin Only) */}
                {isSuperAdmin && (
                    <TabsContent value="unit-kerja" className="mt-0">
                        <div className="grid gap-6 lg:grid-cols-3">
                            {/* Unit List */}
                            <Card className="md:col-span-1 border-border/60 shadow-sm hover:shadow-md transition-all duration-200 h-fit">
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
                                                onCobaLagi={loadTabData}
                                            />
                                        </div>
                                    ) : (
                                        <div className="space-y-1 max-h-[500px] overflow-auto pr-1">
                                            {unitKerjaList.map((unit) => (
                                                <button
                                                    key={unit.id}
                                                    onClick={() => handleSelectUnitKerja(unit)}
                                                    className={`w-full text-left px-3 py-2.5 rounded-lg text-sm transition-all duration-200 flex items-center justify-between group ${selectedUnitKerja?.id === unit.id
                                                        ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-medium'
                                                        : 'hover:bg-muted/50 text-muted-foreground'
                                                        }`}
                                                >
                                                    <span className="truncate">{unit.name}</span>
                                                    {unit.isUnitPengawas && (
                                                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0.5 h-auto">Pengawas</Badge>
                                                    )}
                                                    {unit.canReceiveDistribution === false && (
                                                        <Badge variant="outline" className="text-[10px] px-1.5 py-0.5 h-auto">Tanpa distribusi</Badge>
                                                    )}
                                                    {unit.unitType && (
                                                        <Badge
                                                            variant="outline"
                                                            className={`text-[10px] px-1.5 py-0.5 h-auto ${selectedUnitKerja?.id === unit.id
                                                                ? 'border-blue-200 bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                                                                : 'text-muted-foreground border-border group-hover:border-border'
                                                                }`}
                                                        >
                                                            {unit.unitType}
                                                        </Badge>
                                                    )}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </CardContent>
                            </Card>

                            {/* Unit Details */}
                            <Card className="md:col-span-2 border-border/60 shadow-sm hover:shadow-md transition-all duration-200">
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
                                                <Label className="text-foreground">Nama Unit</Label>
                                                <Input
                                                    value={unitKerjaForm.name}
                                                    onChange={(e) =>
                                                        setUnitKerjaForm({ ...unitKerjaForm, name: e.target.value })
                                                    }
                                                    className="border-border focus:border-blue-400 focus:ring-ring/20"
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <Label className="text-foreground">Deskripsi</Label>
                                                <Textarea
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
                                                    onClick={handleSaveUnitKerja}
                                                    disabled={saving}
                                                    className="bg-primary hover:bg-primary text-white shadow-sm hover:shadow transition-all"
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
                )}

                {/* Templates Tab (Admin Only) */}
                {isAdmin && (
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
                                        onCobaLagi={loadTabData}
                                    />
                                ) : (
                                    <>
                                        <div className="grid gap-8 md:grid-cols-2">
                                            <div className="space-y-4 p-5 rounded-xl border border-border bg-muted/50">
                                                <div className="space-y-2">
                                                    <Label className="text-foreground font-medium">Format Nomor Surat Masuk</Label>
                                                    <Input
                                                        value={templates.masukFormat}
                                                        onChange={(e) =>
                                                            setTemplates({ ...templates, masukFormat: e.target.value })
                                                        }
                                                        placeholder="{noUrut}/SM/{tahun}"
                                                        className="font-mono bg-card border-border focus:border-blue-400 focus:ring-ring/20"
                                                    />
                                                    <p className="text-xs text-muted-foreground flex items-center gap-2 mt-2">
                                                        <span className="font-semibold text-muted-foreground">Pratinjau:</span>
                                                        <span className="bg-muted px-2 py-0.5 rounded font-mono text-foreground">001/SM/2026</span>
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="space-y-4 p-5 rounded-xl border border-border bg-muted/50">
                                                <div className="space-y-2">
                                                    <Label className="text-foreground font-medium">Format Nomor Surat Keluar</Label>
                                                    <Input
                                                        value={templates.keluarFormat}
                                                        onChange={(e) =>
                                                            setTemplates({ ...templates, keluarFormat: e.target.value })
                                                        }
                                                        placeholder="{noUrut}/{naskahDinas}/{bulan}/{tahun}"
                                                        className="font-mono bg-card border-border focus:border-blue-400 focus:ring-ring/20"
                                                    />
                                                    <p className="text-xs text-muted-foreground flex items-center gap-2 mt-2">
                                                        <span className="font-semibold text-muted-foreground">Pratinjau:</span>
                                                        <span className="bg-muted px-2 py-0.5 rounded font-mono text-foreground">001/ND/02/2026</span>
                                                    </p>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="bg-blue-50/50 border border-blue-100 rounded-xl p-4">
                                            <h4 className="text-sm font-semibold text-blue-800 dark:text-blue-300 mb-2">Variabel yang Tersedia</h4>
                                            <div className="flex flex-wrap gap-2">
                                                {['{noUrut}', '{tahun}', '{bulan}', '{unitKerja}', '{naskahDinas}'].map((v) => (
                                                    <Badge key={v} variant="secondary" className="bg-blue-100/50 text-blue-700 dark:text-blue-300 border-blue-200 hover:bg-blue-100 dark:hover:bg-blue-500/15 font-mono">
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
                                                onClick={handleSaveTemplates}
                                                disabled={saving || !templateUnitKerjaId || statusMuat !== 'siap'}
                                                className="bg-primary hover:bg-primary text-white shadow-sm hover:shadow transition-all"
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
                )}
            </Tabs>
        </div>
    );
}
