import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar } from '@/components/layout/Sidebar'
import { Topbar } from '@/components/layout/Topbar'

function hasMinimumDesktopResolution() {
  if (typeof window === 'undefined') return false

  const scale = window.devicePixelRatio || 1
  const physicalWidth = Math.round(window.screen.width * scale)
  const physicalHeight = Math.round(window.screen.height * scale)
  const hasFinePointer = window.matchMedia('(pointer: fine)').matches

  // iPad/tablet emulation can multiply CSS dimensions by DPR; keep its menu
  // collapsible even when the resulting physical-pixel estimate looks large.
  return physicalWidth >= 1366 && physicalHeight >= 768 && hasFinePointer
}

export function AppLayout() {
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false)
  const [isSidebarPinned, setIsSidebarPinned] = useState(hasMinimumDesktopResolution)

  useEffect(() => {
    const updateSidebarMode = () => setIsSidebarPinned(hasMinimumDesktopResolution())

    window.addEventListener('resize', updateSidebarMode)
    window.addEventListener('orientationchange', updateSidebarMode)
    return () => {
      window.removeEventListener('resize', updateSidebarMode)
      window.removeEventListener('orientationchange', updateSidebarMode)
    }
  }, [])

  return (
    <div className="min-h-dvh bg-background">
      <div className="flex min-h-dvh">
        <Sidebar
          isPinned={isSidebarPinned}
          isMobileOpen={isMobileSidebarOpen}
          onMobileOpenChange={setIsMobileSidebarOpen}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar
            isSidebarPinned={isSidebarPinned}
            onOpenNavigation={() => setIsMobileSidebarOpen(true)}
          />
          <main className="min-w-0 flex-1 p-4 sm:p-6">
            <div className="mx-auto w-full max-w-[1400px]">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </div>
  )
}
