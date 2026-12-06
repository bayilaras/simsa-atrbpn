import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({
    idleWarning: false,
    dismissIdleWarning: vi.fn(),
    signOut: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
    useAuth: () => authState,
}));

import { IdleWarningBanner } from './IdleWarningBanner';

describe('IdleWarningBanner', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        authState.idleWarning = false;
    });

    afterEach(cleanup);

    it('tidak merender apa pun saat idleWarning false', () => {
        const { container } = render(<IdleWarningBanner />);
        expect(container).toBeEmptyDOMElement();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('menampilkan alert dan menghubungkan tombol Tetap Masuk, Tutup, serta Keluar Sekarang', () => {
        authState.idleWarning = true;
        render(<IdleWarningBanner />);

        const alert = screen.getByRole('alert');
        expect(alert).toBeVisible();
        expect(alert).toHaveTextContent(/Sesi Anda akan berakhir dalam 5 menit/i);

        fireEvent.click(screen.getByRole('button', { name: 'Tetap Masuk' }));
        expect(authState.dismissIdleWarning).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: 'Tutup peringatan' }));
        expect(authState.dismissIdleWarning).toHaveBeenCalledTimes(2);

        fireEvent.click(screen.getByRole('button', { name: 'Keluar Sekarang' }));
        expect(authState.signOut).toHaveBeenCalledTimes(1);
    });
});
