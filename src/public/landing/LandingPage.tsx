import { useEffect, useState } from 'react'
import {
  BarChart3,
  Boxes,
  Building2,
  CreditCard,
  MessageCircle,
  PackageCheck,
  Settings,
  ShoppingCart,
  Truck,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { paths } from '@/routes/paths'
import { useAuth } from '@/hooks/useAuth'
import { apiRequest } from '@/services/apiClient'
import { Reveal } from '@/public/components/Reveal'
import { HeroIllustration, IllustrationChart, IllustrationCloud, IllustrationLightning } from '@/public/landing/illustrations'

const benefits = [
  { title: 'Ventas y cobros', description: 'Registra ventas con un flujo ágil y medios de pago claros.', icon: ShoppingCart },
  { title: 'Productos e inventario', description: 'Organiza tu catálogo, precios y existencias desde un solo lugar.', icon: Boxes },
  { title: 'Compras y proveedores', description: 'Da seguimiento a tus compras, pagos y recepción de productos.', icon: Truck },
  { title: 'Caja y sucursales', description: 'Controla turnos, movimientos y operación por sucursal.', icon: CreditCard },
  { title: 'Clientes y crédito', description: 'Consulta la información e historial comercial de tus clientes.', icon: Users },
  { title: 'Reportes operativos', description: 'Revisa resultados por fecha, usuario, caja y sucursal.', icon: BarChart3 },
] as const

const modules = [
  { label: 'Ventas', description: 'Carrito, cobros y comprobantes', icon: ShoppingCart },
  { label: 'Productos', description: 'Catálogo, presentaciones y precios', icon: Boxes },
  { label: 'Inventario', description: 'Existencias y movimientos', icon: PackageCheck },
  { label: 'Compras', description: 'Órdenes, pagos y recepción', icon: Truck },
  { label: 'Clientes', description: 'Historial y crédito', icon: Users },
  { label: 'Proveedores', description: 'Contactos y abastecimiento', icon: Building2 },
  { label: 'Caja', description: 'Turnos, ingresos y arqueos', icon: CreditCard },
  { label: 'Reportes', description: 'Resultados por período y operación', icon: BarChart3 },
  { label: 'Configuración', description: 'Empresa, sucursales y preferencias', icon: Settings },
] as const

const onboardingSteps = [
  { title: 'Registra tu negocio', description: 'Completa los datos de tu empresa y su actividad.', Illustration: IllustrationCloud },
  { title: 'Configura tus sucursales', description: 'Organiza dónde trabaja cada equipo y caja.', Illustration: IllustrationChart },
  { title: 'Prepara tus productos', description: 'Crea tu catálogo y registra las existencias iniciales.', Illustration: IllustrationCloud },
  { title: 'Empieza a operar', description: 'Registra ventas y consulta los resultados.', Illustration: IllustrationLightning },
] as const

export function LandingPage() {
  const [supportWhatsApp, setSupportWhatsApp] = useState('')
  const { session, isBootstrapping } = useAuth()
  const sessionActionLabel = !isBootstrapping && session ? 'Volver al sistema' : 'Iniciar sesión'
  const sessionActionPath = !isBootstrapping && session ? paths.dashboard : paths.login

  useEffect(() => {
    let active = true
    void apiRequest<{ whatsapp: string }>('/api/auth/support-contact', {
      skipAuth: true,
      skipRefresh: true,
    }).then((contact) => {
      if (active) setSupportWhatsApp(contact.whatsapp.replace(/\D/g, ''))
    }).catch(() => {
      if (active) setSupportWhatsApp('')
    })
    return () => { active = false }
  }, [])

  return (
    <div className="space-y-16 sm:space-y-20">
      {supportWhatsApp ? (
        <a
          href={`https://wa.me/${supportWhatsApp}?text=${encodeURIComponent('Hola, quisiera información sobre Rayego POS.')}`}
          target="_blank"
          rel="noreferrer"
          aria-label="Contactar a Rayego POS por WhatsApp"
          className="fixed bottom-5 right-5 z-50 inline-flex min-h-12 items-center gap-2 rounded-full border border-emerald-700 bg-emerald-700 px-5 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
        >
          <MessageCircle aria-hidden className="h-5 w-5" />
          Contactar por WhatsApp
        </a>
      ) : null}
      <section className="relative isolate overflow-hidden rounded-3xl border bg-card shadow-softSm">
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-[rgba(26,75,110,0.12)] blur-3xl" />
          <div className="absolute -bottom-28 -right-24 h-96 w-96 rounded-full bg-[rgba(82,183,136,0.14)] blur-3xl" />
        </div>

        <div className="relative grid gap-8 p-6 sm:p-8 md:grid-cols-[1.05fr_0.95fr] md:items-center md:gap-10 md:p-12">
          <Reveal>
            <div className="space-y-6">
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline" className="rounded-full px-3 py-1">Punto de venta y gestión comercial</Badge>
                <Badge variant="success" className="rounded-full px-3 py-1">Para negocios que venden productos</Badge>
              </div>

              <div className="space-y-4">
                <h1 className="text-display">Vende, controla y crece.</h1>
                <p className="text-body-lg max-w-2xl text-muted-foreground">
                  Gestiona ventas, productos, compras, clientes y caja desde una plataforma clara, preparada para acompañar el crecimiento de tu negocio.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Button asChild size="lg" variant="outline">
                  <Link to={sessionActionPath}>{sessionActionLabel}</Link>
                </Button>
                {supportWhatsApp ? (
                  <Button asChild size="lg" className="border border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800">
                    <a
                      href={`https://wa.me/${supportWhatsApp}?text=${encodeURIComponent('Hola, quisiera información sobre Rayego POS.')}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <MessageCircle aria-hidden className="h-4 w-4" />
                      Contactar por WhatsApp
                    </a>
                  </Button>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
                {['Ventas y cobros', 'Productos e inventario', 'Compras y proveedores', 'Una o varias sucursales'].map((item) => (
                  <span key={item} className="rounded-full bg-muted px-3 py-1">{item}</span>
                ))}
              </div>
            </div>
          </Reveal>

          <Reveal delayMs={120}>
            <div className="relative mx-auto w-full max-w-[620px]">
              <div aria-hidden className="absolute -inset-2 rounded-3xl bg-[linear-gradient(135deg,rgba(26,75,110,0.24),rgba(82,183,136,0.18))] blur-2xl" />
              <div className="relative rounded-3xl border bg-background/60 p-3 shadow-soft sm:p-4">
                <div className="aspect-[16/11] overflow-hidden rounded-2xl bg-background">
                  <HeroIllustration className="h-full w-full" />
                </div>
                <div className="mt-3 grid gap-2 sm:mt-4 sm:grid-cols-3 sm:gap-3">
                  <Card className="border-transparent bg-muted/60 p-3">
                    <div className="text-xs font-medium text-foreground">Ventas</div>
                    <div className="text-xs text-muted-foreground">cobros organizados</div>
                  </Card>
                  <Card className="border-transparent bg-muted/60 p-3">
                    <div className="text-xs font-medium text-foreground">Productos</div>
                    <div className="text-xs text-muted-foreground">precios y existencias</div>
                  </Card>
                  <Card className="border-transparent bg-muted/60 p-3">
                    <div className="text-xs font-medium text-foreground">Sucursales</div>
                    <div className="text-xs text-muted-foreground">operación organizada</div>
                  </Card>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="space-y-8">
        <Reveal>
          <div className="max-w-2xl space-y-2">
            <h2 className="text-h2">Lo esencial de tu operación, conectado</h2>
            <p className="text-body text-muted-foreground">Mantén las tareas diarias organizadas y consulta la información que necesitas para decidir.</p>
          </div>
        </Reveal>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {benefits.map(({ title, description, icon: Icon }, index) => (
            <Reveal key={title} delayMs={60 + index * 50}>
              <Card className="group h-full rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-soft sm:p-6">
                <div className="flex items-start gap-4">
                  <div className="rounded-2xl bg-muted p-3 text-primary"><Icon className="h-6 w-6" /></div>
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-foreground">{title}</h3>
                    <p className="text-sm text-muted-foreground">{description}</p>
                  </div>
                </div>
              </Card>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="space-y-8">
        <Reveal>
          <div className="space-y-2">
            <h2 className="text-h2">Módulos para tu operación</h2>
            <p className="text-body max-w-2xl text-muted-foreground">Accede a las tareas diarias de venta, abastecimiento, caja y seguimiento del negocio.</p>
          </div>
        </Reveal>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {modules.map(({ label, description, icon: Icon }, index) => (
            <Reveal key={label} delayMs={50 + index * 35}>
              <Card className="group h-full rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-soft sm:p-6">
                <div className="flex items-start gap-4">
                  <div className="rounded-2xl bg-muted p-3 text-primary"><Icon className="h-5 w-5" /></div>
                  <div className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-foreground">{label}</h3>
                    <p className="text-sm text-muted-foreground">{description}</p>
                  </div>
                </div>
              </Card>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="space-y-8">
        <Reveal>
          <div className="space-y-2">
            <h2 className="text-h2">Empieza paso a paso</h2>
            <p className="text-body max-w-2xl text-muted-foreground">Configura lo esencial y adapta Rayego POS a la forma de trabajar de tu negocio.</p>
          </div>
        </Reveal>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {onboardingSteps.map(({ title, description, Illustration }, index) => (
            <Reveal key={title} delayMs={60 + index * 50}>
              <Card className="h-full rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-soft sm:p-6">
                <div className="flex items-start gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{index + 1}</div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <h3 className="text-sm font-semibold text-foreground">{title}</h3>
                    <p className="text-sm text-muted-foreground">{description}</p>
                  </div>
                  <div className="rounded-2xl bg-muted p-2 text-primary"><Illustration className="h-8 w-8" /></div>
                </div>
              </Card>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="relative overflow-hidden rounded-3xl bg-primary p-6 text-primary-foreground shadow-softSm dark:border dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:p-10">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-24 h-96 w-96 rounded-full bg-white/10 blur-3xl" />
        <Reveal className="relative">
          <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center md:gap-8">
            <div className="max-w-xl space-y-2">
              <h2 className="text-h2 text-primary-foreground dark:text-slate-100">Lleva tu negocio a un solo lugar</h2>
              <p className="text-body text-primary-foreground/80 dark:text-slate-300">Crea tu empresa, configura tu operación y empieza a gestionar ventas, productos y caja con Rayego POS.</p>
            </div>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Button asChild size="lg" variant="outline" className="border-white/30 bg-white/10 text-white hover:bg-white/20 dark:border-white/20 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10">
                <Link to={sessionActionPath}>{sessionActionLabel}</Link>
              </Button>
            </div>
          </div>
        </Reveal>
      </section>
    </div>
  )
}
