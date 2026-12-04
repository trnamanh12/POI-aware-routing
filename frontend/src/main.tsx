import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { LazyCockpitPrototypeHarness } from './prototypes/cockpit/LazyHarness.tsx'

const isPrototypeRoute =
  typeof window !== 'undefined' &&
  window.location.pathname.startsWith('/prototypes/cockpit')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPrototypeRoute ? <LazyCockpitPrototypeHarness /> : <App />}
  </StrictMode>,
)
