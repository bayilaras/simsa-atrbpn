import { escapeHtml } from '@/lib/escape-html'

// Berita acara dari halaman ini hanya draf yang tidak disimpan SIMSA, jadi
// nomornya dikosongkan untuk diisi manual dari register unit.
export const NOMOR_BERITA_ACARA_MANUAL = '……………………'

export function buildDisposalPrintHtml(reportData) {
    return `
            <!DOCTYPE html>
            <html>
            <head>
                <title>DRAF Berita Acara Pemusnahan Arsip</title>
                <style>
                    body { font-family: 'Times New Roman', serif; padding: 40px; line-height: 1.6; }
                    .draf { text-align: center; font-weight: bold; letter-spacing: 4px; color: #b91c1c; margin-bottom: 5px; }
                    h1 { text-align: center; font-size: 18px; margin-bottom: 5px; }
                    h2 { text-align: center; font-size: 14px; font-weight: normal; margin-bottom: 30px; }
                    .header { text-align: center; margin-bottom: 30px; }
                    .content { margin-bottom: 20px; }
                    table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 20px; }
                    th, td { border: 1px solid #000; padding: 6px; text-align: left; }
                    th { background: #f0f0f0; }
                    .footer { margin-top: 50px; }
                    .signature { display: flex; justify-content: space-between; margin-top: 60px; }
                    .sign-box { text-align: center; width: 200px; }
                    @media print { body { padding: 20px; } }
                </style>
            </head>
            <body>
                <div class="header">
                    <p class="draf">DRAF</p>
                    <h1>BERITA ACARA PEMUSNAHAN ARSIP</h1>
                    <h2>Nomor: ${NOMOR_BERITA_ACARA_MANUAL}</h2>
                </div>
                <div class="content">
                    <p>Pada hari ini, ${escapeHtml(reportData.tanggal)}, kami yang bertanda tangan di bawah ini:</p>
                    <p>Unit Kerja: ${escapeHtml(reportData.unitKerja)}</p>
                    <p>Telah melakukan penilaian dan pengusulan pemusnahan terhadap arsip yang telah melampaui masa retensinya sebagai berikut:</p>
                </div>
                <table>
                    <thead>
                        <tr>
                            <th>No</th>
                            <th>Nomor Berkas</th>
                            <th>Kode Klasifikasi</th>
                            <th>Uraian</th>
                            <th>Kurun Waktu</th>
                            <th>Jumlah</th>
                            <th>Retensi Aktif</th>
                            <th>Retensi Inaktif</th>
                            <th>Tanggal Mulai Hitung Retensi</th>
                            <th>Bukti Pemicu</th>
                            <th>Versi/Referensi JRA</th>
                            <th>Hasil Akhir</th>
                            <th>Keterangan</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${reportData.daftarArsip.map(a => `
                            <tr>
                                <td>${escapeHtml(a.no)}</td>
                                <td>${escapeHtml(a.nomorBerkas)}</td>
                                <td>${escapeHtml(a.kodeKlasifikasi)}</td>
                                <td>${escapeHtml(a.uraian)}</td>
                                <td>${escapeHtml(a.kurunWaktu)}</td>
                                <td>${escapeHtml(a.jumlah)}</td>
                                <td>${escapeHtml(a.retensiAktif)}</td>
                                <td>${escapeHtml(a.retensiInaktif)}</td>
                                <td>${escapeHtml(a.retentionTriggerLabel)} (${escapeHtml(a.retentionTriggerDate)})</td>
                                <td>${escapeHtml(a.retentionTriggerEvidence)}</td>
                                <td>${escapeHtml(a.jraVersion)} / ${escapeHtml(a.jraReference)}</td>
                                <td>${escapeHtml(a.hasilAkhir)}</td>
                                <td>${escapeHtml(a.keterangan)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
                <p style="margin-top: 20px;"><strong>Total Berkas: ${escapeHtml(reportData.totalBerkas)}</strong></p>
                <div class="footer">
                    <p>Demikian berita acara ini dibuat untuk dapat digunakan sebagaimana mestinya.</p>
                    <div class="signature">
                        <div class="sign-box">
                            <p>Mengetahui,</p>
                            <p>Kepala Sub Bagian Tata Usaha</p>
                            <br/><br/><br/>
                            <p>____________________</p>
                            <p>NIP.</p>
                        </div>
                        <div class="sign-box">
                            <p>${escapeHtml(reportData.tanggal)}</p>
                            <p>Arsiparis</p>
                            <br/><br/><br/>
                            <p>____________________</p>
                            <p>NIP.</p>
                        </div>
                    </div>
                </div>
            </body>
            </html>
        `
}
