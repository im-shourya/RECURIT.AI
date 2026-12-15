'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { LoadingScreen, StatusScreen } from '@/components/status-screen'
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
  PanelLeftClose,
  PanelLeftOpen,
  ChevronsUpDown,
  CloudOff,
  RefreshCw,
} from '@/components/icons'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { LiquidGlass } from '@/components/ui/liquid-glass'
import { useAuth } from '@/lib/auth-context'
import type { OrgProfile } from '@/lib/api'
import { NotificationBell } from '@/components/notification-bell'
import { ThemeSwitcher } from '@/components/theme-switcher'

const navGroups = [
  {
    label: 'Hiring',
    items: [
      { icon: LayoutDashboard, label: 'Overview', href: '/dashboard' },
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
      <LoadingScreen label="Loading your dashboard…" />
    )
  }

  if (error) return <ServerUnreachable />


  if (!user) return null

  // The longest matching href wins. The new-drive page lights its own
  // action above the list, so no list item lights there.
  const newDriveActive = pathname === '/dashboard/drives/new'
  const activeHref = newDriveActive ? undefined : navItems
    .filter((i) => pathname === i.href || pathname.startsWith(i.href + '/'))
    .sort((x, y) => y.href.length - x.href.length)[0]?.href

  const renderNav = (mobile = false) => {
    const compact = isCollapsed && !mobile
    return (
    <div className="flex flex-col h-full bg-sidebar">
      {/* Brand, with the collapse control beside it */}
      <div className={cn(
        "flex h-16 items-center justify-between gap-2 border-b border-sidebar-border px-4",
        compact && "h-auto flex-col justify-center gap-2 px-2 py-3"
      )}>
        <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5" aria-label="RECRUIT.AI overview">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success/12">
            {/* eslint-disable-next-line @next/next/no-img-element -- tiny static svg */}
            <img src="/icon.svg" alt="" className="size-6 rounded-md" />
          </span>
          {!compact && (
            <span className="truncate text-lg font-semibold tracking-tight text-foreground">
              RECRUIT<span className="text-link">.AI</span>
            </span>
          )}
        </Link>
        {!mobile && (
          <button
            type="button"
            onClick={() => setIsCollapsed(!compact)}
            aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
          >
            {compact ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
          </button>
        )}
      </div>

      {/* The one action, set apart from navigation */}
      <div className="border-b border-sidebar-border px-3 py-3">
        <Link
          href="/dashboard/drives/new"
          onClick={() => mobile && setIsMobileOpen(false)}
          aria-current={newDriveActive ? 'page' : undefined}
          title={compact ? 'New drive' : undefined}
          className={cn(
            "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-150",
            newDriveActive ? "bg-success/12 text-success" : "text-foreground hover:bg-sidebar-accent/60",
            compact && "justify-center px-2"
          )}
        >
          <span className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full",
            newDriveActive ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground group-hover:bg-primary group-hover:text-primary-foreground"
          )}>
            <Plus className="size-3.5" aria-hidden />
          </span>
          {!compact && 'New drive'}
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Dashboard">
        {navGroups.map((group) => (
          <div key={group.label}>
            {!compact && (
              <p className="px-3 pb-2 text-2xs font-medium uppercase tracking-wider text-muted-foreground/80">{group.label}</p>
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
                        "relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors duration-150",
                        isActive ? "text-success font-medium" : "text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/60",
                        compact && "justify-center px-2"
                      )}
                    >
                      {isActive && (
                        // One pill that slides between items instead of blinking.
                        <motion.span
                          layoutId={mobile ? 'nav-active-mobile' : 'nav-active'}
                          className="raised-sm absolute inset-0 rounded-xl bg-success/12"
                          transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                        />
                      )}
                      <item.icon className={cn("relative size-[18px] shrink-0", isActive && "text-link")} aria-hidden />
                      {!compact && <span className="relative">{item.label}</span>}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Account at the foot of the sidebar, as in Wensity's layout */}
      <div className="border-t border-sidebar-border p-3">
        <UserMenu user={user} onLogout={logout} onSwitch={switchOrganisation} card compact={compact} />
      </div>
    </div>
    )
  }

  return (
    <div className="min-h-screen bg-background bg-[linear-gradient(180deg,transparent,var(--page-floor))] bg-fixed">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "fixed left-0 top-0 z-40 h-screen border-r border-sidebar-border bg-sidebar shadow-[var(--elevation-2)] transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hidden lg:block",
          isCollapsed ? "w-16" : "w-64"
        )}
      >
        {renderNav()}
      </aside>

      {/* Mobile Header */}
      <LiquidGlass as="header" material={false} blur={10} strength={24} className="lg:hidden sticky top-0 z-50 flex items-center justify-between h-16 px-4 border-b liquid-glass-bar">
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
      </LiquidGlass>

      {/* Main Content */}
      <main
        id="main-content"
        className={cn(
          "transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          isCollapsed ? "lg:pl-16" : "lg:pl-64"
        )}
      >
        {/* Desktop Top Bar */}
        <LiquidGlass as="header" material={false} blur={10} strength={24} className="hidden lg:flex items-center justify-between h-16 px-10 border-b liquid-glass-bar sticky top-0 z-30">
          {(() => {
            const now = new Date()
            const hour = now.getHours()
            const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
            // Greet the person by first name; the organization goes on the line below.
            const who = user?.user_name?.trim().split(/\s+/)[0]
            const today = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
            // The server renders in its own time zone; the browser's clock wins.
            return (
              <div className="min-w-0 leading-tight">
                <p suppressHydrationWarning className="truncate text-sm font-medium text-foreground">
                  {greeting}{who && `, ${who}`}
                </p>
                <p suppressHydrationWarning className="mt-0.5 truncate text-xs text-muted-foreground">
                  {today}{user?.name && ` · ${user.name}`}
                </p>
              </div>
            )
          })()}
          <div className="flex items-center gap-4">
            <NotificationBell className="hover:bg-secondary/50" />
          </div>
        </LiquidGlass>

        {/* Page Content */}
        <div className="p-6 lg:p-10 max-w-7xl mx-auto">
          {children}
        </div>
      </main>
    </div>
  )
}

/** Shown when the API cannot be reached; reloads by itself once the browser is back online. */
function ServerUnreachable() {
  const [retrying, setRetrying] = useState(false)
  const retry = () => {
    setRetrying(true)
    window.location.reload()
  }

  useEffect(() => {
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [])

  return (
    <StatusScreen
      icon={CloudOff}
      title="Can't reach RECRUIT.AI"
      actions={
        <>
          <Button size="lg" className="w-full sm:w-auto" loading={retrying} onClick={retry}>
            {!retrying && <RefreshCw className="size-4" aria-hidden />}
            Try again
          </Button>
          <a
            href={`mailto:${process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@shouryaparashar.in'}`}
            className="text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Contact support
          </a>
        </>
      }
    >
      <p>
        Check your internet connection and try again. If you are online, the service may be down for a moment;
        this page reloads by itself when your connection returns.
      </p>
    </StatusScreen>
  )
}

function UserMenu({
  user,
  onLogout,
  onSwitch,
  card = false,
  compact = false,
}: {
  user: OrgProfile | null
  onLogout: () => void
  onSwitch: (orgId: string) => Promise<void>
  /** The sidebar's account row (name and email) instead of the round avatar button. */
  card?: boolean
  compact?: boolean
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
        {card ? (
          <button
            type="button"
            aria-label="Account menu"
            title={compact ? user?.name : undefined}
            className={cn(
              'flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-sidebar-accent/60 focus-visible:outline-2 focus-visible:outline-ring',
              compact && 'justify-center p-1',
            )}
          >
            <Avatar className="size-9 shrink-0 border border-border">
              <AvatarImage src={user?.logo_url || undefined} alt="" className="object-cover" />
              <AvatarFallback className="bg-primary/10 text-xs font-medium text-link">
                {user?.name?.slice(0, 2).toUpperCase() || 'OR'}
              </AvatarFallback>
            </Avatar>
            {!compact && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {user?.user_name || user?.name || 'My account'}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{user?.user_email || user?.email || ''}</span>
                </span>
                <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </>
            )}
          </button>
        ) : (
          <Button variant="ghost" className="raised-sm relative h-9 w-9 rounded-full border border-border bg-secondary/50 hover:bg-secondary" aria-label="Account menu">
            <Avatar className="h-9 w-9">
              <AvatarImage src={user?.logo_url || undefined} alt="" className="object-cover" />
              <AvatarFallback className="bg-primary/10 text-link font-medium">
                {user?.name?.slice(0, 2).toUpperCase() || 'OR'}
              </AvatarFallback>
            </Avatar>
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72" align={card ? 'start' : 'end'} side={card ? 'top' : undefined} forceMount>
        <DropdownMenuLabel className="flex items-center gap-3 px-2.5 py-2 font-normal">
          <Avatar className="raised-sm size-10 shrink-0 border border-link/25">
            <AvatarImage src={user?.logo_url || undefined} alt="" className="object-cover" />
            <AvatarFallback className="bg-link/12 text-sm font-semibold text-link">
              {(user?.name || 'Organization').slice(0, 2).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground">{user?.name || 'My Organization'}</span>
            <span className="block truncate text-xs text-muted-foreground">{user?.user_email || user?.email || ''}</span>
          </span>
          {user?.role && (
            <span className="shrink-0 rounded-full bg-success/12 px-2 py-0.5 text-2xs font-medium capitalize text-success">{user.role}</span>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {/* Only offered to someone who belongs to more than one. */}
        {organisations.length > 1 && (
          <>
            <DropdownMenuLabel className="px-2.5 text-xs font-medium text-muted-foreground">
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
                  <Building2 />
                  <span className="flex-1 truncate">{org.name}</span>
                  {current && <Check className="text-link" aria-label="Current" />}
                </DropdownMenuItem>
              )
            })}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem asChild className="cursor-pointer">
          <Link href="/dashboard/settings">
            <Settings />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="cursor-pointer">
          <Link href="/dashboard/team">
            <UsersRound />
            Team
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* Not a menu item: the switcher has its own buttons, and selecting
            one should not close the menu. */}
        <div className="flex items-center justify-between gap-3 px-2.5 py-1.5">
          <span className="text-sm text-muted-foreground">Appearance</span>
          <ThemeSwitcher />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" className="cursor-pointer" onClick={onLogout}>
          <LogOut />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
