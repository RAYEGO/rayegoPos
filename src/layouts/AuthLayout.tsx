import { Outlet, useLocation } from 'react-router-dom'
import {
  Activity,
  ArrowUpRight,
  Bell,
  Boxes,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardList,
  CreditCard,
  Package,
  ShoppingCart,
  Users,
} from 'lucide-react'
import { useEffect } from 'react'
import { AppLogo } from '@/components/brand/AppLogo'
import { paths } from '@/routes/paths'

const modules = [
  { icon: ShoppingCart, label: 'Ventas', active: true },
  { icon: Package, label: 'Inventario' },
  { icon: ClipboardList, label: 'Compras' },
  { icon: Users, label: 'Clientes' },
  { icon: CreditCard, label: 'Finanzas' },
  { icon: ChartNoAxesCombined, label: 'Reportes' },
] as const

const features = [
  { icon: ShoppingCart, label: 'Ventas y facturaci\u00f3n' },
  { icon: Boxes, label: 'Inventario inteligente' },
  { icon: Users, label: 'Clientes y proveedores' },
  { icon: ChartNoAxesCombined, label: 'Reportes para decidir mejor' },
] as const

function ProductPreview() {
  return (
    <div className="relative mx-auto w-full max-w-[760px] -rotate-[1deg] rounded-[24px] border border-white/30 bg-slate-300/30 p-2.5 shadow-[0_28px_80px_-28px_rgba(0,0,0,.75)] backdrop-blur-sm sm:p-3">
      <div className="overflow-hidden rounded-[17px] border border-slate-700 bg-[#071827] shadow-inner">
        <div className="flex min-h-[220px] sm:min-h-[230px] lg:min-h-[235px]">
          <aside className="hidden w-[145px] shrink-0 flex-col border-r border-white/10 bg-[#061522] p-3 sm:flex">
              <div className="mb-4 flex items-center gap-2 text-[11px] font-bold text-white">
              <img src="/rayego-isotipo.png" alt="" className="h-7 w-7 rounded-md bg-white p-0.5" />
              Rayego POS
            </div>
            <nav className="space-y-1.5" aria-label="Vista previa del sistema">
              {modules.map((item) => {
                const Icon = item.icon
                const active = 'active' in item && item.active
                return (
                  <div key={item.label} className={`flex items-center gap-2 rounded-lg px-2 py-2 text-[10px] ${active ? 'bg-emerald-500 font-semibold text-white shadow-lg shadow-emerald-950/40' : 'text-slate-300'}`}>
                    <Icon className="h-3.5 w-3.5" />{item.label}
                  </div>
                )
              })}
            </nav>
          </aside>

          <div className="min-w-0 flex-1 p-2 sm:p-2.5 lg:p-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-white sm:text-base">Resumen del negocio</p>
                <p className="mt-0.5 text-[10px] text-slate-400 sm:text-xs">Todo lo importante, en un solo lugar</p>
              </div>
              <div className="flex items-center gap-2 text-slate-300">
                <Bell className="h-4 w-4" />
                <span className="hidden items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-1 text-[10px] sm:flex">Mi empresa <ChevronDown className="h-3 w-3" /></span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              {[
                { label: 'Ventas de hoy', value: 'S/ 2,450', icon: ShoppingCart, color: 'text-emerald-400', tile: 'bg-emerald-500/15' },
                { label: 'Productos', value: '1,284', icon: Package, color: 'text-sky-400', tile: 'bg-sky-500/15' },
                { label: 'Clientes', value: '386', icon: Users, color: 'text-violet-400', tile: 'bg-violet-500/15' },
              ].map(({ label, value, icon: Icon, color, tile }) => (
                <div key={label} className="rounded-xl border border-white/[0.08] bg-[#102638] p-2 sm:p-2.5">
                  <div className={`mb-1 flex h-6 w-6 items-center justify-center rounded-lg ${tile} ${color}`}><Icon className="h-3.5 w-3.5" /></div>
                  <p className="text-[9px] text-slate-400 sm:text-[10px]">{label}</p>
                  <p className="mt-0.5 text-sm font-bold text-white sm:text-lg">{value}</p>
                </div>
              ))}
            </div>

            <div className="mt-2 grid grid-cols-5 gap-1.5 sm:gap-2">
              <div className="col-span-3 rounded-xl border border-white/[0.08] bg-[#102638] p-2 sm:p-2.5">
                <div className="mb-1 flex items-center justify-between">
                  <div><p className="text-[10px] font-semibold text-white sm:text-xs">Rendimiento de ventas</p><p className="mt-0.5 text-[9px] text-slate-400">{'\u00daltimos 7 d\u00edas'}</p></div>
                  <ArrowUpRight className="h-4 w-4 text-emerald-400" />
                </div>
                <svg viewBox="0 0 420 125" className="h-[42px] w-full sm:h-[50px]" role="img" aria-label="Grafico ilustrativo de ventas">
                  <defs><linearGradient id="sales-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#10b981" stopOpacity=".35"/><stop offset="1" stopColor="#10b981" stopOpacity="0"/></linearGradient></defs>
                  {[25, 55, 85, 115].map((y) => <line key={y} x1="0" x2="420" y1={y} y2={y} stroke="#94a3b8" strokeOpacity=".12" />)}
                  <path d="M4 105 L62 72 L120 82 L178 48 L236 67 L294 31 L352 47 L416 16 L416 125 L4 125 Z" fill="url(#sales-area)" />
                  <path d="M4 105 L62 72 L120 82 L178 48 L236 67 L294 31 L352 47 L416 16" fill="none" stroke="#20d990" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  {[[4,105],[62,72],[120,82],[178,48],[236,67],[294,31],[352,47],[416,16]].map(([cx,cy]) => <circle key={cx} cx={cx} cy={cy} r="3.5" fill="#041421" stroke="#6ee7b7" strokeWidth="2" />)}
                </svg>
              </div>
              <div className="col-span-2 rounded-xl border border-white/[0.08] bg-[#102638] p-2 sm:p-2.5">
                <p className="text-[10px] font-semibold text-white sm:text-xs">Resumen de actividad</p>
                <div className="my-1 flex items-center justify-center">
                  <div className="flex h-[52px] w-[52px] items-center justify-center rounded-full sm:h-[58px] sm:w-[58px]" style={{ background: 'conic-gradient(#10b981 0 36%, #0ea5e9 36% 68%, #8b5cf6 68% 84%, #f59e0b 84% 100%)' }}>
                    <div className="flex h-[40px] w-[40px] flex-col items-center justify-center rounded-full bg-[#102638] text-center"><Activity className="h-3.5 w-3.5 text-emerald-300"/><span className="text-[7px] text-slate-400">En marcha</span></div>
                  </div>
                </div>
                <div className="space-y-1.5 text-[8px] text-slate-300 sm:text-[9px]">
                  <p className="flex justify-between"><span>Ventas</span><span className="text-white">Al dia</span></p>
                  <p className="flex justify-between"><span>Inventario</span><span className="text-white">Actualizado</span></p>
                </div>
              </div>
            </div>

            <div className="mt-3 hidden rounded-xl border border-white/[0.08] bg-[#102638] p-3 sm:mt-4 sm:p-4 2xl:block">
              <div className="mb-2 flex items-center justify-between"><p className="text-[10px] font-semibold text-white sm:text-xs">Actividad reciente</p><span className="text-[9px] text-emerald-300">Ver resumen</span></div>
              <div className="grid grid-cols-4 border-b border-white/10 pb-1.5 text-[8px] text-slate-500 sm:text-[9px]"><span>Operaci&oacute;n</span><span>Detalle</span><span>Estado</span><span className="text-right">Hora</span></div>
              {[['Venta registrada','Comprobante emitido','Completada','10:24'],['Inventario actualizado','Movimiento guardado','Completado','09:47']].map((row) => (
                <div key={row[0]} className="grid grid-cols-4 items-center border-b border-white/[0.06] py-2 text-[8px] text-slate-300 last:border-0 sm:text-[9px]">{row.map((cell, i) => <span key={cell} className={`${i === 2 ? 'text-emerald-300' : ''} ${i === 3 ? 'text-right text-slate-500' : ''}`}>{cell}</span>)}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-[12%] -bottom-3 h-3 rounded-b-[50%] bg-gradient-to-r from-slate-500 via-slate-200 to-slate-500 shadow-lg" />
    </div>
  )
}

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
        <section className="relative hidden min-h-0 flex-col justify-between overflow-hidden bg-[radial-gradient(ellipse_at_12%_0%,rgba(16,185,129,.55),transparent_40%),linear-gradient(135deg,#063b50_0%,#05283c_55%,#00685f_100%)] px-8 py-4 text-white lg:flex lg:px-8 xl:px-10 xl:py-5">
          <div aria-hidden className="pointer-events-none absolute -left-24 -top-36 h-[440px] w-[640px] -rotate-[18deg] rounded-[48%] border-[34px] border-emerald-400/70 shadow-[0_0_60px_rgba(16,185,129,.2)]" />
          <div aria-hidden className="pointer-events-none absolute -left-36 -top-32 h-[480px] w-[680px] -rotate-[18deg] rounded-[48%] border-[16px] border-teal-400/30" />

          <div className="relative z-10 flex items-center gap-3">
            <img src="/rayego-isotipo.png" alt="" className="h-9 w-9 rounded-lg bg-white p-1 shadow-lg" />
            <div className="leading-tight"><p className="text-lg font-extrabold tracking-tight">Rayego <span className="text-emerald-300">POS</span></p></div>
          </div>

          <div className="relative z-10 my-2 flex-1 content-center lg:my-2">
            <ProductPreview />
          </div>

          <div className="relative z-10 grid grid-cols-1 items-end gap-3 xl:grid-cols-[1.08fr_.92fr] xl:gap-4">
            <div>
              <span className="inline-flex rounded-full border border-emerald-300/70 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-[.2em] text-emerald-200">CONTROL INTELIGENTE</span>
              <h1 className="mt-2 text-[30px] font-black leading-[1.02] tracking-tight text-white xl:text-[38px]">Tu negocio,<br/><span className="text-emerald-300">bajo control.</span></h1>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-200 xl:text-sm">Gestiona ventas, inventario y operaciones desde una sola plataforma.</p>
            </div>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 xl:grid-cols-1 xl:gap-y-1.5">
              {features.map(({ icon: Icon, label }) => <li key={label} className="flex items-center gap-2 text-[10px] font-medium text-white/90 xl:text-xs"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-300/20 bg-emerald-400/15 text-emerald-200"><Icon className="h-3.5 w-3.5"/></span>{label}</li>)}
            </ul>
          </div>
        </section>

        <section className="relative flex min-h-dvh items-center justify-center overflow-y-auto rounded-none bg-white px-4 py-7 dark:bg-slate-900 sm:px-8 lg:min-h-0 lg:rounded-l-[42px] lg:px-8 xl:px-14">
          <div className="pointer-events-none absolute right-0 top-0 hidden h-40 w-40 rounded-bl-full bg-emerald-50 dark:bg-emerald-950/40 lg:block" />
          <div className="relative z-10 w-full max-w-[520px]"><Outlet /></div>
          <p className="absolute bottom-4 hidden text-center text-xs text-slate-500 dark:text-slate-400 lg:block">&copy; 2026 Rayego POS &middot; Todos los derechos reservados</p>
        </section>
      </div>
    </main>
  )
}

