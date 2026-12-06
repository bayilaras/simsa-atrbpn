import { ASSIGNABLE_ROLE_OPTIONS, ROLE_LABELS } from '@/lib/role-access';
import { hasProvisionedAccess, isPendingAccess } from '@/lib/provisioning-access';
import { AKUN_MENUNGGU, mintaSegarkanMenungguKeputusan, PARAM_PERSETUJUAN_AKUN } from '@/lib/menunggu-keputusan';
import { UserAccessApprovalDialog } from '@/components/UserAccessApprovalDialog';
import { UserPasswordResetDialog } from '@/components/UserPasswordResetDialog';
import { AddUserDialog, EditUserSheet } from '@/components/users/UserManagementModals';
import { getAvatarColor, getInitials, ROLE_COLORS } from '@/components/users/user-management-helpers';
import { pesanGalat } from '@/lib/pesan-galat';
import { useKonfirmasi } from '@/hooks/use-konfirmasi';
import { useToast } from '@/hooks/use-toast';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    Search, Users, Edit2, UserX, MoreHorizontal, AlertTriangle, Shield,
    Building2, UserPlus, Mail, CheckCircle2, Ban, KeyRound,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
    Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
    DropdownMenuTrigger, DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useAuth } from '@/context/AuthContext';
import userManagementService from '@/services/user-management.service';
import { TableSkeleton } from '@/components/skeletons';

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

    const [search, setSearch] = useState('');
    const debouncedSearch = useDebouncedValue(search, 300);
    const [roleFilter, setRoleFilter] = useState('all');
    const [searchParams, setSearchParams] = useSearchParams();
    const approvalFilter = searchParams.get(PARAM_PERSETUJUAN_AKUN) === AKUN_MENUNGGU ? 'pending' : 'all';
    const setApprovalFilter = (value) => setSearchParams(previous => {
        const next = new URLSearchParams(previous);
        if (value === 'pending') next.set(PARAM_PERSETUJUAN_AKUN, AKUN_MENUNGGU);
        else next.delete(PARAM_PERSETUJUAN_AKUN);
        return next;
    }, { replace: true });
    const [unitKerjaFilter, setUnitKerjaFilter] = useState('all');

    const [roles, setRoles] = useState(ASSIGNABLE_ROLE_OPTIONS);
    const [unitKerjaList, setUnitKerjaList] = useState([]);

    const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });
    const [approvalFilterTerakhir, setApprovalFilterTerakhir] = useState(approvalFilter);
    if (approvalFilterTerakhir !== approvalFilter) {
        setApprovalFilterTerakhir(approvalFilter);
        setPagination(prev => ({ ...prev, page: 1 }));
    }

    const [editOpen, setEditOpen] = useState(false);
    const [editingUser, setEditingUser] = useState(null);
    const [editSession, setEditSession] = useState(0);

    const [addOpen, setAddOpen] = useState(false);
    const [addSession, setAddSession] = useState(0);

    const isAdmin = hasRole(['super_admin']);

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
            toast({
                variant: 'destructive',
                title: 'Daftar peran dan unit kerja gagal dimuat',
                description: 'Pilihan peran dan unit kerja di halaman ini mungkin kosong. Muat ulang halaman untuk mencoba lagi.',
            });
        }
    }, [toast]);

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
            if (debouncedSearch) params.search = debouncedSearch;
            if (approvalFilter === 'pending') {
                params.role = 'user';
                params.isActive = true;
            } else if (roleFilter && roleFilter !== 'all') params.role = roleFilter;
            if (unitKerjaFilter && unitKerjaFilter !== 'all') params.unitKerjaId = unitKerjaFilter;

            const response = await userManagementService.listUsers(params);
            if (generation !== loadGeneration.current) return;
            const nextRows = response.data || [];
            const nextTotalPages = Math.max(1, response.pagination?.totalPages || 1);
            if (nextRows.length === 0 && pagination.page > nextTotalPages) {
                setPagination(prev => ({ ...prev, page: nextTotalPages }));
                return;
            }
            setUsers(nextRows);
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
    }, [debouncedSearch, roleFilter, approvalFilter, unitKerjaFilter, pagination.page, pagination.limit]);

    useEffect(() => {
        if (!isAdmin) return;
        async function fetchDropdown() {
            await loadDropdownData();
        }
        void fetchDropdown();
    }, [isAdmin, loadDropdownData]);

    useEffect(() => {
        if (!isAdmin) return;
        async function fetchPage() {
            await loadUsers();
        }
        void fetchPage();
    }, [isAdmin, loadUsers]);

    const handleEdit = (user) => {
        setEditingUser(user);
        setEditSession(prev => prev + 1);
        setEditOpen(true);
    };

    const handleAddUser = () => {
        setAddSession(prev => prev + 1);
        setAddOpen(true);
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
            if (user.role === 'user') mintaSegarkanMenungguKeputusan();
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
            if (user.role === 'user') mintaSegarkanMenungguKeputusan();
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

    if (!isAdmin) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6 animate-in fade-in zoom-in duration-500">
                <div className="p-4 bg-red-100 dark:bg-red-500/15 rounded-full">
                    <Shield className="h-16 w-16 text-red-600 dark:text-red-400" />
                </div>
                <div className="text-center space-y-2">
                    <h1 className="text-3xl font-bold text-foreground">Akses Ditolak</h1>
                    <p className="text-muted-foreground text-lg">Hanya Super Admin yang dapat mengakses halaman ini</p>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <span className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-lg inline-flex">
                            <Users className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                        </span>
                        Manajemen Pengguna
                    </h1>
                    <p className="text-muted-foreground">
                        Kelola pengguna, penetapan peran, dan akses unit kerja sistem
                    </p>
                </div>
                <Button className="shadow-sm" onClick={handleAddUser}>
                    <UserPlus className="mr-2 h-4 w-4" />
                    Tambah Pengguna
                </Button>
            </div>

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
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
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
                        <TableSkeleton rows={6} columns={5} />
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
                                            {isPendingAccess(user) ? <Badge variant="warning">Menunggu persetujuan</Badge> :
                                                <Badge variant={user.isActive ? 'success' : 'muted'}>
                                                    {user.isActive ? <CheckCircle2 className="w-3 h-3 mr-1" /> : <Ban className="w-3 h-3 mr-1" />}
                                                    {user.isActive ? 'Aktif' : 'Nonaktif'}
                                                </Badge>
                                            }
                                        </TableCell>
                                        <TableCell data-label="Aksi" className="text-right">
                                            <div className="inline-flex flex-wrap items-center justify-end gap-1">
                                                {isPendingAccess(user) && (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        aria-label={`Setujui akses untuk ${user.name || user.email}`}
                                                        onClick={() => { setApprovalMessage(''); setApprovalTarget(user); }}
                                                    >
                                                        Setujui akses
                                                    </Button>
                                                )}
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger asChild>
                                                        <Button type="button" variant="ghost" size="icon" aria-label={`Buka tindakan untuk ${user.name || user.email}`} className="h-10 w-10">
                                                            <MoreHorizontal className="h-4 w-4" />
                                                        </Button>
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent align="end" className="w-56">
                                                        <DropdownMenuLabel>Tindakan Pengguna</DropdownMenuLabel>
                                                        <DropdownMenuSeparator />
                                                        {user.role !== 'user' && (
                                                            <DropdownMenuItem onClick={() => handleEdit(user)}>
                                                                <Edit2 className="h-4 w-4 mr-2" />
                                                                Ubah Peran/Unit
                                                            </DropdownMenuItem>
                                                        )}
                                                        {user.id !== currentUser?.id && user.role !== 'user' && (
                                                            <DropdownMenuItem onClick={() => setPasswordResetTarget(user)}>
                                                                <KeyRound className="h-4 w-4 mr-2" />
                                                                Atur Ulang Kata Sandi
                                                            </DropdownMenuItem>
                                                        )}
                                                        {user.id !== currentUser?.id && (
                                                            <DropdownMenuItem
                                                                onClick={() => user.isActive ? handleDeactivate(user) : handleActivate(user)}
                                                                className={user.isActive ? 'text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400' : 'text-green-600 dark:text-green-400 focus:text-green-600 dark:focus:text-green-400'}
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
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>

                {(pagination.totalPages > 1 || pagination.page > 1) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 border-t bg-muted/20">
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

            {approvalTarget && (
                <UserAccessApprovalDialog
                    key={approvalTarget.id}
                    user={approvalTarget}
                    unitKerjaList={unitKerjaList}
                    onClose={() => setApprovalTarget(null)}
                    onApproved={approved => {
                        setApprovalTarget(null);
                        setApprovalMessage(`Akses ${approved.name || approved.email} disetujui. Sesi lama telah ditutup; pengguna perlu masuk kembali.`);
                        mintaSegarkanMenungguKeputusan();
                        loadUsers();
                    }}
                />
            )}

            {passwordResetTarget && (
                <UserPasswordResetDialog
                    key={passwordResetTarget.id}
                    user={passwordResetTarget}
                    onClose={() => setPasswordResetTarget(null)}
                    onReset={() => setPasswordResetTarget(null)}
                />
            )}

            <EditUserSheet
                key={`${editingUser?.id || 'empty'}-${editSession}`}
                open={editOpen}
                onOpenChange={setEditOpen}
                editingUser={editingUser}
                currentUserId={currentUser?.id}
                roles={roles}
                unitKerjaList={unitKerjaList}
                onSaved={loadUsers}
            />

            <AddUserDialog
                key={addSession}
                open={addOpen}
                onOpenChange={setAddOpen}
                roles={roles}
                unitKerjaList={unitKerjaList}
                onCreated={loadUsers}
            />

            {dialogKonfirmasi}
        </div>
    );
}
