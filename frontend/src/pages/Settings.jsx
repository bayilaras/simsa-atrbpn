import { useCallback, useRef, useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/context/AuthContext';
import { settingsService } from '@/services/settings.service';
import { useTheme } from '@/context/theme-context';
import { User, Building2, FileText, Save, Loader2, Settings2, Palette } from 'lucide-react';
import { CONTOH_FOTO_PROFIL, PESAN_FOTO_PROFIL_DITOLAK, fotoProfilAman } from '@/lib/foto-profil';
import { PageHeader } from '@/components/PageHeader';
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope';
import { ChangePasswordCard } from '@/components/ChangePasswordCard';
import {
    PreferencesTabContent,
    TemplatesTabContent,
    UnitKerjaTabContent,
} from '@/components/settings/SettingsTabs';

function buildProfileFromUser(u) {
    return {
        name: u?.name || '',
        email: u?.email || '',
        // Alamat lama di luar foto akun Google tidak ditampilkan dan
        // tidak ikut dikirim ulang saat profil disimpan.
        image: fotoProfilAman(u?.image) || '',
    };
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
    const perluMuat = (activeTab === 'unit-kerja' && isSuperAdmin)
        || (activeTab === 'templates' && Boolean(templateUnitKerjaId))
        || activeTab === 'preferences';
    const [muat, setMuat] = useState({ kunci: null, status: 'diam' });
    const urutanMuat = useRef(0);
    const statusMuat = !perluMuat ? 'diam' : (muat.kunci === kunciMuat ? muat.status : 'memuat');
    const loading = statusMuat === 'memuat';

    // Profile state
    const [profile, setProfile] = useState(() => buildProfileFromUser(user));
    const [prevUser, setPrevUser] = useState(user);
    if (prevUser !== user) {
        setPrevUser(user);
        if (user) {
            setProfile(buildProfileFromUser(user));
        }
    }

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
        if (!perluMuat) {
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
    }, [activeTab, kunciMuat, perluMuat, setTheme, templateUnitKerjaId]);

    // Load data based on tab
    useEffect(() => {
        async function runLoadTab() {
            await loadTabData();
        }
        void runLoadTab();
    }, [loadTabData]);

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
            void loadTabData();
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
                <TabsList className={`bg-card/50 backdrop-blur-sm border border-border/60 p-1 h-auto rounded-xl shadow-sm grid w-full gap-1 ${isSuperAdmin ? 'grid-cols-2 sm:grid-cols-4' : isAdmin ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'}`}>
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
                            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-6">
                                <Avatar className="h-20 w-20 shrink-0">
                                    <AvatarImage src={profile.image} alt={profile.name} />
                                    <AvatarFallback className="text-lg">
                                        {getInitials(profile.name)}
                                    </AvatarFallback>
                                </Avatar>
                                <div className="w-full flex-1 space-y-2">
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

                <PreferencesTabContent
                    loading={loading}
                    statusMuat={statusMuat}
                    onRetry={loadTabData}
                    preferences={preferences}
                    setPreferences={setPreferences}
                    saving={saving}
                    onSave={handleSavePreferences}
                />

                {isSuperAdmin && (
                    <UnitKerjaTabContent
                        loading={loading}
                        statusMuat={statusMuat}
                        onRetry={loadTabData}
                        unitKerjaList={unitKerjaList}
                        selectedUnitKerja={selectedUnitKerja}
                        onSelectUnitKerja={handleSelectUnitKerja}
                        unitKerjaForm={unitKerjaForm}
                        setUnitKerjaForm={setUnitKerjaForm}
                        saving={saving}
                        onSave={handleSaveUnitKerja}
                    />
                )}

                {isAdmin && (
                    <TemplatesTabContent
                        templateUnitScope={templateUnitScope}
                        templateUnitKerjaId={templateUnitKerjaId}
                        loading={loading}
                        statusMuat={statusMuat}
                        onRetry={loadTabData}
                        templates={templates}
                        setTemplates={setTemplates}
                        saving={saving}
                        onSave={handleSaveTemplates}
                    />
                )}
            </Tabs>
        </div>
    );
}
