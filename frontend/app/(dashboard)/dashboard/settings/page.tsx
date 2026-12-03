'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { 
  Building2, 
  Mail, 
  Tag, 
  AlignLeft,
  Save,
  KeyRound,
  AlertTriangle,
  ShieldCheck
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { toast } from 'sonner'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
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

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-32 space-y-4">
        <Spinner className="h-10 w-10 text-primary" />
        <p className="text-muted-foreground animate-pulse">Loading settings...</p>
      </div>
    )
  }

  if (!profile) return null

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-8 max-w-4xl"
    >
      <PageHeader title="Organization Settings" description="Manage your account profile and organization information." />

      {profile.profile_complete === false && (
        <div role="alert" className="rounded-lg border border-primary/40 bg-primary/5 p-4 text-sm">
          <p className="font-medium">Finish your organization profile</p>
          <p className="text-muted-foreground">
            Candidates see these details on every application page. Add a description and at
            least one domain tag, then save, before creating drives.
          </p>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Profile Card */}
        <Card className="border-border/50 bg-card/50">
          <CardHeader>
            <CardTitle>General</CardTitle>
            <CardDescription>Update your public facing organization identity</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex items-center gap-6 pb-6 border-b border-border/50">
              <Avatar className="h-24 w-24">
                <AvatarImage src={profile.logo_url} alt={profile.name} />
                <AvatarFallback className="text-2xl font-bold bg-primary/10 text-primary">
                  {profile.name.charAt(0)}
                </AvatarFallback>
              </Avatar>
              <div className="space-y-2">
                <h3 className="font-medium text-sm">Organization Logo</h3>
                <p className="text-sm text-muted-foreground">
                  Shown on your public application form. PNG, JPEG, SVG or WebP,
                  up to 2MB.
                </p>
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
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
               <div className="space-y-2">
                 <Label htmlFor="name" className="flex items-center gap-2">
                   <Building2 className="h-4 w-4" /> Organization Name
                 </Label>
                 <Input 
                   id="name" 
                   disabled={!canEdit}
                   value={profile.name} 
                   onChange={e => setProfile({ ...profile, name: e.target.value })} 
                 />
               </div>
               <div className="space-y-2">
                 <Label htmlFor="email" className="flex items-center gap-2">
                   <Mail className="h-4 w-4" /> Account Email
                 </Label>
                 <Input id="email" defaultValue={profile.email} disabled className="bg-muted/50 cursor-not-allowed" />
                 <p className="text-xs text-muted-foreground">Contact support to change your account email.</p>
               </div>
            </div>

            <div className="space-y-2">
               <Label htmlFor="description" className="flex items-center gap-2">
                 <AlignLeft className="h-4 w-4" /> Description
               </Label>
               <Textarea 
                 id="description" 
                 disabled={!canEdit}
                 value={profile.description} 
                 onChange={e => setProfile({ ...profile, description: e.target.value })} 
                 rows={4} 
                 placeholder="Tell candidates about your organization..."
               />
            </div>
          </CardContent>
        </Card>

        {/* Preferences */}
        <Card className="border-border/50 bg-card/50">
          <CardHeader>
            <CardTitle>Tags & Domains</CardTitle>
            <CardDescription>Categorize your organization to help candidates find you</CardDescription>
          </CardHeader>
          <CardContent>
             <div className="space-y-2">
               <Label htmlFor="tags" className="flex items-center gap-2">
                 <Tag className="h-4 w-4" /> Domain Tags (comma separated)
               </Label>
               <Input 
                 id="tags" 
                 disabled={!canEdit}
                 value={profile.domain_tags.join(', ')} 
                 onChange={e => setProfile({ ...profile, domain_tags: e.target.value.split(',').map(t => t.trim()).filter(Boolean) })} 
                 placeholder="Engineering, Marketing, Data Science..." 
               />
             </div>
          </CardContent>
        </Card>

        <Card className="border-border/50 bg-card/50">
          <CardHeader>
            <CardTitle>Email notifications</CardTitle>
            <CardDescription>What the organization&apos;s address is emailed about</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="notify-interview" className="flex flex-col items-start gap-1">
                <span>Interview completed</span>
                <span className="text-sm font-normal text-muted-foreground">
                  Email when a candidate finishes their interview
                </span>
              </Label>
              <Switch
                id="notify-interview"
                checked={profile.notify_on_interview ?? true}
                onCheckedChange={checked => setProfile({ ...profile, notify_on_interview: checked })}
                disabled={!canEdit}
              />
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-4">
          <Button type="button" variant="outline" onClick={() => loadProfile()}>
            Reset
          </Button>
          <Button type="submit" className="border-0" disabled={saving || !canEdit}>
            {saving ? <Spinner className="h-4 w-4 mr-2" /> : <Save className="h-4 w-4 mr-2" />}
            Save Changes
          </Button>
        </div>
      </form>

      {/* Appearance belongs to the person, not the organization, so it applies
          at once, needs no Save and is open to every role. */}
      <Card className="border-border/50 bg-card/50">
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            Choose light or dark, or follow your device. Saved in this browser.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ThemeSwitcher labelled />
        </CardContent>
      </Card>

      {/* Password — applies to the signed-in user, not the organization, so it
          is a separate form rather than part of Save Changes. */}
      <Card className="border-border/50 bg-card/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5" /> Password
          </CardTitle>
          <CardDescription>
            Change the password for {profile.user_email ?? 'your account'}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="current-password">Current password</Label>
              <Input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">At least 8 characters.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password">Confirm new password</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="flex justify-end">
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
        </CardContent>
      </Card>

      {/* Two-factor belongs to the person, like the password. */}
      <Card className="border-border/50 bg-card/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" /> Two-factor sign-in
          </CardTitle>
          <CardDescription>
            {profile.two_factor_enabled
              ? 'On. Signing in asks for a code from your authenticator app.'
              : 'Off. Add a code from an authenticator app (such as Google Authenticator) to every sign-in.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {recoveryCodes.length > 0 && (
            <div className="rounded-lg border border-border/50 p-4 text-sm space-y-2">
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
            {totpSetup && (
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <div className="rounded-lg bg-white p-2">
                  <QRCodeSVG value={totpSetup.otpauth_uri} size={160} />
                </div>
                <p className="text-sm text-muted-foreground">
                  Scan this with your authenticator app, or enter the key by hand:
                  <span className="block mt-1 font-mono break-all text-foreground">{totpSetup.secret}</span>
                </p>
              </div>
            )}
            {(totpSetup || profile.two_factor_enabled) && (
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
            )}
            {(totpSetup || profile.two_factor_enabled) && (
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
        </CardContent>
      </Card>

      {/* Owner-only, and irreversible. */}
      {can('owner') && (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" /> Delete this organization
            </CardTitle>
            <CardDescription>
              Permanently erases every drive, candidate, submission, interview
              transcript and audit entry. This cannot be undone.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleDeleteAccount} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="delete-password">Your password</Label>
                <Input
                  id="delete-password"
                  type="password"
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  Required even though you are signed in, so a borrowed session
                  cannot trigger this.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="delete-confirm">
                  Type <span className="font-mono font-semibold">{profile.name}</span> to confirm
                </Label>
                <Input
                  id="delete-confirm"
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  placeholder={profile.name}
                  required
                />
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={
                    deleting || !deletePassword || deleteConfirm !== profile.name
                  }
                >
                  {deleting && <Spinner className="h-4 w-4 mr-2" />}
                  Delete organization permanently
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </motion.div>
  )
}
