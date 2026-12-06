export const UNIT_KERJA_CHANGED_EVENT = 'simsa-unit-kerja-changed';

export function mintaSegarkanUnitKerja() {
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(UNIT_KERJA_CHANGED_EVENT));
    }
}
