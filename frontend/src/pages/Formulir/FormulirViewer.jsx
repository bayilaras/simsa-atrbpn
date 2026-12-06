import { lazy } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ErrorBoundary from '@/components/ErrorBoundary';
import { getFormulirMetadata } from './formulir-metadata';

// The print route's Suspense boundary waits for just the selected template.
// Keep the other 32 documents out of its initial module graph.
const Formulir1 = lazy(() => import('@/components/formulir/Formulir1'));
const Formulir2 = lazy(() => import('@/components/formulir/Formulir2'));
const Formulir3 = lazy(() => import('@/components/formulir/Formulir3'));
const Formulir4 = lazy(() => import('@/components/formulir/Formulir4'));
const Formulir5 = lazy(() => import('@/components/formulir/Formulir5'));
const Formulir6 = lazy(() => import('@/components/formulir/Formulir6'));
const Formulir7 = lazy(() => import('@/components/formulir/Formulir7'));
const Formulir8 = lazy(() => import('@/components/formulir/Formulir8'));
const Formulir9 = lazy(() => import('@/components/formulir/Formulir9'));
const Formulir10 = lazy(() => import('@/components/formulir/Formulir10'));
const Formulir11 = lazy(() => import('@/components/formulir/Formulir11'));
const Formulir12 = lazy(() => import('@/components/formulir/Formulir12'));
const Formulir13 = lazy(() => import('@/components/formulir/Formulir13'));
const Formulir14 = lazy(() => import('@/components/formulir/Formulir14'));
const Formulir15 = lazy(() => import('@/components/formulir/Formulir15'));
const Formulir16 = lazy(() => import('@/components/formulir/Formulir16'));
const Formulir17 = lazy(() => import('@/components/formulir/Formulir17'));
const Formulir18 = lazy(() => import('@/components/formulir/Formulir18'));
const Formulir19 = lazy(() => import('@/components/formulir/Formulir19'));
const Formulir20 = lazy(() => import('@/components/formulir/Formulir20'));
const Formulir21 = lazy(() => import('@/components/formulir/Formulir21'));
const Formulir22 = lazy(() => import('@/components/formulir/Formulir22'));
const Formulir23 = lazy(() => import('@/components/formulir/Formulir23'));
const Formulir24 = lazy(() => import('@/components/formulir/Formulir24'));
const Formulir25 = lazy(() => import('@/components/formulir/Formulir25'));
const Formulir26 = lazy(() => import('@/components/formulir/Formulir26'));
const Formulir27 = lazy(() => import('@/components/formulir/Formulir27'));
const Formulir28 = lazy(() => import('@/components/formulir/Formulir28'));
const Formulir29 = lazy(() => import('@/components/formulir/Formulir29'));
const Formulir30 = lazy(() => import('@/components/formulir/Formulir30'));
const Formulir31 = lazy(() => import('@/components/formulir/Formulir31'));
const Formulir32 = lazy(() => import('@/components/formulir/Formulir32'));
const Formulir33 = lazy(() => import('@/components/formulir/Formulir33'));

const FormulirTemplate = () => {
    const { id } = useParams();
    // "5abc" bukan Formulir 5: hanya bilangan bulat yang dikenali.
    const formId = /^\d+$/.test(id ?? '') ? Number(id) : NaN;
    const metadata = getFormulirMetadata(formId);
    // Hanya formulir yang dibuat dari data aplikasi di halaman lain yang diberi tautan.
    const moduleLink = metadata?.path ? metadata : null;

    // Map IDs to components
    const renderForm = () => {
        switch (formId) {
            case 1:
                return <Formulir1 />;
            case 2:
                return <Formulir2 />;
            case 3:
                return <Formulir3 />;
            case 4:
                return <Formulir4 />;
            case 5:
                return <Formulir5 />;
            case 6:
                return <Formulir6 />;
            case 7:
                return <Formulir7 />;
            case 8:
                return <Formulir8 />;
            case 9:
                return <Formulir9 />;
            case 10:
                return <Formulir10 />;
            case 11:
                return <Formulir11 />;
            case 12:
                return <Formulir12 />;
            case 13:
                return <Formulir13 />;
            case 14:
                return <Formulir14 />;
            case 15:
                return <Formulir15 />;
            case 16:
                return <Formulir16 />;
            case 17:
                return <Formulir17 />;
            case 18:
                return <Formulir18 />;
            case 19:
                return <Formulir19 />;
            case 20:
                return <Formulir20 />;
            case 21:
                return <Formulir21 />;
            case 22:
                return <Formulir22 />;
            case 23:
                return <Formulir23 />;
            case 24:
                return <Formulir24 />;
            case 25:
                return <Formulir25 />;
            case 26:
                return <Formulir26 />;
            case 27:
                return <Formulir27 />;
            case 28:
                return <Formulir28 />;
            case 29:
                return <Formulir29 />;
            case 30:
                return <Formulir30 />;
            case 31:
                return <Formulir31 />;
            case 32:
                return <Formulir32 />;
            case 33:
                return <Formulir33 />;
            default:
                return (
                    <div role="alert" className="mx-auto my-12 max-w-md rounded-lg border bg-card p-6 text-center shadow-xs">
                        <h1 className="text-lg font-semibold">Formulir tidak ditemukan</h1>
                        <p className="mt-2 text-sm text-muted-foreground">
                            Nomor template yang diminta tidak tersedia pada daftar formulir referensi.
                        </p>
                    </div>
                );
        }
    };

    const handlePrint = () => {
        window.print();
    };

    return (
        <div className="relative min-h-screen">
            <div className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-3 border-b bg-background/95 px-4 py-3 shadow-sm backdrop-blur print:hidden">
                <div className="min-w-0">
                    <p className="font-semibold">Template Referensi Kosong</p>
                    <p className="text-xs text-muted-foreground">Pratinjau ini tidak terisi dari data aplikasi.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {moduleLink && (
                        <Button asChild variant="outline" size="sm">
                            <Link to={moduleLink.path}>{moduleLink.label}</Link>
                        </Button>
                    )}
                    {metadata && (
                        <Button type="button" size="sm" onClick={handlePrint}>
                            <Printer className="h-4 w-4" aria-hidden="true" />
                            Cetak Template Kosong
                        </Button>
                    )}
                </div>
            </div>
            <div className="overflow-x-auto px-2 py-4 print:overflow-visible print:p-0">
                {renderForm()}
            </div>
        </div>
    );
};

const FormulirViewer = () => (
    <ErrorBoundary
        fallbackMessage="Template tidak dapat dimuat. Muat ulang halaman untuk mencoba kembali."
        onReset={() => window.location.reload()}
    >
        <FormulirTemplate />
    </ErrorBoundary>
);

export default FormulirViewer;
