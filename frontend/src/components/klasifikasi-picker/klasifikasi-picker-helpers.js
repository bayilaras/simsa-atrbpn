export const RESULT_PAGE_SIZE = 100

export function catalogueLoadError(error, fallback) {
    const body = error?.data || error?.response?.data || error
    const catalogueNotReady = body?.code === 'CATALOG_NOT_READY'
    return {
        catalogueNotReady,
        message: catalogueNotReady
            ? body.message || body.error || 'Katalog klasifikasi dan jadwal retensi arsip belum tersedia. Hubungi administrator untuk mengaktifkan katalog.'
            : error?.status ? fallback : 'Gagal terhubung ke server',
    }
}

export function ruleItemIdentity(item) {
    return item?.id ?? item?.sourceRecordKey ?? item?.kode
}

export function hasRuleItemId(item) {
    return item?.id != null && String(item.id).trim() !== ''
}

export function isSameRuleItem(left, right) {
    if (!left || !right) return false
    return ruleItemIdentity(left) === ruleItemIdentity(right)
}
