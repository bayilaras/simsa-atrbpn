import { ServerResponse, IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { contentDisposition } from '../utils/content-disposition.js';

/** The value as Node accepts it in a response header (it throws on characters above U+00FF). */
function asHeader(value: string): string {
    const response = new ServerResponse(new IncomingMessage(new Socket()));
    response.setHeader('Content-Disposition', value);
    return response.getHeader('Content-Disposition') as string;
}

/** The name a browser reads from filename* (RFC 8187). */
function encodedName(value: string): string {
    const encoded = /filename\*=UTF-8''([^;\s]+)/.exec(value)?.[1];
    if (!encoded) throw new Error(`no filename* in ${value}`);
    return decodeURIComponent(encoded);
}

describe('contentDisposition', () => {
    it.each([
        ['Surat Edaran – 2026.pdf', 'Surat Edaran _ 2026.pdf'],
        ['Lampiran “A”.pdf', 'Lampiran _A_.pdf'],
        ['café ñandú.pdf', 'cafe nandu.pdf'],
        ['申請書.pdf', '___.pdf'],
        ['Nota "rapat".pdf', 'Nota _rapat_.pdf'],
    ])('gives %j an ASCII filename and keeps the full name in filename*', (name, ascii) => {
        const value = asHeader(contentDisposition('inline', name, 'dokumen.pdf'));
        expect(value).toMatch(/^inline; filename="[\x20-\x7e]*"; filename\*=UTF-8''[\x21-\x7e]+$/);
        expect(value).toContain(`filename="${ascii}"`);
        expect(encodedName(value)).toBe(name.replace(/"/g, '_'));
    });

    it('replaces separators and control characters, which no client may treat as part of a path or header', () => {
        const value = asHeader(contentDisposition('attachment', 'a/b\\c\r\nX-Injected: 1\u0000\u007f.pdf', 'dokumen.pdf'));
        expect(value).toBe('attachment; filename="a_b_c__X-Injected: 1__.pdf"; filename*=UTF-8\'\'a_b_c__X-Injected%3A%201__.pdf');
    });

    it("encodes the characters RFC 8187 does not allow unencoded, including the ' delimiter", () => {
        expect(encodedName(contentDisposition('inline', "it's (final)*.pdf", 'x.pdf'))).toBe("it's (final)*.pdf");
        expect(contentDisposition('inline', "it's (final)*.pdf", 'x.pdf')).toContain("filename*=UTF-8''it%27s%20%28final%29%2A.pdf");
    });

    it('keeps a name with a lone surrogate usable instead of throwing', () => {
        const value = asHeader(contentDisposition('inline', 'rusak\uD800.pdf', 'x.pdf'));
        expect(encodedName(value)).toBe('rusak�.pdf');
    });

    it('uses the fallback for an empty or missing name', () => {
        expect(contentDisposition('inline', '', 'dokumen.pdf')).toBe('inline; filename="dokumen.pdf"; filename*=UTF-8\'\'dokumen.pdf');
        expect(contentDisposition('attachment', null, 'lampiran')).toBe('attachment; filename="lampiran"; filename*=UTF-8\'\'lampiran');
    });
});
