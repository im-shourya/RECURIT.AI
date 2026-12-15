'use client'

// Temporary preview for checking HoldButton and Button loading. Delete after review.
import { useState } from 'react'
import { Trash2, XSquare, CheckSquare } from '@/components/icons'

import { Button } from '@/components/ui/button'
import { HoldButton } from '@/components/ui/hold-button'
import { Input } from '@/components/ui/input'
import { InterviewTimeline } from '@/components/dashboard/interview-timeline'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export default function HoldPreview() {
  const [count, setCount] = useState(0)
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 p-12">
      <p id="count">confirmed: {count}</p>
      <div className="flex gap-2">
        <HoldButton size="sm" onConfirm={() => setCount((c) => c + 1)}>
          <CheckSquare className="h-4 w-4" /> Hold to select all
        </HoldButton>
        <HoldButton size="sm" variant="outline" onConfirm={() => setCount((c) => c + 1)}>
          <XSquare className="h-4 w-4" /> Hold to reject all
        </HoldButton>
        <HoldButton variant="ghost" size="icon" aria-label="Remove" onConfirm={() => setCount((c) => c + 1)} className="text-muted-foreground hover:text-destructive">
          <Trash2 className="h-4 w-4" />
        </HoldButton>
      </div>
      <HoldButton variant="ghost" size="sm" onConfirm={() => setCount((c) => c + 1)} className="w-60 text-destructive hover:text-destructive hover:bg-destructive/10">
        <Trash2 className="h-4 w-4" /> Hold to erase candidate data
      </HoldButton>
      <div className="grid grid-cols-2 gap-3">
        <Input placeholder="Normal" />
        <Input id="focus-me" placeholder="Focused" />
        <Input placeholder="Invalid" aria-invalid defaultValue="jordan@acme" />
        <Select>
          <SelectTrigger><SelectValue placeholder="Select a role" /></SelectTrigger>
          <SelectContent><SelectItem value="a">Admin</SelectItem></SelectContent>
        </Select>
        <Textarea placeholder="Textarea" className="col-span-2" />
      </div>
      <InterviewTimeline
        startedAt="2026-12-15T10:00:00Z"
        labels={{ tab_hidden: 'Left the interview tab', phone_detected: 'Phone visible in camera' }}
        onSeek={() => {}}
        transcript={[
          { round: 'intro', question: 'Tell me about yourself.', answer: 'I build backend services in Go and Python.', timestamp: '2026-12-15T10:01:10Z' },
          { round: 'project', question: 'Walk me through your queue project.', answer: 'It retries failed jobs with backoff and a dead-letter queue.', timestamp: '2026-12-15T10:04:30Z' },
          { round: 'follow_up', parent: 1, question: 'How do you stop duplicate work?', answer: 'Idempotency keys stored per job.', timestamp: '2026-12-15T10:06:05Z' },
        ]}
        events={[
          { type: 'tab_hidden', detail: '8 s away', at: '2026-12-15T10:03:40Z' },
          { type: 'phone_detected', detail: 'camera photo 4', at: '2026-12-15T10:05:12Z' },
          { type: 'tab_hidden', detail: '3 s away', at: '2026-12-15T10:05:50Z' },
        ]}
      />
      <div className="flex gap-2">
        <Button loading>Saving</Button>
        <Button variant="outline" loading>Sending invite</Button>
      </div>
    </div>
  )
}
