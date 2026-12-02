import { useEffect, useState, type FormEvent } from 'react'
import { Check, Moon, Sun, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { accountService, type MyAccount } from '@/services/accountService'
import type { AuthSession } from '@/types/auth'

type Props = {
  accountOpen: boolean
  setAccountOpen: (open: boolean) => void
  preferencesOpen: boolean
  setPreferencesOpen: (open: boolean) => void
  accessToken: string
  session: AuthSession
  onAccountUpdated: (account: MyAccount) => void
}

type Theme = 'light' | 'dark'
const THEME_KEY = 'rayego-pos.theme'

function readTheme(): Theme {
  return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
}

export function AccountDialogs({ accountOpen, setAccountOpen, preferencesOpen, setPreferencesOpen, accessToken, session, onAccountUpdated }: Props) {
  const [account, setAccount] = useState<MyAccount | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [theme, setTheme] = useState<Theme>(readTheme)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem(THEME_KEY, theme)
  }, [theme])

  useEffect(() => {
    if (!accountOpen) return
    let cancelled = false
    setLoading(true)
    accountService.get(accessToken).then((data) => { if (!cancelled) setAccount(data) })
      .catch((error: unknown) => { if (!cancelled) toast.error(error instanceof Error ? error.message : 'No se pudo cargar tu cuenta.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [accountOpen, accessToken])

  async function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!account) return
    if (newPassword && newPassword.length < 8) {
      toast.error('La nueva contraseña debe tener al menos 8 caracteres.')
      return
    }
    if (newPassword && !currentPassword) {
      toast.error('Escribe tu contraseña actual para cambiarla.')
      return
    }
    setSaving(true)
    try {
      const updated = await accountService.update(accessToken, {
        firstName: account.firstName,
        lastName: account.lastName,
        email: account.email,
        phone: account.phone,
        ...(newPassword ? { currentPassword, newPassword } : {}),
      })
      setAccount(updated)
      onAccountUpdated(updated)
      setCurrentPassword('')
      setNewPassword('')
      toast.success('Tu cuenta se actualizó correctamente.')
      setAccountOpen(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar tu cuenta.')
    } finally {
      setSaving(false)
    }
  }

  return <>
    <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><UserRound className="h-5 w-5 text-primary" />Mi cuenta</DialogTitle>
          <DialogDescription>Actualiza tus datos de contacto y, si lo necesitas, cambia tu contraseña.</DialogDescription>
        </DialogHeader>
        {loading ? <p className="py-8 text-center text-sm text-muted-foreground">Cargando cuenta…</p> : account ? <form id="my-account-form" onSubmit={saveAccount} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="account-first-name">Nombres</Label><Input id="account-first-name" required maxLength={120} value={account.firstName} onChange={(event) => setAccount({ ...account, firstName: event.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="account-last-name">Apellidos</Label><Input id="account-last-name" required maxLength={120} value={account.lastName} onChange={(event) => setAccount({ ...account, lastName: event.target.value })} /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="account-email">Correo</Label><Input id="account-email" type="email" required maxLength={150} value={account.email} onChange={(event) => setAccount({ ...account, email: event.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="account-phone">Teléfono</Label><Input id="account-phone" type="tel" maxLength={30} value={account.phone} onChange={(event) => setAccount({ ...account, phone: event.target.value })} /></div>
          <div className="rounded-lg border p-3">
            <p className="text-sm font-medium">Cambiar contraseña</p><p className="mb-3 text-xs text-muted-foreground">Deja estos campos vacíos si no quieres cambiarla.</p>
            <div className="space-y-3"><div className="space-y-1.5"><Label htmlFor="account-current-password">Contraseña actual</Label><Input id="account-current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></div><div className="space-y-1.5"><Label htmlFor="account-new-password">Nueva contraseña</Label><Input id="account-new-password" type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></div></div>
          </div>
        </form> : null}
        <DialogFooter><Button type="button" variant="outline" onClick={() => setAccountOpen(false)}>Cancelar</Button><Button type="submit" form="my-account-form" disabled={!account || loading || saving} className="border border-primary">{saving ? 'Guardando…' : 'Guardar cambios'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={preferencesOpen} onOpenChange={setPreferencesOpen}>
      <DialogContent>
        <DialogHeader><DialogTitle>Preferencias</DialogTitle><DialogDescription>Elige la apariencia de Rayego POS para este dispositivo.</DialogDescription></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {([{ value: 'light', label: 'Claro', Icon: Sun }, { value: 'dark', label: 'Oscuro', Icon: Moon }] as const).map(({ value, label, Icon }) => <button key={value} type="button" onClick={() => setTheme(value)} aria-pressed={theme === value} className={`flex items-center gap-3 rounded-xl border p-4 text-left transition-colors ${theme === value ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-muted/60'}`}><Icon className="h-5 w-5 text-primary" /><span className="flex-1 font-medium">Tema {label.toLowerCase()}</span>{theme === value ? <Check className="h-4 w-4 text-primary" /> : null}</button>)}
        </div>
        <p className="text-xs text-muted-foreground">Se guarda solo en este dispositivo. Usuario: {session.user.fullName}</p>
        <DialogFooter><Button type="button" onClick={() => setPreferencesOpen(false)}>Listo</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}
