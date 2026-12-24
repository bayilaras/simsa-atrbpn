import { pgTable, uuid, varchar, text, date, integer, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { arsip } from './arsip';
import { suratMasuk } from './surat-masuk';
import { suratKeluar } from './surat-keluar';
import { relations, sql } from 'drizzle-orm';

export const arsipItems = pgTable('arsip_items', {
    id: uuid('id').primaryKey().defaultRandom(),
    arsipId: uuid('arsip_id').notNull().references(() => arsip.id, { onDelete: 'cascade' }),
    nomorItem: varchar('nomor_item', { length: 100 }),
    uraianItem: text('uraian_item'),
    tingkatPerkembangan: varchar('tingkat_perkembangan', { length: 50 }),
    tanggalItem: date('tanggal_item'),
    jumlah: integer('jumlah').default(1),
    mediaType: varchar('media_type', { length: 50 }).default('kertas'),
    lokasiFc: varchar('lokasi_fc', { length: 50 }),
    lokasiLaci: varchar('lokasi_laci', { length: 50 }),
    lokasiFolder: varchar('lokasi_folder', { length: 50 }),
    // Surat anggota alur surat yang menjadi butir berkas ini (migrasi 0060);
    // paling banyak satu yang terisi. Kosong untuk butir yang diisi manual.
    sourceSuratMasukId: uuid('source_surat_masuk_id').references(() => suratMasuk.id, { onDelete: 'restrict' }),
    sourceSuratKeluarId: uuid('source_surat_keluar_id').references(() => suratKeluar.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
    // Allows child retention decisions to prove that the selected component
    // belongs to the same archive as its parent appraisal decision.
    uniqueIndex('arsip_items_id_arsip_unique').on(table.id, table.arsipId),
    uniqueIndex('arsip_items_arsip_surat_masuk_uidx')
        .on(table.arsipId, table.sourceSuratMasukId)
        .where(sql`${table.sourceSuratMasukId} is not null`),
    uniqueIndex('arsip_items_arsip_surat_keluar_uidx')
        .on(table.arsipId, table.sourceSuratKeluarId)
        .where(sql`${table.sourceSuratKeluarId} is not null`),
    index('arsip_items_source_surat_masuk_idx')
        .on(table.sourceSuratMasukId)
        .where(sql`${table.sourceSuratMasukId} is not null`),
    index('arsip_items_source_surat_keluar_idx')
        .on(table.sourceSuratKeluarId)
        .where(sql`${table.sourceSuratKeluarId} is not null`),
    check(
        'arsip_items_satu_surat_sumber_check',
        sql`num_nonnulls(${table.sourceSuratMasukId}, ${table.sourceSuratKeluarId}) <= 1`,
    ),
]);

export const arsipItemsRelations = relations(arsipItems, ({ one }) => ({
    arsip: one(arsip, {
        fields: [arsipItems.arsipId],
        references: [arsip.id],
    }),
}));

export type ArsipItem = typeof arsipItems.$inferSelect;
export type NewArsipItem = typeof arsipItems.$inferInsert;
