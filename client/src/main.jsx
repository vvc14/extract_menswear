import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Recover cleanly once when a new deploy invalidates hashed dynamic-import chunks on an open tab.
window.addEventListener('vite:preloadError', (event) => {
  try {
    const key = 'extract-chunk-reload'
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1')
      event.preventDefault()
      window.location.reload()
    }
  } catch { /* storage blocked: let ErrorBoundary handle it */ }
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

try { sessionStorage.removeItem('extract-chunk-reload') } catch { /* ignore */ }

// Fade out the branded preloader as soon as React mounts and fonts settle (capped at 250ms
// so fast visits paint immediately without an artificial stall; instant under reduced motion).
const preloader = document.getElementById('preloader')
if (preloader) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const dismiss = () => {
    preloader.classList.add('is-done')
    setTimeout(() => preloader.remove(), reduced ? 0 : 500)
  }
  if (reduced) {
    requestAnimationFrame(dismiss)
  } else {
    const fontsReady = Promise.race([
      document.fonts?.ready ?? Promise.resolve(),
      new Promise((r) => setTimeout(r, 250)),
    ])
    fontsReady.then(() => requestAnimationFrame(dismiss))
  }
}
