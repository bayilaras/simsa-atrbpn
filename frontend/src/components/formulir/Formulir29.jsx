import React from 'react';

const Formulir29 = () => {
    return (
        <div className="form-container bg-white p-8 max-w-[210mm] mx-auto">
            <div className="form-header text-center mb-6">
                <h1 className="text-xl font-bold uppercase">FORMULIR PENDATAAN ARSIP TERJAGA</h1>
            </div>

            <div className="space-y-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
                    <span className="font-bold sm:w-64 shrink-0">1. Instansi/Unit Kerja</span>
                    <span className="hidden sm:inline mr-2">:</span>
                    <div className="flex-1 min-h-[1.5rem] border-b border-black border-dotted" />
                </div>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
                    <span className="font-bold sm:w-64 shrink-0">2. Alamat</span>
                    <span className="hidden sm:inline mr-2">:</span>
                    <div className="flex-1 min-h-[1.5rem] border-b border-black border-dotted" />
                </div>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
                    <span className="font-bold sm:w-64 shrink-0">3. No. Telepon/Fax</span>
                    <span className="hidden sm:inline mr-2">:</span>
                    <div className="flex-1 min-h-[1.5rem] border-b border-black border-dotted" />
                </div>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
                    <span className="font-bold sm:w-64 shrink-0">4. Unit Pengolah/Pencipta Arsip</span>
                    <span className="hidden sm:inline mr-2">:</span>
                    <div className="flex-1 min-h-[1.5rem] border-b border-black border-dotted" />
                </div>

                <div className="mt-8">
                    <p className="font-bold mb-2">5. Uraian Informasi Arsip:</p>
                    <div className="border border-black min-h-[150px] p-2">
                        {/* Text Area */}
                    </div>
                </div>

                <div className="flex flex-col gap-1 sm:flex-row sm:items-center mt-4">
                    <span className="font-bold sm:w-64 shrink-0">6. Kurun Waktu</span>
                    <span className="hidden sm:inline mr-2">:</span>
                    <div className="flex-1 min-h-[1.5rem] border-b border-black border-dotted" />
                </div>

                <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
                    <span className="font-bold sm:w-64 shrink-0">7. Volume</span>
                    <span className="hidden sm:inline mr-2">:</span>
                    <div className="flex-1 min-h-[1.5rem] border-b border-black border-dotted" />
                </div>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
                    <span className="font-bold sm:w-64 shrink-0">8. Tingkat Perkembangan</span>
                    <span className="hidden sm:inline mr-2">:</span>
                    <div className="flex-1 flex flex-wrap gap-4">
                        <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-primary" /> Asli</label>
                        <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-primary" /> Tembusan</label>
                        <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-primary" /> Salinan</label>
                    </div>
                </div>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
                    <span className="font-bold sm:w-64 shrink-0">9. Media Arsip</span>
                    <span className="hidden sm:inline mr-2">:</span>
                    <div className="flex-1 flex flex-wrap gap-4">
                        <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-primary" /> Kertas</label>
                        <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-primary" /> Foto</label>
                        <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-primary" /> Digital</label>
                        <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-primary" /> Lainnya: ...............</label>
                    </div>
                </div>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
                    <span className="font-bold sm:w-64 shrink-0">10. Kondisi Fisik</span>
                    <span className="hidden sm:inline mr-2">:</span>
                    <div className="flex-1 flex flex-wrap gap-4">
                        <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-primary" /> Baik</label>
                        <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-primary" /> Rusak Ringan</label>
                        <label className="inline-flex items-center gap-1"><input type="checkbox" className="accent-primary" /> Rusak Berat</label>
                    </div>
                </div>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
                    <span className="font-bold sm:w-64 shrink-0">11. Lokasi Simpan</span>
                    <span className="hidden sm:inline mr-2">:</span>
                    <div className="flex-1 min-h-[1.5rem] border-b border-black border-dotted" />
                </div>
            </div>

            <div className="flex justify-end mt-12 mb-8 text-center break-inside-avoid">
                <div className="w-64 px-4">
                    <p className="mb-1">...................., ....................</p>
                    <p className="mb-24">Pendata/Petugas,</p>
                    <p className="border-b border-black inline-block min-w-[150px]">(Nama Lengkap)</p>
                </div>
            </div>

            <div className="text-right text-xs mt-4 italic">
                Formulir 29. Formulir Pendataan Arsip Terjaga
            </div>
        </div>
    );
};

export default Formulir29;
