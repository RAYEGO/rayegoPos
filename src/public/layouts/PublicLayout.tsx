import { useEffect, useState } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { paths } from '@/routes/paths'
import { useAuth } from '@/hooks/useAuth'

const PUBLIC_THEME_KEY = 'rayego-pos.public-theme'

function readPublicTheme(): 'light' | 'dark' {
  return localStorage.getItem(PUBLIC_THEME_KEY) === 'dark' ? 'dark' : 'light'
}

export function PublicLayout() {
  const [theme, setTheme] = useState<'light' | 'dark'>(readPublicTheme)
  const { session, isBootstrapping } = useAuth()
  const sessionActionLabel = !isBootstrapping && session ? 'Volver al sistema' : 'Iniciar sesión'
  const sessionActionPath = !isBootstrapping && session ? paths.dashboard : paths.login

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem(PUBLIC_THEME_KEY, theme)
  }, [theme])

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center justify-between gap-4 px-4 sm:px-6">
          <Link to={paths.landing} className="flex items-center gap-3">
            <div className="rounded-xl bg-white p-1.5 shadow-softSm ring-1 ring-border">
              <img
                src="/rayego-isotipo.png"
                alt="Isotipo Rayego POS"
                className="h-8 w-8 object-contain"
              />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-semibold text-foreground">Rayego POS</div>
              <div className="text-xs text-muted-foreground">Gestión comercial inteligente</div>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={theme === 'dark' ? 'Activar modo claro' : 'Activar modo oscuro'}
              title={theme === 'dark' ? 'Activar modo claro' : 'Activar modo oscuro'}
              aria-pressed={theme === 'dark'}
              onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button asChild variant="ghost">
              <Link to={sessionActionPath}>{sessionActionLabel}</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] px-4 py-10 sm:px-6">
        <Outlet />
      </main>

      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-2 px-4 py-8 text-sm text-muted-foreground sm:px-6">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>Rayego POS</div>
            <div>Ventas, inventario y operación para negocios en crecimiento</div>
          </div>
        </div>
      </footer>
    </div>
  )
}

