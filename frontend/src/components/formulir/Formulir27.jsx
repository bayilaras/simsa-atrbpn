import React from 'react';

const Formulir27 = () => {
    return (
        <div className="form-container bg-white p-6 max-w-[330mm] mx-auto landscape:w-full">
            <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 15mm;
          }
        }
      `}</style>
            {/* Kop Surat Placeholder */}
            <div className="text-center mb-4 border-b-2 border-black pb-2">
                <p className="text-lg font-bold">KOP SURAT</p>
                <p className="text-sm italic text-gray-500">(Sesuaikan dengan Unit Kerja)</p>
            </div>

            <div className="form-header text-center mb-6">
                <h1 className="text-xl font-bold uppercase">DAFTAR ARSIP VITAL</h1>
            </div>

            <table className="form-table w-full text-xs">
                <thead>
                    <tr>
                        <th scope="col" className="w-8">No</th>
                        <th scope="col">Jenis Arsip Vital</th>
                        <th scope="col" className="w-24">Tingkat Perkembangan</th>
                        <th scope="col" className="w-24">Kurun Waktu</th>
                        <th scope="col" className="w-24">Media</th>
                        <th scope="col" className="w-16">Jumlah</th>
                        <th scope="col" className="w-24">Jangka Simpan</th>
                        <th scope="col" className="w-32">Tempat/Lokasi Simpan</th>
                        <th scope="col" className="w-32">Metode Perlindungan</th>
                        <th scope="col" className="w-24">Keterangan</th>
                    </tr>
                    <tr className="italic text-xs font-normal bg-gray-100 print:bg-transparent">
                        <th scope="col">(1)</th>
                        <th scope="col">(2)</th>
                        <th scope="col">(3)</th>
                        <th scope="col">(4)</th>
                        <th scope="col">(5)</th>
                        <th scope="col">(6)</th>
                        <th scope="col">(7)</th>
                        <th scope="col">(8)</th>
                        <th scope="col">(9)</th>
                        <th scope="col">(10)</th>
                    </tr>
                </thead>
                <tbody>
                    {[...Array(10)].map((_, i) => (
                        <tr key={i} className="h-12">
                            <td className="text-center">{i + 1}</td>
                            <td></td>
                            <td></td>
                            <td></td>
                            <td></td>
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
                <div className="w-64 px-4">
                    <p className="mb-1">...................., ....................</p>
                    <p className="mb-24">Mengetahui,<br />Ketua Tim</p>
                    <p className="border-b border-black inline-block min-w-[150px]">(Nama Lengkap)</p>
                    <p>NIP ....................................</p>
                </div>
            </div>

            <div className="text-right text-xs mt-4 italic">
                Formulir 27. Daftar Arsip Vital
            </div>
        </div>
    );
};

export default Formulir27;
