import { useEffect, useState } from 'react'
import { AccountDialogs } from '@/components/layout/AccountDialogs'
import { RoleBadge } from '@/components/auth/RoleBadge'
import { Bell, Building2, Globe2, LogOut, Menu, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAuth } from '@/hooks/useAuth'
import { useAuthorization } from '@/hooks/useAuthorization'
import { paths } from '@/routes/paths'
import { getEnvironmentBadge, systemService, type EnvironmentMode } from '@/services/systemService'

type TopbarProps = {
  isSidebarPinned: boolean
  onOpenNavigation: () => void
}

type EnvironmentStatus = {
  kind: ReturnType<typeof getEnvironmentBadge>['kind']
  label: string
  mode: EnvironmentMode
}

const statusCache: { value: EnvironmentStatus | null; expiresAt: number } = { value: null, expiresAt: 0 }

function resolveDisplayEnvironment(fallbackFromApi?: EnvironmentMode | null): EnvironmentMode {
  const vercelEnv = String(import.meta.env.VITE_VERCEL_ENV ?? '').trim().toLowerCase()
  if (vercelEnv === 'production') return 'production'
  if (vercelEnv === 'preview' || vercelEnv === 'development') return 'development'

  if (fallbackFromApi && fallbackFromApi !== 'unknown') return fallbackFromApi

  if (import.meta.env.DEV) return 'development'
  if (import.meta.env.PROD) return 'production'
  return 'unknown'
}

function useEnvironmentStatus(accessToken?: string, authenticated = false): EnvironmentStatus | null {
  const [status, setStatus] = useState<EnvironmentStatus | null>(null)

  useEffect(() => {
    if (!authenticated) {
      setStatus(null)
      return
    }
    const now = Date.now()
    if (statusCache.value && now < statusCache.expiresAt) {
      setStatus(statusCache.value)
      return
    }

    let cancelled = false
    void (async () => {
      try {
        const env = await systemService.getEnvironment(accessToken ? { accessToken } : undefined)
        if (cancelled) return
        const visualMode: EnvironmentMode = resolveDisplayEnvironment(env.environment)
        const badge = getEnvironmentBadge(visualMode)
        const next: EnvironmentStatus = { kind: badge.kind, label: badge.label, mode: visualMode }
        statusCache.value = next
        statusCache.expiresAt = Date.now() + 60 * 1000
        setStatus(next)
      } catch {
        if (cancelled) return
        const fallbackMode = resolveDisplayEnvironment(null)
        const fallbackBadge = getEnvironmentBadge(fallbackMode)
        const fallback: EnvironmentStatus = {
          kind: fallbackBadge.kind,
          label: fallbackBadge.label,
          mode: fallbackMode,
        }
        statusCache.value = fallback
        statusCache.expiresAt = Date.now() + 15 * 1000
        setStatus(fallback)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [accessToken, authenticated])

  return status
}

export function Topbar({ isSidebarPinned, onOpenNavigation }: TopbarProps) {
  const navigate = useNavigate()
  const { session, logout, setSession } = useAuth()
  const { hasRole } = useAuthorization()
  const isPlatformAdmin = hasRole('ADMIN_POS')
  const environmentStatus = useEnvironmentStatus(session?.accessToken, Boolean(session?.accessToken))
  const [accountOpen, setAccountOpen] = useState(false)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const givenNames = session?.user.givenNames?.trim() || session?.user.fullName.split(' ')[0] || 'Usuario'
  const firstSurname = session?.user.firstSurname?.trim()
  const shortProfileName = firstSurname && `${givenNames} ${firstSurname}`.length <= 24
    ? `${givenNames} ${firstSurname}`
    : givenNames
  async function handleLogout() {
    await logout('Topbar.handleLogout')
    toast.success('Sesión cerrada correctamente.')
    navigate(paths.login, { replace: true })
  }

  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center gap-3 px-4 sm:px-6">
        <div className="flex shrink-0 items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={isSidebarPinned ? 'hidden' : ''}
            aria-label="Abrir menú principal"
            onClick={onOpenNavigation}
          >
            <Menu />
          </Button>

          <div className={`leading-tight ${isSidebarPinned ? 'hidden' : ''}`}>
            <div className="text-sm font-semibold text-foreground">Rayego POS</div>
            <div className="text-xs text-muted-foreground">Gestión comercial</div>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-start gap-2 px-2">
          {environmentStatus ? (
            <div
              className={
                'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ring-1 ' +
                (environmentStatus.kind === 'prod'
                  ? 'bg-rose-500/10 text-rose-700 ring-rose-500/30 dark:text-rose-300'
                  : environmentStatus.kind === 'dev'
                    ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
                    : environmentStatus.kind === 'other'
                      ? 'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-300'
                      : 'bg-muted text-muted-foreground ring-muted')
              }
              aria-label={`Entorno: ${environmentStatus.label}`}
            >
              <span
                aria-hidden
                className={
                  'inline-block h-2 w-2 rounded-full ' +
                  (environmentStatus.kind === 'prod'
                    ? 'bg-rose-500'
                    : environmentStatus.kind === 'dev'
                      ? 'bg-emerald-500'
                      : environmentStatus.kind === 'other'
                        ? 'bg-amber-500'
                        : 'bg-muted-foreground')
                }
              />
              <span>{environmentStatus.label}</span>
            </div>
          ) : null}
          {isPlatformAdmin ? (
            <div className="hidden min-w-0 max-w-[min(35vw,420px)] items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs text-primary sm:flex">
              <Globe2 className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="min-w-0 truncate font-medium">Rayego POS · Plataforma</span>
            </div>
          ) : session?.user.companyName || session?.user.branchName ? (
            <div className="hidden min-w-0 max-w-[min(35vw,420px)] items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs text-primary sm:flex">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="min-w-0 truncate font-medium">
                {session.user.companyName ?? '—'}
                {session.user.branchName ? ` · ${session.user.branchName}` : ''}
              </span>
            </div>
          ) : null}
          {session?.user.roleName ? (
            <div className="hidden max-w-[180px] shrink-0 items-center gap-1 rounded-full bg-muted/70 px-3 py-1 text-xs text-muted-foreground lg:flex">
              <span className="truncate">{session.user.roleName}</span>
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Notificaciones"
            className="hover:bg-primary/5 transition-all"
          >
            <Bell className="h-[18px] w-[18px]" />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="max-w-[220px] gap-2 px-2 sm:px-3"
                aria-label={`Mi perfil: ${shortProfileName}`}
              >
                <UserRound />
                <span className="hidden truncate text-sm font-medium md:inline">
                  {shortProfileName}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>
                <div className="space-y-1">
                  <div className="text-sm font-semibold">{session?.user.fullName}</div>
                  <div className="flex items-center gap-2">
                    {session?.user.roles[0] ? <RoleBadge role={session.user.roles[0]} /> : null}
                    <span className="text-xs text-muted-foreground">
                      {isPlatformAdmin
                        ? 'Administración de plataforma'
                        : session?.user.companyName
                          ? session.user.companyName + (session.user.branchName ? ` · ${session.user.branchName}` : '')
                          : ''}
                    </span>
                  </div>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setAccountOpen(true)}>Mi cuenta</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setPreferencesOpen(true)}>Preferencias</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={(event) => {
                  event.preventDefault()
                  void handleLogout()
                }}
              >
                <LogOut className="mr-2 h-4 w-4" />
                Cerrar sesión
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {session ? <AccountDialogs
        accountOpen={accountOpen}
        setAccountOpen={setAccountOpen}
        preferencesOpen={preferencesOpen}
        setPreferencesOpen={setPreferencesOpen}
        accessToken={session.accessToken}
        session={session}
        onAccountUpdated={(account) => setSession({
          ...session,
          user: {
            ...session.user,
            email: account.email,
            fullName: `${account.firstName} ${account.lastName}`.trim(),
            givenNames: account.firstName.trim(),
            firstSurname: account.lastName.trim().split(/\s+/)[0] ?? '',
          },
        })}
      /> : null}
    </header>
  )
}

export { Topbar as default }
