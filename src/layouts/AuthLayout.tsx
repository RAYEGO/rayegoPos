import { Outlet, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { AppLogo } from '@/components/brand/AppLogo'
import { paths } from '@/routes/paths'
export function AuthLayout() {
  const location = useLocation()
  const isLoginRoute = location.pathname === paths.login

  useEffect(() => {
    document.documentElement.classList.toggle(
      'dark',
      localStorage.getItem('rayego-pos.public-theme') === 'dark',
    )
    return () => {
      document.documentElement.classList.toggle(
        'dark',
        localStorage.getItem('rayego-pos.theme') === 'dark',
      )
    }
  }, [])

  if (!isLoginRoute) {
    return (
      <div className="min-h-dvh bg-background">
        <div className="mx-auto flex min-h-dvh w-full max-w-[1440px] items-center justify-center p-6">
          <div className="w-full max-w-[440px] rounded-lg border bg-card p-8 shadow-softSm">
            <div className="mb-6 flex items-center justify-center"><AppLogo variant="auth" /></div>
            <Outlet />
          </div>
        </div>
      </div>
    )
  }

  return (
    <main className="min-h-dvh w-full overflow-x-hidden bg-[#06394b] lg:h-dvh lg:overflow-hidden">
      <div className="grid min-h-dvh w-full lg:h-full lg:grid-cols-[3fr_2fr]">
        <section className="relative hidden min-h-0 flex-col justify-between overflow-hidden bg-[linear-gradient(145deg,#07384c_0%,#06283b_58%,#07574f_100%)] px-10 py-8 text-white lg:flex xl:px-14">
          <div aria-hidden className="pointer-events-none absolute -right-40 -top-48 h-[520px] w-[520px] rounded-full border border-white/[0.08]" />
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-32 h-[360px] w-[360px] rounded-full border border-emerald-300/10" />

          <div className="relative z-10 flex items-center gap-2.5">
            <img src="/rayego-isotipo.png" alt="" className="h-9 w-9 rounded-lg bg-white p-1" />
            <p className="text-base font-semibold tracking-tight">Rayego <span className="text-emerald-300">POS</span></p>
          </div>

          <div className="relative z-10 max-w-xl space-y-5">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-200">Gestión comercial</p>
            <h1 className="text-4xl font-semibold leading-tight tracking-tight text-white xl:text-5xl">Todo tu negocio,<br />en un solo lugar.</h1>
            <p className="max-w-lg text-base leading-7 text-slate-200/90">Vende, organiza tus productos y revisa la operación diaria desde una sola plataforma.</p>
          </div>

          <div className="relative z-10 flex flex-wrap gap-x-8 gap-y-2 border-t border-white/15 pt-5 text-sm text-slate-200">
            <span>Ventas</span>
            <span>Inventario</span>
            <span>Compras</span>
            <span>Reportes</span>
          </div>
        </section>

        <section className="relative flex min-h-dvh items-center justify-center overflow-y-auto rounded-none bg-white px-5 py-8 dark:bg-slate-900 sm:px-8 lg:min-h-0 lg:rounded-l-[28px] lg:px-10 xl:px-14">
          <div className="relative z-10 w-full max-w-[420px]"><Outlet /></div>
          <p className="absolute bottom-4 hidden text-center text-xs text-slate-500 dark:text-slate-400 lg:block">&copy; 2026 Rayego POS &middot; Todos los derechos reservados</p>
        </section>
      </div>
    </main>
  )
}

