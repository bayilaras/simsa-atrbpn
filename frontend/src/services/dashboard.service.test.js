import { beforeEach, expect, it, vi } from 'vitest';
import dashboardService from './dashboard.service';

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('./api', () => ({ default: api }));
beforeEach(() => { api.get.mockReset().mockResolvedValue({ success: true, data: { berkasArsip: 4 } }); });

it('reads the flow performance summary and unwraps the data envelope', async () => {
    await expect(dashboardService.getKinerjaAlur()).resolves.toEqual({ berkasArsip: 4 });
    expect(api.get).toHaveBeenLastCalledWith('/api/dashboard/kinerja-alur', {});
});
it('passes the unit filter only when one is given', async () => {
    await dashboardService.getKinerjaAlur('unit-a');
    expect(api.get).toHaveBeenLastCalledWith('/api/dashboard/kinerja-alur', { unitKerjaId: 'unit-a' });
});
