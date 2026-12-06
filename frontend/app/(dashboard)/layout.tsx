'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from '@/components/ui/sheet'
import {
  LayoutDashboard,
  Plus,
  FolderOpen,
  BarChart3,
  Users,
  UsersRound,
  ScrollText,
  Settings,
  Menu,
  LogOut,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { useAuth } from '@/lib/auth-context'
import type { OrgProfile } from '@/lib/api'
import { Spinner } from '@/components/ui/spinner'
import { NotificationBell } from '@/components/notification-bell'
import { ThemeSwitcher } from '@/components/theme-switcher'

const navGroups = [
  {
    label: 'Hiring',
    items: [
      { icon: LayoutDashboard, label: 'Overview', href: '/dashboard' },
      { icon: Plus, label: 'Create Drive', href: '/dashboard/drives/new' },
      { icon: FolderOpen, label: 'All Drives', href: '/dashboard/drives' },
      { icon: Users, label: 'Candidates', href: '/dashboard/applicants' },
    ],
  },
  {
    label: 'Insights',
    items: [
      { icon: BarChart3, label: 'Analytics', href: '/dashboard/analytics' },
      { icon: ScrollText, label: 'Activity', href: '/dashboard/audit' },
    ],
  },
  {
    label: 'Organisation',
    items: [
      { icon: UsersRound, label: 'Team', href: '/dashboard/team' },
      { icon: Settings, label: 'Settings', href: '/dashboard/settings' },
    ],
  },
]
const navItems = navGroups.flatMap((g) => g.items)

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const { user, isLoading, error, logout, switchOrganisation } = useAuth()
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [isMobileOpen, setIsMobileOpen] = useState(false)

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Spinner className="h-8 w-8 text-link" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 text-center">
        <p className="text-sm text-muted-foreground">We couldn&apos;t reach the server.</p>
        <Button variant="outline" onClick={() => window.location.reload()}>Try again</Button>
      </div>
    )
  }

  if (!user) return null

  // The longest matching href wins, so /dashboard/drives/new lights
  // "Create Drive", not "All Drives".
  const activeHref = navItems
    .filter((i) => pathname === i.href || pathname.startsWith(i.href + '/'))
    .sort((x, y) => y.href.length - x.href.length)[0]?.href

  const renderNav = (mobile = false) => {
    const compact = isCollapsed && !mobile
    return (
    <div className="flex flex-col h-full bg-sidebar">
      <div className={cn(
        "flex items-center px-5 h-16",
        compact && "justify-center px-3"
      )}>
        <Link href="/dashboard" className="text-base font-semibold tracking-tight text-foreground">
          {compact ? <span className="text-link">R.</span> : <>RECRUIT<span className="text-link">.AI</span></>}
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Dashboard">
        {navGroups.map((group) => (
          <div key={group.label}>
            {!compact && (
              <p className="px-3 pb-2 text-2xs font-medium text-muted-foreground">{group.label}</p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = item.href === activeHref
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => mobile && setIsMobileOpen(false)}
                      aria-current={isActive ? 'page' : undefined}
                      title={compact ? item.label : undefined}
                      className={cn(
                        "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors duration-150",
                        isActive ? "text-foreground font-medium" : "text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/60",
                        compact && "justify-center px-2"
                      )}
                    >
                      {isActive && (
                        // One pill that slides between items instead of blinking.
                        <motion.span
                          layoutId={mobile ? 'nav-active-mobile' : 'nav-active'}
                          className="absolute inset-0 rounded-lg border border-border bg-sidebar-accent shadow-[var(--highlight)]"
                          transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                        >
                          <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full bg-primary" />
                        </motion.span>
                      )}
                      <item.icon className={cn("relative h-4 w-4 shrink-0", isActive && "text-link")} aria-hidden />
                      {!compact && <span className="relative">{item.label}</span>}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Collapse Toggle - Desktop Only */}
      {!mobile && (
        <div className="p-3 border-t border-sidebar-border">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsCollapsed(!isCollapsed)}
            className={cn(
              "w-full text-muted-foreground hover:bg-secondary/50",
              isCollapsed ? "justify-center" : "justify-start"
            )}
          >
            {isCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4 mr-2" />
                Collapse
              </>
            )}
          </Button>
        </div>
      )}
    </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "fixed left-0 top-0 z-40 h-screen border-r border-sidebar-border bg-sidebar transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hidden lg:block",
          isCollapsed ? "w-16" : "w-64"
        )}
      >
        {renderNav()}
      </aside>

      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-50 flex items-center justify-between h-16 px-4 border-b liquid-glass-bar">
        <div className="flex items-center gap-3">
          <Sheet open={isMobileOpen} onOpenChange={setIsMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 p-0">
              <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
              {renderNav(true)}
            </SheetContent>
          </Sheet>
          <span className="text-base font-bold tracking-tight text-foreground">
            RECRUIT<span className="text-link">.AI</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <NotificationBell />
          <UserMenu user={user} onLogout={logout} onSwitch={switchOrganisation} />
        </div>
      </header>

      {/* Main Content */}
      <main
        id="main-content"
        className={cn(
          "transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          isCollapsed ? "lg:pl-16" : "lg:pl-64"
        )}
      >
        {/* Desktop Top Bar */}
        <header className="hidden lg:flex items-center justify-between h-16 px-10 border-b liquid-glass-bar sticky top-0 z-30">
          <div>
            <p className="text-sm text-muted-foreground">
              {(() => {
                const hour = new Date().getHours()
                const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
                return `${greeting}${user?.name ? `, ${user.name}` : ''}`
              })()}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <NotificationBell className="hover:bg-secondary/50" />
            <UserMenu user={user} onLogout={logout} onSwitch={switchOrganisation} />
          </div>
        </header>

        {/* Page Content */}
        <div className="p-6 lg:p-10 max-w-7xl mx-auto">
          {children}
        </div>
      </main>
    </div>
  )
}

function UserMenu({
  user,
  onLogout,
  onSwitch,
}: {
  user: OrgProfile | null
  onLogout: () => void
  onSwitch: (orgId: string) => Promise<void>
}) {
  const organisations = user?.organisations ?? []

  const switchTo = (orgId: string) => {
    onSwitch(orgId).catch((err) => {
      toast.error(err instanceof Error ? err.message : 'Could not switch organisation')
    })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="relative h-9 w-9 rounded-full bg-secondary/50 hover:bg-secondary">
          <Avatar className="h-9 w-9">
            <AvatarImage src="" alt="User" />
            <AvatarFallback className="bg-primary/10 text-link font-medium">
              {user?.name?.slice(0, 2).toUpperCase() || 'OR'}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="end" forceMount>
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-medium leading-none">{user?.name || 'My Organization'}</p>
            <p className="text-xs text-muted-foreground mt-1">{user?.email || ''}</p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {/* Only offered to someone who belongs to more than one. */}
        {organisations.length > 1 && (
          <>
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
              Organisations
            </DropdownMenuLabel>
            {organisations.map((org) => {
              const current = org.org_id === user?.id
              return (
                <DropdownMenuItem
                  key={org.org_id}
                  className="cursor-pointer"
                  disabled={current}
                  onSelect={() => !current && switchTo(org.org_id)}
                >
                  <Building2 className="mr-2 h-4 w-4" />
                  <span className="flex-1 truncate">{org.name}</span>
                  {current && <Check className="ml-2 h-4 w-4 text-link" aria-label="Current" />}
                </DropdownMenuItem>
              )
            })}
            <DropdownMenuSeparator />
          </>
        )}
        {/* Profile used to sit here with no page behind it. */}
        <DropdownMenuItem asChild className="cursor-pointer">
          <Link href="/dashboard/settings">
            <Settings className="mr-2 h-4 w-4" />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* Not a menu item: the switcher has its own buttons, and selecting
            one should not close the menu. */}
        <div className="flex items-center justify-between gap-3 px-2 py-1.5">
          <span className="text-sm">Appearance</span>
          <ThemeSwitcher />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive cursor-pointer" onClick={onLogout}>
          <LogOut className="mr-2 h-4 w-4" />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
