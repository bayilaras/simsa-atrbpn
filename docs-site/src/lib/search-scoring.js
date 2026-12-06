// Mesin pencarian & sinonim istilah awam Bahasa Indonesia untuk Panduan SIMSA.

export const STARTER_QUERIES = [
  'mulai cepat 4 menu',
  'lupa kata sandi',
  'mode ringkas sidebar',
  'simpan & arsipkan',
  'impor srikandi template csv',
  'pdf hasil scan tidak terbaca',
  'beda arsip aktif dan dosir',
];

const SYNONYM_GROUPS = [
  ['password', 'kata sandi', 'sandi', 'pass', 'reset'],
  ['lupa', 'atur ulang', 'reset', 'kata sandi'],
  ['scan', 'pindai', 'scanner', 'ocr', 'searchable', 'foto'],
  ['excel', 'xlsx', 'csv', 'spreadsheet', 'template', 'impor'],
  ['srikandi', 'impor', 'ekspor', 'naskah'],
  ['ringkas', '4 menu', 'sidebar', 'sederhana', 'simpel'],
  ['folder', 'dosir', 'berkas', 'map', 'ordner'],
  ['beda', 'perbedaan', 'dosir', 'arsip aktif', 'lokasi simpan'],
  ['hapus', 'terhapus', 'pulihkan', 'kembalikan'],
  ['error', 'gagal', 'ditolak', 'masalah', 'kendala', 'tidak bisa'],
  ['disposisi', 'distribusi', 'teruskan', 'kotak masuk'],
  ['setuju', 'persetujuan', 'setujui', 'ajukan', 'approve'],
  ['login', 'masuk', 'google', 'akun', 'sesi'],
  ['pinjam', 'peminjaman', 'terlambat', 'jatuh tempo'],
  ['lemari', 'rak', 'boks', 'box', 'laci', 'cabinet', 'lokasi'],
  ['rahasia', 'terbatas', 'izin akses', 'persetujuan akses'],
];

export function normalizeText(value) {
  return String(value || '')
    .toLocaleLowerCase('id-ID')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeQuery(rawQuery) {
  const norm = normalizeText(rawQuery);
  if (!norm) return [];
  return norm.split(' ').filter((token) => token.length >= 2);
}

export function expandTokensWithSynonyms(tokens) {
  const expanded = new Set();
  for (const token of tokens) {
    for (const group of SYNONYM_GROUPS) {
      const matched = group.some(
        (term) => term === token || term.startsWith(token) || token.startsWith(term)
      );
      if (matched) {
        for (const term of group) {
          for (const part of normalizeText(term).split(' ')) {
            if (part.length >= 2 && !tokens.includes(part)) {
              expanded.add(part);
            }
          }
        }
      }
    }
  }
  return Array.from(expanded);
}

export function buildSnippet(text, tokens, maxLength = 155) {
  const source = String(text || '').trim();
  if (!source) return '';
  if (source.length <= maxLength) return source;

  const lower = normalizeText(source);
  let bestPos = -1;
  for (const token of tokens) {
    const idx = lower.indexOf(token);
    if (idx !== -1 && (bestPos === -1 || idx < bestPos)) {
      bestPos = idx;
    }
  }

  if (bestPos <= 24) {
    return `${source.slice(0, maxLength).trimEnd()}…`;
  }

  const start = Math.max(0, bestPos - 42);
  const sliced = source.slice(start, start + maxLength).trim();
  const prefix = start > 0 ? '…' : '';
  const suffix = start + maxLength < source.length ? '…' : '';
  return `${prefix}${sliced}${suffix}`;
}

export function searchDocs(entries, rawQuery, limit = 12) {
  const normalizedQuery = normalizeText(rawQuery);
  const tokens = tokenizeQuery(rawQuery);
  if (!normalizedQuery || tokens.length === 0) return [];

  const synonymTokens = expandTokensWithSynonyms(tokens);
  const scored = [];

  for (const entry of entries) {
    const titleNorm = normalizeText(entry.title);
    const sectionNorm = normalizeText(entry.sectionTitle);
    const categoryNorm = normalizeText(entry.category);
    const textNorm = normalizeText(entry.text);
    const combined = `${titleNorm} ${sectionNorm} ${categoryNorm} ${textNorm}`;

    let score = 0;
    let directHits = 0;

    if (titleNorm.includes(normalizedQuery)) score += 70;
    if (sectionNorm && sectionNorm.includes(normalizedQuery)) score += 60;
    if (textNorm.includes(normalizedQuery)) score += 28;

    for (const token of tokens) {
      let tokenMatched = false;
      if (titleNorm.includes(token)) {
        score += 24;
        tokenMatched = true;
      }
      if (sectionNorm && sectionNorm.includes(token)) {
        score += 20;
        tokenMatched = true;
      }
      if (categoryNorm.includes(token)) {
        score += 8;
        tokenMatched = true;
      }
      if (textNorm.includes(token)) {
        score += 10;
        tokenMatched = true;
      }
      if (tokenMatched) directHits += 1;
    }

    let synonymHits = 0;
    for (const syn of synonymTokens) {
      if (titleNorm.includes(syn) || sectionNorm.includes(syn)) {
        score += 9;
        synonymHits += 1;
      } else if (textNorm.includes(syn)) {
        score += 4;
        synonymHits += 1;
      }
    }

    // Wajib cocok minimal 1 kata asli atau >= 2 sinonim
    if (directHits === 0 && synonymHits < 2) continue;
    // Bonus jika seluruh kata asli ditemukan
    if (directHits === tokens.length && tokens.length > 1) {
      score += 30;
    }
    // Sedikit bonus untuk entri halaman utama agar mudah dibaca
    if (!entry.sectionTitle && combined.includes(normalizedQuery)) {
      score += 8;
    }

    scored.push({
      ...entry,
      score,
      snippet: buildSnippet(entry.text, [...tokens, ...synonymTokens]),
    });
  }

  scored.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url));

  // Batasi maksimal 2 hasil dari halaman yang sama agar daftar beragam
  const perPageCount = new Map();
  const results = [];
  for (const item of scored) {
    const baseUrl = item.url.split('#')[0];
    const count = perPageCount.get(baseUrl) || 0;
    if (count >= 2) continue;
    perPageCount.set(baseUrl, count + 1);
    results.push(item);
    if (results.length >= limit) break;
  }

  return results;
}
