import { ASSIGNABLE_ROLE_OPTIONS, managedUserRoleError } from '@/lib/role-access';
import { hasProvisionedAccess, isPendingAccess } from '@/lib/provisioning-access';
import { AKUN_MENUNGGU, mintaSegarkanMenungguKeputusan, PARAM_PERSETUJUAN_AKUN } from '@/lib/menunggu-keputusan';
import { UserAccessApprovalDialog } from '@/components/UserAccessApprovalDialog';
import { UserPasswordResetDialog } from '@/components/UserPasswordResetDialog';
import { pesanGalat } from '@/lib/pesan-galat';
import { useKonfirmasi } from '@/hooks/use-konfirmasi';
import { useToast } from '@/hooks/use-toast';
import { FIRST_LOGIN_PASSWORD_NOTE, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PASSWORD_RULES_HINT, passwordRuleError } from '@/lib/password-policy';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Filter, Users, Edit2, UserX, MoreHorizontal, Loader2, AlertTriangle, Shield, Building2, UserPlus, Mail, CheckCircle2, Ban, Eye, EyeOff, Lock, KeyRound } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    DropdownMenuLabel
} from '@/components/ui/dropdown-menu';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useAuth } from '@/context/AuthContext';
import userManagementService from '@/services/user-management.service';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getRoleMandatedUnitKerjaId, resolveManagedUserUnitKerjaId } from '@/lib/unit-kerja-scope';
import { dataSudahBerubah, PESAN_DATA_SUDAH_BERUBAH, versiDimuat } from '@/lib/data-sudah-berubah';

const ROLE_COLORS = {
    'admin_unit': 'bg-blue-100 dark:bg-blue-500/15 text-blue-800 dark:text-blue-300 border-blue-200',
    'super_admin': 'bg-red-100 dark:bg-red-500/15 text-red-800 dark:text-red-300 border-red-200',
    'admin_dirjen': 'bg-blue-100 dark:bg-blue-500/15 text-blue-800 dark:text-blue-300 border-blue-200',
    'admin_sesditjen': 'bg-green-100 dark:bg-green-500/15 text-green-800 dark:text-green-300 border-green-200',
    'staff': 'bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200',
    'user': 'bg-muted text-foreground border-border',
};

const ROLE_LABELS = {
    'super_admin': 'Super Admin',
    'admin_unit': 'Admin Unit Kerja',
    'admin_dirjen': 'Admin Dirjen',
    'admin_sesditjen': 'Admin Sesditjen',
    'staff': 'Staf',
    'user': 'Pengguna',
};

function applyRoleMandate(draft, role) {
    return {
        ...draft,
        role,
        unitKerjaId: resolveManagedUserUnitKerjaId(role, draft.unitKerjaId),
    };
}

export default function UserManagement() {
    const { user: currentUser, hasRole } = useAuth();
    const [users, setUsers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [approvalTarget, setApprovalTarget] = useState(null);
    const [approvalMessage, setApprovalMessage] = useState('');
    const [passwordResetTarget, setPasswordResetTarget] = useState(null);
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi();
    const { toast } = useToast();
    // Pemuat data tidak bergantung pada identitas toast, sehingga tidak dimuat ulang saat identitasnya berganti.
    const toastRef = useRef(toast);
    useEffect(() => { toastRef.current = toast; }, [toast]);

    // Filters
    const [search, setSearch] = useState('');
    const [roleFilter, setRoleFilter] = useState('all');
    // Lencana menu dan Dashboard menaut langsung ke akun yang menunggu
    // persetujuan. Filter ini dibaca dari alamat setiap kali alamat berubah,
    // sehingga lencana yang diklik saat halaman ini sudah terbuka juga berlaku.
    const [searchParams, setSearchParams] = useSearchParams();
    const approvalFilter = searchParams.get(PARAM_PERSETUJUAN_AKUN) === AKUN_MENUNGGU ? 'pending' : 'all';
    const setApprovalFilter = (value) => setSearchParams(previous => {
        const next = new URLSearchParams(previous);
        if (value === 'pending') next.set(PARAM_PERSETUJUAN_AKUN, AKUN_MENUNGGU);
        else next.delete(PARAM_PERSETUJUAN_AKUN);
        return next;
    }, { replace: true });
    const [unitKerjaFilter, setUnitKerjaFilter] = useState('all');

    // Dropdown data
    const [roles, setRoles] = useState(ASSIGNABLE_ROLE_OPTIONS);
    const [unitKerjaList, setUnitKerjaList] = useState([]);

    // Pagination
    const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });
    // Filter persetujuan yang berganti lewat alamat juga mulai dari halaman pertama.
    const [approvalFilterTerakhir, setApprovalFilterTerakhir] = useState(approvalFilter);
    if (approvalFilterTerakhir !== approvalFilter) {
        setApprovalFilterTerakhir(approvalFilter);
        setPagination(prev => ({ ...prev, page: 1 }));
    }

    // Edit modal
    const [editOpen, setEditOpen] = useState(false);
    const [editingUser, setEditingUser] = useState(null);
    const [editData, setEditData] = useState({ role: '', unitKerjaId: '', isActive: true, jabatan: '', nip: '' });
    const [saving, setSaving] = useState(false);

    // Add user dialog
    const [addOpen, setAddOpen] = useState(false);
    const [addData, setAddData] = useState({ email: '', name: '', role: 'admin_unit', unitKerjaId: '', jabatan: '', nip: '', password: '' });
    const [creating, setCreating] = useState(false);
    const [addError, setAddError] = useState('');
    const [showPassword, setShowPassword] = useState(false);

    // Check admin access
    const isAdmin = hasRole(['super_admin']);

    // Applying a filter must restart from the first page
    const applyFilter = (setter) => (value) => {
        setter(value);
        setPagination(prev => ({ ...prev, page: 1 }));
    };

    const loadDropdownData = useCallback(async () => {
        try {
            const [rolesRes, unitKerjaRes] = await Promise.all([
                userManagementService.getRoles(),
                userManagementService.getUnitKerja(),
            ]);
            setRoles((rolesRes.data || ASSIGNABLE_ROLE_OPTIONS).filter(role => ASSIGNABLE_ROLE_OPTIONS.some(option => option.value === role.value)));
            setUnitKerjaList(unitKerjaRes.data || []);
        } catch (err) {
            console.error('Failed to load dropdown data:', err);
            toastRef.current({
                variant: 'destructive',
                title: 'Daftar peran dan unit kerja gagal dimuat',
                description: 'Pilihan peran dan unit kerja di halaman ini mungkin kosong. Muat ulang halaman untuk mencoba lagi.',
            });
        }
    }, []);

    // Only the newest request may update the table; an older, slower response
    // for a previous search or page is dropped.
    const loadGeneration = useRef(0);
    const loadUsers = useCallback(async () => {
        const generation = ++loadGeneration.current;
        try {
            setLoading(true);
            setError(null);

            const params = {
                page: pagination.page,
                limit: pagination.limit,
            };
            if (search) params.search = search;
            if (approvalFilter === 'pending') {
                params.role = 'user';
                params.isActive = true;
            } else if (roleFilter && roleFilter !== 'all') params.role = roleFilter;
            if (unitKerjaFilter && unitKerjaFilter !== 'all') params.unitKerjaId = unitKerjaFilter;

            const response = await userManagementService.listUsers(params);
            if (generation !== loadGeneration.current) return;
            setUsers(response.data || []);
            setPagination(prev => ({
                ...prev,
                total: response.pagination?.total || 0,
                totalPages: response.pagination?.totalPages || 0,
            }));
        } catch (err) {
            if (generation !== loadGeneration.current) return;
            console.error('Failed to load users:', err);
            setError('Gagal memuat data pengguna');
        } finally {
            if (generation === loadGeneration.current) setLoading(false);
        }
    }, [search, roleFilter, approvalFilter, unitKerjaFilter, pagination.page, pagination.limit]);

    // Load role and unit options once access is available.
    useEffect(() => {
        if (isAdmin) {
            loadDropdownData();
        }
    }, [isAdmin, loadDropdownData]);

    // Reload users after filters or pagination change.
    useEffect(() => {
        if (isAdmin) {
            const timer = setTimeout(() => loadUsers(), 300);
            return () => clearTimeout(timer);
        }
    }, [isAdmin, loadUsers]);

    const handleEdit = (user) => {
        setEditingUser(user);
        setEditData({
            role: user.role,
            unitKerjaId: resolveManagedUserUnitKerjaId(user.role, user.unitKerjaId),
            isActive: user.isActive,
            jabatan: user.jabatan || '',
            nip: user.nip || '',
        });
        setEditOpen(true);
    };

    const handleSave = async () => {
        if (!editingUser) return;
        const roleError = managedUserRoleError(editData.role, editData.unitKerjaId, editingUser.role);
        if (roleError) {
            toast({ variant: 'destructive', title: 'Perubahan belum dapat disimpan', description: roleError });
            return;
        }

        try {
            setSaving(true);
            await userManagementService.updateUser(editingUser.id, {
                ...(editData.role === editingUser.role ? {} : { role: editData.role }),
                unitKerjaId: editData.unitKerjaId || null,
                isActive: editData.isActive,
                jabatan: editData.jabatan || null,
                nip: editData.nip || null,
                // Perubahan admin lain sejak lembar dibuka tidak ditimpa.
                ...versiDimuat(editingUser.updatedAt),
            });
            setEditOpen(false);
            toast({ title: 'Data pengguna berhasil diperbarui' });
            loadUsers();
        } catch (err) {
            console.error('Failed to update user:', err);
            toast({
                variant: 'destructive',
                title: 'Gagal memperbarui pengguna',
                description: dataSudahBerubah(err)
                    ? PESAN_DATA_SUDAH_BERUBAH
                    : pesanGalat(err, 'Perubahan belum tersimpan. Coba lagi.'),
            });
        } finally {
            setSaving(false);
        }
    };

    const handleAddUser = () => {
        setAddData({ email: '', name: '', role: 'admin_unit', unitKerjaId: '', jabatan: '', nip: '', password: '' });
        setAddError('');
        setShowPassword(false);
        setAddOpen(true);
    };

    const handleCreateUser = async () => {
        if (!addData.email || !addData.name) {
            setAddError('Email dan nama wajib diisi');
            return;
        }
        const roleError = managedUserRoleError(addData.role, addData.unitKerjaId);
        if (roleError) { setAddError(roleError); return; }
        const passwordError = addData.password ? passwordRuleError(addData.password, addData) : '';
        if (passwordError) { setAddError(passwordError); return; }
        try {
            setCreating(true);
            setAddError('');
            await userManagementService.createUser({
                email: addData.email,
                name: addData.name,
                role: addData.role,
                unitKerjaId: addData.unitKerjaId || null,
                jabatan: addData.jabatan || null,
                nip: addData.nip || null,
                ...(addData.password ? { password: addData.password } : {}),
            });
            setAddOpen(false);
            loadUsers();
        } catch (err) {
            console.error('Failed to create user:', err);
            setAddError(pesanGalat(err, 'Gagal membuat pengguna baru'));
        } finally {
            setCreating(false);
        }
    };

    const handleDeactivate = async (user) => {
        if (user.id === currentUser?.id) {
            toast({ variant: 'destructive', title: 'Tidak dapat menonaktifkan akun sendiri' });
            return;
        }

        const setuju = await konfirmasi({
            judul: 'Nonaktifkan pengguna?',
            pesan: `Akun ${user.name || user.email} tidak dapat dipakai untuk masuk sampai diaktifkan kembali.`,
            aksi: 'Nonaktifkan',
            batal: 'Batal',
            berbahaya: true,
        });
        if (!setuju) return;

        try {
            await userManagementService.deactivateUser(user.id);
            toast({ title: 'Pengguna dinonaktifkan', description: `Akun ${user.name || user.email} tidak dapat dipakai untuk masuk.` });
            loadUsers();
        } catch (err) {
            console.error('Failed to deactivate user:', err);
            toast({
                variant: 'destructive',
                title: 'Gagal menonaktifkan pengguna',
                description: pesanGalat(err, 'Status akun belum berubah. Coba lagi.'),
            });
        }
    };

    const handleActivate = async (user) => {
        const setuju = await konfirmasi({
            judul: 'Aktifkan pengguna?',
            pesan: `Akun ${user.name || user.email} akan diaktifkan kembali.`,
            aksi: 'Aktifkan',
            batal: 'Batal',
        });
        if (!setuju) return;

        try {
            await userManagementService.updateUser(user.id, { isActive: true });
            toast({ title: 'Pengguna diaktifkan kembali', description: `Akun ${user.name || user.email} dapat dipakai untuk masuk.` });
            loadUsers();
        } catch (err) {
            console.error('Failed to activate user:', err);
            toast({
                variant: 'destructive',
                title: 'Gagal mengaktifkan pengguna',
                description: pesanGalat(err, 'Status akun belum berubah. Coba lagi.'),
            });
        }
    };

    const getInitials = (name) => {
        if (!name) return '?';
        return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
    };

    const getAvatarColor = (name) => {
        const colors = ['bg-red-500', 'bg-blue-500', 'bg-green-500', 'bg-yellow-500', 'bg-purple-500', 'bg-pink-500', 'bg-indigo-500', 'bg-orange-500'];
        if (!name) return 'bg-slate-500';
        const index = name.charCodeAt(0) % colors.length;
        return colors[index];
    };

    const editMandatedUnitKerjaId = getRoleMandatedUnitKerjaId(editData.role);
    const addMandatedUnitKerjaId = getRoleMandatedUnitKerjaId(addData.role);
    // Staff see the unit's name, never its internal code.
    const editMandatedUnitName = unitKerjaList.find(unit => unit.id === editMandatedUnitKerjaId)?.name || '';
    const editUnitLocked = editData.role === 'super_admin' || Boolean(editMandatedUnitKerjaId);
    const addUnitLocked = addData.role === 'super_admin' || Boolean(addMandatedUnitKerjaId);

    // Password strength calculator
    const passwordStrength = useMemo(() => {
        const pw = addData.password || '';
        if (!pw) return { score: 0, label: '', color: '' };
        let score = 0;
        if (pw.length >= PASSWORD_MIN_LENGTH) score++;
        if (pw.length >= 16) score++;
        if (/[A-Z]/.test(pw)) score++;
        if (/[a-z]/.test(pw)) score++;
        if (/[0-9]/.test(pw)) score++;
        if (/[^A-Za-z0-9]/.test(pw)) score++;

        if (score <= 2) return { score: 1, label: 'Lemah', color: 'bg-red-500' };
        if (score <= 3) return { score: 2, label: 'Sedang', color: 'bg-yellow-500' };
        if (score <= 4) return { score: 3, label: 'Kuat', color: 'bg-blue-500' };
        return { score: 4, label: 'Sangat Kuat', color: 'bg-green-500' };
    }, [addData.password]);

    // Access denied for non-admins
    if (!isAdmin) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6 animate-in fade-in zoom-in duration-500">
                <div className="p-4 bg-red-100 dark:bg-red-500/15 rounded-full">
                    <Shield className="h-16 w-16 text-red-600" />
                </div>
                <div className="text-center space-y-2">
                    <h2 className="text-3xl font-bold text-foreground">Akses Ditolak</h2>
                    <p className="text-muted-foreground text-lg">Hanya Super Admin yang dapat mengakses halaman ini</p>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <div className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-lg">
                            <Users className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
                        </div>
                        Manajemen Pengguna
                    </h1>
                    <p className="text-muted-foreground">
                        Kelola pengguna, penetapan peran, dan akses unit kerja sistem
                    </p>
                </div>
                <Button className="shadow-sm bg-indigo-600 hover:bg-indigo-700" onClick={handleAddUser}>
                    <UserPlus className="mr-2 h-4 w-4" />
                    Tambah Pengguna
                </Button>
            </div>

            {/* Stats Overview */}
            {approvalMessage && <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-900 dark:bg-green-500/15 dark:text-green-300">{approvalMessage}</p>}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <Card className="shadow-sm border-l-4 border-l-blue-500">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Total Pengguna</CardTitle>
                        <Users className="h-4 w-4 text-blue-500" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-blue-700 dark:text-blue-300">{pagination.total}</div>
                        <p className="text-xs text-muted-foreground mt-1">Pengguna terdaftar</p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-green-500">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Aktif</CardTitle>
                        <CheckCircle2 className="h-4 w-4 text-green-500" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-green-700 dark:text-green-300">
                            {/* Ideally fetch from stats endpoint, simplified here */}
                            {users.filter(hasProvisionedAccess).length}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">Pengguna aktif (halaman ini)</p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-slate-400">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Nonaktif</CardTitle>
                        <Ban className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-foreground">
                            {users.filter(u => !u.isActive).length}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">Pengguna nonaktif (halaman ini)</p>
                    </CardContent>
                </Card>
            </div>

            {/* Filters */}
            <Card className="shadow-sm border-border/60">
                <CardHeader className="pb-4 bg-muted/20">
                    <div role="group" aria-label="Status persetujuan pengguna" className="flex flex-wrap gap-2 mb-4">
                        <Button type="button" size="sm" variant={approvalFilter === 'all' ? 'default' : 'outline'} aria-pressed={approvalFilter === 'all'} onClick={() => applyFilter(setApprovalFilter)('all')}>Semua pengguna</Button>
                        <Button type="button" size="sm" variant={approvalFilter === 'pending' ? 'default' : 'outline'} aria-pressed={approvalFilter === 'pending'} onClick={() => applyFilter(setApprovalFilter)('pending')}>Menunggu persetujuan</Button>
                    </div>
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                        <div className="relative flex-1 w-full sm:w-auto">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                aria-label="Cari nama atau email"
                                placeholder="Cari nama atau email..."
                                value={search}
                                onChange={(e) => applyFilter(setSearch)(e.target.value)}
                                className="pl-9 bg-background focus:bg-background"
                            />
                        </div>
                        <div className="flex items-center gap-2 w-full sm:w-auto">
                            <Select value={roleFilter} disabled={approvalFilter === 'pending'} onValueChange={applyFilter(setRoleFilter)}>
                                <SelectTrigger aria-label="Filter peran" className="w-full sm:w-[180px] bg-background">
                                    <SelectValue placeholder="Filter peran" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua peran</SelectItem>
                                    {roles.map(role => (
                                        <SelectItem key={role.value} value={role.value}>
                                            {role.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Select value={unitKerjaFilter} onValueChange={applyFilter(setUnitKerjaFilter)}>
                                <SelectTrigger aria-label="Filter unit kerja" className="w-full sm:w-[180px] bg-background">
                                    <SelectValue placeholder="Filter Unit" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Unit</SelectItem>
                                    {unitKerjaList.map(unit => (
                                        <SelectItem key={unit.id} value={unit.id}>
                                            {unit.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                </CardHeader>

                <CardContent className="p-0">
                    {loading ? (
                        <div className="flex items-center justify-center py-16">
                            <div className="flex flex-col items-center gap-2">
                                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                <p className="text-sm text-muted-foreground">Memuat data pengguna...</p>
                            </div>
                        </div>
                    ) : error ? (
                        <div className="flex flex-col items-center justify-center py-12 gap-4">
                            <AlertTriangle className="h-12 w-12 text-yellow-500" />
                            <p className="text-muted-foreground">{error}</p>
                            <Button onClick={loadUsers} variant="outline">Coba Lagi</Button>
                        </div>
                    ) : (
                        <Table responsive>
                            <TableHeader className="bg-muted/50">
                                <TableRow className="hover:bg-transparent">
                                    <TableHead className="w-[300px]">Pengguna</TableHead>
                                    <TableHead>Peran</TableHead>
                                    <TableHead>Unit Kerja</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">Aksi</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {users.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={5} className="text-center py-16 text-muted-foreground">
                                            <div className="p-4 bg-muted/50 rounded-full w-16 h-16 mx-auto mb-4 flex items-center justify-center">
                                                <Users className="h-8 w-8 opacity-20" />
                                            </div>
                                            <h3 className="text-lg font-medium mb-1">Tidak ditemukan</h3>
                                            <p className="text-sm opacity-80">Tidak ada pengguna yang cocok dengan kriteria pencarian</p>
                                        </TableCell>
                                    </TableRow>
                                ) : users.map((user) => (
                                    <TableRow key={user.id} className="group hover:bg-muted/50 transition-colors">
                                        <TableCell data-label="Pengguna">
                                            <div className="flex items-center gap-3">
                                                <Avatar className="h-9 w-9 border border-border">
                                                    <AvatarImage src={user.image} />
                                                    <AvatarFallback className={`${getAvatarColor(user.name)} text-white`}>
                                                        {getInitials(user.name)}
                                                    </AvatarFallback>
                                                </Avatar>
                                                <div className="min-w-0">
                                                    <p className="font-medium text-sm text-foreground">{user.name || '-'}</p>
                                                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                                                        <Mail className="h-3 w-3 shrink-0" /> <span className="min-w-0 wrap-anywhere">{user.email}</span>
                                                    </p>
                                                </div>
                                            </div>
                                        </TableCell>
                                        <TableCell data-label="Peran">
                                            <Badge variant="outline" className={`font-medium shadow-none ${ROLE_COLORS[user.role] || ''}`}>
                                                {ROLE_LABELS[user.role] || user.role}
                                            </Badge>
                                        </TableCell>
                                        <TableCell data-label="Unit Kerja">
                                            {user.unitKerjaName ? (
                                                <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                                                    <Building2 className="h-3.5 w-3.5" />
                                                    {user.unitKerjaName}
                                                </div>
                                            ) : (
                                                <span className="text-muted-foreground text-xs italic">-</span>
                                            )}
                                        </TableCell>
                                        <TableCell data-label="Status">
                                            {isPendingAccess(user) ? <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300">Menunggu persetujuan</Badge> :
                                            <Badge
                                                variant={user.isActive ? 'default' : 'secondary'}
                                                className={user.isActive ? "bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300 hover:bg-green-200 border-green-200 shadow-none border" : "bg-muted text-muted-foreground border-border shadow-none border"}
                                            >
                                                {user.isActive ? <CheckCircle2 className="w-3 h-3 mr-1" /> : <Ban className="w-3 h-3 mr-1" />}
                                                {user.isActive ? 'Aktif' : 'Nonaktif'}
                                            </Badge>
                                            }
                                        </TableCell>
                                        <TableCell data-label="Aksi" className="text-right">
                                            {isPendingAccess(user) && <Button type="button" variant="outline" size="sm" aria-label={`Setujui akses untuk ${user.name || user.email}`} onClick={() => { setApprovalMessage(''); setApprovalTarget(user); }}>Setujui akses</Button>}
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <Button type="button" variant="ghost" size="icon" aria-label={`Buka tindakan untuk ${user.name || user.email}`} className="h-10 w-10">
                                                        <MoreHorizontal className="h-4 w-4" />
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end" className="w-56">
                                                    <DropdownMenuLabel>Tindakan Pengguna</DropdownMenuLabel>
                                                    <DropdownMenuSeparator />
                                                    {/* A pending account gets its role only through Setujui akses. */}
                                                    {user.role !== 'user' && (
                                                        <DropdownMenuItem onClick={() => handleEdit(user)}>
                                                            <Edit2 className="h-4 w-4 mr-2" />
                                                            Ubah Peran/Unit
                                                        </DropdownMenuItem>
                                                    )}
                                                    {/* Own password: Pengaturan. Pending identities are approved first. */}
                                                    {user.id !== currentUser?.id && user.role !== 'user' && (
                                                        <DropdownMenuItem onClick={() => setPasswordResetTarget(user)}>
                                                            <KeyRound className="h-4 w-4 mr-2" />
                                                            Atur Ulang Kata Sandi
                                                        </DropdownMenuItem>
                                                    )}
                                                    {user.id !== currentUser?.id && (
                                                        <DropdownMenuItem
                                                            onClick={() => user.isActive ? handleDeactivate(user) : handleActivate(user)}
                                                            className={user.isActive ? "text-red-600 focus:text-red-600" : "text-green-600 focus:text-green-600"}
                                                        >
                                                            {user.isActive ? (
                                                                <>
                                                                    <UserX className="h-4 w-4 mr-2" />
                                                                    Nonaktifkan
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <CheckCircle2 className="h-4 w-4 mr-2" />
                                                                    Aktifkan
                                                                </>
                                                            )}
                                                        </DropdownMenuItem>
                                                    )}
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>

                {/* Pagination */}
                {pagination.totalPages > 1 && (
                    <div className="flex items-center justify-between px-4 py-4 border-t bg-muted/20">
                        <p className="text-sm text-muted-foreground">
                            Halaman <span className="font-medium text-foreground">{pagination.page}</span> dari <span className="font-medium text-foreground">{pagination.totalPages}</span>
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={pagination.page <= 1}
                                onClick={() => setPagination(p => ({ ...p, page: p.page - 1 }))}
                                className="h-8"
                            >
                                Sebelumnya
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={pagination.page >= pagination.totalPages}
                                onClick={() => setPagination(p => ({ ...p, page: p.page + 1 }))}
                                className="h-8"
                            >
                                Selanjutnya
                            </Button>
                        </div>
                    </div>
                )}
            </Card>

            {approvalTarget && <UserAccessApprovalDialog key={approvalTarget.id} user={approvalTarget} unitKerjaList={unitKerjaList}
                onClose={() => setApprovalTarget(null)} onApproved={approved => {
                    setApprovalTarget(null);
                    setApprovalMessage(`Akses ${approved.name || approved.email} disetujui. Sesi lama telah ditutup; pengguna perlu masuk kembali.`);
                    mintaSegarkanMenungguKeputusan();
                    loadUsers();
                }} />}

            {passwordResetTarget && <UserPasswordResetDialog key={passwordResetTarget.id} user={passwordResetTarget}
                onClose={() => setPasswordResetTarget(null)} onReset={() => setPasswordResetTarget(null)} />}

            {/* Edit Sheet Modal */}
            <Sheet open={editOpen} onOpenChange={setEditOpen}>
                <SheetContent className="sm:max-w-md">
                    <SheetHeader>
                        <SheetTitle className="flex items-center gap-2">
                            <div className="p-1.5 bg-primary/10 rounded-md">
                                <Edit2 className="h-4 w-4 text-primary" />
                            </div>
                            Ubah Pengguna
                        </SheetTitle>
                        <SheetDescription>
                            Ubah peran dan unit kerja untuk <span className="font-medium text-foreground">{editingUser?.name || editingUser?.email}</span>
                        </SheetDescription>
                    </SheetHeader>

                    {/* Isi sheet digulir sendiri agar Simpan tetap terjangkau di layar pendek. */}
                    <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-2">
                        <div className="space-y-2">
                            <label htmlFor="edit-user-role" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">Peran Pengguna</label>
                            <Select
                                value={editData.role}
                                onValueChange={(v) => setEditData(d => applyRoleMandate(d, v))}
                                disabled={editingUser?.id === currentUser?.id}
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
                                {editingUser?.id === currentUser?.id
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
                                disabled={editingUser?.id === currentUser?.id}
                            >
                                <SelectTrigger id="edit-user-status" className={editData.isActive ? "border-green-200 bg-green-50 dark:bg-green-500/15 text-green-900 dark:text-green-300" : "border-red-200 bg-red-50 dark:bg-red-500/15 text-red-900 dark:text-red-300"}>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="true">
                                        <div className="flex items-center gap-2">
                                            <CheckCircle2 className="h-4 w-4 text-green-600" />
                                            <span>Aktif</span>
                                        </div>
                                    </SelectItem>
                                    <SelectItem value="false">
                                        <div className="flex items-center gap-2">
                                            <Ban className="h-4 w-4 text-red-600" />
                                            <span>Nonaktif</span>
                                        </div>
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                            {editingUser?.id === currentUser?.id && (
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
                        <Button variant="outline" onClick={() => setEditOpen(false)}>
                            Batal
                        </Button>
                        <Button onClick={handleSave} disabled={saving || Boolean(managedUserRoleError(editData.role, editData.unitKerjaId, editingUser?.role))} className="bg-primary hover:bg-primary/90">
                            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                            Simpan Perubahan
                        </Button>
                    </SheetFooter>
                </SheetContent>
            </Sheet>

            {/* Add User Dialog */}
            <Dialog open={addOpen} onOpenChange={setAddOpen}>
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
                                                className={`h-1.5 flex-1 rounded-full transition-colors ${i <= passwordStrength.score ? passwordStrength.color : 'bg-muted'
                                                    }`}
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
                        <Button variant="outline" onClick={() => setAddOpen(false)} disabled={creating}>
                            Batal
                        </Button>
                        <Button onClick={handleCreateUser} disabled={creating} className="bg-indigo-600 hover:bg-indigo-700">
                            {creating && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                            Tambah Pengguna
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {dialogKonfirmasi}
        </div>
    );
}
