import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { searchDocs } from '../../src/lib/search-scoring.js';

const require = createRequire(import.meta.url);
const { buildDocsSearchIndex } = require('./indexer.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.resolve(__dirname, '../../docs');

const index = buildDocsSearchIndex(DOCS_DIR);

test('indeks pencarian mencakup seluruh halaman utama dan halaman baru ramah awam', () => {
  const urls = new Set(index.map((entry) => entry.url.split('#')[0]));
  assert.ok(urls.size >= 40, `Harusnya >= 40 halaman, ditemukan ${urls.size}`);
  for (const expected of [
    '/',
    '/mulai-cepat',
    '/pemecahan-masalah',
    '/glosarium',
    '/perubahan-desember-2026',
    '/manajemen-surat/surat-masuk',
    '/manajemen-surat/surat-keluar',
  ]) {
    assert.ok(urls.has(expected), `Halaman ${expected} harus ada di indeks pencarian`);
  }
});

test('pencarian kata kunci awam mengembalikan halaman yang relevan di posisi teratas', () => {
  const cases = [
    { query: 'lupa password', expectUrls: ['/pemecahan-masalah', '/akses-simsa/login-email-password'] },
    { query: 'mode ringkas 4 menu', expectUrls: ['/tutorial-dasar/navigasi-sidebar', '/mulai-cepat'] },
    { query: 'simpan & arsipkan', expectUrls: ['/manajemen-surat/surat-masuk', '/mulai-cepat', '/perubahan-desember-2026'] },
    { query: 'impor srikandi template csv', expectUrls: ['/mulai-inventaris-internal', '/pemecahan-masalah', '/mulai-cepat'] },
    { query: 'pdf hasil scan tidak terbaca', expectUrls: ['/pemecahan-masalah', '/manajemen-surat/surat-masuk', '/mulai-cepat'] },
    { query: 'beda arsip aktif dan dosir', expectUrls: ['/mulai-cepat', '/pemecahan-masalah', '/glosarium'] },
  ];

  for (const { query, expectUrls } of cases) {
    const results = searchDocs(index, query, 5);
    assert.ok(results.length > 0, `Query "${query}" harus menghasilkan minimal 1 hasil`);
    const topBaseUrls = results.slice(0, 3).map((r) => r.url.split('#')[0]);
    const matched = expectUrls.some((url) => topBaseUrls.includes(url));
    assert.ok(
      matched,
      `Query "${query}" harus memunculkan salah satu ${expectUrls.join(', ')} di 3 teratas, tetapi mendapat: ${topBaseUrls.join(', ')}`
    );
  }
});
