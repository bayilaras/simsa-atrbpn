import { createElement, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { bagianTergulir } from '@/lib/bagian-tergulir';

// Bagian formulir Tambah/Ubah Surat yang tidak bergantung pada isian. Keduanya
// berada di luar komponen formulir: indikator gulir menyimpan keadaannya
// sendiri, sehingga menggulir halaman tidak merender ulang seluruh formulir,
// dan kepala bagian punya identitas tetap, sehingga tidak dibongkar-pasang
// setiap formulir dirender.

const WARNA = {
    primary: {
        bilah: 'bg-primary',
        lingkaran: 'bg-primary/10',
        ikon: 'h-4 w-4 text-primary',
        langkah: 'text-xs',
    },
    emerald: {
        bilah: 'bg-emerald-600',
        lingkaran: 'bg-emerald-500/10',
        ikon: 'h-4 w-4 text-emerald-600 dark:text-emerald-400',
        langkah: 'text-xs border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15',
    },
};

export function IndikatorGulir({ warna = 'primary' }) {
    const [bagian, setBagian] = useState(0);
    useEffect(() => {
        const perbarui = () => setBagian(bagianTergulir());
        window.addEventListener('scroll', perbarui, { passive: true });
        return () => window.removeEventListener('scroll', perbarui);
    }, []);

    return (
        <div aria-hidden="true" className="pointer-events-none fixed top-0 left-0 right-0 h-1 bg-muted z-50">
            <div
                data-indikator-gulir=""
                className={`h-full ${(WARNA[warna] || WARNA.primary).bilah} transition-all duration-150`}
                style={{ width: `${bagian * 100}%` }}
            />
        </div>
    );
}

export function KepalaBagian({ icon, title, description, step, warna = 'primary' }) {
    const kelas = WARNA[warna] || WARNA.primary;
    return (
        <div className="flex items-start gap-3 pb-4 border-b border-border/50">
            <div className={`shrink-0 w-8 h-8 rounded-full ${kelas.lingkaran} flex items-center justify-center`}>
                {createElement(icon, { className: kelas.ikon, 'aria-hidden': true })}
            </div>

            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-foreground">{title}</h2>
                    {step && (
                        <Badge variant="outline" className={kelas.langkah}>
                            Langkah {step}
                        </Badge>
                    )}
                </div>
                {description && (
                    <p className="text-sm text-muted-foreground mt-0.5">{description}</p>
                )}
            </div>
        </div>
    );
}
