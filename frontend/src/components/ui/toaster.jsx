import { useToast } from "@/hooks/use-toast"
import { AlertCircle, AlertTriangle, CheckCircle, X, Info } from "lucide-react"

export function Toaster() {
    const { toasts, dismiss } = useToast()

    // data-wilayah-pemberitahuan: menekan toast tidak menutup dialog yang sedang
    // terbuka (components/ui/dialog.jsx). Atribut itu juga ada pada tiap toast
    // karena dialog memeriksanya setelah klik selesai, saat toast yang ditutup
    // sudah dilepas dari wadahnya. Tiap toast memakai pointer-events-auto
    // sehingga tetap dapat ditekan selagi dialog mematikan klik di luar dirinya.
    return (
        <div role="region" aria-label="Pemberitahuan aplikasi" data-wilayah-pemberitahuan="" className="fixed right-0 top-0 z-[100] flex w-full max-w-sm flex-col gap-2 p-4 pointer-events-none">
            {toasts.map(function ({ id, title, description, variant, ...props }) {
                return (
                    <div
                        key={id}
                        role={variant === 'destructive' ? 'alert' : 'status'}
                        aria-live={variant === 'destructive' ? 'assertive' : 'polite'}
                        aria-atomic="true"
                        data-wilayah-pemberitahuan=""
                        className={`pointer-events-auto relative w-full overflow-hidden rounded-lg border p-4 shadow-lg transition-all
                            ${variant === 'destructive'
                                ? 'bg-destructive text-destructive-foreground border-destructive/50'
                                : variant === 'warning'
                                    ? 'bg-background text-foreground border-warning/40'
                                    : 'bg-background text-foreground border-border'
                            }
                        `}
                        {...props}
                    >
                        <div className="flex gap-3">
                            {variant === 'destructive' ? (
                                <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
                            ) : variant === 'warning' ? (
                                <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
                            ) : variant === 'success' ? (
                                <CheckCircle className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                            ) : (
                                <Info className="h-5 w-5 shrink-0 text-info" aria-hidden="true" />
                            )}

                            <div className="flex-1 space-y-1">
                                {title && <div className="font-medium leading-none tracking-tight">{title}</div>}
                                {description && (
                                    <div className={`text-sm opacity-90 ${variant === 'destructive' ? '' : 'text-muted-foreground'}`}>
                                        {description}
                                    </div>
                                )}
                            </div>

                            <button
                                type="button"
                                onClick={() => dismiss(id)}
                                aria-label="Tutup pemberitahuan"
                                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2
                                    ${variant === 'destructive'
                                        ? 'text-destructive-foreground/80 hover:text-destructive-foreground focus-visible:ring-destructive-foreground'
                                        : 'text-muted-foreground hover:text-foreground focus-visible:ring-ring'
                                    }
                                `}
                            >
                                <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                )
            })}
        </div>
    )
}
