# Frontend pages

Every page of the website: who uses it, what it does and what it calls. The code
for each is in `frontend/app/`, in the folder that matches its address.

Parts in square brackets, such as `[token]`, change for each person or record.
**Calls** lists functions in `frontend/lib/api.ts`; the
[API reference](api.md) describes the endpoints behind them.

## Public pages

| Address | What it's for |
|:--|:--|
| `/` | Home page |
| `/ai` | Explains to candidates how we use AI |
| `/privacy` | Privacy policy |
| `/terms` | Terms of service |
| `/cookies` | Cookie policy |
| `/subprocessors` | Companies that process data for us |
| `/third-party-notices` | Licences of the software we use, read from `THIRD_PARTY_NOTICES.md` |

The policy pages share `components/legal-page.tsx`. They call no API.

## Sign-in pages

| Address | What you do there | Calls |
|:--|:--|:--|
| `/auth/register` | Create an account. Nothing is saved until you confirm your email | `register` |
| `/auth/verify-email?token=…` | Confirm your email from the link we sent | `verifyEmail` |
| `/auth/login` | Sign in, with a second code if you use two-factor | `login`, `loginTwoFactor`, `getOAuthProviders` |
| `/auth/oauth/complete` | Name your organisation after signing up with Google or GitHub | `getPendingOAuthSignup`, `completeOAuthSignup` |
| `/auth/forgot-password` | Ask for a reset link | `forgotPassword` |
| `/auth/reset-password?token=…` | Choose a new password. Invited teammates use this too | `resetPassword` |

## Recruiter pages

You must be signed in. `frontend/proxy.ts` sends signed-out visitors to the
sign-in page, but **the API does the real security check** on every request.

All of them share the sidebar in `app/(dashboard)/layout.tsx` and the
notification bell, which checks for news every minute.

**Calls:** `switchOrganisation`, `logout`, `getNotifications`,
`markNotificationRead`, `markAllNotificationsRead`

### Overview: `/dashboard`

Shows candidates waiting for you, application trends and how far candidates
have got.

**Calls:** `getAnalytics`, `listApplicants`, `listDrives`

### All drives: `/dashboard/drives`

Lists your hiring drives.

**Calls:** `listDrives`

### New drive: `/dashboard/drives/new`

Creates a drive in four steps: basic information, task, interview, review. The
API accepts it only from an **admin or owner**, once the organisation's profile
is complete.

**Calls:** `createDrive`

### One drive: `/dashboard/drives/[id]`

Shows a drive's settings, apply link, QR code and candidates.

| To do this | You must be |
|:--|:--|
| View it | Any member |
| Edit, open or close it | Admin or owner |
| Delete it and all its candidates | Owner |

**Calls:** `getDrive`, `listDriveApplicants`, `updateDrive`, `updateDriveStatus`, `deleteDrive`

### Candidates: `/dashboard/applicants`

Searches and filters everyone who applied. Add `?status=submitted` to the
address to open it filtered. You can export a spreadsheet; admins and owners can
decide on up to 100 people at once.

**Calls:** `listApplicants`, `exportApplicants`, `bulkDecision`

### One candidate: `/dashboard/applicants/[id]`

Shows everything about one person: profile, résumé, work, interview and
integrity flags.

| To do this | You must be |
|:--|:--|
| Read it and open their files | Any member |
| Invite, select, reject or resend an email | Admin or owner |
| Erase their data | Owner |

Files open through links that expire after five minutes, so the page asks for
one each time you click.

**Calls:** `getApplicant`, `getInterviewDetail`, `getInterviewSnapshots`,
`getResumeFileLink`, `getSubmissionFileLink`, `getRecordingFileLink`,
`inviteToInterview`, `decideApplicant`, `resendEmail`, `deleteApplicant`

### Analytics: `/dashboard/analytics`

Charts your candidates by stage, by drive and over time.

**Calls:** `getAnalytics`

### Activity: `/dashboard/audit`

Shows who did what and when. Only admins and owners see team and account events.

**Calls:** `listAudit`

### Team: `/dashboard/team`

Lists your teammates. Only the **owner** can invite, change roles or remove people.

**Calls:** `listTeam`, `inviteMember`, `updateMemberRole`, `removeMember`

### Settings: `/dashboard/settings`

Changes your organisation's profile and logo (admin or owner), your password and
two-factor sign-in (anyone). The owner can delete the whole organisation.

**Calls:** `getMe`, `updateMe`, `uploadLogo`, `removeLogo`, `changePassword`,
`twoFactorSetup`, `twoFactorEnable`, `twoFactorDisable`, `deleteAccount`

## Candidate pages

Candidates have no account. A random code in the address is their key, so
**anyone with the link can open the page**. Search engines are told not to list
these pages.

### Apply: `/apply/[token]`

The application form for one drive. The code is the same for every applicant.

**Calls:** `getDriveForApply`, `submitApplication`

### Submit work: `/submit/[token]`

Uploads the candidate's task (up to 10 MB) or repository link before the deadline.

**Calls:** `uploadSubmissionFile`, `submitTask`

### Track an application: `/status/[token]`

Shows the candidate's progress, and lets them download, correct or delete
their data.

**Calls:** `getOwnStatus`, `exportOwnData`, `requestCorrection`, `eraseOwnData`

### Interview: `/interview/[token]`

The interview itself, in this order:

1. **Consent:** explains the interview and asks for three agreements.
2. **Device check:** tests the camera, microphone, screen sharing and that only one screen is connected.
3. **Interview:** asks questions aloud and on screen. The candidate speaks or types.
4. **Finish:** saves the interview and says it's complete.

| Part | File | How it works |
|:--|:--|:--|
| Spoken answers | `useVoiceAnswer.ts` | Sends the answer after 4 seconds of silence, or 2 minutes of speech |
| Photos and screenshots | `useSnapshots.ts` | Takes one at a random moment every 20 to 40 seconds |
| Animated interviewer | `components/interview/ai-orb.tsx` | Moves while the AI speaks or listens |

**Calls:** `getInterviewConfig`, `startInterview`, `getQuestionAudio`,
`transcribeAnswer`, `submitAnswer`, `uploadInterviewSnapshot`,
`reportInterviewEvent`, `endInterview`

## Error pages

| File | When you see it |
|:--|:--|
| `not-found.tsx` | The address doesn't exist |
| `error.tsx` | A page crashed |
| `global-error.tsx` | The whole site crashed |

## Add a page

1. Create `frontend/app/<address>/page.tsx`.
2. Put any new API call in `frontend/lib/api.ts`, never in the page.
3. Handle three states: loading, empty and error.
4. For a candidate page, copy the `layout.tsx` from `app/status/[token]/` so search engines skip it.
5. Add the page to this list.
