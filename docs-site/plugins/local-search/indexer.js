const fs = require('node:fs');
const path = require('node:path');

let createSluggerFn = null;
try {
  const docusaurusUtils = require('@docusaurus/utils');
  if (typeof docusaurusUtils.createSlugger === 'function') {
    createSluggerFn = docusaurusUtils.createSlugger;
  }
} catch {
  // fallback below
}

function makeSlugger() {
  if (createSluggerFn) {
    return createSluggerFn();
  }
  const seen = new Map();
  return {
    slug(value) {
      const base = String(value || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^\p{L}\p{N}\s-]/gu, '')
        .trim()
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-');
      const count = seen.get(base) || 0;
      seen.set(base, count + 1);
      return count === 0 ? base : `${base}-${count}`;
    },
  };
}

const CATEGORY_LABELS = {
  '': 'Panduan Utama',
  'akses-simsa': 'Akses SIMSA',
  'tutorial-dasar': 'Tutorial Dasar',
  'manajemen-surat': 'Manajemen Surat',
  'siklus-arsip': 'Siklus Hidup Arsip',
  'layanan-fisik': 'Layanan & Fisik',
  'media-autentikasi': 'Media & Autentikasi',
  administrasi: 'Administrasi',
};

function parseFrontmatter(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { data: {}, body: normalized };
  }
  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) {
    return { data: {}, body: normalized };
  }
  const fmBlock = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5);
  const data = {};
  for (const line of fmBlock.split('\n')) {
    const match = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
    if (!match) continue;
    const key = match[1].trim();
    const value = match[2].trim().replace(/^['"]|['"]$/g, '');
    data[key] = value;
  }
  return { data, body };
}

function stripMarkdown(input) {
  return String(input || '')
    // Hapus blok kode
    .replace(/```[\s\S]*?```/g, ' ')
    // Hapus gambar markdown [![alt](img)](link) dan ![alt](img)
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    // Ubah tautan markdown [teks](url) menjadi teks
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Hapus tag HTML/JSX
    .replace(/<[^>]+>/g, ' ')
    // Hapus penanda admonition :::tip Judul
    .replace(/^:::[a-zA-Z0-9_-]*\s*/gm, '')
    .replace(/^:::$/gm, '')
    // Hapus baris pemisah tabel dan garis horizontal
    .replace(/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/gm, ' ')
    .replace(/^---+$/gm, ' ')
    // Hapus simbol markdown inline
    .replace(/[*_`~>|#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanHeadingTitle(rawHeading) {
  return String(rawHeading || '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\s*\{#[^}]+\}\s*$/, '')
    .trim();
}

function extractExplicitAnchor(rawHeading) {
  const match = String(rawHeading || '').match(/\{#([^}]+)\}\s*$/);
  return match ? match[1].trim() : null;
}

function walkMarkdownFiles(dir, baseDir = dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkMarkdownFiles(full, baseDir));
    } else if (/\.(md|mdx)$/i.test(entry.name)) {
      files.push({
        fullPath: full,
        relPath: path.relative(baseDir, full).replace(/\\/g, '/'),
      });
    }
  }
  return files.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

function computeDocUrl(relPath, frontmatterSlug) {
  if (frontmatterSlug) {
    if (frontmatterSlug === '/') return '/';
    return frontmatterSlug.startsWith('/') ? frontmatterSlug : `/${frontmatterSlug}`;
  }
  const withoutExt = relPath.replace(/\.(md|mdx)$/i, '');
  if (withoutExt === 'index') return '/';
  return `/${withoutExt}`;
}

function computeCategory(relPath) {
  const parts = relPath.split('/');
  const folder = parts.length > 1 ? parts[0] : '';
  return CATEGORY_LABELS[folder] || folder;
}

function indexSingleMarkdown(relPath, rawContent) {
  const { data, body } = parseFrontmatter(rawContent);
  const url = computeDocUrl(relPath, data.slug);
  const category = computeCategory(relPath);
  const slugger = makeSlugger();

  const lines = body.split('\n');
  let pageTitle = data.title ? cleanHeadingTitle(data.title) : '';
  let currentSectionTitle = '';
  let currentAnchor = '';
  let currentLines = [];
  let inCodeFence = false;
  const sections = [];

  const flushSection = () => {
    const cleaned = stripMarkdown(currentLines.join('\n'));
    if (!cleaned && !currentSectionTitle) return;
    sections.push({
      sectionTitle: currentSectionTitle,
      anchor: currentAnchor,
      text: cleaned.slice(0, 1200),
    });
  };

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const h1 = line.match(/^#\s+(.+)$/);
    if (h1 && !pageTitle) {
      pageTitle = cleanHeadingTitle(h1[1]);
      continue;
    }

    const heading = line.match(/^(#{2,3})\s+(.+)$/);
    if (heading) {
      flushSection();
      const rawHeading = heading[2].trim();
      const explicitAnchor = extractExplicitAnchor(rawHeading);
      const headingText = cleanHeadingTitle(rawHeading);
      currentSectionTitle = headingText;
      currentAnchor = explicitAnchor || slugger.slug(headingText);
      currentLines = [];
      continue;
    }

    currentLines.push(line);
  }
  flushSection();

  if (!pageTitle) {
    pageTitle = relPath.replace(/\.(md|mdx)$/i, '').split('/').pop();
  }

  const description = data.description ? stripMarkdown(data.description) : '';
  const entries = [];

  // Entri utama halaman
  const introSection = sections.find((s) => !s.sectionTitle);
  const summaryText = [description, introSection ? introSection.text : '']
    .filter(Boolean)
    .join(' ')
    .slice(0, 900);

  entries.push({
    id: `${url}#page`,
    title: pageTitle,
    sectionTitle: '',
    url,
    category,
    text: summaryText || sections.map((s) => s.sectionTitle).join(' · ').slice(0, 600),
  });

  // Entri per sub-bagian (h2/h3)
  for (const sec of sections) {
    if (!sec.sectionTitle) continue;
    const targetUrl = url === '/' ? `/#${sec.anchor}` : `${url}#${sec.anchor}`;
    entries.push({
      id: targetUrl,
      title: pageTitle,
      sectionTitle: sec.sectionTitle,
      url: targetUrl,
      category,
      text: sec.text,
    });
  }

  return entries;
}

function buildDocsSearchIndex(docsDir) {
  const files = walkMarkdownFiles(docsDir);
  const allEntries = [];
  for (const file of files) {
    const raw = fs.readFileSync(file.fullPath, 'utf8');
    allEntries.push(...indexSingleMarkdown(file.relPath, raw));
  }
  return allEntries;
}

module.exports = {
  buildDocsSearchIndex,
  indexSingleMarkdown,
  stripMarkdown,
  parseFrontmatter,
};
