import { Request, Response, NextFunction } from 'express';
import { NAMA_ELEMEN_MARKUP } from '../constants/nama-elemen-markup.js';
import { parseJsonObjectString } from '../utils/json-objek-teks.js';
import { ValidationError } from '../utils/errors.js';

/**
 * Input Sanitization Middleware
 *
 * Membuang markup dari setiap nilai teks di req.body. Nama tag dibaca seperti
 * peramban: diawali huruf ASCII, lalu berlanjut sampai pemisah, '/' atau '>'.
 * Pemisah adalah setiap karakter spasi (kelas \s JavaScript: termasuk VT, NBSP,
 * U+2028/2029, U+3000, BOM), sebab normalisasi spasi kemudian mengubahnya
 * menjadi spasi biasa. Yang dibuang:
 * - tag elemen HTML, SVG, atau MathML yang dikenal (huruf besar/kecil sama
 *   saja) yang namanya diikuti pemisah, '/' atau '>' (mis. <b>, </div>,
 *   <img src=x ...>), sampai '>' pertama di luar nilai atribut berkutip;
 * - tag bernama lain (termasuk nama bertanda hubung seperti x-foo) yang, dibaca
 *   seperti tokenizer HTML, membawa atribut bernama on* yang diberi nilai
 *   (mis. <xss onmouseover=...>, <x/ onfocus=...>); atribut lain tidak dapat
 *   menjalankan apa pun, jadi tag seperti itu tetap teks;
 * - elemen script/style beserta isinya, dan komentar HTML.
 * '<' diberi spasi ("< img src=x") bila: nama elemen yang dikenal diikuti
 * pemisah atau '/' tetapi tidak pernah ditutup '>'; tag bernama lain dengan
 * atribut on* bernilai tidak ditutup '>'; atau atribut tag bernama lain lebih
 * panjang dari UNKNOWN_TAG_BUDGET. Nama elemen di akhir teks tanpa karakter apa
 * pun sesudahnya ("nilai p<q", "teks <img") bukan tag dan tetap. Hasil akhir
 * adalah titik tetap: menyaring ulang tidak mengubahnya.
 *
 * Teks lain yang memuat '<' dan '>' disimpan apa adanya: perbandingan "a < b",
 * alamat surel "Budi <budi@contoh.go.id>", alamat web "<https://contoh.go.id/a?x=1>",
 * panah "->", isian seperti "<nama>", "Undangan <Rapat Koordinasi>",
 * "<Rapat Online>", "Aplikasi <e-Office>", "Lampiran <PP-24/1997>".
 *
 * Penyaring ini bukan pengaman tampilan: setiap keluaran HTML di luar React
 * wajib meloloskan teks (backend utils/escape-html.ts, frontend lib/escape-html.js).
 *
 * Skipped fields: extractedText (OCR output may contain formatting) dan kata sandi.
 */

const SKIP_FIELDS = new Set(['extractedText', 'password', 'currentPassword', 'newPassword']);

/** Bidang isian multi-baris (textarea): tag tetap dibuang, baris baru dipertahankan (§5). */
export const MULTILINE_FIELDS: ReadonlySet<string> = new Set([
    'instruction', 'instruksi', 'catatan', 'catatanPenyelesaian', 'alasan', 'keterangan', 'perihal',
    'uraianBerkas', 'purpose', 'details', 'notes', 'reason', 'deskripsi', 'description',
]);

/** Penutup elemen yang isinya bukan teks bacaan; elemen dibuang bersama isinya. */
const CLOSING_TAG: ReadonlyMap<string, RegExp> = new Map([
    ['script', /<\/script(?=[\s/>])/gi],
    ['style', /<\/style(?=[\s/>])/gi],
]);

/**
 * Membuang satu tag dapat menyambung dua potongan menjadi tag baru
 * ("<scr<b>ipt>" → "<script>"), jadi penyaringan diulang sampai hasilnya tetap.
 * Teks wajar selesai dalam satu atau dua putaran.
 */
const MAX_PASSES = 10;

/** Nama elemen terpanjang di NAMA_ELEMEN_MARKUP jauh lebih pendek dari ini. */
const MAX_KNOWN_NAME_LENGTH = 32;

const GREATER_THAN = 62;
const EQUALS = 61;
const SLASH = 47;
const DOUBLE_QUOTE = 34;
const SINGLE_QUOTE = 39;

function isAsciiLetter(code: number): boolean {
    return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

/** Karakter kelas \s JavaScript. */
function isSeparator(code: number): boolean {
    if (code <= 32) return code === 32 || (code >= 9 && code <= 13);
    if (code < 160) return false;
    return code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028
        || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff;
}

function endsTagName(code: number): boolean {
    return isSeparator(code) || code === SLASH || code === GREATER_THAN;
}

/**
 * Posisi karakter `char` berikutnya mulai `from`. Dalam satu putaran `from`
 * tidak pernah mundur, jadi hasil pencarian dipakai ulang dan total pemindaian
 * tetap linear.
 */
class NextChar {
    private found = -2;

    constructor(private readonly text: string, private readonly char: string) {}

    from(position: number): number {
        if (this.found === -1) return -1;
        if (this.found < position) this.found = this.text.indexOf(this.char, position);
        return this.found;
    }
}

/** Akhir nama tag berikutnya (pemisah, '/' atau '>') mulai `from`, dengan pemakaian ulang yang sama. */
class NextNameEnd {
    private found = -2;
    private scanned = 0;

    constructor(private readonly text: string) {}

    from(position: number): number {
        if (this.found >= position) return this.found;
        if (this.found === -1) return -1;
        let index = Math.max(position, this.scanned);
        while (index < this.text.length && !endsTagName(this.text.charCodeAt(index))) index += 1;
        this.scanned = index;
        this.found = index < this.text.length ? index : -1;
        return this.found;
    }
}

/**
 * Posisi '=' berikutnya mulai `from` yang didahului (setelah pemisah) deret huruf
 * berawalan "on", sepanjang paling banyak 64 huruf: calon atribut penangan
 * kejadian. Setiap '=' diperiksa sekali per putaran.
 */
class NextHandlerEquals {
    private found = -2;
    private scanned = 0;

    constructor(private readonly text: string) {}

    from(position: number): number {
        if (this.found >= position) return this.found;
        if (this.found === -1) return -1;
        let equals = this.text.indexOf('=', Math.max(position, this.scanned));
        while (equals !== -1 && !this.afterHandlerName(equals)) equals = this.text.indexOf('=', equals + 1);
        this.scanned = equals === -1 ? this.text.length : equals;
        this.found = equals;
        return equals;
    }

    private afterHandlerName(equals: number): boolean {
        let end = equals;
        while (end > 0 && isSeparator(this.text.charCodeAt(end - 1))) end -= 1;
        let start = end;
        while (start > 0 && end - start <= 64 && isAsciiLetter(this.text.charCodeAt(start - 1))) start -= 1;
        if (start > 0 && isAsciiLetter(this.text.charCodeAt(start - 1))) return false;
        return end - start > 2 && /^on/i.test(this.text.slice(start, start + 2));
    }
}

interface PassState {
    text: string;
    nextHandlerEquals: NextHandlerEquals;
    nextGreaterThan: NextChar;
    nextNameEnd: NextNameEnd;
    lastQuote: Map<number, number>;
    noClosingFrom: Map<string, number>;
}

/** Hasil pembacaan '<': rentang tag yang dibuang, atau '<' dinetralkan (diberi spasi). */
type TagMatch = { end: number; name: string; closing: boolean } | 'neutralise' | null;

/**
 * Akhir tag elemen yang dikenal: '>' pertama di luar nilai atribut berkutip
 * ('<' boleh ada di dalamnya). Kutip tanpa penutup: sampai '>' berikutnya
 * setelah kutip itu. Tanpa '>' di luar kutip: sampai akhir teks. Setiap jalur
 * membuang seluruh bagian yang dipindai, jadi putaran tetap linear.
 */
function knownTagEnd(state: PassState, nameEnd: number): number {
    const { text } = state;
    let afterEquals = false;
    for (let position = nameEnd; position < text.length; position += 1) {
        const code = text.charCodeAt(position);
        if (code === GREATER_THAN) return position + 1;
        if (afterEquals && (code === DOUBLE_QUOTE || code === SINGLE_QUOTE)) {
            const close = position < (state.lastQuote.get(code) ?? -1)
                ? text.indexOf(String.fromCharCode(code), position + 1)
                : -1;
            if (close === -1) {
                const greaterThan = text.indexOf('>', position + 1);
                return greaterThan === -1 ? text.length : greaterThan + 1;
            }
            position = close;
            afterEquals = false;
        } else if (code === EQUALS) {
            afterEquals = true;
        } else if (!isSeparator(code)) {
            afterEquals = false;
        }
    }
    return text.length;
}

function readTag(state: PassState, start: number): TagMatch {
    const { text } = state;
    let nameStart = start + 1;
    const closing = text.charCodeAt(nameStart) === SLASH;
    if (closing) nameStart += 1;
    if (!isAsciiLetter(text.charCodeAt(nameStart))) return null;
    // Nama berlanjut melewati '<' seperti di peramban ("<img<1 ..." bernama "img<1").
    const nameEnd = state.nextNameEnd.from(nameStart);
    if (nameEnd === -1) return null;
    const afterName = text.charCodeAt(nameEnd);
    const name = nameEnd - nameStart <= MAX_KNOWN_NAME_LENGTH ? text.slice(nameStart, nameEnd).toLowerCase() : '';

    if (NAMA_ELEMEN_MARKUP.has(name)) {
        if (state.nextGreaterThan.from(nameEnd) === -1) return 'neutralise';
        if (closing) return { end: state.nextGreaterThan.from(nameEnd) + 1, name, closing };
        return { end: afterName === GREATER_THAN ? nameEnd + 1 : knownTagEnd(state, nameEnd), name, closing };
    }

    // Nama lain (termasuk nama bertanda hubung) hanya dibuang bila membawa
    // atribut penangan kejadian yang diberi nilai. Tanpa "on…=" di depan, tag ini
    // pasti tidak berbahaya dan tidak perlu dibaca.
    if (closing || afterName === GREATER_THAN) return null;
    if (state.nextHandlerEquals.from(nameEnd) === -1) return null;
    const attributes = readUnknownTagAttributes(text, nameEnd);
    if (attributes === 'budget') return 'neutralise';
    if (!attributes.handler) return null;
    return attributes.end === -1 ? 'neutralise' : { end: attributes.end, name, closing };
}

/** Nama atribut berbentuk penangan kejadian (onclick, onfocus, ...). */
const EVENT_HANDLER_NAME = /^on[a-z]+$/i;

/**
 * Batas langkah pembacaan atribut satu tag bernama tak dikenal. Atribut tidak
 * pernah dibuang bersama tag ini bila tagnya tidak berbahaya, jadi tag lain di
 * dalamnya membaca ulang bagian yang sama; batas tetap ini menjaga putaran tetap
 * linear. Melewati batas, '<'-nya dinetralkan.
 */
const UNKNOWN_TAG_BUDGET = 64;

const BEFORE_NAME = 0;
const NAME = 1;
const AFTER_NAME = 2;
const BEFORE_VALUE = 3;
const UNQUOTED_VALUE = 4;

/**
 * Atribut tag bernama tak dikenal, dibaca seperti tokenizer HTML mulai akhir
 * nama tag: '/' dan pemisah memisahkan atribut, nilai berkutip boleh memuat '>'
 * dan '<'. `handler` benar bila ada atribut bernama on* yang diberi nilai ('='),
 * `end` adalah posisi setelah '>' penutup, atau -1 bila teks habis lebih dulu.
 */
function readUnknownTagAttributes(text: string, nameEnd: number): { end: number; handler: boolean } | 'budget' {
    const limit = Math.min(text.length, nameEnd + UNKNOWN_TAG_BUDGET);
    let state: number = BEFORE_NAME;
    let attributeStart = nameEnd;
    let attributeName = '';
    let handler = false;
    let position = nameEnd;
    while (position < limit) {
        const code = text.charCodeAt(position);
        switch (state) {
            case BEFORE_NAME:
                if (code === GREATER_THAN) return { end: position + 1, handler };
                if (!isSeparator(code) && code !== SLASH) {
                    attributeStart = position;
                    state = NAME;
                }
                break;
            case NAME:
                if (isSeparator(code) || code === SLASH || code === GREATER_THAN || code === EQUALS) {
                    attributeName = position - attributeStart <= 64 ? text.slice(attributeStart, position) : '';
                    if (code === EQUALS) {
                        handler ||= EVENT_HANDLER_NAME.test(attributeName);
                        state = BEFORE_VALUE;
                    } else {
                        state = AFTER_NAME;
                        continue;
                    }
                }
                break;
            case AFTER_NAME:
                if (code === GREATER_THAN) return { end: position + 1, handler };
                if (code === EQUALS) {
                    handler ||= EVENT_HANDLER_NAME.test(attributeName);
                    state = BEFORE_VALUE;
                } else if (code === SLASH) state = BEFORE_NAME;
                else if (!isSeparator(code)) {
                    attributeStart = position;
                    state = NAME;
                }
                break;
            case BEFORE_VALUE:
                if (code === GREATER_THAN) return { end: position + 1, handler };
                if (code === DOUBLE_QUOTE || code === SINGLE_QUOTE) {
                    let close = position + 1;
                    while (close < limit && text.charCodeAt(close) !== code) close += 1;
                    if (close >= limit) return limit < text.length ? 'budget' : { end: -1, handler };
                    position = close;
                    state = BEFORE_NAME;
                } else if (!isSeparator(code)) {
                    state = UNQUOTED_VALUE;
                }
                break;
            case UNQUOTED_VALUE:
                if (code === GREATER_THAN) return { end: position + 1, handler };
                if (isSeparator(code)) state = BEFORE_NAME;
                break;
        }
        position += 1;
    }
    return limit < text.length ? 'budget' : { end: -1, handler };
}

/**
 * Akhir penutup </name> pertama mulai `from`, atau -1. `noClosingFrom` mengingat
 * posisi yang sudah diketahui tidak diikuti penutup, agar banyak tag pembuka
 * tanpa penutup tidak memindai ulang sisa teks.
 */
function elementEnd(state: PassState, from: number, name: string): number {
    if (from >= (state.noClosingFrom.get(name) ?? Infinity)) return -1;
    const closingTag = CLOSING_TAG.get(name)!;
    closingTag.lastIndex = from;
    const match = closingTag.exec(state.text);
    if (!match) {
        state.noClosingFrom.set(name, from);
        return -1;
    }
    const greaterThan = state.text.indexOf('>', match.index);
    return greaterThan === -1 ? state.text.length : greaterThan + 1;
}

function stripOnce(text: string): string {
    const state: PassState = {
        text,
        nextGreaterThan: new NextChar(text, '>'),
        nextNameEnd: new NextNameEnd(text),
        nextHandlerEquals: new NextHandlerEquals(text),
        lastQuote: new Map([[DOUBLE_QUOTE, text.lastIndexOf('"')], [SINGLE_QUOTE, text.lastIndexOf("'")]]),
        noClosingFrom: new Map(),
    };
    let noCommentEndFrom = Infinity;
    let result = '';
    let copyFrom = 0;
    let position = text.indexOf('<');
    while (position !== -1) {
        let end = -1;
        if (text.startsWith('<!--', position)) {
            if (position < noCommentEndFrom) {
                const commentEnd = text.indexOf('-->', position + 4);
                if (commentEnd === -1) noCommentEndFrom = position;
                else end = commentEnd + 3;
            }
        } else {
            const tag = readTag(state, position);
            if (tag === 'neutralise') {
                result += `${text.slice(copyFrom, position + 1)} `;
                copyFrom = position + 1;
            } else if (tag) {
                end = tag.end;
                if (!tag.closing && CLOSING_TAG.has(tag.name)) {
                    const bodyEnd = elementEnd(state, tag.end, tag.name);
                    if (bodyEnd !== -1) end = bodyEnd;
                }
            }
        }
        if (end === -1) {
            position = text.indexOf('<', position + 1);
            continue;
        }
        result += text.slice(copyFrom, position);
        copyFrom = end;
        position = text.indexOf('<', end);
    }
    return result + text.slice(copyFrom);
}

/**
 * Buang markup lalu rapikan spasi, berulang sampai hasilnya tetap. Waktu kerja
 * linear terhadap panjang teks (penyaring ini berjalan untuk setiap badan JSON,
 * sebelum autentikasi). Sambungan tag yang lebih dalam dari MAX_PASSES bukan
 * teks wajar: semua '<' dibuang.
 */
function sanitizeText(value: string, normalize: (text: string) => string): string {
    let text = value;
    for (let pass = 0; pass < MAX_PASSES; pass += 1) {
        const next = normalize(text.includes('<') ? stripOnce(text) : text);
        if (next === text) return text;
        text = next;
    }
    return normalize(text.replace(/</g, ''));
}

function collapseWhitespace(value: string): string {
    return value.replace(/\s+/g, ' ').trim();
}

/** Rapikan spasi per baris, pertahankan baris baru, maksimal satu baris kosong berturut-turut. */
function normalizeMultiline(value: string): string {
    return value
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * Normalisasi bidang satu baris yang dipakai sanitizer JSON: buang markup, rapatkan
 * spasi, trim. Diekspor agar pembanding nilai lama (guard rangkaian, F-I1, impor
 * sinkron) memakai normalisasi jalur tulis; untuk bidang multi-baris (mis. perihal)
 * pembanding ini sengaja mengabaikan baris baru.
 */
export function sanitizeSatuBaris(value: string): string {
    return sanitizeText(value, collapseWhitespace);
}

export function sanitizeMultiBaris(value: string): string {
    return sanitizeText(value, normalizeMultiline);
}

/**
 * Nesting no form or import sends (rule-set imports are about five levels
 * deep). JSON.parse accepts far deeper input, and the recursion below would
 * then overflow the stack and answer 500.
 */
const MAX_DEPTH = 64;

class TooDeepError extends Error {}

/**
 * Recursively sanitize all string values in an object
 */
function sanitizeValue(value: any, key?: string, depth = 0): any {
    // Skip whitelisted fields
    if (key && SKIP_FIELDS.has(key)) {
        return value;
    }

    if (typeof value === 'string') {
        // Multi-line fields keep their line breaks (§5).
        return sanitizeText(value, key && MULTILINE_FIELDS.has(key) ? normalizeMultiline : collapseWhitespace);
    }

    if (depth >= MAX_DEPTH && value !== null && typeof value === 'object') throw new TooDeepError();

    if (Array.isArray(value)) {
        if (value.length > 10_000 || (value.length > 100 && Object.keys(value).length !== value.length)) {
            throw new TooDeepError();
        }
        return value.map((item) => sanitizeValue(item, undefined, depth + 1));
    }

    if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
        // fromEntries menjadikan setiap kunci (termasuk "__proto__") milik objek itu sendiri.
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sanitizeValue(v, k, depth + 1)]));
    }

    return value;
}

/** Sanitize a parsed body; a body nested beyond MAX_DEPTH is the client's error. */
function sanitizeBody(value: unknown): unknown {
    try {
        return sanitizeValue(value);
    } catch (error) {
        if (error instanceof TooDeepError) throw new ValidationError('Struktur data terlalu bersarang.');
        throw error;
    }
}

function isSignedBlobProtocolRequest(req: Request): boolean {
    if (req.method !== 'POST') return false;
    const rawPath = (req.originalUrl || req.path || '').split('?')[0];
    return rawPath === '/api/client-upload'
        || rawPath === '/api/client-upload/'
        || rawPath === '/client-upload'
        || rawPath === '/client-upload/';
}

/**
 * Express middleware to sanitize request body
 */
export function sanitizeInput(req: Request, res: Response, next: NextFunction): void {
    // Preserve exact @vercel/blob token & signed webhook payloads so HMAC
    // verification and pathname binding never mismatch wire bytes.
    if (isSignedBlobProtocolRequest(req)) {
        next();
        return;
    }
    try {
        if (req.body && typeof req.body === 'object') {
            req.body = sanitizeBody(req.body);
        }
    } catch (error) {
        next(error);
        return;
    }
    next();
}

/**
 * Bidang multipart yang membawa objek bersarang sebagai teks JSON; validator
 * mengurainya dengan parseJsonObjectString yang sama.
 */
const MULTIPART_JSON_FIELDS: ReadonlySet<string> = new Set(['disposisi', 'referensi', 'tindakLanjut']);

function sanitizeMultipartField(value: unknown, key: string): unknown {
    if (MULTIPART_JSON_FIELDS.has(key)) {
        const parsed = parseJsonObjectString(value);
        if (parsed !== value && parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return JSON.stringify(sanitizeBody(parsed));
        }
    }
    return sanitizeValue(value, key);
}

/**
 * Penyaring yang sama untuk badan multipart. sanitizeInput global berjalan
 * sebelum parser unggah (multer), jadi setiap rute unggah yang membaca isian
 * teks memasang ini tepat setelah parser unggahnya: surat masuk dan surat
 * keluar (buat/ubah), lampiran surat/arsip, bukti pelaksanaan penyusutan, dan
 * PDF sumber aturan. Objek bersarang dalam teks JSON disaring seperti badan
 * JSON. Idempoten untuk badan JSON yang sudah tersaring.
 */
export function sanitizeMultipartInput(req: Request, res: Response, next: NextFunction): void {
    try {
        if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
            req.body = Object.fromEntries(Object.entries(req.body)
                .map(([key, value]) => [key, sanitizeMultipartField(value, key)]));
        }
    } catch (error) {
        next(error);
        return;
    }
    next();
}
