/**
 * A Content-Disposition value for a file name a user supplied (RFC 6266).
 * Node refuses header values with characters above U+00FF, so the quoted
 * filename is an ASCII fallback for old clients and the full name travels
 * percent-encoded in filename* (RFC 8187), which browsers prefer.
 */
export function contentDisposition(
    disposition: 'inline' | 'attachment',
    name: string | null | undefined,
    fallback: string,
): string {
    // Path separators, quotes and control characters never reach a client. A
    // lone surrogate becomes U+FFFD, since encodeURIComponent throws on it.
    const clean = (name || fallback)
        .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�')
        .replace(/[\u0000-\u001f\u007f"\\/]/g, '_');
    const ascii = clean.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '_');
    // encodeURIComponent leaves ' ( ) * as they are; RFC 8187 attr-char does not allow them.
    const encoded = encodeURIComponent(clean).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
    return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
