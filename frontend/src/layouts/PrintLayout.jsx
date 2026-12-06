import React from 'react';
import { Outlet } from 'react-router-dom';
import { AppServiceNotice } from '@/components/AppServiceNotice';

const PrintLayout = () => {
    return (
        <div className="print-layout min-h-screen">
            <div className="p-4 empty:hidden print:hidden"><AppServiceNotice /></div>
            <div>
                <Outlet />
            </div>
        </div>
    );
};

export default PrintLayout;
