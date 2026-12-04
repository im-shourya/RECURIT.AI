'use client'

import { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { QRCodeSVG } from 'qrcode.react'
import {
  ArrowLeft,
  Copy,
  ExternalLink,
  Users,
  Brain,
  Link as LinkIcon,
  AlertCircle,
  MoreHorizontal,
  Pencil,
  Trash2
} from 'lucide-react'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/ui/status-badge'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { 
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger 
} from '@/components/ui/dropdown-menu'
import { toast } from 'sonner'
import Link from 'next/link'
import { api, DriveDetailResponse, type ApplicantResponse } from '@/lib/api'
import { useAuth } from '@/lib/auth-context'
import { safeExternalUrl, errMsg } from '@/lib/utils'

export default function DriveDetailsPage() {
  const { can } = useAuth()
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  
  const [drive, setDrive] = useState<DriveDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [editOpen, setEditOpen] = useState(false)
  const [editForm, setEditForm] = useState({ name: '', domain: '', task_description: '' })
  const [savingEdit, setSavingEdit] = useState(false)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Drive detail embeds only a preview; the rest is paged in on request.
  const [more, setMore] = useState<ApplicantResponse[]>([])
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    async function fetchDrive() {
      try {
        const data = await api.getDrive(id)
        setDrive(data)
      } catch (err: unknown) {
        setError(errMsg(err) || 'Failed to fetch drive')
      } finally {
        setLoading(false)
      }
    }
    if (id) fetchDrive()
  }, [id])

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-32 space-y-4">
        <Spinner className="h-10 w-10 text-primary" />
        <p className="text-muted-foreground animate-pulse">Loading drive details...</p>
      </div>
    )
  }

  if (error || !drive) {
    return (
      <div className="flex flex-col items-center justify-center py-32 space-y-4">
        <div className="p-4 bg-destructive/10 rounded-full">
          <AlertCircle className="h-8 w-8 text-destructive" />
        </div>
        <h2 className="text-xl font-semibold">Drive not found</h2>
        <p className="text-muted-foreground">{error}</p>
        <Button variant="outline" onClick={() => router.push('/dashboard/drives')}>
          Back to Drives
        </Button>
      </div>
    )
  }

  const applicants = [...drive.applicants, ...more]

  const loadMore = async () => {
    setLoadingMore(true)
    try {
      const page = await api.listDriveApplicants(drive.id, { offset: applicants.length, limit: 25 })
      setMore([...more, ...page.items])
    } catch (err: unknown) {
      toast.error('Could not load more applicants', { description: errMsg(err) })
    } finally {
      setLoadingMore(false)
    }
  }

  const applyLink = typeof window !== 'undefined' ? `${window.location.origin}/apply/${drive.link_token}` : ''

  const copyLink = () => {
    navigator.clipboard.writeText(applyLink)
    toast.success('Apply link copied to clipboard!')
  }

  const toggleStatus = async () => {
    try {
      const newStatus = drive.status === 'active' ? 'closed' : 'active'
      await api.updateDriveStatus(drive.id, newStatus)
      setDrive({ ...drive, status: newStatus })
      toast.success(`Drive is now ${newStatus}`)
    } catch (err: unknown) {
      toast.error('Failed to update status', { description: errMsg(err) })
    }
  }

  const openEdit = () => {
    setEditForm({
      name: drive.name,
      domain: drive.domain,
      task_description: drive.task_description ?? '',
    })
    setEditOpen(true)
  }

  const setAutoInvite = async (on: boolean) => {
    if (!drive) return
    try {
      const updated = await api.updateDrive(drive.id, { auto_invite: on })
      setDrive({ ...drive, ...updated })
      toast.success(on ? 'Good fits will be invited automatically' : 'Invites now wait for you')
    } catch (err: unknown) {
      toast.error('Could not change the setting', { description: errMsg(err) })
    }
  }

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingEdit(true)
    try {
      const updated = await api.updateDrive(drive.id, editForm)
      // The PATCH response is a DriveResponse; the page holds a detail object,
      // so merge rather than replace or the applicant list disappears.
      setDrive({ ...drive, ...updated })
      setEditOpen(false)
      toast.success('Drive updated')
    } catch (err: unknown) {
      toast.error('Could not update the drive', { description: errMsg(err) })
    } finally {
      setSavingEdit(false)
    }
  }

  /**
   * Deleting takes every applicant with it, so the API refuses with 409 unless
   * ?confirm=true. The dialog spells out the count before we send it.
   */
  const confirmDelete = async () => {
    setDeleting(true)
    try {
      await api.deleteDrive(drive.id, true)
      toast.success('Drive deleted')
      router.push('/dashboard/drives')
    } catch (err: unknown) {
      toast.error('Could not delete the drive', { description: errMsg(err) })
      setDeleting(false)
    }
  }

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-8 pb-10"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Button variant="ghost" onClick={() => router.back()} className="mb-2 -ml-3">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back
          </Button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="min-w-0 break-words [overflow-wrap:anywhere] text-3xl font-bold tracking-tight">{drive.name}</h1>
            <Badge 
              variant="secondary" 
              className={drive.status === 'active' ? 'bg-emerald/10 text-emerald' : 'bg-muted text-muted-foreground'}
            >
              {drive.status}
            </Badge>
          </div>
          <p className="text-muted-foreground mt-1">
            {drive.domain} • Created {new Date(drive.created_at).toLocaleDateString()}
          </p>
        </div>
        
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={copyLink}>
            <Copy className="mr-2 h-4 w-4" />
            Copy Link
          </Button>
          {can('admin') && (
            <>
              <Button variant="outline" onClick={openEdit}>
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </Button>
              <Button
                variant={drive.status === 'active' ? 'outline' : 'default'}
                onClick={toggleStatus}
              >
                {drive.status === 'active' ? 'Close Drive' : 'Reopen Drive'}
              </Button>
            </>
          )}
          {can('owner') && (
            <Button
              variant="ghost"
              size="icon"
              className="text-destructive"
              aria-label="Delete drive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Edit. task_type and the apply link are deliberately not editable:
          switching flows mid-round strands applicants, and rotating the token
          breaks every share and QR code already handed out. */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <form onSubmit={saveEdit}>
            <DialogHeader>
              <DialogTitle>Edit drive</DialogTitle>
              <DialogDescription>
                The apply link and the task type stay as they are.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="drive-name">Name</Label>
                <Input
                  id="drive-name"
                  value={editForm.name}
                  minLength={2}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="drive-domain">Domain</Label>
                <Input
                  id="drive-domain"
                  value={editForm.domain}
                  minLength={2}
                  onChange={(e) => setEditForm({ ...editForm, domain: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="drive-task">Task description</Label>
                <Textarea
                  id="drive-task"
                  rows={4}
                  value={editForm.task_description}
                  onChange={(e) =>
                    setEditForm({ ...editForm, task_description: e.target.value })
                  }
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit && <Spinner className="mr-2 h-4 w-4" />}
                Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this drive?</DialogTitle>
            <DialogDescription>
              {drive.applicant_count > 0 ? (
                <>
                  This also permanently erases{' '}
                  <strong>{drive.applicant_count} applicant(s)</strong>, including
                  their submissions and interview transcripts. This cannot be
                  undone. Closing the drive keeps the data.
                </>
              ) : (
                <>This drive has no applicants. This cannot be undone.</>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={deleting}>
              {deleting && <Spinner className="mr-2 h-4 w-4" />}
              Delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Drive Info */}
        <Card className="lg:col-span-2 border-border/50 bg-card/50">
          <CardHeader>
            <CardTitle>Drive Configuration</CardTitle>
            <CardDescription>Settings and details for this recruitment drive</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <span className="text-sm text-muted-foreground">Task Type</span>
                <p className="font-medium capitalize flex items-center gap-2">
                  <Brain className="h-4 w-4 text-primary" /> {drive.task_type === 'github' ? 'GitHub project' : 'Custom task'}
                </p>
              </div>
              <div className="space-y-1">
                <span className="text-sm text-muted-foreground">Level</span>
                <p className="font-medium capitalize">{drive.question_level}</p>
              </div>
              <div className="space-y-1">
                <span className="text-sm text-muted-foreground">Apply Deadline</span>
                <p className="font-medium">{new Date(drive.apply_deadline).toLocaleDateString()}</p>
              </div>
              <div className="space-y-1">
                <span className="text-sm text-muted-foreground">Task Deadline</span>
                <p className="font-medium">
                  {drive.task_deadline ? new Date(drive.task_deadline).toLocaleDateString() : 'N/A'}
                </p>
              </div>
            </div>
            <label htmlFor="auto-invite" className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border p-4">
              <div>
                <span className="text-sm font-medium">Invite good fits automatically</span>
                <p className="text-sm text-muted-foreground mt-1">When on, candidates the AI judges a fit after they submit are emailed their interview link straight away. When off, the AI only suggests, and you press Invite. Candidates are never rejected automatically.</p>
                {!can('admin') && (
                  <p className="text-xs text-muted-foreground mt-1">Only admins can change this.</p>
                )}
              </div>
              <Switch
                id="auto-invite"
                checked={!!drive.auto_invite}
                onCheckedChange={setAutoInvite}
                disabled={!can('admin')}
              />
            </label>

            {drive.task_description && (
              <div className="space-y-2 pt-4 border-t border-border/50">
                <span className="text-sm text-muted-foreground">Task Description</span>
                <p className="text-sm p-4 rounded-lg bg-muted/30">{drive.task_description}</p>
              </div>
            )}
            
            <div className="space-y-2 pt-4 border-t border-border/50">
              <span className="text-sm text-muted-foreground">Public Apply Link</span>
              <div className="flex items-center gap-2">
                <code className="text-sm bg-muted/50 p-2 rounded-md flex-1 truncate">{applyLink}</code>
                <Button size="icon" variant="ghost" aria-label="Copy apply link" onClick={copyLink}><Copy className="h-4 w-4" /></Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* QR Code & Pulse */}
        <Card className="border-border/50 bg-card/50 flex items-center justify-center p-6 lg:col-span-1">
          <div className="text-center space-y-4">
            <h3 className="font-medium">Scan to Apply</h3>
            <div className="bg-white p-4 rounded-xl inline-block shadow-sm">
              <QRCodeSVG
                value={applyLink}
                size={160}
                bgColor="#ffffff"
                fgColor="#000000"
                level="H"
              />
            </div>
            <p className="text-xs text-muted-foreground px-4">
              Candidates can scan this on any device to open the application portal.
            </p>
          </div>
        </Card>
      </div>

      {/* Applicants List */}
      <Card className="border-border/50 bg-card/50">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              Applicants
            </CardTitle>
            <CardDescription>Manage and review {applicants.length} of {drive.applicant_count} candidates</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {applicants.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">
              No applicants yet. Share your drive link to get started!
            </div>
          ) : (
            <div className="space-y-4">
              {applicants.map((candidate) => (
               <div key={candidate.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-4 border border-border/50 rounded-lg hover:border-primary/30 transition-colors gap-4">
                 <div className="flex min-w-0 items-center gap-4">
                   <div className="h-10 w-10 bg-primary/10 rounded-full flex items-center justify-center text-primary font-bold">
                     {candidate.name.charAt(0)}
                   </div>
                   <div>
                     <p className="font-semibold">{candidate.name}</p>
                     <p className="text-sm text-muted-foreground flex items-center gap-2">
                       {candidate.email} • {new Date(candidate.applied_at).toLocaleDateString()}
                     </p>
                   </div>
                 </div>
                 
                 <div className="flex items-center gap-4 justify-between sm:justify-end">
                   <div className="flex gap-2">
                     <StatusBadge status={candidate.status} />
                     {candidate.interview?.total_score != null && (
                       <Badge variant="outline" className="tabular-nums">
                         {candidate.interview.total_score}%
                       </Badge>
                     )}
                   </div>
                   
                   <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label={`Actions for ${candidate.name}`}><MoreHorizontal className="h-4 w-4" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {safeExternalUrl(candidate.github_url) && (
                          <DropdownMenuItem onClick={() => window.open(safeExternalUrl(candidate.github_url), '_blank', 'noopener,noreferrer')}>
                            <LinkIcon className="h-4 w-4 mr-2" /> View GitHub
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem asChild>
                          <Link href={`/dashboard/applicants/${candidate.id}`}>
                            <ExternalLink className="h-4 w-4 mr-2" /> View Full Profile
                          </Link>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                   </DropdownMenu>
                 </div>
               </div>
              ))}
              {applicants.length < drive.applicant_count && (
                <div className="flex justify-center pt-2">
                  <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
                    {loadingMore && <Spinner className="mr-2 h-4 w-4" />}
                    Load more
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
      
    </motion.div>
  )
}
