import { sql } from 'drizzle-orm';
import { penyusutanArsip } from '../../db/schema/penyusutan.js';

/**
 * A disposal batch is visible only when every item is within the caller's
 * classes. The batch list, its detail and the Dashboard counts share this rule.
 */
export function batchSecurityCondition(classes: string[] | null | undefined) {
    if (classes === undefined || classes === null) return undefined;
    if (classes.length === 0) return sql`false`;
    const allowed = sql.join(classes.map(value => sql`${value}`), sql`, `);
    return sql`NOT EXISTS (
        SELECT 1
        FROM penyusutan_items security_item
        INNER JOIN arsip security_arsip ON security_arsip.id = security_item.arsip_id
        WHERE security_item.penyusutan_id = ${penyusutanArsip.id}
          AND lower(coalesce(security_arsip.klasifikasi_keamanan, 'biasa')) NOT IN (${allowed})
    )`;
}
