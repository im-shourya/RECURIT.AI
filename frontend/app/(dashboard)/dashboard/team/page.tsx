'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { formatDistanceToNow } from 'date-fns'
import { Activity, Mail, Search, ShieldCheck, Trash2, UserPlus, Users } from '@/components/icons'
import { toast } from 'sonner'
import { GlassTabs } from '@/components/ui/liquid-glass'

import { PageHeader } from '@/components/ui/page-header'
import { Button } from '@/components/ui/button'
import { HoldButton } from '@/components/ui/hold-button'
import { StatCard } from '@/components/dashboard/stat-card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { cn, errMsg } from '@/lib/utils'
import { api, TeamMember } from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

const ROLE_DESCRIPTION: Record<string, string> = {
  owner: 'Everything, including managing members',
  admin: 'Create drives and decide on candidates',
  member: 'Review candidates, but cannot decide',
}

const TABS = [
  { key: 'all', label: 'All', match: () => true },
  { key: 'admins', label: 'Owner & admins', match: (m: TeamMember) => m.role !== 'member' },
  { key: 'members', label: 'Members', match: (m: TeamMember) => m.role === 'member' },
  { key: 'invited', label: 'Invited', match: (m: TeamMember) => !m.has_accepted_invite },
] as const

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

function initials(m: TeamMember) {
  return (m.name || m.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
}

function StatusPill({ m }: { m: TeamMember }) {
  const [label, cls] = !m.is_active
    ? ['Disabled', 'bg-secondary text-muted-foreground']
    : !m.has_accepted_invite
      ? ['Invited', 'bg-primary/12 text-link']
      : ['Active', 'bg-success/15 text-success']
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium', cls)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  )
}

export default function TeamPage() {
  // Every member can see who else is here; only the owner can change it.
  const { can } = useAuth()
  const [members, setMembers] = useState<TeamMember[]>([])
  const [loading, setLoading] = useState(true)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviting, setInviting] = useState(false)

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'admin' | 'member'>('member')
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('all')
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    try {
      setMembers(await api.listTeam())
    } catch (err: unknown) {
      toast.error('Could not load the team', { description: errMsg(err) })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount/param change; setState runs after await
    load()
  }, [load])

  const invite = async (e: React.FormEvent) => {
    e.preventDefault()
    setInviting(true)
    try {
      await api.inviteMember({ name, email, role })
      toast.success('Invitation sent', {
        description: `${email} can set their own password from the emailed link.`,
      })
      setName('')
      setEmail('')
      setRole('member')
      setInviteOpen(false)
      await load()
    } catch (err: unknown) {
      toast.error('Could not invite', { description: errMsg(err) })
    } finally {
      setInviting(false)
    }
  }

  const changeRole = async (member: TeamMember, next: string) => {
    // Promoting to owner transfers ownership — the current owner is demoted
    // in the same operation, so it is worth confirming.
    if (next === 'owner') {
      if (
        !confirm(
          `Make ${member.email} the owner? You will be demoted to admin, and ` +
            'only they will be able to manage members afterwards.',
        )
      ) {
        return
      }
    }

    try {
      await api.updateMemberRole(member.id, next as 'owner' | 'admin' | 'member')
      toast.success('Role updated')
      await load()
    } catch (err: unknown) {
      toast.error('Could not change the role', { description: errMsg(err) })
    }
  }

  const remove = async (member: TeamMember) => {
    try {
      await api.removeMember(member.id)
      toast.success('Member removed')
      await load()
    } catch (err: unknown) {
      toast.error('Could not remove', { description: errMsg(err) })
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader title="Team" description="People who can sign in to this organization." />

        {can('owner') && (
        <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
          <DialogTrigger asChild>
            <Button>
              <UserPlus className="mr-2 h-4 w-4" />
              Invite member
            </Button>
          </DialogTrigger>
          <DialogContent>
            <form onSubmit={invite}>
              <DialogHeader>
                <DialogTitle>Invite a member</DialogTitle>
                <DialogDescription>
                  They receive a link to set their own password. No password is
                  chosen for them or sent by email.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="invite-name">Name</Label>
                  <Input
                    id="invite-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Recruiter"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="invite-email">Email</Label>
                  <Input
                    id="invite-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="alex@company.com"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="invite-role">Role</Label>
                  <Select value={role} onValueChange={(v) => setRole(v as 'admin' | 'member')}>
                    <SelectTrigger id="invite-role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="member">Member — review only</SelectItem>
                      <SelectItem value="admin">Admin — run recruitment</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Ownership is transferred separately, never granted by invitation.
                  </p>
                </div>
              </div>

              <DialogFooter>
                <Button type="submit" disabled={inviting || !email}>
                  <Mail className="mr-2 h-4 w-4" />
                  {inviting ? 'Sending…' : 'Send invitation'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Spinner className="h-8 w-8 text-link" />
        </div>
      ) : (
        <TeamBody
          members={members}
          tab={tab}
          setTab={setTab}
          query={query}
          setQuery={setQuery}
          canManage={can('owner')}
          onRole={changeRole}
          onRemove={remove}
        />
      )}
    </motion.div>
  )
}

function TeamBody({ members, tab, setTab, query, setQuery, canManage, onRole, onRemove }: {
  members: TeamMember[]
  tab: (typeof TABS)[number]['key']
  setTab: (t: (typeof TABS)[number]['key']) => void
  query: string
  setQuery: (q: string) => void
  canManage: boolean
  onRole: (m: TeamMember, role: string) => void
  onRemove: (m: TeamMember) => void
}) {
  const [now] = useState(() => Date.now())
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const match = TABS.find((t) => t.key === tab)!.match
    const rank = { owner: 0, admin: 1, member: 2 }
    return members
      .filter((m) => match(m) && (!q || `${m.name} ${m.email}`.toLowerCase().includes(q)))
      .sort((x, y) => rank[x.role] - rank[y.role] || (x.name || x.email).localeCompare(y.name || y.email))
  }, [members, tab, query])

  const admins = members.filter((m) => m.role !== 'member').length
  const pending = members.filter((m) => !m.has_accepted_invite).length
  const activeWeek = members.filter((m) => m.last_login_at && now - new Date(m.last_login_at).getTime() < WEEK_MS).length

  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Members" value={members.length} note="Everyone who can sign in" icon={Users} tone="cobalt" />
        <StatCard label="Owner & admins" value={admins} note="Can run drives and decide" icon={ShieldCheck} tone="lime" />
        <StatCard label="Invites pending" value={pending} note={pending ? 'Waiting to set a password' : 'Nobody waiting'} icon={Mail} tone="cobalt" />
        <StatCard label="Active this week" value={activeWeek} note="Signed in in the last 7 days" icon={Activity} tone="lime" />
      </div>

      <section className="solid-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
          <div>
            <h2 className="text-base font-medium text-foreground">All members</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{shown.length} of {members.length} shown</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <GlassTabs active={TABS.findIndex((t) => t.key === tab)} role="tablist" aria-label="Filter members" className="flex rounded-xl p-1 text-sm">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  role="tab"
                  data-glass-item
                  type="button"
                  aria-selected={tab === t.key}
                  onClick={() => setTab(t.key)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 transition-colors duration-150',
                    tab === t.key ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </GlassTabs>
            <label className="relative">
              <span className="sr-only">Search members</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or email"
                className="h-10 w-64 rounded-xl pl-9"
              />
            </label>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-y border-border bg-background/50 text-left text-xs text-muted-foreground shadow-[var(--inset)]">
                <th scope="col" className="px-6 py-3 font-medium">Member</th>
                <th scope="col" className="px-3 py-3 font-medium">Role</th>
                <th scope="col" className="px-3 py-3 font-medium">Status</th>
                <th scope="col" className="px-3 py-3 font-medium">Joined</th>
                <th scope="col" className="px-3 py-3 font-medium">Last active</th>
                <th scope="col" className="px-6 py-3 text-right font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-muted-foreground">No members match.</td>
                </tr>
              )}
              {shown.map((m) => (
                <tr key={m.id} className="transition-colors duration-150 hover:bg-secondary/30">
                  <td className="px-6 py-3.5">
                    <div className="flex items-center gap-3">
                      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-xs font-medium text-foreground">
                        {initials(m)}
                      </span>
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 truncate font-medium text-foreground">
                          {m.name || m.email}
                          {m.role === 'owner' && <ShieldCheck className="size-3.5 shrink-0 text-link" aria-label="Owner" />}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3.5">
                    <Select value={m.role} onValueChange={(v) => onRole(m, v)} disabled={!canManage}>
                      <SelectTrigger className="h-9 w-[120px] rounded-lg" aria-label={`Role for ${m.email}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(['owner', 'admin', 'member'] as const).map((r) => (
                          <SelectItem key={r} value={r}>
                            {r[0].toUpperCase() + r.slice(1)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-3 py-3.5"><StatusPill m={m} /></td>
                  <td className="whitespace-nowrap px-3 py-3.5 text-muted-foreground">
                    {new Date(m.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3.5 text-muted-foreground">
                    {m.last_login_at ? formatDistanceToNow(new Date(m.last_login_at), { addSuffix: true }) : 'Never'}
                  </td>
                  <td className="px-6 py-3.5 text-right">
                    <HoldButton
                      variant="ghost"
                      size="icon"
                      onConfirm={() => onRemove(m)}
                      // The owner cannot be removed: nobody would be left to manage the organization.
                      disabled={m.role === 'owner' || !canManage}
                      aria-label={`Remove ${m.email}`}
                      title="Hold to remove. Any pending invite link stops working."
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </HoldButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* What each role can do, where the role is chosen */}
        <div className="grid gap-px border-t border-border bg-border sm:grid-cols-3">
          {(['owner', 'admin', 'member'] as const).map((r) => (
            <div key={r} className="bg-card px-6 py-4">
              <p className="text-sm font-medium capitalize text-foreground">{r}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{ROLE_DESCRIPTION[r]}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  )
}
