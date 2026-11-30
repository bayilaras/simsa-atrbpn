import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    ArcElement,
    Title,
    Tooltip,
    Legend,
    Filler,
} from 'chart.js'
import { Line, Bar, Doughnut } from 'react-chartjs-2'

// Chart.js (±195 kB) hanya dimuat lewat berkas ini, yang dipanggil Dashboard
// dengan lazy(): kartu statistik tampil lebih dulu, grafik menyusul.
ChartJS.register(
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    ArcElement,
    Title,
    Tooltip,
    Legend,
    Filler
)

const GRAFIK = { garis: Line, batang: Bar, donat: Doughnut }

export default function GrafikDashboard({ jenis, ...props }) {
    const Grafik = GRAFIK[jenis]
    return <Grafik {...props} />
}
