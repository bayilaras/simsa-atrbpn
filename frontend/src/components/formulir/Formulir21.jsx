import React from 'react';

const Formulir21 = () => {
    return (
        <div className="form-container bg-white p-8 max-w-[210mm] mx-auto">
            {/* Kop Surat Placeholder */}
            <div className="text-center mb-4 border-b-2 border-black pb-2">
                <p className="text-lg font-bold">KOP SURAT</p>
                <p className="text-sm italic text-gray-500">(Sesuaikan dengan Unit Kerja)</p>
            </div>

            <div className="form-header text-center mb-6">
                <h1 className="text-xl font-bold uppercase">DAFTAR ARSIP USUL SERAH</h1>
            </div>

            <div className="mb-4">
                <table className="w-full">
                    <tbody>
                        <tr>
                            <td className="w-32 font-bold">Unit Pengolah</td>
                            <td className="w-4">:</td>
                            <td className="border-b border-black border-dotted">................................................................................</td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <table className="form-table w-full text-xs">
                <thead>
                    <tr>
                        <th scope="col" className="w-8">No</th>
                        <th scope="col" className="w-24">Kode Klasifikasi</th>
                        <th scope="col">Uraian Informasi Arsip</th>
                        <th scope="col" className="w-24">Kurun Waktu</th>
                        <th scope="col" className="w-24">Jumlah Arsip</th>
                        <th scope="col" className="w-32">Keterangan</th>
                    </tr>
                    <tr className="italic text-xs font-normal bg-gray-100 print:bg-transparent">
                        <th scope="col">(1)</th>
                        <th scope="col">(2)</th>
                        <th scope="col">(3)</th>
                        <th scope="col">(4)</th>
                        <th scope="col">(5)</th>
                        <th scope="col">(6)</th>
                    </tr>
                </thead>
                <tbody>
                    {[...Array(15)].map((_, i) => (
                        <tr key={i} className="h-10">
                            <td className="text-center">{i + 1}</td>
                            <td></td>
                            <td></td>
                            <td></td>
                            <td></td>
                            <td></td>
                        </tr>
                    ))}
                </tbody>
            </table>

            <div className="flex justify-end mt-8 text-center break-inside-avoid">
                <div className="w-1/2 px-4">
                    <p className="mb-1">...................................., ....................................</p>
                    <p className="mb-1">Pimpinan Unit Kearsipan,</p>
                    <br /><br /><br />
                    <p className="border-b border-black inline-block min-w-[150px]">(Nama Lengkap)</p>
                    <p>NIP ....................................</p>
                </div>
            </div>

            <div className="text-right text-xs mt-4 italic">
                Formulir 21. Daftar Arsip Usul Serah
            </div>
        </div>
    );
};

export default Formulir21;
