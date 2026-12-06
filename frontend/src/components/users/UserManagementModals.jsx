import { useMemo, useState } from 'react';
import { AlertTriangle, Ban, CheckCircle2, Edit2, Eye, EyeOff, Loader2, Lock, UserPlus } from 'lucide-react';
import { ASSIGNABLE_ROLE_OPTIONS, ROLE_LABELS, managedUserRoleError } from '@/lib/role-access';
import {
    FIRST_LOGIN_PASSWORD_NOTE,
    PASSWORD_MAX_LENGTH,
    PASSWORD_MIN_LENGTH,
    PASSWORD_RULES_HINT,
    passwordRuleError,
} from '@/lib/password-policy';
import { getRoleMandatedUnitKerjaId, resolveManagedUserUnitKerjaId } from '@/lib/unit-kerja-scope';
import { dataSudahBerubah, PESAN_DATA_SUDAH_BERUBAH, versiDimuat } from '@/lib/data-sudah-berubah';
import { pesanGalat } from '@/lib/pesan-galat';
import { useKunciSimpan } from '@/hooks/use-kunci-simpan';
import { useToast } from '@/hooks/use-toast';
import userManagementService from '@/services/user-management.service';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
    Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import {
    Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { applyRoleMandate, calculatePasswordStrength } from './user-management-helpers';

export function EditUserSheet({
    open,
    onOpenChange,
    editingUser,
    currentUserId,
    roles,
    unitKerjaList,
    onSaved,
}) {
    const { toast } = useToast();
    const [editData, setEditData] = useState(() => ({
        role: editingUser?.role || '',
        unitKerjaId: editingUser ? resolveManagedUserUnitKerjaId(editingUser.role, editingUser.unitKerjaId) : '',
        isActive: editingUser?.isActive ?? true,
        jabatan: editingUser?.jabatan || '',
        nip: editingUser?.nip || '',
    }));
    const [saving, jalankanSimpan] = useKunciSimpan();

    const editMandatedUnitKerjaId = getRoleMandatedUnitKerjaId(editData.role);
    const editMandatedUnitName = unitKerjaList.find(unit => unit.id === editMandatedUnitKerjaId)?.name || '';
    const editUnitLocked = editData.role === 'super_admin' || Boolean(editMandatedUnitKerjaId);

    const handleSave = async () => {
        if (!editingUser) return;
        const roleError = managedUserRoleError(editData.role, editData.unitKerjaId, editingUser.role);
        if (roleError) {
            toast({ variant: 'destructive', title: 'Perubahan belum dapat disimpan', description: roleError });
            return;
        }

        await jalankanSimpan(async () => {
            try {
                await userManagementService.updateUser(editingUser.id, {
                    ...(editData.role === editingUser.role ? {} : { role: editData.role }),
                    unitKerjaId: editData.unitKerjaId || null,
                    isActive: editData.isActive,
                    jabatan: editData.jabatan || null,
                    nip: editData.nip || null,
                    ...versiDimuat(editingUser.updatedAt),
                });
                onOpenChange(false);
                toast({ title: 'Data pengguna berhasil diperbarui' });
                onSaved();
            } catch (err) {
                console.error('Failed to update user:', err);
                toast({
                    variant: 'destructive',
                    title: 'Gagal memperbarui pengguna',
                    description: dataSudahBerubah(err)
                        ? PESAN_DATA_SUDAH_BERUBAH
                        : pesanGalat(err, 'Perubahan belum tersimpan. Coba lagi.'),
                });
            }
        });
    };

    return (
        <Sheet open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
            <SheetContent className="sm:max-w-md">
                <SheetHeader>
                    <SheetTitle className="flex items-center gap-2">
                        <span className="p-1.5 bg-primary/10 rounded-md inline-flex">
                            <Edit2 className="h-4 w-4 text-primary" aria-hidden="true" />
                        </span>
                        Ubah Pengguna
                    </SheetTitle>
                    <SheetDescription>
                        Ubah peran dan unit kerja untuk <span className="font-medium text-foreground">{editingUser?.name || editingUser?.email}</span>
                    </SheetDescription>
                </SheetHeader>

                <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-2">
                    <div className="space-y-2">
                        <label htmlFor="edit-user-role" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">Peran Pengguna</label>
                        <Select
                            value={editData.role}
                            onValueChange={(v) => setEditData(d => applyRoleMandate(d, v))}
                            disabled={editingUser?.id === currentUserId}
                        >
                            <SelectTrigger id="edit-user-role" aria-label="Peran pengguna">
                                <SelectValue placeholder="Pilih peran" />
                            </SelectTrigger>
                            <SelectContent>
                                {!ASSIGNABLE_ROLE_OPTIONS.some(option => option.value === editData.role) && editData.role && (
                                    <SelectItem value={editData.role} disabled>{ROLE_LABELS[editData.role] || editData.role} (peran lama)</SelectItem>
                                )}
                                {roles.map(role => (
                                    <SelectItem key={role.value} value={role.value}>
                                        {role.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                            {editingUser?.id === currentUserId
                                ? 'Peran akun sendiri tidak dapat diubah.'
                                : 'Super Admin mengelola seluruh sistem. Admin Unit Kerja mengelola unit yang ditetapkan.'}
                        </p>
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="edit-user-unit" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">Unit Kerja</label>
                        <Select
                            value={editData.unitKerjaId || 'none'}
                            onValueChange={(v) => setEditData(d => ({ ...d, unitKerjaId: v === 'none' ? '' : v }))}
                            disabled={editUnitLocked}
                        >
                            <SelectTrigger id="edit-user-unit" aria-label="Unit kerja pengguna">
                                <SelectValue placeholder="Pilih Unit Kerja" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="none" className="text-muted-foreground opacity-50">Tidak ada unit kerja</SelectItem>
                                {unitKerjaList.map(unit => (
                                    <SelectItem key={unit.id} value={unit.id}>
                                        {unit.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                            {editData.role === 'super_admin'
                                ? 'Super admin bekerja lintas unit dan tidak memiliki unit kerja tersimpan.'
                                : editMandatedUnitKerjaId
                                    ? `${editMandatedUnitName ? `Unit ${editMandatedUnitName}` : 'Unit kerja'} ditetapkan otomatis oleh mandat peran.`
                                    : 'Unit kerja wajib dipilih untuk Admin Unit Kerja; akses dibatasi ke unit ini.'}
                        </p>
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="edit-user-status" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">Status Akun</label>
                        <Select
                            value={String(editData.isActive)}
                            onValueChange={(v) => setEditData(d => ({ ...d, isActive: v === 'true' }))}
                            disabled={editingUser?.id === currentUserId}
                        >
                            <SelectTrigger id="edit-user-status" className={editData.isActive ? 'border-green-200 bg-green-50 dark:bg-green-500/15 text-green-900 dark:text-green-300' : 'border-red-200 bg-red-50 dark:bg-red-500/15 text-red-900 dark:text-red-300'}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="true">
                                    <div className="flex items-center gap-2">
                                        <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400" />
                                        <span>Aktif</span>
                                    </div>
                                </SelectItem>
                                <SelectItem value="false">
                                    <div className="flex items-center gap-2">
                                        <Ban className="h-4 w-4 text-red-600 dark:text-red-400" />
                                        <span>Nonaktif</span>
                                    </div>
                                </SelectItem>
                            </SelectContent>
                        </Select>
                        {editingUser?.id === currentUserId && (
                            <p className="text-xs text-muted-foreground">
                                Akun yang sedang digunakan tidak dapat dinonaktifkan.
                            </p>
                        )}
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="edit-user-jabatan" className="text-sm font-medium leading-none">Jabatan</label>
                        <Input
                            id="edit-user-jabatan"
                            placeholder="Contoh: Arsiparis, Kepala Seksi"
                            value={editData.jabatan}
                            onChange={(e) => setEditData(d => ({ ...d, jabatan: e.target.value }))}
                            maxLength={100}
                        />
                        <p className="text-xs text-muted-foreground">
                            Jabatan/posisi pengguna, digunakan di dokumen Berita Acara Autentikasi.
                        </p>
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="edit-user-nip" className="text-sm font-medium leading-none">NIP</label>
                        <Input
                            id="edit-user-nip"
                            placeholder="Nomor Induk Pegawai"
                            value={editData.nip}
                            onChange={(e) => setEditData(d => ({ ...d, nip: e.target.value }))}
                            maxLength={30}
                        />
                        <p className="text-xs text-muted-foreground">
                            NIP muncul di tanda tangan dokumen resmi.
                        </p>
                    </div>
                </div>

                <SheetFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                        Batal
                    </Button>
                    <Button onClick={handleSave} disabled={saving || Boolean(managedUserRoleError(editData.role, editData.unitKerjaId, editingUser?.role))}>
                        {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                        Simpan Perubahan
                    </Button>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    );
}

export function AddUserDialog({
    open,
    onOpenChange,
    roles,
    unitKerjaList,
    onCreated,
}) {
    const [addData, setAddData] = useState({
        email: '',
        name: '',
        role: 'admin_unit',
        unitKerjaId: '',
        jabatan: '',
        nip: '',
        password: '',
    });
    const [creating, jalankanBuat] = useKunciSimpan();
    const [addError, setAddError] = useState('');
    const [showPassword, setShowPassword] = useState(false);

    const addMandatedUnitKerjaId = getRoleMandatedUnitKerjaId(addData.role);
    const addUnitLocked = addData.role === 'super_admin' || Boolean(addMandatedUnitKerjaId);
    const passwordStrength = useMemo(
        () => calculatePasswordStrength(addData.password),
        [addData.password],
    );

    const handleCreateUser = async () => {
        if (!addData.email || !addData.name) {
            setAddError('Email dan nama wajib diisi');
            return;
        }
        const roleError = managedUserRoleError(addData.role, addData.unitKerjaId);
        if (roleError) { setAddError(roleError); return; }
        const passwordError = addData.password ? passwordRuleError(addData.password, addData) : '';
        if (passwordError) { setAddError(passwordError); return; }
        await jalankanBuat(async () => {
            try {
                setAddError('');
                await userManagementService.createUser({
                    email: addData.email.trim(),
                    name: addData.name.trim(),
                    role: addData.role,
                    unitKerjaId: addData.unitKerjaId || null,
                    jabatan: addData.jabatan || null,
                    nip: addData.nip || null,
                    ...(addData.password ? { password: addData.password } : {}),
                });
                onOpenChange(false);
                onCreated();
            } catch (err) {
                console.error('Failed to create user:', err);
                setAddError(pesanGalat(err, 'Gagal membuat pengguna baru'));
            }
        });
    };

    return (
        <Dialog open={open} onOpenChange={(next) => { if (!creating) onOpenChange(next); }}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <UserPlus className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                        Tambah Pengguna Baru
                    </DialogTitle>
                    <DialogDescription>
                        Buat akun pengguna baru. Pengguna dapat masuk menggunakan email dan kata sandi atau akun Google.
                    </DialogDescription>
                </DialogHeader>

                {addError && (
                    <div role="alert" className="bg-red-50 dark:bg-red-500/15 border border-red-200 rounded-lg p-3 flex items-center gap-2 text-sm text-red-700 dark:text-red-300">
                        <AlertTriangle className="h-4 w-4 flex-shrink-0" />
                        {addError}
                    </div>
                )}

                <div className="space-y-4 py-2">
                    <div className="space-y-2">
                        <Label htmlFor="new-user-email">Email <span className="text-red-500">*</span></Label>
                        <Input
                            id="new-user-email"
                            type="email"
                            placeholder="nama@atrbpn.go.id"
                            value={addData.email}
                            onChange={(e) => setAddData(d => ({ ...d, email: e.target.value }))}
                        />
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="new-user-name">Nama Lengkap <span className="text-red-500">*</span></Label>
                        <Input
                            id="new-user-name"
                            placeholder="Nama lengkap pengguna"
                            value={addData.name}
                            onChange={(e) => setAddData(d => ({ ...d, name: e.target.value }))}
                        />
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="new-user-role">Peran</Label>
                        <Select value={addData.role} onValueChange={(v) => setAddData(d => applyRoleMandate(d, v))}>
                            <SelectTrigger id="new-user-role" aria-label="Peran pengguna baru">
                                <SelectValue placeholder="Pilih peran" />
                            </SelectTrigger>
                            <SelectContent>
                                {roles.map(role => (
                                    <SelectItem key={role.value} value={role.value}>
                                        {role.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="new-user-unit">Unit Kerja</Label>
                        <Select
                            value={addData.unitKerjaId || 'none'}
                            onValueChange={(v) => setAddData(d => ({ ...d, unitKerjaId: v === 'none' ? '' : v }))}
                            disabled={addUnitLocked}
                        >
                            <SelectTrigger id="new-user-unit" aria-label="Unit kerja pengguna baru">
                                <SelectValue placeholder="Pilih Unit Kerja" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="none" className="text-muted-foreground opacity-50">Tidak ada unit kerja</SelectItem>
                                {unitKerjaList.map(unit => (
                                    <SelectItem key={unit.id} value={unit.id}>
                                        {unit.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        {addData.role === 'super_admin' ? (
                            <p className="text-xs text-muted-foreground">
                                Super admin bekerja lintas unit dan tidak memiliki unit kerja tersimpan.
                            </p>
                        ) : (
                            <p className="text-xs text-muted-foreground">Unit kerja wajib dipilih. Admin Unit Kerja hanya mengelola data pada unit ini.</p>
                        )}
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="new-user-jabatan">Jabatan</Label>
                            <Input
                                id="new-user-jabatan"
                                placeholder="Contoh: Arsiparis"
                                value={addData.jabatan}
                                onChange={(e) => setAddData(d => ({ ...d, jabatan: e.target.value }))}
                                maxLength={100}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="new-user-nip">NIP</Label>
                            <Input
                                id="new-user-nip"
                                placeholder="Nomor Induk Pegawai"
                                value={addData.nip}
                                onChange={(e) => setAddData(d => ({ ...d, nip: e.target.value }))}
                                maxLength={30}
                            />
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="new-user-password" className="flex items-center gap-1.5">
                            <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                            Kata sandi
                        </Label>
                        <div className="relative">
                            <Input
                                type={showPassword ? 'text' : 'password'}
                                id="new-user-password"
                                placeholder={`Minimal ${PASSWORD_MIN_LENGTH} karakter`}
                                value={addData.password}
                                onChange={(e) => setAddData(d => ({ ...d, password: e.target.value }))}
                                maxLength={PASSWORD_MAX_LENGTH}
                                aria-describedby="new-user-password-hint"
                                className="pr-10"
                            />
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="absolute right-0 top-0 h-full w-10 hover:bg-transparent text-muted-foreground"
                                onClick={() => setShowPassword(v => !v)}
                                aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                                aria-pressed={showPassword}
                            >
                                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </Button>
                        </div>
                        {addData.password && (
                            <div className="space-y-1.5">
                                <div className="flex gap-1">
                                    {[1, 2, 3, 4].map(i => (
                                        <div
                                            key={i}
                                            className={`h-1.5 flex-1 rounded-full transition-colors ${i <= passwordStrength.score ? passwordStrength.color : 'bg-muted'}`}
                                        />
                                    ))}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    Kekuatan: <span className="font-medium">{passwordStrength.label}</span>
                                </p>
                            </div>
                        )}
                        <p id="new-user-password-hint" className="text-xs text-muted-foreground">
                            {PASSWORD_RULES_HINT} {FIRST_LOGIN_PASSWORD_NOTE} Boleh dikosongkan: akun tanpa kata sandi hanya dapat masuk dengan Google.
                        </p>
                    </div>
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={creating}>
                        Batal
                    </Button>
                    <Button onClick={handleCreateUser} disabled={creating}>
                        {creating && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                        Tambah Pengguna
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
