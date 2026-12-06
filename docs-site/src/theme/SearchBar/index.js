import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHistory } from '@docusaurus/router';
import { searchDocs, STARTER_QUERIES } from '../../lib/search-scoring';
import styles from './styles.module.css';

function SearchIcon({ className }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

export default function SearchBar() {
  const history = useHistory();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const triggerRef = useRef(null);

  const ensureIndexLoaded = useCallback(async () => {
    if (entries !== null || loading) return;
    setLoading(true);
    setLoadError(false);
    try {
      const mod = await import(
        /* webpackChunkName: "simsa-search-index" */
        '@generated/simsa-local-search/default/search-index.json'
      );
      const data = Array.isArray(mod.default) ? mod.default : mod;
      setEntries(Array.isArray(data) ? data : []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [entries, loading]);

  const openModal = useCallback(() => {
    setOpen(true);
    ensureIndexLoaded();
  }, [ensureIndexLoaded]);

  const closeModal = useCallback(() => {
    setOpen(false);
    setActiveIndex(0);
    setTimeout(() => triggerRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    const onGlobalKeyDown = (event) => {
      const targetTag = event.target?.tagName?.toLowerCase();
      const isEditing =
        targetTag === 'input' ||
        targetTag === 'textarea' ||
        event.target?.isContentEditable;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (open) {
          closeModal();
        } else {
          openModal();
        }
        return;
      }

      if (!open && !isEditing && event.key === '/') {
        event.preventDefault();
        openModal();
        return;
      }

      if (open && event.key === 'Escape') {
        event.preventDefault();
        closeModal();
      }
    };

    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [open, openModal, closeModal]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const results = useMemo(() => {
    if (!entries || !query.trim()) return [];
    return searchDocs(entries, query, 12);
  }, [entries, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const navigateToResult = useCallback(
    (url) => {
      setOpen(false);
      setQuery('');
      history.push(url);
    },
    [history]
  );

  const onInputKeyDown = (event) => {
    if (results.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const selected = results[activeIndex] || results[0];
      if (selected) navigateToResult(selected.url);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={styles.searchTrigger}
        onClick={openModal}
        aria-label="Cari di Panduan SIMSA (Ctrl+K)"
      >
        <SearchIcon />
        <span className={styles.searchTriggerLabel}>Cari panduan…</span>
        <kbd className={styles.searchKbd}>Ctrl K</kbd>
      </button>

      {open && (
        <div
          className={styles.backdrop}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <div
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-label="Cari di Panduan SIMSA"
          >
            <div className={styles.inputRow}>
              <SearchIcon className={styles.inputIcon} />
              <input
                ref={inputRef}
                type="search"
                className={styles.input}
                placeholder="Ketik topik, mis. lupa kata sandi, srikandi, mode ringkas, dosir…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onInputKeyDown}
                aria-label="Kata kunci pencarian panduan"
              />
              <button
                type="button"
                className={styles.closeBtn}
                onClick={closeModal}
                aria-label="Tutup pencarian"
              >
                Esc
              </button>
            </div>

            <div className={styles.body}>
              {loading && (
                <div className={styles.emptyState}>Memuat indeks panduan…</div>
              )}

              {loadError && (
                <div className={styles.emptyState}>
                  Indeks pencarian belum dapat dimuat. Muat ulang halaman lalu coba lagi.
                </div>
              )}

              {!loading && !loadError && !query.trim() && (
                <div>
                  <div className={styles.hintTitle}>Topik yang sering dicari</div>
                  <div className={styles.chipList}>
                    {STARTER_QUERIES.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        className={styles.chip}
                        onClick={() => {
                          setQuery(suggestion);
                          inputRef.current?.focus();
                        }}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!loading && !loadError && query.trim() && results.length === 0 && (
                <div className={styles.emptyState}>
                  Tidak ditemukan hasil untuk <strong>“{query.trim()}”</strong>. Coba kata kunci yang lebih singkat seperti <em>lupa sandi</em>, <em>impor</em>, <em>dosir</em>, atau <em>disposisi</em>.
                </div>
              )}

              {!loading && !loadError && results.length > 0 && (
                <ul className={styles.resultList} role="listbox" aria-label="Hasil pencarian panduan">
                  {results.map((item, idx) => (
                    <li key={item.id} role="option" aria-selected={idx === activeIndex}>
                      <button
                        type="button"
                        className={`${styles.resultItem} ${
                          idx === activeIndex ? styles.resultItemActive : ''
                        }`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => navigateToResult(item.url)}
                      >
                        <div className={styles.resultHeader}>
                          <span className={styles.resultTitle}>{item.title}</span>
                          <span className={styles.resultCategory}>{item.category}</span>
                        </div>
                        {item.sectionTitle && (
                          <div className={styles.resultSection}>{item.sectionTitle}</div>
                        )}
                        {item.snippet && (
                          <p className={styles.resultSnippet}>{item.snippet}</p>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className={styles.footer}>
              <span>↑↓ pilih · Enter buka · Esc tutup</span>
              <span>Pencarian lokal (tanpa koneksi luar)</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
