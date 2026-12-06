import { useAuth } from '../context/AuthContext';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function IdleWarningBanner() {
    const { idleWarning, dismissIdleWarning, signOut } = useAuth();

    if (!idleWarning) return null;

    return (
        <div
            role="alert"
            aria-live="assertive"
            data-wilayah-pemberitahuan=""
            className="fixed top-0 left-0 right-0 z-[110] bg-amber-400 text-amber-950 border-b border-amber-500 px-4 py-3 shadow-lg animate-in slide-in-from-top duration-300"
        >
            <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 max-w-4xl mx-auto">
                <div className="flex items-center gap-2">
                    <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span className="text-sm font-medium">
                        Sesi Anda akan berakhir dalam 5 menit karena tidak ada aktivitas.
                    </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        size="sm"
                        onClick={dismissIdleWarning}
                        className="h-8 bg-amber-950 text-white hover:bg-amber-900"
                    >
                        Tetap Masuk
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={signOut}
                        className="h-8 border-amber-950/30 bg-white/70 text-amber-950 hover:bg-white"
                    >
                        Keluar Sekarang
                    </Button>
                    <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        onClick={dismissIdleWarning}
                        className="h-8 w-8 text-amber-950 hover:bg-amber-500/60"
                        aria-label="Tutup peringatan"
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                    </Button>
                </div>
            </div>
        </div>
    );
}
