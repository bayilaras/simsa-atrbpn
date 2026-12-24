import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, FileText, Mail, Send, Archive, Folder, Loader2, GitBranch } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import searchService from '@/services/search.service';
import { lacakHref, lacakQueryForResult } from '@/lib/lacak-link';
import { LACAK_MIN_CHARS } from '@/lib/lacak-cache';
import { useAppConfig } from '@/context/app-config-context';
import { useAuth } from '@/context/AuthContext';
import { ADMIN_ROLES } from '@/lib/role-access';

function useOptionalUser() {
    try {
        return useAuth()?.user ?? null;
    } catch {
        return null;
    }
}

// Jumlah hasil per permintaan; "Tampilkan lebih banyak" meminta halaman berikutnya.
const UKURAN_HALAMAN = 10;

// Kotak ini mencari data yang dicatat (nomor, perihal, pengirim/tujuan,
// keterangan, uraian), bukan teks di dalam berkas. Kalimat ditampilkan saat
// modul OCR massal tidak aktif, seperti di produksi.
const KETERANGAN_CAKUPAN = 'Pencarian mencakup data surat dan arsip yang dicatat, tidak termasuk isi PDF hasil pindaian.';

// Type icons mapping
const TYPE_ICONS = {
    surat_masuk: Mail,
    surat_keluar: Send,
    arsip: Archive,
    dosir: Folder
};

const TYPE_LABELS = {
    surat_masuk: 'Surat Masuk',
    surat_keluar: 'Surat Keluar',
    arsip: 'Arsip',
    dosir: 'Dosir'
};

const TYPE_COLORS = {
    surat_masuk: 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300',
    surat_keluar: 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300',
    arsip: 'bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300',
    dosir: 'bg-orange-100 text-orange-700 dark:bg-orange-900 dark:text-orange-300'
};

// Hanya surat yang dapat menjadi anggota Rangkaian Surat.
const LACAK_TYPES = new Set(['surat_masuk', 'surat_keluar']);

export function GlobalSearch({ open, onOpenChange }) {
    if (!open) return null;
    return <GlobalSearchDialog open={open} onOpenChange={onOpenChange} />;
}

function GlobalSearchDialog({ open, onOpenChange }) {
    const navigate = useNavigate();
    const { capabilities } = useAppConfig();
    const user = useOptionalUser();
    const bolehAksesDosir = !user || ADMIN_ROLES.includes(user.role);
    const tampilkanCakupan = capabilities?.bulkOcr === false;
    const inputRef = useRef(null);
    const searchSequenceRef = useRef(0);
    // Kata kunci yang menghasilkan daftar sekarang; halaman berikutnya memakai kata yang sama.
    const resultQueryRef = useRef('');
    const [query, setQuery] = useState('');
    const [results, setResults] = useState(null);
    const [loading, setLoading] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [searchError, setSearchError] = useState('');
    const [moreError, setMoreError] = useState('');
    const [selectedIndex, setSelectedIndex] = useState(0);

    // Focus input when dialog mounts
    useEffect(() => {
        const focusTimer = setTimeout(() => inputRef.current?.focus(), 100);
        return () => clearTimeout(focusTimer);
    }, []);

    // Debounced search
    const doSearch = useCallback(async (searchQuery) => {
        const normalizedQuery = searchQuery.trim();
        if (normalizedQuery.length < 2) {
            searchSequenceRef.current += 1;
            setResults(null);
            setLoading(false);
            setLoadingMore(false);
            setSearchError('');
            setMoreError('');
            return;
        }

        const requestSequence = ++searchSequenceRef.current;
        setResults(null);
        setSelectedIndex(0);
        setSearchError('');
        setMoreError('');
        setLoadingMore(false);
        setLoading(true);
        try {
            const options = bolehAksesDosir
                ? { limit: UKURAN_HALAMAN }
                : { limit: UKURAN_HALAMAN, modules: ['surat_masuk', 'surat_keluar', 'arsip'] };
            const data = await searchService.search(normalizedQuery, options);
            if (requestSequence === searchSequenceRef.current) {
                resultQueryRef.current = normalizedQuery;
                setResults(bolehAksesDosir || !data
                    ? data
                    : {
                        ...data,
                        results: (data.results || []).filter((item) => item.type !== 'dosir'),
                        counts: { ...data.counts, dosir: 0 },
                    });
            }
        } catch (error) {
            if (requestSequence === searchSequenceRef.current) {
                console.error('Search error:', error);
                setSearchError('Pencarian gagal. Periksa koneksi lalu coba lagi.');
            }
        } finally {
            if (requestSequence === searchSequenceRef.current) {
                setLoading(false);
            }
        }
    }, [bolehAksesDosir]);

    // Halaman berikutnya untuk kata kunci yang sama, ditambahkan di bawah hasil yang sudah tampil.
    const loadMore = async () => {
        if (!results || loadingMore) return;
        const requestSequence = searchSequenceRef.current;
        const nextPage = (results.pagination?.page || 1) + 1;
        setLoadingMore(true);
        setMoreError('');
        try {
            const options = bolehAksesDosir
                ? { limit: UKURAN_HALAMAN, page: nextPage }
                : { limit: UKURAN_HALAMAN, page: nextPage, modules: ['surat_masuk', 'surat_keluar', 'arsip'] };
            const data = await searchService.search(resultQueryRef.current, options);
            if (requestSequence !== searchSequenceRef.current) return;
            setResults((current) => {
                const incoming = bolehAksesDosir
                    ? data.results
                    : (data.results || []).filter((item) => item.type !== 'dosir');
                const shown = new Set(current.results.map((result) => `${result.type}-${result.id}`));
                return {
                    ...data,
                    ...(bolehAksesDosir ? {} : { counts: { ...data.counts, dosir: 0 } }),
                    results: [...current.results, ...incoming.filter((result) => !shown.has(`${result.type}-${result.id}`))],
                };
            });
        } catch (error) {
            if (requestSequence === searchSequenceRef.current) {
                console.error('Search error:', error);
                setMoreError('Hasil berikutnya gagal dimuat. Coba lagi.');
            }
        } finally {
            if (requestSequence === searchSequenceRef.current) {
                setLoadingMore(false);
            }
        }
    };

    // Debounce input only while the search dialog is open
    useEffect(() => {
        if (!open) return undefined;
        const timer = setTimeout(() => {
            doSearch(query);
        }, 300);
        return () => clearTimeout(timer);
    }, [open, query, doSearch]);

    // Navigate to result
    const handleSelect = (result) => {
        onOpenChange(false);

        const routes = {
            surat_masuk: `/surat/masuk/${result.id}`,
            surat_keluar: `/surat/keluar/${result.id}`,
            arsip: `/arsip/detail/${result.id}`,
            dosir: `/dosir/${result.id}`
        };

        navigate(routes[result.type] || '/');
    };

    // Lacak hanya bernavigasi; halaman Lacak yang melakukan pencarian (§6: Ctrl+K tidak menambah request).
    const openLacak = (q) => {
        if (!q) return;
        onOpenChange(false);
        navigate(lacakHref({ q }));
    };
    const lacakQueryFor = (result) => (LACAK_TYPES.has(result?.type) ? lacakQueryForResult(result) : '');
    const trimmedQuery = query.trim();
    const selectedResult = results?.results?.[selectedIndex] ?? null;
    const selectedLacakQuery = lacakQueryFor(selectedResult);
    const shownCount = results?.results?.length ?? 0;
    const totalCount = results?.counts?.total ?? 0;
    const hasMore = Boolean(results?.pagination?.hasMore);

    // Keyboard navigation
    const handleKeyDown = (e) => {
        if (loading || !results?.results?.length) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIndex(i => Math.min(i + 1, results.results.length - 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedIndex(i => Math.max(i - 1, 0));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const result = results.results[selectedIndex];
            if (e.shiftKey) {
                openLacak(lacakQueryFor(result));
                return;
            }
            handleSelect(result);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[600px] p-0 gap-0 overflow-hidden">
                <DialogTitle className="sr-only">Pencarian Global</DialogTitle>
                <DialogDescription className="sr-only">Telusuri surat masuk, surat keluar, arsip, dan dosir.</DialogDescription>

                {/* Search Input */}
                <div className="flex items-center border-b pl-3 pr-12">
                    <Search className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                    <Input
                        id="global-search-input"
                        ref={inputRef}
                        type="search"
                        role="combobox"
                        aria-label="Cari surat, arsip, dan dosir"
                        aria-autocomplete="list"
                        aria-expanded={Boolean(results?.results?.length)}
                        aria-controls="global-search-results"
                        aria-activedescendant={results?.results?.length ? `global-search-option-${selectedIndex}` : undefined}
                        aria-busy={loading}
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setSearchError('');
                        }}
                        onKeyDown={handleKeyDown}
                        placeholder="Cari surat, arsip, dosir..."
                        className="border-0 focus-visible:ring-0 h-12"
                    />
                    {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />}
                    {query && !loading && (
                        <Button type="button" variant="ghost" size="icon" onClick={() => setQuery('')} aria-label="Hapus pencarian">
                            <X className="h-4 w-4" />
                        </Button>
                    )}
                </div>

                {/* Results */}
                <ScrollArea className="max-h-[400px]">
                    {results && (
                        <div className="p-2">
                            {/* Counts */}
                            <div className="flex flex-wrap gap-2 px-2 py-1 mb-2" role="status" aria-live="polite">
                                <span className="sr-only">{results.counts.total || results.results.length} hasil ditemukan.</span>
                                {Object.entries(results.counts).filter(([k, v]) => k !== 'total' && v > 0).map(([type, count]) => (
                                    <Badge key={type} variant="secondary" className={TYPE_COLORS[type]}>
                                        {TYPE_LABELS[type]}: {count}
                                    </Badge>
                                ))}
                                {shownCount > 0 && shownCount < totalCount && (
                                    <span className="w-full text-xs text-muted-foreground">
                                        Menampilkan {shownCount} dari {totalCount} hasil.
                                        {!hasMore && ' Persempit kata pencarian untuk melihat hasil lainnya.'}
                                    </span>
                                )}
                            </div>

                            {/* Result List */}
                            {results.results.length > 0 ? (
                                <>
                                    <div id="global-search-results" className="space-y-1" role="listbox" aria-label="Hasil pencarian">
                                        {results.results.map((result, index) => {
                                            const Icon = TYPE_ICONS[result.type] || FileText;
                                            return (
                                                <button
                                                    id={`global-search-option-${index}`}
                                                    type="button"
                                                    role="option"
                                                    aria-selected={index === selectedIndex}
                                                    key={`${result.type}-${result.id}`}
                                                    onClick={() => handleSelect(result)}
                                                    className={`w-full text-left px-3 py-2 rounded-lg flex items-start gap-3 transition-colors ${index === selectedIndex
                                                            ? 'bg-accent text-accent-foreground'
                                                            : 'hover:bg-muted'
                                                        }`}
                                                >
                                                    <div className={`p-2 rounded-md ${TYPE_COLORS[result.type]}`}>
                                                        <Icon className="h-4 w-4" />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="font-medium truncate">{result.title}</div>
                                                        <div className="text-sm text-muted-foreground truncate">
                                                            {result.excerpt}
                                                        </div>
                                                        <div className="text-xs text-muted-foreground mt-1">
                                                            {TYPE_LABELS[result.type]} • {result.subtitle}
                                                        </div>
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {/* [P4-T15-1] Di luar role="listbox" (anak listbox hanya boleh option): satu
                                        tombol aksi yang mengikuti opsi aktif, bukan satu per hasil. */}
                                    {selectedResult && selectedLacakQuery && (
                                        <div className="px-1 pt-1">
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                className="w-full justify-start"
                                                aria-label={`Lihat alur surat untuk ${selectedResult.title}`}
                                                title="Lihat alur surat (Shift+Enter)"
                                                onClick={() => openLacak(selectedLacakQuery)}
                                            >
                                                <GitBranch className="h-4 w-4 shrink-0" aria-hidden="true" />
                                                <span className="truncate">Lihat alur surat: {selectedResult.title}</span>
                                            </Button>
                                        </div>
                                    )}
                                    {hasMore && (
                                        <div className="px-1 pt-1">
                                            <Button type="button" variant="outline" size="sm" className="w-full" onClick={loadMore} disabled={loadingMore}>
                                                {loadingMore && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                                                Tampilkan lebih banyak
                                            </Button>
                                        </div>
                                    )}
                                    {moreError && (
                                        <p role="alert" className="px-3 pt-2 text-sm text-destructive">{moreError}</p>
                                    )}
                                </>
                            ) : trimmedQuery.length >= 2 ? (
                                <div className="text-center py-8 text-muted-foreground" role="status">
                                    Tidak ada hasil untuk "{trimmedQuery}"
                                    {tampilkanCakupan && <p className="text-xs mt-1">{KETERANGAN_CAKUPAN}</p>}
                                </div>
                            ) : null}
                        </div>
                    )}

                    {searchError && !loading && (
                        <div role="alert" className="flex flex-col items-center gap-3 px-6 py-8 text-center">
                            <p className="text-sm text-destructive">{searchError}</p>
                            <Button type="button" variant="outline" size="sm" onClick={() => doSearch(query)}>
                                Coba lagi
                            </Button>
                        </div>
                    )}

                    {/* Empty State */}
                    {!results && !searchError && trimmedQuery.length < 2 && (
                        <div className="text-center py-8 text-muted-foreground">
                            <Search className="h-8 w-8 mx-auto mb-2 opacity-50" />
                            <p>Ketik minimal 2 karakter untuk mencari</p>
                            <p className="text-xs mt-1">Telusuri surat masuk, surat keluar, arsip, dan dosir</p>
                            {tampilkanCakupan && <p className="text-xs mt-1">{KETERANGAN_CAKUPAN}</p>}
                        </div>
                    )}
                </ScrollArea>

                {trimmedQuery.length >= LACAK_MIN_CHARS && (
                    <div className="border-t p-1">
                        <Button type="button" variant="ghost" className="w-full justify-start" onClick={() => openLacak(trimmedQuery)}>
                            <GitBranch className="h-4 w-4" aria-hidden="true" />
                            Lacak alur surat “{trimmedQuery}”
                        </Button>
                    </div>
                )}

                {/* Footer hints */}
                <div className="border-t px-3 py-2 text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2">
                    <span>↑↓ Navigasi • Enter Pilih • Shift+Enter Lihat alur surat • Esc Tutup</span>
                    <kbd className="hidden px-1.5 py-0.5 bg-muted rounded text-xs sm:inline-block">Ctrl K</kbd>
                </div>
            </DialogContent>
        </Dialog>
    );
}

export default GlobalSearch;
