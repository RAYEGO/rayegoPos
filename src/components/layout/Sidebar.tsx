import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppLogo } from '@/components/brand/AppLogo'
import { buildNavItems } from '@/config/navigation'
import type { NavItem } from '@/config/navigation'
import { useAuth } from '@/hooks/useAuth'
import { cn } from '@/lib/utils'
import {
  Dialog,
  DialogContent,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MoreHorizontal } from 'lucide-react'

type SidebarProps = {
  isPinned?: boolean
  isMobileOpen?: boolean
  onMobileOpenChange?: (open: boolean) => void
}

function computeSplit(
  items: NavItem[],
  availableHeight: number,
  itemHeight: number,
  gapHeight: number,
): { mainItems: NavItem[]; moreItems: NavItem[] } {
  if (availableHeight <= 0 || itemHeight <= 0) {
    return { mainItems: [], moreItems: items }
  }

  const total = items.length
  if (total === 0) {
    return { mainItems: [], moreItems: [] }
  }

  const heightForCount = (count: number) =>
    count <= 0 ? 0 : count * itemHeight + Math.max(0, count - 1) * gapHeight

  const moreEntryHeight = itemHeight + gapHeight
  const availableAfterMore = availableHeight - moreEntryHeight

  if (availableAfterMore <= 0) {
    return { mainItems: [], moreItems: items }
  }

  if (heightForCount(total) + moreEntryHeight <= availableHeight) {
    return { mainItems: items, moreItems: [] }
  }

  let fitWithMore = 0
  for (let k = total - 1; k >= 0; k--) {
    if (heightForCount(k) <= availableAfterMore) {
      fitWithMore = k
      break
    }
  }

  if (fitWithMore <= 0) {
    return { mainItems: [], moreItems: items }
  }

  const mainCount = Math.max(0, Math.min(total, fitWithMore))
  return {
    mainItems: items.slice(0, mainCount),
    moreItems: items.slice(mainCount),
  }
}

function SidebarNavigation({ onNavigate }: { onNavigate?: () => void }) {
  const { session } = useAuth()
  const navigate = useNavigate()
  const visibleNavItems = useMemo(() => buildNavItems(session), [session])

  const navContainerRef = useRef<HTMLDivElement | null>(null)
  const measureRowRef = useRef<HTMLDivElement | null>(null)
  const [availableHeight, setAvailableHeight] = useState(0)
  const [itemHeight, setItemHeight] = useState(44)
  const [gapHeight, setGapHeight] = useState(4)

  const recalc = useCallback(() => {
    if (navContainerRef.current) {
      const h = navContainerRef.current.clientHeight
      if (h > 0) setAvailableHeight(h)
    }
    if (measureRowRef.current) {
      const style = window.getComputedStyle(measureRowRef.current)
      const parent = measureRowRef.current.parentElement
      let rowH = measureRowRef.current.getBoundingClientRect().height
      if (!(rowH > 0)) {
        rowH = 44
      }
      setItemHeight(rowH)

      let gap = 4
      if (parent) {
        const parentStyle = window.getComputedStyle(parent)
        const rawGap = parentStyle.rowGap ?? parentStyle.gap ?? '0px'
        const parsed = Number.parseFloat(rawGap)
        if (Number.isFinite(parsed) && parsed >= 0) {
          gap = parsed
        }
      }
      const marginTop = Number.parseFloat(style.marginTop)
      const marginBottom = Number.parseFloat(style.marginBottom)
      if (Number.isFinite(marginTop) && marginTop > 0) gap = Math.max(gap, marginTop)
      if (Number.isFinite(marginBottom) && marginBottom > 0) gap = Math.max(gap, marginBottom)
      setGapHeight(gap)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return

    let rafId = 0
    const schedule = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(() => {
        rafId = 0
        recalc()
      })
    }

    schedule()
    const secondPass = window.setTimeout(schedule, 50)

    window.addEventListener('resize', schedule)
    window.addEventListener('orientationchange', schedule)

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && navContainerRef.current) {
      ro = new ResizeObserver(schedule)
      ro.observe(navContainerRef.current)
    }

    let measureRo: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && measureRowRef.current) {
      measureRo = new ResizeObserver(schedule)
      measureRo.observe(measureRowRef.current)
    }

    return () => {
      window.clearTimeout(secondPass)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('orientationchange', schedule)
      if (rafId) window.cancelAnimationFrame(rafId)
      ro?.disconnect()
      measureRo?.disconnect()
    }
  }, [recalc])

  const { mainItems, moreItems } = useMemo(
    () => computeSplit(visibleNavItems, availableHeight, itemHeight, gapHeight),
    [visibleNavItems, availableHeight, itemHeight, gapHeight],
  )

  const { pathname } = useLocation()

  function normalizePath(p: string) {
    let s = p.trim()
    while (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1)
    return s
  }

  function isModuleActive(itemHref: string, currentPathname: string) {
    const href = normalizePath(itemHref)
    const curr = normalizePath(currentPathname)
    const isDashboard =
      href === '/app' || href === '/dashboard' || href === '' || href === '/'
    if (isDashboard) {
      return (
        curr === href ||
        curr === '/app' ||
        curr === '/dashboard' ||
        curr === '' ||
        curr === '/'
      )
    }
    return curr === href || curr.startsWith(href + '/')
  }

  const navLinkBaseClass =
    'flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition-all duration-150 min-h-[44px] w-full text-left border-l-4 border-transparent'

  function getNavLinkClass(
    isActive: boolean,
    options?: { isHighlighted?: boolean },
  ) {
    const isHighlighted = options?.isHighlighted === true
    if (isActive) {
      return cn(
        navLinkBaseClass,
        'bg-secondary/15 border-secondary text-primary-foreground font-medium shadow-softSm dark:bg-emerald-400/15 dark:text-emerald-100',
      )
    }
    if (isHighlighted) {
      return cn(
        navLinkBaseClass,
        'bg-secondary/10 border-secondary/80 text-primary-foreground font-semibold hover:bg-secondary/15 dark:bg-emerald-400/10 dark:text-slate-100 dark:hover:bg-emerald-400/15',
      )
    }
    return cn(
      navLinkBaseClass,
      'text-primary-foreground/85 hover:bg-secondary/8 hover:text-primary-foreground dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-white',
    )
  }

  return (
    <>
      <div className="px-4 py-5 shrink-0">
        <AppLogo variant="sidebar" />
      </div>

      <nav ref={navContainerRef} className="flex-1 min-h-0 overflow-hidden px-4 pb-0">
        <div className="h-full overflow-hidden">
          <div className="space-y-1 relative">
            {visibleNavItems.length > 0 && (
              <div
                ref={measureRowRef}
                aria-hidden="true"
                className="absolute left-0 top-0 w-full pointer-events-none invisible"
              >
                <div className={cn(
                  'flex items-center gap-3 rounded-md px-3 py-3 text-sm min-h-[44px] w-full text-left',
                      'text-primary-foreground/80 dark:text-slate-200',
                )}>
                  <MoreHorizontal className="h-4 w-4 shrink-0" />
                  <span className="truncate">&nbsp;</span>
                </div>
              </div>
            )}

            {mainItems.map((item) => {
              const isHighlighted =
                item.label.includes('⚡') || /venta\s*rápida/i.test(item.label)
              const active = isModuleActive(item.href, pathname)
              return (
                <NavLink
                  key={item.href}
                  to={item.href}
                  className={getNavLinkClass(active, { isHighlighted })}
                  onClick={onNavigate}
                >
                  <item.icon className={cn('h-[18px] w-[18px] shrink-0', isHighlighted && 'text-secondary')} />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              )
            })}

            {moreItems.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      navLinkBaseClass,
                      'text-primary-foreground/80 hover:bg-secondary/8 hover:text-primary-foreground dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-white',
                    )}
                  >
                    <MoreHorizontal className="h-4 w-4 shrink-0" />
                    <span className="truncate">Más</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  side="bottom"
                  align="start"
                  sideOffset={4}
                  className={cn(
                    'min-w-[220px] max-w-[260px]',
                    'bg-primary border-primary-foreground/10',
                    'text-primary-foreground shadow-soft dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100',
                  )}
                >
                  <DropdownMenuGroup>
                    {moreItems.map((item) => {
                      const isHighlighted =
                        item.label.includes('⚡') || /venta\s*rápida/i.test(item.label)
                      const active = isModuleActive(item.href, pathname)
                      return (
                        <DropdownMenuItem
                          key={item.href}
                          onClick={() => {
                            navigate(item.href)
                            onNavigate?.()
                          }}
                          className={cn(
                            'gap-3 min-h-[44px] px-3 py-2 rounded-lg mb-1',
                            active
                              ? 'bg-secondary/15 border-l-4 border-secondary text-primary-foreground font-medium shadow-softSm dark:bg-emerald-400/15 dark:text-emerald-100'
                              : isHighlighted
                                ? 'bg-secondary/15 text-primary-foreground font-semibold hover:bg-secondary/20 focus:bg-secondary/20 dark:bg-emerald-400/10 dark:text-slate-100 dark:hover:bg-emerald-400/15 dark:focus:bg-emerald-400/15'
                                : 'text-primary-foreground/90 hover:bg-secondary/8 hover:text-primary-foreground focus:bg-secondary/8 focus:text-primary-foreground dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-white dark:focus:bg-white/10 dark:focus:text-white',
                          )}
                        >
                          <item.icon
                            className={cn(
                              'h-[18px] w-[18px] shrink-0',
                              isHighlighted && 'text-secondary',
                            )}
                          />
                          <span className="truncate">{item.label}</span>
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>
      </nav>

      <div className="border-t border-primary-foreground/10 px-4 py-4 shrink-0 dark:border-white/10">
        <div className="text-[11px] leading-tight text-primary-foreground/70 dark:text-slate-300">
          Rayego POS v1.0
        </div>
        <div className="mt-0.5 text-[10px] leading-tight text-primary-foreground/50 dark:text-slate-400">
          Sistema de gestión farmacéutica
        </div>
      </div>
    </>
  )
}

export function Sidebar({
  isPinned = false,
  isMobileOpen = false,
  onMobileOpenChange,
}: SidebarProps) {
  return (
    <>
      <aside
        className={`sticky top-0 left-0 h-dvh w-[280px] shrink-0 border-r bg-primary text-primary-foreground dark:bg-slate-950 dark:text-slate-100 dark:border-slate-800 ${
          isPinned ? 'block' : 'hidden'
        }`}
      >
        <div className="flex h-full flex-col">
          <SidebarNavigation />
        </div>
      </aside>

      <Dialog open={isMobileOpen && !isPinned} onOpenChange={onMobileOpenChange}>
        <DialogContent
          className={`left-0 top-0 h-dvh max-h-none w-[280px] max-w-[85vw] translate-x-0 translate-y-0 gap-0 rounded-none border-0 border-r bg-primary p-0 text-primary-foreground shadow-soft dark:bg-slate-950 dark:text-slate-100 dark:border-slate-800 ${
            isPinned ? 'hidden' : ''
          }`}
        >
          <div className="flex h-full flex-col">
            <SidebarNavigation onNavigate={() => onMobileOpenChange?.(false)} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
