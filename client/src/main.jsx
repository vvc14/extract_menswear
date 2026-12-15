import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Fade out the branded preloader from index.html once the shop has painted and its fonts are in
// (capped at 1.5s so a slow font never holds the page), and keep it up at least 0.9s so it never flickers.
const preloader = document.getElementById('preloader')
if (preloader) {
  const fontsReady = Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1500))])
  const minShown = new Promise((r) => setTimeout(r, Math.max(0, 900 - performance.now())))
  Promise.all([fontsReady, minShown]).then(() => requestAnimationFrame(() => {
    preloader.classList.add('is-done')
    setTimeout(() => preloader.remove(), 600)
  }))
}
