import Link from 'next/link'
import { ArrowLeft } from '@/components/icons'
import { Button } from '@/components/ui/button'

// Fixed, not generated: the date tells readers when the text last changed.
export const LEGAL_UPDATED = '8 December 2026'

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background relative selection:bg-primary/20">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-primary/10 via-background to-background" />
      <div className="container relative z-10 px-4 py-16 mx-auto max-w-3xl space-y-8">
        <Button variant="ghost" asChild className="mb-4 -ml-4">
          <Link href="/">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Home
          </Link>
        </Button>
        <div>
          <h1 className="text-4xl font-semibold tracking-tight mb-2">{title}</h1>
          <p className="text-muted-foreground">Last updated: {LEGAL_UPDATED}</p>
        </div>
        <p role="note" className="rounded-lg border border-border/60 bg-muted/40 p-4 text-sm text-muted-foreground">
          Draft under legal review. RECRUIT.AI is offered in India only, to people aged 18 or older.
        </p>
        <div className="prose prose-slate dark:prose-invert max-w-none space-y-6 text-muted-foreground">
          {children}
        </div>
      </div>
    </div>
  )
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-2xl font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  )
}
