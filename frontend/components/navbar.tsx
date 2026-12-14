'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from '@/components/ui/sheet'
import { ArrowUpRight, Menu } from '@/components/icons'
import { cn } from '@/lib/utils'
import { LiquidGlass } from '@/components/ui/liquid-glass'
import { motion, AnimatePresence } from 'framer-motion'

const navLinks = [
  { href: '/#features', label: 'Features' },
  { href: '/#how-it-works', label: 'How It Works' },
  { href: '/#for-organizations', label: 'For Organizations' },
]

export function Navbar() {
  const [isScrolled, setIsScrolled] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const pathname = usePathname()

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10)
    }
    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-4">
      {/* A floating pill: clear at the top of the page, liquid glass once
          content scrolls beneath it. */}
      <LiquidGlass
        as="nav"
        enabled={isScrolled}
        className={cn(
          'mx-auto h-14 max-w-6xl rounded-2xl px-4 sm:px-5 transition-[background-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          !isScrolled && 'bg-transparent'
        )}
      >
        <div className="flex h-full items-center justify-between">
          {/* Logo */}
          <Link href="/" className="flex items-center text-base font-semibold tracking-tight text-foreground">
            RECRUIT<span className="text-link">.AI</span>
          </Link>

          {/* Desktop Navigation: links separated by small square dots */}
          <ul className="hidden md:flex items-center">
            {navLinks.map((link, i) => (
              <li key={link.href} className="flex items-center">
                {i > 0 && <span aria-hidden className="mx-1 size-1 rounded-[1px] bg-muted-foreground/40" />}
                <Link
                  href={link.href}
                  className={cn(
                    'rounded-lg px-3 py-2 text-sm transition-colors duration-150',
                    pathname === link.href
                      ? 'text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>

          {/* Desktop Actions */}
          <div className="hidden md:flex items-center gap-2">
            <Link
              href="/auth/login"
              className="rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors duration-150 hover:text-foreground"
            >
              Sign in
            </Link>
            <Button asChild size="sm" className="group h-9 px-4">
              <Link href="/auth/register">
                Start recruiting
                <ArrowUpRight className="size-3.5 transition-transform duration-150 group-hover:-translate-y-px group-hover:translate-x-px" aria-hidden />
              </Link>
            </Button>
          </div>

          {/* Mobile Menu */}
          <Sheet open={isOpen} onOpenChange={setIsOpen}>
            <SheetTrigger asChild className="md:hidden">
              <Button variant="ghost" size="icon" className="h-9 w-9">
                <Menu className="h-5 w-5" />
                <span className="sr-only">Open menu</span>
              </Button>
            </SheetTrigger>
            <SheetContent 
              side="right" 
              // Important: the sheet's own bg-background is emitted later and
              // would otherwise paint over the glass fill.
              className="w-full border-0 liquid-glass! p-0"
            >
              <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
              <div className="flex flex-col items-center justify-center h-full gap-8">
                <AnimatePresence>
                  {navLinks.map((link, index) => (
                    <motion.div
                      key={link.href}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -20 }}
                      transition={{ delay: index * 0.05, duration: 0.3 }}
                    >
                      <Link
                        href={link.href}
                        onClick={() => setIsOpen(false)}
                        className={cn(
                          'text-2xl font-semibold transition-colors',
                          pathname === link.href
                            ? 'text-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {link.label}
                      </Link>
                    </motion.div>
                  ))}
                </AnimatePresence>
                <motion.hr 
                  initial={{ opacity: 0, scaleX: 0 }}
                  animate={{ opacity: 1, scaleX: 1 }}
                  transition={{ delay: 0.2, duration: 0.3 }}
                  className="w-16 border-border my-4" 
                />
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.25, duration: 0.3 }}
                  className="flex flex-col gap-3 w-48"
                >
                  <Button variant="outline" asChild className="w-full h-12">
                    <Link href="/auth/login" onClick={() => setIsOpen(false)}>
                      Sign in
                    </Link>
                  </Button>
                  <Button asChild className="w-full h-12">
                    <Link href="/auth/register" onClick={() => setIsOpen(false)}>
                      Start recruiting
                    </Link>
                  </Button>
                </motion.div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </LiquidGlass>
    </header>
  )
}
