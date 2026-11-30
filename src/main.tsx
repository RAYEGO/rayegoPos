import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource/inter/latin.css'
import './index.css'
import { App } from '@/app/App'

const startsInApp = window.location.pathname.startsWith('/app') || window.location.pathname.startsWith('/print/')
const savedTheme = window.localStorage.getItem(
  startsInApp ? 'rayego-pos.theme' : 'rayego-pos.public-theme',
)
document.documentElement.classList.toggle('dark', savedTheme === 'dark')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
