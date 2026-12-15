'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  Bell,
  Building2,
  KeyRound,
  Mail,
  Palette,
  Save,
  ShieldCheck,
  type IconComponent,
} from '@/components/icons'
import { QRCodeSVG } from 'qrcode.react'
import { GlassTabs } from '@/components/ui/liquid-glass'
import { toast } from 'sonner'

import { cn } from '@/lib/utils'
import { PageHeader } from '@/components/ui/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ThemeSwitcher } from '@/components/theme-switcher'
import { Textarea } from '@/components/ui/textarea'
import { Spinner } from '@/components/ui/spinner'
import { api, OrgProfile } from '@/lib/api'
import { useAuth } from '@/lib/auth-context'
import { useRouter } from 'next/navigation'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'

export default function SettingsPage() {
  const router = useRouter()
  const { can, logout, refresh } = useAuth()

  const [profile, setProfile] = useState<OrgProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  /**
   * Organization details appear on every public apply page, so editing them is
   * an admin action. The API enforces this independently — disabling the
   * controls only stops a member being offered an action that would 403.
   */
  const canEdit = can('admin')

  // Change password
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [changingPassword, setChangingPassword] = useState(false)

  // Two-factor
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauth_uri: string; setup_token: string } | null>(null)
  const [totpCode, setTotpCode] = useState('')
  const [totpPassword, setTotpPassword] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [totpBusy, setTotpBusy] = useState(false)

  // Delete account
  const [deletePassword, setDeletePassword] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleting, setDeleting] = useState(false)

  const loadProfile = useCallback(async () => {
    try {
      setProfile(await api.getMe())
    } catch {
      toast.error('Failed to load organization profile')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount/param change; setState runs after await
    loadProfile()
  }, [loadProfile])

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Reset immediately, so picking the same file again still fires onChange.
    e.target.value = ''
    if (!file) return

    setUploadingLogo(true)
    try {
      setProfile(await api.uploadLogo(file))
      // The account menu reads the signed-in profile, so refresh it too.
      await refresh()
      toast.success('Logo updated')
    } catch (err: unknown) {
      toast.error('Could not upload the logo', { description: (err as Error).message })
    } finally {
      setUploadingLogo(false)
    }
  }

  const handleLogoRemove = async () => {
    setUploadingLogo(true)
    try {
      setProfile(await api.removeLogo())
      await refresh()
      toast.success('Logo removed')
    } catch (err: unknown) {
      toast.error('Could not remove the logo', { description: (err as Error).message })
    } finally {
      setUploadingLogo(false)
    }
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword !== confirmPassword) {
      toast.error('The new passwords do not match')
      return
    }

    setChangingPassword(true)
    try {
      // Every other session is revoked, including this one; the response
      // sets a fresh session cookie so this browser stays signed in.
      await api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast.success('Password changed', {
        description: 'You have been signed out everywhere else.',
      })
    } catch (err: unknown) {
      toast.error('Could not change the password', { description: (err as Error).message })
    } finally {
      setChangingPassword(false)
    }
  }

  const handleTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault()
    setTotpBusy(true)
    try {
      if (profile?.two_factor_enabled) {
        await api.twoFactorDisable({ password: totpPassword, code: totpCode })
        toast.success('Two-factor sign-in is off')
      } else if (totpSetup) {
        const { recovery_codes } = await api.twoFactorEnable({
          setup_token: totpSetup.setup_token, code: totpCode, password: totpPassword,
        })
        setRecoveryCodes(recovery_codes)
        setTotpSetup(null)
        toast.success('Two-factor sign-in is on')
      } else {
        setTotpSetup(await api.twoFactorSetup())
        return
      }
      setTotpCode('')
      setTotpPassword('')
      setProfile(await api.getMe())
    } catch (err: unknown) {
      toast.error('Two-factor change failed', { description: (err as Error).message })
    } finally {
      setTotpBusy(false)
    }
  }

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault()
    setDeleting(true)
    try {
      await api.deleteAccount({ current_password: deletePassword, confirm: true })
      toast.success('Organization deleted')
      await logout()
      router.push('/')
    } catch (err: unknown) {
      toast.error('Could not delete the organization', { description: (err as Error).message })
    } finally {
      setDeleting(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile) return

    setSaving(true)
    try {
      const updated = await api.updateMe({
        name: profile.name,
        description: profile.description,
        domain_tags: profile.domain_tags,
        notify_on_interview: profile.notify_on_interview ?? true,
      })
      setProfile(updated)
      // The dashboard checks profile_complete from the shared session state.
      await refresh()
      toast.success('Settings saved successfully!')
    } catch (err: unknown) {
      toast.error('Failed to save settings', { description: (err as Error).message })
    } finally {
      setSaving(false)
    }
  }

  // The section in view, for the glass capsule in the section menu.
  const [inView, setInView] = useState('organization')
  const loaded = !!profile
  useEffect(() => {
    if (!loaded) return
    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting)
        if (hit) setInView(hit.target.id)
      },
      { rootMargin: '-25% 0px -65% 0px' },
    )
    document.querySelectorAll('main section[id]').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [loaded])

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-32 space-y-4">
        <Spinner className="h-10 w-10 text-link" />
        <p className="text-muted-foreground animate-pulse">Loading settings…</p>
      </div>
    )
  }

  if (!profile) return null

  const sections = [
    { id: 'organization', label: 'Organization', icon: Building2 },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'password', label: 'Password', icon: KeyRound },
    { id: 'two-factor', label: 'Two-factor', icon: ShieldCheck },
    ...(can('owner') ? [{ id: 'danger', label: 'Danger zone', icon: AlertTriangle }] : []),
  ]

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-8"
    >
      <PageHeader title="Settings" description="Your organization, how you are notified, and the security of your account." />

      {profile.profile_complete === false && (
        <div role="alert" className="raised-sm flex gap-3 rounded-2xl border border-primary/30 bg-primary/10 p-4 text-sm">
          <Building2 className="mt-0.5 size-4 shrink-0 text-link" aria-hidden />
          <div>
            <p className="font-medium text-foreground">Finish your organization profile</p>
            <p className="text-muted-foreground">
              Candidates see these details on every application page. Add a description and at
              least one domain tag, then save, before creating drives.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[200px_1fr]">
        {/* Section menu: jumps within the page, stays in view */}
        <nav aria-label="Settings sections" className="hidden lg:block">
          <GlassTabs active={Math.max(sections.findIndex((s) => s.id === inView), 0)} className="sticky top-24 rounded-2xl p-1.5">
          <ul className="space-y-0.5">
            {sections.map((sec) => (
              <li key={sec.id}>
                <a
                  href={`#${sec.id}`}
                  data-glass-item
                  aria-current={sec.id === inView ? 'true' : undefined}
                  onClick={() => setInView(sec.id)}
                  className={cn(
                    'flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors duration-150',
                    sec.id === 'danger' ? 'text-destructive' : sec.id === inView ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <sec.icon className="size-4 shrink-0" aria-hidden />
                  {sec.label}
                </a>
              </li>
            ))}
          </ul>
          </GlassTabs>
        </nav>

        <div className="min-w-0 space-y-6">
          <form onSubmit={handleSave} className="space-y-6">
            <Section id="organization" icon={Building2} tone="cobalt" title="Organization" description="Shown to candidates on every application page.">
              <Row label="Logo" hint="PNG, JPEG, SVG or WebP, up to 2MB.">
                <div className="flex items-center gap-5">
                  <Avatar className="raised-sm size-20 rounded-2xl border border-border">
                    <AvatarImage src={profile.logo_url} alt={profile.name} className="rounded-2xl" />
                    <AvatarFallback className="rounded-2xl bg-primary/12 text-2xl font-semibold text-link">
                      {profile.name.charAt(0)}
                    </AvatarFallback>
                  </Avatar>
                  <input
                    id="logo-file"
                    ref={fileInput}
                    type="file"
                    accept="image/png,image/jpeg,image/svg+xml,image/webp"
                    className="sr-only"
                    onChange={handleLogoChange}
                  />
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploadingLogo || !canEdit}
                      onClick={() => fileInput.current?.click()}
                    >
                      {uploadingLogo && <Spinner className="mr-2 h-4 w-4" />}
                      Upload new
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      disabled={uploadingLogo || !profile.logo_url || !canEdit}
                      onClick={handleLogoRemove}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              </Row>

              <Row label="Name" htmlFor="name">
                <Input
                  id="name"
                  disabled={!canEdit}
                  value={profile.name}
                  onChange={e => setProfile({ ...profile, name: e.target.value })}
                />
              </Row>

              <Row label="Account email" htmlFor="email" hint="Contact support to change it.">
                <Input id="email" defaultValue={profile.email} disabled className="cursor-not-allowed opacity-70" />
              </Row>

              <Row label="Description" htmlFor="description" hint="A few lines candidates read before applying.">
                <Textarea
                  id="description"
                  disabled={!canEdit}
                  value={profile.description}
                  onChange={e => setProfile({ ...profile, description: e.target.value })}
                  rows={4}
                  placeholder="Tell candidates about your organization…"
                />
              </Row>

              <Row label="Domain tags" htmlFor="tags" hint="Comma separated. Helps candidates find you.">
                <Input
                  id="tags"
                  disabled={!canEdit}
                  value={profile.domain_tags.join(', ')}
                  onChange={e => setProfile({ ...profile, domain_tags: e.target.value.split(',').map(t => t.trim()).filter(Boolean) })}
                  placeholder="Engineering, Marketing, Data Science…"
                />
                {profile.domain_tags.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Tags">
                    {profile.domain_tags.map((t) => (
                      <li key={t} className="raised-sm rounded-full border border-success/25 bg-success/12 px-2.5 py-0.5 text-xs font-medium text-success">{t}</li>
                    ))}
                  </ul>
                )}
              </Row>
            </Section>

            <Section
              id="notifications"
              icon={Bell}
              tone="lime"
              title="Notifications"
              description={profile.email ? `Emails go to ${profile.email}.` : "Emails go to the organization's address."}
            >
              <Row label={<NoticeLabel icon={Mail}>Interview completed</NoticeLabel>} htmlFor="notify-interview" hint="Email when a candidate finishes their interview.">
                <Switch
                  id="notify-interview"
                  checked={profile.notify_on_interview ?? true}
                  onCheckedChange={checked => setProfile({ ...profile, notify_on_interview: checked })}
                  disabled={!canEdit}
                />
              </Row>
              <Row label={<NoticeLabel icon={Bell}>In-app alerts</NoticeLabel>} hint="New applications, submissions, finished interviews and candidate requests, shown under the bell.">
                <p className="text-sm text-muted-foreground">Always on</p>
              </Row>
            </Section>

            {/* Stays in reach while editing the two sections above */}
            <div className="solid-panel sticky bottom-4 z-10 flex items-center justify-between gap-4 px-5 py-3">
              <p className="text-sm text-muted-foreground">
                {canEdit ? 'Organization and notification changes are saved together.' : 'Only admins can change organization settings.'}
              </p>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => loadProfile()}>
                  Reset
                </Button>
                <Button type="submit" disabled={saving || !canEdit}>
                  {saving ? <Spinner className="h-4 w-4 mr-2" /> : <Save className="h-4 w-4 mr-2" />}
                  Save changes
                </Button>
              </div>
            </div>
          </form>

          {/* Appearance belongs to the person, not the organization, so it applies
              at once, needs no Save and is open to every role. */}
          <Section id="appearance" icon={Palette} tone="cobalt" title="Appearance" description="Saved in this browser and applied at once.">
            <Row label="Theme" hint="Light, dark, or follow your device.">
              <ThemeSwitcher labelled />
            </Row>
          </Section>

          {/* Password applies to the signed-in user, not the organization, so it
              is a separate form rather than part of Save changes. */}
          <Section id="password" icon={KeyRound} tone="lime" title="Password" description={`For ${profile.user_email ?? 'your account'}.`}>
            <form onSubmit={handleChangePassword} className="divide-y divide-border">
              <Row label="Current password" htmlFor="current-password">
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </Row>
              <Row label="New password" htmlFor="new-password" hint="At least 8 characters.">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    id="new-password"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                  <Input
                    id="confirm-password"
                    type="password"
                    aria-label="Confirm new password"
                    placeholder="Confirm new password"
                    autoComplete="new-password"
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </div>
              </Row>
              <div className="flex justify-end px-6 py-4">
                <Button
                  type="submit"
                  variant="outline"
                  disabled={changingPassword || !currentPassword || !newPassword}
                >
                  {changingPassword && <Spinner className="h-4 w-4 mr-2" />}
                  Change password
                </Button>
              </div>
            </form>
          </Section>

          {/* Two-factor belongs to the person, like the password. */}
          <Section
            id="two-factor"
            icon={ShieldCheck}
            tone="cobalt"
            title="Two-factor sign-in"
            description="A code from an authenticator app on every sign-in."
            badge={
              <span className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium',
                profile.two_factor_enabled ? 'bg-success/15 text-success' : 'bg-secondary text-muted-foreground',
              )}>
                <span aria-hidden className="size-1.5 rounded-full bg-current" />
                {profile.two_factor_enabled ? 'On' : 'Off'}
              </span>
            }
          >
            <div className="space-y-4 px-6 py-5">
              {recoveryCodes.length > 0 && (
                <div className="well rounded-xl p-4 text-sm space-y-2">
                  <p className="font-medium">
                    Recovery codes. Save them now: each works once if you lose your phone, and they
                    are not shown again.
                  </p>
                  <ul className="grid grid-cols-2 gap-1 font-mono">
                    {recoveryCodes.map((c) => <li key={c}>{c}</li>)}
                  </ul>
                </div>
              )}
              <form onSubmit={handleTwoFactor} className="space-y-4">
                {!totpSetup && !profile.two_factor_enabled && (
                  <p className="text-sm text-muted-foreground">
                    Works with Google Authenticator, 1Password and similar apps.
                  </p>
                )}
                {totpSetup && (
                  <div className="flex flex-col sm:flex-row gap-4 items-start">
                    <div className="raised-sm rounded-xl bg-white p-2">
                      <QRCodeSVG value={totpSetup.otpauth_uri} size={160} />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Scan this with your authenticator app, or enter the key by hand:
                      <span className="block mt-1 font-mono break-all text-foreground">{totpSetup.secret}</span>
                    </p>
                  </div>
                )}
                {(totpSetup || profile.two_factor_enabled) && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="totp-password">Your password</Label>
                      <Input
                        id="totp-password"
                        type="password"
                        autoComplete="current-password"
                        value={totpPassword}
                        onChange={(e) => setTotpPassword(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="totp-code">
                        {profile.two_factor_enabled ? 'Authenticator or recovery code' : '6-digit code from the app'}
                      </Label>
                      <Input
                        id="totp-code"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        required
                        minLength={6}
                        maxLength={32}
                      />
                    </div>
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  {totpSetup && !profile.two_factor_enabled && (
                    <Button type="button" variant="ghost" disabled={totpBusy} onClick={() => { setTotpSetup(null); setTotpPassword(''); setTotpCode('') }}>
                      Cancel
                    </Button>
                  )}
                  <Button
                    type="submit"
                    variant={profile.two_factor_enabled ? 'destructive' : totpSetup ? 'default' : 'outline'}
                    disabled={totpBusy}
                  >
                    {totpBusy && <Spinner className="h-4 w-4 mr-2" />}
                    {profile.two_factor_enabled ? 'Turn off' : totpSetup ? 'Confirm and turn on' : 'Set up'}
                  </Button>
                </div>
              </form>
            </div>
          </Section>

          {/* Owner-only, and irreversible. */}
          {can('owner') && (
            <Section
              id="danger"
              icon={AlertTriangle}
              tone="danger"
              title="Delete this organization"
              description="Permanently erases every drive, candidate, submission, interview transcript and audit entry. This cannot be undone."
              className="border-destructive/40"
            >
              <form onSubmit={handleDeleteAccount} className="divide-y divide-border">
                <Row label="Your password" htmlFor="delete-password" hint="Required even though you are signed in, so a borrowed session cannot trigger this.">
                  <Input
                    id="delete-password"
                    type="password"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    required
                  />
                </Row>
                <Row label={<>Type <span className="font-mono font-semibold">{profile.name}</span> to confirm</>} htmlFor="delete-confirm">
                  <Input
                    id="delete-confirm"
                    value={deleteConfirm}
                    onChange={(e) => setDeleteConfirm(e.target.value)}
                    placeholder={profile.name}
                    required
                  />
                </Row>
                <div className="flex justify-end px-6 py-4">
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={deleting || !deletePassword || deleteConfirm !== profile.name}
                  >
                    {deleting && <Spinner className="h-4 w-4 mr-2" />}
                    Delete organization permanently
                  </Button>
                </div>
              </form>
            </Section>
          )}
        </div>
      </div>
    </motion.div>
  )
}

const TONES = {
  cobalt: 'border-link/25 bg-link/12 text-link',
  lime: 'border-success/25 bg-success/12 text-success',
  danger: 'border-destructive/25 bg-destructive/10 text-destructive',
} as const

/** One settings group: a raised panel with an icon chip, title and rows. */
function Section({ id, icon: Icon, tone, title, description, badge, className, children }: {
  id: string
  icon: IconComponent
  tone: keyof typeof TONES
  title: string
  description: string
  badge?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn('solid-panel scroll-mt-24 overflow-hidden', className)}>
      <header className="flex items-start gap-3 border-b border-border px-6 py-5">
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl border', TONES[tone])}>
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`${id}-title`} className={cn('flex items-center gap-2 text-base font-medium', tone === 'danger' ? 'text-destructive' : 'text-foreground')}>
            {title}
            {badge}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
        </div>
      </header>
      <div className="divide-y divide-border">{children}</div>
    </section>
  )
}

/** A notification row's label with its channel icon. */
function NoticeLabel({ icon: Icon, children }: { icon: IconComponent; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <Icon className="size-4 text-muted-foreground" aria-hidden />
      {children}
    </span>
  )
}

/** A label and hint on the left, the control on the right. */
function Row({ label, hint, htmlFor, children }: {
  label: React.ReactNode
  hint?: string
  htmlFor?: string
  children: React.ReactNode
}) {
  return (
    <div className="grid gap-3 px-6 py-5 md:grid-cols-[220px_1fr] md:gap-8">
      <div>
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">{label}</Label>
        ) : (
          <p className="text-sm font-medium text-foreground">{label}</p>
        )}
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}
