import { beforeEach, expect, it, vi } from 'vitest';
import dosirService from './dosir.service';
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('./api', () => ({ default: api }));
beforeEach(() => { api.post.mockReset().mockResolvedValue({data:{id:'d1'}}); api.put.mockReset().mockResolvedValue({data:{id:'d1'}}); });
it('omits the optional blank start date when creating a dosir', async () => {
    await dosirService.create({judul:'QA',tanggalMulai:''}, 'ditjen');
    expect(JSON.parse(JSON.stringify(api.post.mock.calls[0][1]))).toEqual({judul:'QA'});
});
it('sends null to explicitly clear date fields but preserves omitted partial fields', async () => {
    await dosirService.update('d1',{tanggalMulai:'',tanggalSelesai:''});
    expect(api.put).toHaveBeenLastCalledWith('/api/dosir/d1',{tanggalMulai:null,tanggalSelesai:null});
    await dosirService.update('d1',{judul:'Revisi'});
    expect(api.put).toHaveBeenLastCalledWith('/api/dosir/d1',{judul:'Revisi'});
});
it('posts the letter type, id and note to the dosir surat endpoint', async () => {
    await dosirService.addSurat('d1','keluar','sk-1','Bahan rapat');
    expect(api.post).toHaveBeenLastCalledWith('/api/dosir/d1/surat',{type:'keluar',suratId:'sk-1',notes:'Bahan rapat'});
});
it('reads, adds and removes rangkaian links through the dosir rangkaian endpoints', async () => {
    api.get.mockReset().mockResolvedValue({ data: [{ masked: true, label: 'Dikecualikan' }] });
    api.delete.mockReset().mockResolvedValue({ data: undefined });
    await expect(dosirService.listRangkaian('d 1')).resolves.toEqual([{ masked: true, label: 'Dikecualikan' }]);
    expect(api.get).toHaveBeenLastCalledWith('/api/dosir/d%201/rangkaian');
    await dosirService.addRangkaian('d1', 'rs-1', 'Bahan perkara');
    expect(api.post).toHaveBeenLastCalledWith('/api/dosir/d1/rangkaian', { rangkaianId: 'rs-1', notes: 'Bahan perkara' });
    await dosirService.removeRangkaian('d1', 'rs-1');
    expect(api.delete).toHaveBeenLastCalledWith('/api/dosir/d1/rangkaian/rs-1');
});
it('reads, adds and removes arsip links through the dosir arsip endpoints', async () => {
    api.get.mockReset().mockResolvedValue({ data: [] });
    api.delete.mockReset().mockResolvedValue({ data: undefined });
    await expect(dosirService.listArsip('d1')).resolves.toEqual([]);
    expect(api.get).toHaveBeenLastCalledWith('/api/dosir/d1/arsip');
    await dosirService.addArsip('d1', 'a-1');
    expect(api.post).toHaveBeenLastCalledWith('/api/dosir/d1/arsip', { arsipId: 'a-1', notes: '' });
    await dosirService.removeArsip('d1', 'a-1');
    expect(api.delete).toHaveBeenLastCalledWith('/api/dosir/d1/arsip/a-1');
});
