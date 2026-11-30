import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { AuthProvider } from './context/AuthContext'
import { AppConfigProvider } from './context/AppConfigContext'
import { ThemeProvider } from './components/theme-provider'
import { RuntimeConfigurationGate } from './components/RuntimeConfigurationGate'
import { PemberitahuanVersiBaru } from './components/PemberitahuanVersiBaru'
// Bundled so the PWA keeps its typography offline and the shell is not
// blocked on a font CDN that government networks often filter.
import '@fontsource-variable/inter'
import './index.css'
import App from './App.jsx'
import appConfig from './lib/app-config'
import { authService } from './services/auth.service'
import { pembaruanAplikasi } from './lib/pembaruan-aplikasi'
import { mulaiMuatHalamanAwal } from './lib/muat-halaman-awal'

document.title = appConfig.name

// Start the read-only session check now instead of after the capabilities
// handshake. The configuration gate below still decides whether the app (and
// AuthProvider, the only consumer) may mount. Every build is a full Better
// Auth build; vite.config.js rejects anything else.
authService.prefetchSession()
// The Dashboard chunk downloads alongside the session check instead of after
// it (lib/muat-halaman-awal.js).
mulaiMuatHalamanAwal(window.location.pathname)

// Register the PWA service worker. registerType 'prompt': a new version waits
// until the user presses Muat ulang on the notice, so a form with unsaved
// input is never reloaded on its own (lib/pembaruan-aplikasi.js).
pembaruanAplikasi.daftarkan(registerSW)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ThemeProvider defaultTheme="system" storageKey="vite-ui-theme">
      <AppConfigProvider>
        <RuntimeConfigurationGate>
          <AuthProvider>
            <App />
          </AuthProvider>
        </RuntimeConfigurationGate>
      </AppConfigProvider>
      <PemberitahuanVersiBaru />
    </ThemeProvider>
  </StrictMode>,
)
