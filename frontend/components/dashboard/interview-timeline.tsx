import { Flag } from '@/components/icons'

import { Badge } from '@/components/ui/badge'
import type { TranscriptEntry } from '@/lib/api'
import { cn } from '@/lib/utils'

type ProctorEvent = { type: string; detail: string; at: string }

/** Flags that point at cheating or a device, shown in red. */
export const RED_FLAGS = new Set(['phone_detected', 'paste_detected', 'multiple_faces'])
/** Flags that come with a photo taken at that moment. */
export const FLAGS_WITH_IMAGE = new Set(['phone_detected', 'paste_detected', 'multiple_faces', 'no_face'])

type Row =
  | { kind: 'qa'; at: number; entry: TranscriptEntry }
  | { kind: 'flag'; at: number; event: ProctorEvent; id: string }

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/**
 * The interview in time order: each question and answer, with integrity flags placed at the
 * moment they happened, so a reviewer sees what was being asked when a flag fired.
 * Times count from the start of the interview; clicking one seeks the recording when there is one.
 */
export function InterviewTimeline({
  transcript,
  events,
  startedAt,
  labels,
  onSeek,
  onFlagClick,
}: {
  transcript: TranscriptEntry[]
  events: ProctorEvent[]
  startedAt: string | null
  labels: Record<string, string>
  onSeek?: (seconds: number) => void
  /** Open the photo taken when this flag fired. */
  onFlagClick?: (event: ProctorEvent) => void
}) {
  const start = startedAt ? Date.parse(startedAt) : NaN
  const rows: Row[] = [
    ...transcript
      .filter((t) => t.round !== 'closing')
      .map((entry) => ({ kind: 'qa' as const, at: Date.parse(entry.timestamp), entry })),
    ...events.map((event, i) => ({ kind: 'flag' as const, at: Date.parse(event.at), event, id: `flag-${i}` })),
  ].sort((a, b) => (a.at || 0) - (b.at || 0))

  // Elapsed time when the start is known, the clock time otherwise.
  const when = (at: number) => {
    if (Number.isNaN(at)) return { label: '', seconds: null }
    if (Number.isNaN(start)) return { label: new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), seconds: null }
    const seconds = Math.max(0, Math.round((at - start) / 1000))
    return { label: clock(seconds), seconds }
  }

  // One count per flag type, linking to its first occurrence.
  const firstOfType = new Map<string, { id: string; count: number }>()
  for (const r of rows) {
    if (r.kind !== 'flag') continue
    const seen = firstOfType.get(r.event.type)
    firstOfType.set(r.event.type, seen ? { ...seen, count: seen.count + 1 } : { id: r.id, count: 1 })
  }

  return (
    <div className="space-y-4">
      {firstOfType.size > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Flags">
          {[...firstOfType].map(([type, { id, count }]) => (
            <li key={type}>
              <a
                href={`#${id}`}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground',
                  RED_FLAGS.has(type) && 'border-rose/50 bg-rose/10 font-medium text-rose hover:border-rose hover:text-rose',
                )}
              >
                <Flag className="h-3 w-3" aria-hidden />
                {labels[type] ?? type}
                <span className="tabular-nums text-foreground">{count}×</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No flags recorded.</p>
      )}

      <ol className="text-sm">
        {rows.map((r, i) => {
          const { label, seconds } = when(r.at)
          const time =
            onSeek && seconds !== null ? (
              <button
                type="button"
                onClick={() => onSeek(seconds)}
                className="font-mono text-xs text-link hover:underline underline-offset-4"
                aria-label={`Play recording from ${label}`}
              >
                {label}
              </button>
            ) : (
              <span className="font-mono text-xs text-muted-foreground">{label}</span>
            )

          if (r.kind === 'flag') {
            return (
              <li
                key={r.id}
                id={r.id}
                className="grid scroll-mt-24 grid-cols-[3.5rem_1fr] gap-3 py-1.5 target:bg-muted/60"
              >
                {time}
                <div
                  className={cn(
                    'flex items-start gap-1.5 rounded-md text-xs text-muted-foreground',
                    RED_FLAGS.has(r.event.type) && 'border border-rose/40 bg-rose/10 px-2 py-1.5 text-rose',
                  )}
                >
                  <Flag className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                  <span className="flex-1">
                    <span className={cn('font-medium', !RED_FLAGS.has(r.event.type) && 'text-foreground')}>
                      {labels[r.event.type] ?? r.event.type}
                    </span>
                    {r.event.detail && ` · ${r.event.detail}`}
                  </span>
                  {onFlagClick && FLAGS_WITH_IMAGE.has(r.event.type) && (
                    <button
                      type="button"
                      onClick={() => onFlagClick(r.event)}
                      className="shrink-0 underline underline-offset-4 hover:no-underline"
                    >
                      View image
                    </button>
                  )}
                </div>
              </li>
            )
          }

          const t = r.entry
          return (
            <li key={`qa-${i}`} className="grid grid-cols-[3.5rem_1fr] gap-3 border-t border-border py-3 first:border-t-0">
              {time}
              <div className={cn(t.round === 'follow_up' && 'border-l-2 border-border pl-3')}>
                {t.round === 'follow_up' && (
                  <Badge variant="secondary" className="mb-1 text-2xs">Follow-up</Badge>
                )}
                <p className="font-medium">{t.question}</p>
                <p className={cn('mt-1 text-muted-foreground whitespace-pre-wrap break-words', t.kind === 'coding' && 'font-mono text-xs')}>
                  {t.answer}
                </p>
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
