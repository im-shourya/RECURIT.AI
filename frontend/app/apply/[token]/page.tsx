'use client'

import { useState, useEffect, use } from 'react'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { LoadingScreen, StatusScreen } from '@/components/status-screen'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {

  User,
  Mail,
  Hash,
  Github,
  Globe,
  Linkedin,
  ArrowLeft,
  ArrowRight,
  Check,
  Calendar,
  Brain,
  Clock,
  CheckCircle,
  X,
} from '@/components/icons'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { api, type DrivePublicResponse } from '@/lib/api'

const skills = [
  'JavaScript', 'TypeScript', 'React', 'Next.js', 'Vue.js', 'Angular',
  'Node.js', 'Python', 'Java', 'Go', 'Rust', 'C++',
  'HTML/CSS', 'Tailwind CSS', 'GraphQL', 'REST API',
  'PostgreSQL', 'MongoDB', 'Redis', 'Docker',
  'AWS', 'GCP', 'Azure', 'CI/CD',
  'UI/UX Design', 'Figma', 'Adobe XD',
  'Git', 'Agile', 'Problem Solving',
]

const RESUME_MAX_BYTES = 5 * 1024 * 1024

/** Same rules the server applies; '' when the file is fine. */
const STEP_NAMES = ['Your details', 'Skills and consent'] as const

function resumeProblem(file: File): string {
  if (!/\.(pdf|docx)$/i.test(file.name)) return 'Upload a PDF or Word (.docx) document.'
  if (file.size > RESUME_MAX_BYTES) return 'Your résumé must be 5 MB or smaller.'
  return ''
}

const domains = [
  'Frontend Development',
  'Backend Development',
  'Full Stack Development',
  'Mobile Development',
  'UI/UX Design',
  'Data Science',
  'Machine Learning',
  'DevOps',
  'Cloud Computing',
  'Cybersecurity',
]

export default function ApplyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const [step, setStep] = useState(1)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isComplete, setIsComplete] = useState(false)
  const [selectedSkills, setSelectedSkills] = useState<string[]>([])
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    regNo: '',
    primaryDomain: '',
    githubUrl: '',
    linkedinUrl: '',
    websiteUrl: '',
  })

  const [resume, setResume] = useState<File | null>(null)
  const [resumeError, setResumeError] = useState('')
  const [ageConfirmed, setAgeConfirmed] = useState(false)

  const [drive, setDrive] = useState<DrivePublicResponse | null>(null)
  const [loadingDrive, setLoadingDrive] = useState(true)
  const [driveError, setDriveError] = useState('')

  useEffect(() => {
    api.getDriveForApply(token)
      .then(setDrive)
      .catch(err => setDriveError(err.message || 'Drive not found'))
      .finally(() => setLoadingDrive(false))
  }, [token])

  const updateFormData = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  const toggleSkill = (skill: string) => {
    setSelectedSkills((prev) =>
      prev.includes(skill)
        ? prev.filter((s) => s !== skill)
        : prev.length < 10
        ? [...prev, skill]
        : prev
    )
  }

  const canSubmit = () => {
    return (
      formData.name &&
      formData.email &&
      formData.primaryDomain &&
      selectedSkills.length >= 3 &&
      resume && !resumeError && ageConfirmed &&
      formData.githubUrl && formData.linkedinUrl
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!drive || !resume) return
    setIsSubmitting(true)

    try {
      await api.submitApplication(token, {
        name: formData.name,
        email: formData.email,
        reg_no: formData.regNo || undefined,
        skills: selectedSkills,
        primary_domain: formData.primaryDomain,
        github_url: formData.githubUrl || undefined,
        linkedin_url: formData.linkedinUrl || undefined,
        website_url: formData.websiteUrl || undefined,
        confirm_age: ageConfirmed,
      }, resume)

      setIsComplete(true)
      toast.success('Application submitted successfully!')
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Submission failed'
      toast.error('Failed to submit application', { description: message })
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isComplete) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5 }}
          className="w-full max-w-md"
        >
          <Card className="border-border/50 bg-card/50">
            <CardContent className="p-8 text-center">
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 200, damping: 15, delay: 0.2 }}
                className="inline-flex items-center justify-center h-20 w-20 rounded-full bg-emerald/10 mb-6"
              >
                <CheckCircle className="h-10 w-10 text-emerald" />
              </motion.div>

              <h1 className="text-2xl font-semibold mb-2">Application Submitted!</h1>
              <p className="text-muted-foreground mb-6">
                Thank you for applying to <strong>{drive?.name}</strong> at{' '}
                <strong>{drive?.organisation_name}</strong>.
              </p>

              <div className="p-4 rounded-lg bg-muted/50 text-left mb-6">
                <h3 className="font-medium mb-2">What&apos;s Next?</h3>
                <ul className="space-y-2 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-emerald mt-0.5" />
                    <span>You will receive a confirmation email shortly.</span>
                  </li>
                  {drive?.task_type === 'github' ? (
                    <li className="flex items-start gap-2">
                      <Check className="h-4 w-4 text-emerald mt-0.5" />
                      <span>Your GitHub project will be analyzed by our AI.</span>
                    </li>
                  ) : (
                    <li className="flex items-start gap-2">
                      <Check className="h-4 w-4 text-emerald mt-0.5" />
                      <span>Complete your assigned task and submit before the deadline.</span>
                    </li>
                  )}
                  <li className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-emerald mt-0.5" />
                    <span>You will receive an AI interview link via email.</span>
                  </li>
                </ul>
              </div>

              <p className="mb-6 text-sm text-muted-foreground">
                Your private submission and status link has been emailed to you.
                Check your inbox (and spam folder).
              </p>

              <Button asChild variant="outline">
                <Link href="/">
                  Back to Home
                </Link>
              </Button>
            </CardContent>
          </Card>
        </motion.div>
      </div>
    )
  }

  if (loadingDrive) return <LoadingScreen label="Loading the application form…" />

  if (driveError || !drive) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="border-border/50 bg-card/50 max-w-md w-full">
          <CardContent className="p-8 text-center">
            <X className="h-12 w-12 text-destructive mx-auto mb-4" />
            <h1 className="text-xl font-semibold mb-2">Drive Not Found</h1>
            <p className="text-muted-foreground mb-4">{driveError || 'This drive does not exist or has been closed.'}</p>
            <Button asChild variant="outline">
              <Link href="/">Back to Home</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b border-border/50 bg-card/50 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-0.5">
            <span className="text-lg font-extrabold tracking-tight">
              RECRUIT<span className="text-link">.</span>AI
            </span>
          </Link>
          <Badge variant="secondary" className="bg-primary/10 text-link border-primary/20">
            {drive.organisation_name}
          </Badge>
        </div>
      </header>

      {/* Main Content */}
      <main id="main-content" className="max-w-3xl mx-auto px-4 py-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          {/* Drive Info Card */}
          <Card className="border-border/50 bg-card/50 mb-8">
            <CardHeader className="pb-4">
              <div className="flex items-start justify-between">
                <div>
                  <CardTitle className="text-2xl"><h1>{drive.name}</h1></CardTitle>
                  <CardDescription className="mt-1">
                    {drive.organisation_name}
                  </CardDescription>
                </div>
                <Badge className="border-0">
                  {drive.domain}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {drive.task_description && (
                <p className="text-muted-foreground text-sm">{drive.task_description}</p>
              )}
              <div className="flex flex-wrap gap-4 text-sm">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Calendar className="h-4 w-4" />
                  <span>Apply by {new Date(drive.apply_deadline).toLocaleDateString()}</span>
                </div>
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Brain className="h-4 w-4" />
                  <span className="capitalize">{drive.question_level} level</span>
                </div>
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Clock className="h-4 w-4" />
                  <span>Up to 30 min AI interview</span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Application Form */}
          <Card className="border-border/50 bg-card/50">
            <CardContent className="p-6 sm:p-8">
              {/* Where the candidate is in the form: count, bar and named steps */}
              <div className="mb-8 space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">Step {step} of {STEP_NAMES.length}</span>
                  <span className="tabular-nums text-muted-foreground">{Math.round((step / STEP_NAMES.length) * 100)}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Application form progress"
                  aria-valuemin={1}
                  aria-valuemax={STEP_NAMES.length}
                  aria-valuenow={step}
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="h-full rounded-full bg-link transition-[width] duration-300 motion-reduce:transition-none"
                    style={{ width: `${(step / STEP_NAMES.length) * 100}%` }}
                  />
                </div>
                <ol className="flex items-center gap-3 text-sm">
                  {STEP_NAMES.map((name, i) => (
                    <li key={name} aria-current={i + 1 === step ? 'step' : undefined} className="flex min-w-0 items-center gap-2">
                      {i > 0 && <span aria-hidden className="h-px w-6 bg-border" />}
                      <span
                        className={cn(
                          'flex size-5 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums',
                          i + 1 < step && 'border-foreground bg-foreground text-background',
                          i + 1 === step && 'border-foreground text-foreground',
                          i + 1 > step && 'border-border text-muted-foreground',
                        )}
                      >
                        {i + 1 < step ? <Check className="size-3" aria-hidden /> : i + 1}
                      </span>
                      <span className={cn('truncate', i + 1 === step ? 'font-medium text-foreground' : 'text-muted-foreground')}>{name}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <form onSubmit={handleSubmit}>
                <AnimatePresence mode="wait">
                  {step === 1 ? (
                    <motion.div
                      key="step1"
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                      transition={{ duration: 0.3 }}
                      className="space-y-6"
                    >
                      <div>
                        <h2 className="text-xl font-semibold mb-1">Personal Information</h2>
                        <p className="text-muted-foreground text-sm">
                          Tell us about yourself
                        </p>
                      </div>

                      <div className="space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="name">Full Name *</Label>
                          <div className="relative">
                            <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                              id="name"
                              placeholder="John Doe"
                              value={formData.name}
                              onChange={(e) => updateFormData('name', e.target.value)}
                              className="pl-10"
                              required
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="email">Email Address *</Label>
                          <div className="relative">
                            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                              id="email"
                              type="email"
                              placeholder="john@example.com"
                              value={formData.email}
                              onChange={(e) => updateFormData('email', e.target.value)}
                              className="pl-10"
                              required
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="regNo">Registration / Roll Number</Label>
                          <div className="relative">
                            <Hash className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                              id="regNo"
                              placeholder="2024CS001"
                              value={formData.regNo}
                              onChange={(e) => updateFormData('regNo', e.target.value)}
                              className="pl-10"
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="primaryDomain">Primary Domain *</Label>
                          <Select
                            value={formData.primaryDomain}
                            onValueChange={(value) => updateFormData('primaryDomain', value)}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Select your primary domain" />
                            </SelectTrigger>
                            <SelectContent>
                              {domains.map((domain) => (
                                <SelectItem key={domain} value={domain}>
                                  {domain}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Profiles: GitHub and LinkedIn are required, the website is optional */}
                        <div className="space-y-2">
                          <Label htmlFor="githubUrl">
                            GitHub profile *
                          </Label>
                          <div className="relative">
                            <Github className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                              id="githubUrl"
                              placeholder="https://github.com/username"
                              value={formData.githubUrl}
                              onChange={(e) => updateFormData('githubUrl', e.target.value)}
                              className="pl-10"
                              required
                            />
                          </div>
                          {drive.task_type === 'github' && (
                            <p className="text-xs text-muted-foreground">
                              We will analyze your best projects using AI
                            </p>
                          )}
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="space-y-2">
                            <Label htmlFor="linkedinUrl">
                              LinkedIn profile *
                            </Label>
                            <div className="relative">
                              <Linkedin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                              <Input
                                id="linkedinUrl"
                                placeholder="linkedin.com/in/username"
                                value={formData.linkedinUrl}
                                onChange={(e) => updateFormData('linkedinUrl', e.target.value)}
                                className="pl-10"
                                required
                              />
                            </div>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="websiteUrl">
                              Website or portfolio <span className="font-normal text-muted-foreground">(optional)</span>
                            </Label>
                            <div className="relative">
                              <Globe className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                              <Input
                                id="websiteUrl"
                                placeholder="yourname.dev"
                                value={formData.websiteUrl}
                                onChange={(e) => updateFormData('websiteUrl', e.target.value)}
                                className="pl-10"
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-end border-t border-border pt-6">
                        <Button
                          type="button"
                          onClick={() => setStep(2)}
                          disabled={!formData.name || !formData.email || !formData.primaryDomain || !formData.githubUrl || !formData.linkedinUrl}
                          className="border-0"
                        >
                          Continue
                          <ArrowRight className="ml-2 h-4 w-4" />
                        </Button>
                      </div>
                      {!(formData.name && formData.email && formData.primaryDomain && formData.githubUrl && formData.linkedinUrl) && (
                        <p className="-mt-3 text-right text-sm text-muted-foreground">Fill in the required fields (*) to continue.</p>
                      )}
                    </motion.div>
                  ) : (
                    <motion.div
                      key="step2"
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                      transition={{ duration: 0.3 }}
                      className="space-y-6"
                    >
                      <div>
                        <h2 className="text-xl font-semibold mb-1">Your Skills</h2>
                        <p className="text-muted-foreground text-sm">
                          Select 3-10 skills that best describe your expertise
                        </p>
                      </div>

                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="text-sm text-muted-foreground">
                            Selected: {selectedSkills.length}/10
                          </span>
                          {selectedSkills.length < 3 && (
                            <span className="text-sm text-amber">
                              Select at least 3 skills
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {skills.map((skill) => {
                            const isSelected = selectedSkills.includes(skill)
                            return (
                              <button
                                key={skill}
                                type="button"
                                onClick={() => toggleSkill(skill)}
                                className={cn(
                                  'px-3 py-1.5 rounded-full text-sm font-medium transition-all',
                                  isSelected
                                    ? 'bg-primary text-primary-foreground scale-105'
                                    : 'bg-muted text-muted-foreground hover:bg-muted/80'
                                )}
                              >
                                {isSelected && <Check className="inline h-3 w-3 mr-1" />}
                                {skill}
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="resume">Résumé (PDF or Word, up to 5 MB) *</Label>
                        <Input
                          id="resume"
                          type="file"
                          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                          required
                          aria-invalid={!!resumeError}
                          aria-describedby="resume-error resume-help"
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null
                            setResume(file)
                            setResumeError(file ? resumeProblem(file) : '')
                          }}
                        />
                        <p id="resume-error" role="alert" className="text-sm text-destructive">
                          {resumeError}
                        </p>
                        <p id="resume-help" className="text-xs text-muted-foreground">
                          Your résumé is read by AI to match it to the role and to prepare your
                          interview questions; contact details are removed first.
                        </p>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-start gap-3">
                          <Checkbox
                            id="confirm-age"
                            checked={ageConfirmed}
                            onCheckedChange={v => setAgeConfirmed(v === true)}
                            aria-required="true"
                          />
                          <Label htmlFor="confirm-age" className="text-sm font-normal leading-snug">
                            I am 18 or older, and I have read the{' '}
                            <Link href="/privacy" className="underline underline-offset-2" target="_blank">
                              Privacy Policy
                            </Link>{' '}
                            and{' '}
                            <Link href="/ai" className="underline underline-offset-2" target="_blank">
                              how AI is used
                            </Link>
                            .
                          </Label>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          RECRUIT.AI is offered in India only. Applicants must be 18 or older.
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-3 border-t border-border pt-6">
                        <Button type="button" variant="ghost" onClick={() => setStep(1)}>
                          <ArrowLeft className="mr-2 h-4 w-4" />
                          Back
                        </Button>
                        <Button
                          type="submit"
                          disabled={!canSubmit() || isSubmitting}
                          className="border-0"
                        >
                          {isSubmitting ? (
                            <Spinner className="h-4 w-4" />
                          ) : (
                            <>
                              Submit Application
                              <ArrowRight className="ml-2 h-4 w-4" />
                            </>
                          )}
                        </Button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </form>
            </CardContent>
          </Card>
        </motion.div>
      </main>
    </div>
  )
}
