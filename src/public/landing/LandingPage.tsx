import { useEffect, useState } from 'react'
import {
  ArrowDown,
  BarChart3,
  Boxes,
  Building2,
  CreditCard,
  Check,
  MessageCircle,
  Monitor,
  PackageCheck,
  Printer,
  Settings,
  ShoppingCart,
  Truck,
  Tablet,
  Wifi,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { paths } from '@/routes/paths'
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

type PublicSubscriptionPlan = {
  nombre: string
  descripcion: string | null
  precioMensual: number
  maxSucursales: number
  maxUsuarios: number
  maxCajas: number
  precioSucursalAdicional: number
}

const planCurrency = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' })

export function LandingPage() {
  const [supportWhatsApp, setSupportWhatsApp] = useState('')
  const [plans, setPlans] = useState<PublicSubscriptionPlan[] | null>(null)
  const [plansUnavailable, setPlansUnavailable] = useState(false)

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

  useEffect(() => {
    let active = true
    void apiRequest<PublicSubscriptionPlan[]>('/api/auth/subscription-plans', {
      skipAuth: true,
      skipRefresh: true,
    }).then((publishedPlans) => {
      if (active) setPlans(publishedPlans)
    }).catch(() => {
      if (active) setPlansUnavailable(true)
    })
    return () => { active = false }
  }, [])

  const planWhatsAppUrl = (planName: string) => supportWhatsApp
    ? `https://wa.me/${supportWhatsApp}?text=${encodeURIComponent(`Hola, quisiera información sobre el plan ${planName} de Rayego POS.`)}`
    : undefined

  return (
    <div className="space-y-14 sm:space-y-16 lg:space-y-20">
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
      <section className="relative isolate overflow-hidden rounded-3xl border border-primary/15 bg-gradient-to-br from-card via-card to-emerald-500/[0.07] shadow-softSm">
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -left-28 -top-32 h-96 w-96 rounded-full bg-primary/[0.10] blur-3xl" />
          <div className="absolute -bottom-36 -right-28 h-[28rem] w-[28rem] rounded-full bg-emerald-400/[0.12] blur-3xl" />
          <div className="absolute inset-0 bg-[radial-gradient(hsl(var(--primary)/0.09)_1px,transparent_1px)] [background-size:22px_22px] opacity-30 [mask-image:linear-gradient(to_bottom,black,transparent_70%)]" />
        </div>

        <div className="relative grid gap-8 p-6 sm:p-9 md:grid-cols-[1.05fr_0.95fr] md:items-center md:gap-10 md:p-12 lg:p-14">
          <Reveal>
            <div className="space-y-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/15 bg-background/70 px-3 py-1.5 text-xs font-semibold text-muted-foreground shadow-sm backdrop-blur">
                <span aria-hidden className="h-2 w-2 rounded-full bg-emerald-500" />
                Gestión comercial para negocios que venden productos
              </div>

              <div className="space-y-5">
                <h1 className="text-display max-w-2xl tracking-tight">
                  Vende, controla y{' '}
                  <span className="bg-gradient-to-r from-primary via-emerald-600 to-emerald-500 bg-clip-text text-transparent">crece.</span>
                </h1>
                <p className="text-body-lg max-w-xl text-muted-foreground">
                  Gestiona ventas, productos, compras, clientes y caja desde una plataforma clara, preparada para acompañar el crecimiento de tu negocio.
                </p>
              </div>

              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
                <Button asChild size="lg" variant="outline">
                  <Link to={paths.login}>Iniciar sesión</Link>
                </Button>
                <Button asChild size="lg" className="border border-emerald-700 bg-emerald-700 text-white shadow-lg shadow-emerald-900/15 transition-all hover:-translate-y-0.5 hover:bg-emerald-800 hover:shadow-xl">
                  <a href="#planes">
                    Ver planes
                    <ArrowDown aria-hidden className="h-4 w-4" />
                  </a>
                </Button>
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
                {['Ventas y cobros', 'Productos e inventario', 'Compras y proveedores', 'Una o varias sucursales'].map((item) => (
                  <span key={item} className="inline-flex items-center gap-2">
                    <Check aria-hidden className="h-4 w-4 text-emerald-600" />{item}
                  </span>
                ))}
              </div>
            </div>
          </Reveal>

          <Reveal delayMs={120}>
            <div className="relative mx-auto w-full max-w-[620px]">
              <div aria-hidden className="absolute -inset-2 rounded-3xl bg-[linear-gradient(135deg,rgba(26,75,110,0.24),rgba(82,183,136,0.18))] blur-2xl" />
              <div className="relative rounded-3xl border border-border/70 bg-background/75 p-2.5 shadow-xl shadow-primary/10 backdrop-blur sm:p-4">
                <div className="aspect-[16/11] overflow-hidden rounded-2xl bg-background/80">
                  <HeroIllustration className="h-full w-full" />
                </div>
                <div className="mt-3 grid gap-2 sm:mt-4 sm:grid-cols-3 sm:gap-3">
                  <Card className="border-border/50 bg-card/80 p-3 shadow-sm">
                    <div className="text-xs font-medium text-foreground">Ventas</div>
                    <div className="text-xs text-muted-foreground">cobros organizados</div>
                  </Card>
                  <Card className="border-border/50 bg-card/80 p-3 shadow-sm">
                    <div className="text-xs font-medium text-foreground">Productos</div>
                    <div className="text-xs text-muted-foreground">precios y existencias</div>
                  </Card>
                  <Card className="border-border/50 bg-card/80 p-3 shadow-sm">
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
              <Card className="group h-full rounded-2xl border-border/60 bg-card/70 p-5 shadow-none transition-all duration-200 hover:-translate-y-1 hover:border-primary/25 hover:bg-card hover:shadow-soft sm:p-6">
                <div className="flex items-start gap-4">
                  <div className="rounded-2xl bg-primary/10 p-3 text-primary transition-colors group-hover:bg-primary/15"><Icon className="h-6 w-6" /></div>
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

      <section id="planes" className="scroll-mt-24 space-y-8">
        <Reveal>
          <div className="space-y-2">
            <h2 className="text-h2">Planes para tu operación</h2>
            <p className="text-body max-w-2xl text-muted-foreground">Compara los límites incluidos y elige el tamaño que se ajuste a tu negocio. La información se actualiza desde los planes publicados en Rayego POS.</p>
          </div>
        </Reveal>

        {plans === null && !plansUnavailable ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Cargando planes">
            {[0, 1, 2].map((item) => <div key={item} className="h-64 animate-pulse rounded-2xl border bg-muted/50" />)}
          </div>
        ) : plansUnavailable ? (
          <Card className="p-6 text-sm text-muted-foreground">No pudimos cargar los planes en este momento. Inténtalo de nuevo más tarde o contacta a soporte.</Card>
        ) : plans?.length ? (
          <div className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
            {plans.map((plan, index) => {
              const whatsappUrl = planWhatsAppUrl(plan.nombre)
              return (
                <Reveal key={`${plan.nombre}-${index}`} delayMs={50 + index * 45}>
                  <Card className="flex h-full flex-col rounded-2xl border-border/60 bg-card/75 p-5 shadow-none transition-all duration-200 hover:-translate-y-1 hover:border-primary/25 hover:bg-card hover:shadow-soft sm:p-6">
                    <div className="space-y-2">
                      <h3 className="text-xl font-semibold text-foreground">{plan.nombre}</h3>
                      {plan.descripcion ? <p className="min-h-10 text-sm text-muted-foreground">{plan.descripcion}</p> : null}
                    </div>
                    <p className="mt-5 flex items-baseline gap-1 text-3xl font-bold text-foreground">
                      {planCurrency.format(plan.precioMensual)}
                      <span className="text-sm font-normal text-muted-foreground">/ mes</span>
                    </p>
                    <ul className="my-6 flex-1 space-y-3 text-sm text-muted-foreground">
                      <li className="flex items-start gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />Hasta {plan.maxSucursales} {plan.maxSucursales === 1 ? 'sucursal' : 'sucursales'}</li>
                      <li className="flex items-start gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />Hasta {plan.maxUsuarios} {plan.maxUsuarios === 1 ? 'usuario' : 'usuarios'}</li>
                      <li className="flex items-start gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />Hasta {plan.maxCajas} {plan.maxCajas === 1 ? 'caja' : 'cajas'}</li>
                      {plan.precioSucursalAdicional > 0 ? <li className="border-t pt-3">Sucursal adicional: {planCurrency.format(plan.precioSucursalAdicional)} / mes</li> : null}
                    </ul>
                    {whatsappUrl ? (
                      <Button asChild className="w-full border border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800">
                        <a href={whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle aria-hidden className="h-4 w-4" />Consultar este plan</a>
                      </Button>
                    ) : null}
                  </Card>
                </Reveal>
              )
            })}
          </div>
        ) : (
          <Card className="p-6 text-sm text-muted-foreground">Los planes estarán disponibles próximamente. Consulta a soporte para conocer las opciones.</Card>
        )}
        <p className="text-xs text-muted-foreground">Los límites y precios mostrados corresponden a los planes activos publicados. La asignación final se confirma con Rayego POS.</p>
      </section>

      <section className="space-y-8">
        <Reveal>
          <div className="space-y-2">
            <h2 className="text-h2">¿Qué necesitas para usar Rayego POS?</h2>
            <p className="text-body max-w-2xl text-muted-foreground">Rayego POS funciona en línea desde el navegador. No necesitas instalar ni administrar un servidor propio.</p>
          </div>
        </Reveal>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { title: 'Computadora', text: 'Como referencia, usa una PC actual con pantalla desde 1366 × 768 y al menos 4 GB de RAM; 8 GB brindan más comodidad.', Icon: Monitor },
            { title: 'Tablet', text: 'También puedes operar desde una tablet moderna de 10 pulgadas o más, preferentemente en posición horizontal.', Icon: Tablet },
            { title: 'Internet y navegador', text: 'Necesitas conexión a internet estable y un navegador actualizado, como Chrome, Edge o Brave.', Icon: Wifi },
            { title: 'Periféricos opcionales', text: 'Puedes añadir una impresora térmica de 80 mm o un lector USB de códigos de barras si tu operación los requiere.', Icon: Printer },
          ].map(({ title, text, Icon }, index) => (
            <Reveal key={title} delayMs={50 + index * 35}>
              <Card className="h-full rounded-2xl border-border/60 bg-card/70 p-5 shadow-none transition-all duration-200 hover:-translate-y-1 hover:border-primary/25 hover:bg-card hover:shadow-soft">
                <div className="mb-3 inline-flex rounded-xl bg-primary/10 p-3 text-primary"><Icon aria-hidden className="h-5 w-5" /></div>
                <h3 className="font-semibold text-foreground">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{text}</p>
              </Card>
            </Reveal>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Son referencias para una experiencia cómoda, no requisitos que bloqueen el acceso. El rendimiento puede variar según el equipo, la conexión y las aplicaciones abiertas.</p>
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
              <Card className="group h-full rounded-2xl border-border/60 bg-card/70 p-5 shadow-none transition-all duration-200 hover:-translate-y-1 hover:border-primary/25 hover:bg-card hover:shadow-soft sm:p-6">
                <div className="flex items-start gap-4">
                  <div className="rounded-2xl bg-primary/10 p-3 text-primary transition-colors group-hover:bg-primary/15"><Icon className="h-5 w-5" /></div>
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
              <Card className="h-full rounded-2xl border-border/60 bg-card/70 p-5 shadow-none transition-all duration-200 hover:-translate-y-1 hover:border-primary/25 hover:bg-card hover:shadow-soft sm:p-6">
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

      <section className="relative isolate overflow-hidden rounded-3xl bg-[linear-gradient(115deg,#174b6d,#08765f)] p-6 text-white shadow-softSm sm:p-10">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-24 h-96 w-96 rounded-full bg-white/10 blur-3xl" />
        <Reveal className="relative">
          <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center md:gap-8">
            <div className="max-w-xl space-y-2">
              <h2 className="text-h2 text-white">Lleva tu negocio a un solo lugar</h2>
              <p className="text-body text-white/80">Organiza las tareas de tu negocio y gestiona ventas, productos y caja desde Rayego POS.</p>
            </div>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Button asChild size="lg" variant="outline" className="border-white/40 bg-white/10 text-white hover:border-white/60 hover:bg-white/20">
                <Link to={paths.login}>Iniciar sesión</Link>
              </Button>
            </div>
          </div>
        </Reveal>
      </section>
    </div>
  )
}
