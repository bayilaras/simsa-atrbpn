import { FileText } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from '@/components/PageHeader';
import { Link } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { ADMIN_ROLES } from '@/lib/role-access';
import { formulirMetadata, KETERANGAN_DIISI_MANUAL } from './formulir-metadata';

const ADMIN_ONLY_PATHS = new Set(['/arsip-vital']);

function useOptionalUser() {
    try {
        return useAuth()?.user ?? null;
    } catch {
        return null;
    }
}

const FormulirIndex = () => {
    const user = useOptionalUser();
    const isAdmin = !user || ADMIN_ROLES.includes(user.role);
    return (
        <div className="space-y-6">
            <PageHeader
                icon={FileText}
                title="Template Referensi Kosong"
                description="Formulir di halaman ini adalah contoh tata letak kosong dan tidak mengambil data transaksi. Formulir yang dapat dibuat dari data aplikasi diberi tombol menuju halaman pembuatnya; formulir lainnya diisi manual dari template."
            />
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {formulirMetadata.map((form) => (
                    <Card key={form.id} className="card-hover">
                        <CardHeader>
                            <Badge variant="outline" className="mb-2 w-fit">Template Referensi Kosong</Badge>
                            <CardTitle className="text-lg">{form.name}</CardTitle>
                            <CardDescription>Tidak terisi otomatis dari data aplikasi.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-2">
                            <Button asChild variant="outline" className="w-full">
                                <Link to={`/formulir/cetak/${form.id}`} target="_blank" rel="noopener noreferrer">
                                    Lihat Template Kosong
                                    <span className="sr-only"> (membuka tab baru)</span>
                                </Link>
                            </Button>
                            {form.path && (!ADMIN_ONLY_PATHS.has(form.path) || isAdmin) ? (
                                <Button asChild className="w-full">
                                    <Link to={form.path}>{form.label}</Link>
                                </Button>
                            ) : (
                                <p className="text-sm text-muted-foreground">{KETERANGAN_DIISI_MANUAL}</p>
                            )}
                        </CardContent>
                    </Card>
                ))}
            </div>
        </div>
    );
};

export default FormulirIndex;
