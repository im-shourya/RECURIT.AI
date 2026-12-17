/**
 * Where the browser sends API calls.
 *
 * Every call goes to this app's own origin, and next.config.mjs rewrites
 * /api/* to the backend. That keeps the session cookie first-party: set by
 * the API's own domain it would be a third-party cookie, which Safari drops.
 */
const API_PROXY_BASE = '';

/**
 * The backend itself, used only for the two large candidate uploads. They
 * are authenticated by the token in the path rather than the session cookie,
 * so they gain nothing from the proxy and would only pay for the extra hop.
 */
const API_DIRECT_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

/**
 * Sent on every call. The API refuses cookie-authenticated writes without
 * it: a cross-site form cannot set a custom header, so it closes CSRF.
 */
const CSRF_HEADERS = { 'X-Requested-With': 'fetch' };

/**
 * The session lives in an httpOnly cookie the browser attaches by itself, so
 * no script, this one included, can read the token. A 401 inside the
 * dashboard means it expired; anywhere else it is just "not signed in",
 * which public pages expect.
 */
/** An Error that remembers the HTTP status, so callers can tell 401 from 5xx. */
export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

function handleUnauthorized(): never {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/dashboard')) {
    window.location.href = '/auth/login';
  }
  throw new ApiError('Unauthorized', 401);
}

async function failureMessage(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => ({}));
  // A 422 carries a list of field errors rather than a string, which would
  // otherwise reach the toast as "[object Object]".
  if (Array.isArray(body.detail)) {
    const messages = body.detail
      .map((e: { msg?: string }) => e.msg?.replace(/^Value error, /, ''))
      .filter(Boolean);
    if (messages.length) return messages.join('. ');
  }
  if (body.detail) return body.detail;
  // No reason from the server: plain words, never a bare status code on a candidate's screen.
  if (res.status >= 500) return 'Our server had a problem. Please try again in a minute.';
  return `${fallback} (error ${res.status}).`;
}

// ── Typed fetch wrapper ──
async function request<T>(
  path: string,
  options: RequestInit = {},
  auth: boolean = false,
): Promise<T> {
  const { data } = await requestWithResponse<T>(path, options, auth);
  return data;
}

/**
 * Like request(), but also hands back the Response.
 *
 * Pagination totals travel in X-Total-Count rather than the body, so the
 * caller needs the headers. Only used where that matters.
 */
async function requestWithResponse<T>(
  path: string,
  options: RequestInit = {},
  auth = false,
  asBlob = false,
): Promise<{ data: T; response: Response }> {
  const response = await fetch(`${API_PROXY_BASE}${path}`, {
    ...options,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...CSRF_HEADERS,
      ...(options.headers as Record<string, string>),
    },
  });

  if (response.status === 401 && auth) handleUnauthorized();

  if (!response.ok) {
    throw new ApiError(await failureMessage(response, 'Request failed'), response.status);
  }

  // 204 responses carry no body, so parsing one as JSON would throw on an
  // otherwise successful request.
  if (response.status === 204) {
    return { data: undefined as T, response };
  }

  return { data: (asBlob ? await response.blob() : await response.json()) as T, response };
}

// ══════════════════════════════════════════════
// API TYPES (mirror backend Pydantic schemas)
// ══════════════════════════════════════════════

export type Role = 'owner' | 'admin' | 'member';

export interface OrgProfile {
  id: string;
  name: string;
  email: string;
  description: string;
  domain_tags: string[];
  logo_url: string;
  created_at: string;
  /** Email recruiters when a candidate finishes an interview. */
  notify_on_interview?: boolean;
  // Who is signed in, as opposed to which organisation. Optional so an older
  // backend that does not send it still deserialises.
  user_id?: string;
  user_name?: string;
  user_email?: string;
  role?: Role;
  // Every organisation this person belongs to, the current one included.
  organisations?: Membership[];
  two_factor_enabled?: boolean;
  /** False until the description and a domain tag are filled in. */
  profile_complete?: boolean;
}

/** Answered by sign-in when an authenticator code is still needed. */
export interface MfaRequired {
  mfa_required: true;
}

export interface Membership {
  org_id: string;
  name: string;
  role: Role;
}

export interface DriveResponse {
  id: string;
  org_id: string;
  name: string;
  domain: string;
  task_type: 'task' | 'github';
  task_description: string;
  question_level: 'beginner' | 'intermediate' | 'advanced';
  apply_deadline: string;
  task_deadline: string | null;
  /** Invite candidates the AI marks as a fit without waiting for a recruiter. */
  auto_invite?: boolean;
  link_token: string;
  status: 'active' | 'closed';
  created_at: string;
  applicant_count: number;
}

export interface ApplicantResponse {
  id: string;
  drive_id: string;
  name: string;
  email: string;
  reg_no: string;
  skills: string[];
  primary_domain: string;
  github_url: string;
  linkedin_url?: string;
  website_url?: string;
  status: string;
  applied_at: string;
  submission?: SubmissionResponse | null;
  interview?: InterviewSummary | null;
  /** AI fit check after submission. Advisory: a fit auto-invites, a non-fit waits for you. */
  screening?: { ran?: boolean; fit?: boolean; auto_invited?: boolean; reason?: string; at?: string };
  /** Résumé from the apply form. The ATS match is advice only, never a ranking. */
  resume?: ResumeView;
}

export interface ResumeView {
  filename?: string;
  uploaded_at?: string;
  status?: 'queued' | 'parsed' | 'failed';
  has_file?: boolean;
  note?: string;
  parsed?: {
    roles: { title: string; years: number }[];
    total_years: number;
    skills: string[];
    education: { level: string; field: string }[];
    projects: { name: string; tech: string[]; one_line: string }[];
  };
  ats?: { score: number; matched: string[]; missing: string[]; reason: string };
}

/**
 * The response to a successful application.
 *
 * Never carries the submit token: whoever typed the email address is not
 * proven to own it, so the token only travels by email.
 */
export interface ApplyAcceptedResponse {
  id: string;
  drive_id: string;
  name: string;
  email: string;
  status: string;
  applied_at: string;
}

/**
 * What a candidate may see about their own application.
 *
 * Mirrors the backend schema, which deliberately excludes interview scores,
 * the transcript.
 */
export interface ApplicantStatusView {
  name: string;
  drive_name: string;
  organisation_name: string;
  status: string;
  applied_at: string;
  task_type: string;
  task_description: string;
  task_deadline: string | null;
  has_submitted: boolean;
  interview_completed: boolean;
  decision: string | null;
  grievance_email: string;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'admin' | 'member';
  is_active: boolean;
  has_accepted_invite: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface AuditEntry {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  entity_label: string;
  detail: Record<string, unknown>;
  created_at: string;
}

export interface BulkDecisionResult {
  updated: number;
  skipped: string[];
  status: string;
}

/**
 * A short-lived link to a private object in storage.
 *
 * `expires_in_seconds` is 0 for a legacy row that holds a plain URL rather
 * than an object key — such a link does not expire because it was never
 * signed.
 */
export interface StoredFileLink {
  url: string;
  expires_in_seconds: number;
}

/** A page of applicants plus the total, read from the X-Total-Count header. */
export interface ApplicantPage {
  items: ApplicantResponse[];
  total: number;
}

/** A page of audit entries plus the total, read from the X-Total-Count header. */
export interface AuditPage {
  items: AuditEntry[];
  total: number;
}

export interface DriveDetailResponse extends DriveResponse {
  organisation_name: string;
  applicants: ApplicantResponse[];
}

export interface DrivePublicResponse {
  id: string;
  name: string;
  domain: string;
  task_type: 'task' | 'github';
  task_description: string;
  question_level: string;
  apply_deadline: string;
  task_deadline: string | null;
  organisation_name: string;
  organisation_logo: string;
  status: string;
}

export interface SubmissionResponse {
  id: string;
  applicant_id: string;
  file_url: string;
  github_url: string;
  description: string;
  repolens_analysis: Record<string, unknown>;
  submitted_at: string;
}

export interface InterviewConfig {
  interview_id: string;
  applicant_name: string;
  drive_name: string;
  domain: string;
  question_level: string;
  task_type: string;
  repolens_analysis: Record<string, unknown>;
  max_duration_seconds: number;
}

/** What the interviewer says next. The server owns every line. */
export type InterviewPhase =
  | 'greeting' | 'question' | 'follow_up' | 'wrap_up' | 'more' | 'confirm_end';

export interface InterviewAnswerResponse {
  next_question: string;
  round_name: string;
  phase: InterviewPhase;
  /** On confirm_end: no more comments can be added, only ending is left. */
  is_last: boolean;
  /** "coding": show a code editor. The code is read, never run. */
  kind?: string;
}

/** No scores: the recruiter sees those, the candidate does not. */
export interface InterviewEndResponse {
  message: string;
}

/** Returned by the upload endpoint; `file_url` holds the stored object key. */
export interface FileUploadResponse {
  file_url: string;
  filename: string;
}

/** One question-and-answer pair as stored on the interview transcript. */
export interface TranscriptEntry {
  /**
   * intro | project | domain; "follow_up" (asked after the answer at index `parent`, scored with it);
   * or "closing": the candidate's questions and comments after the last question, never scored.
   */
  round: string;
  parent?: number;
  question: string;
  answer: string;
  /** "coding" when the answer is code. */
  kind?: string;
  timestamp: string;
}

/** Full interview detail, for the recruiter. Extends the summary with the transcript. */
export interface InterviewDetail extends InterviewSummary {
  transcript: TranscriptEntry[];
  /** Why an adaptive interview stopped asking questions; empty for fixed ones. */
  finish_reason?: string;
  applicant_name: string;
  drive_name: string;
}

export interface InterviewSummary {
  id: string;
  started_at: string | null;
  ended_at: string | null;
  recording_url: string;
  score_intro: number;
  score_project: number;
  score_domain: number;
  total_score: number;
  snapshot_count?: number;
  /** "ai" when the model scored the answers; "completion" means answered/asked only. */
  score_source?: 'ai' | 'completion';
  ai_feedback?: Record<string, { score: number; reason: string }>;
  consent_at?: string | null;
  /** Integrity flags for a person to review, never an automatic fail. */
  proctor_events?: Array<{ type: string; detail: string; at: string }>;
}

export interface ChartDataPoint {
  name: string;
  value: number;
}

export interface AnalyticsResponse {
  total_drives: number;
  active_drives: number;
  total_applicants: number;
  total_interviews: number;
  avg_score: number;
  score_distribution: ChartDataPoint[];
  domain_distribution: ChartDataPoint[];
  status_distribution: ChartDataPoint[];
  recent_trend: ChartDataPoint[];
}

// ══════════════════════════════════════════════
// API METHODS
// ══════════════════════════════════════════════

export type OAuthProvider = 'google' | 'github';

/** A verified Google or GitHub identity waiting to name its organisation. */
export interface PendingOAuthSignup {
  provider: OAuthProvider;
  email: string;
  name: string;
}

export type NotificationKind =
  | 'application.received'
  | 'submission.received'
  | 'interview.completed';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** A dashboard path. */
  link: string;
  created_at: string;
  /** Read by the signed-in person; colleagues have their own read state. */
  read: boolean;
}

export interface NotificationList {
  items: AppNotification[];
  unread_count: number;
}

export const api = {
  // ── Sign in with Google / GitHub ──
  // Starting a sign-in is a full-page navigation to
  // /api/auth/oauth/<provider>/start, not a fetch: the provider's pages must
  // load in the top window.

  /** Providers the API has credentials for; only these buttons can work. */
  getOAuthProviders: () =>
    request<{ providers: OAuthProvider[] }>('/api/auth/oauth/providers'),

  getPendingOAuthSignup: () =>
    request<PendingOAuthSignup>('/api/auth/oauth/signup'),

  /** Creates the organisation and sets the session cookie. */
  completeOAuthSignup: (name: string) =>
    request<OrgProfile>('/api/auth/oauth/signup', { method: 'POST', body: JSON.stringify({ name }) }),

  // ── Notifications ──
  getNotifications: (limit = 20) =>
    request<NotificationList>(`/api/notifications?limit=${limit}`, {}, true),

  markNotificationRead: (id: string) =>
    request<void>(`/api/notifications/${id}/read`, { method: 'POST' }, true),

  markAllNotificationsRead: () =>
    request<void>('/api/notifications/read-all', { method: 'POST' }, true),

  // ── Auth ──
  register: (data: {
    name: string;
    email: string;
    password: string;
    description?: string;
  }) => request<void>('/api/auth/register', { method: 'POST', body: JSON.stringify(data) }),

  /** Uses the emailed sign-up link: creates the organisation and signs in. */
  verifyEmail: (data: { token: string }) =>
    request<OrgProfile | MfaRequired>('/api/auth/verify-email', { method: 'POST', body: JSON.stringify(data) }),

  login: (data: { email: string; password: string; remember_me?: boolean }) =>
    request<OrgProfile | MfaRequired>('/api/auth/login', { method: 'POST', body: JSON.stringify(data) }),

  /** The second sign-in step: an authenticator or recovery code. */
  loginTwoFactor: (code: string) =>
    request<OrgProfile>('/api/auth/login/2fa', { method: 'POST', body: JSON.stringify({ code }) }),

  twoFactorSetup: () =>
    request<{ secret: string; otpauth_uri: string; setup_token: string }>(
      '/api/auth/2fa/setup', { method: 'POST' }, true),

  /** Answers with the recovery codes; they are shown only this once. */
  twoFactorEnable: (data: { setup_token: string; code: string; password: string }) =>
    request<{ recovery_codes: string[] }>('/api/auth/2fa/enable', { method: 'POST', body: JSON.stringify(data) }, true),

  twoFactorDisable: (data: { password: string; code: string }) =>
    request<void>('/api/auth/2fa/disable', { method: 'POST', body: JSON.stringify(data) }, true),

  /** Clears the session cookie; the only way to, since no script can see it. */
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),

  getMe: () => request<OrgProfile>('/api/auth/me', {}, true),

  /** Move the session to another organisation this person belongs to. */
  switchOrganisation: (orgId: string) =>
    request<OrgProfile>('/api/auth/switch', { method: 'POST', body: JSON.stringify({ org_id: orgId }) }, true),

  updateMe: (data: {
    name?: string;
    description?: string;
    domain_tags?: string[];
    logo_url?: string;
    notify_on_interview?: boolean;
  }) => request<OrgProfile>('/api/auth/me', { method: 'PATCH', body: JSON.stringify(data) }, true),

  /**
   * Replace the organisation logo.
   *
   * Sent as multipart, so this bypasses `request()` — that helper forces a
   * JSON content type, and letting the browser set its own boundary is the
   * only way a multipart body parses server-side.
   */
  uploadLogo: async (file: File): Promise<OrgProfile> => {
    const form = new FormData();
    form.append('file', file);

    const res = await fetch(`${API_PROXY_BASE}/api/auth/me/logo`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: CSRF_HEADERS,
      body: form,
    });

    if (res.status === 401) handleUnauthorized();
    if (!res.ok) throw new Error(await failureMessage(res, 'Upload failed'));
    return res.json();
  },

  removeLogo: () =>
    request<OrgProfile>('/api/auth/me/logo', { method: 'DELETE' }, true),

  changePassword: (data: { current_password: string; new_password: string }) =>
    // Signs out every other session; this browser gets a fresh cookie back.
    request<void>('/api/auth/change-password', { method: 'POST', body: JSON.stringify(data) }, true),

  // Always resolves, whether or not the address is registered — the API
  // deliberately does not reveal which, so the UI must not either.
  forgotPassword: (data: { email: string }) =>
    request<void>('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify(data) }),

  resetPassword: (data: { token: string; new_password: string }) =>
    request<void>('/api/auth/reset-password', { method: 'POST', body: JSON.stringify(data) }),

  /**
   * Permanently delete the organisation and everything under it.
   *
   * Owner-only, and the password is required even though the caller is signed
   * in — this erases every drive, candidate, transcript and audit entry, so a
   * borrowed session must not be enough to trigger it.
   */
  deleteAccount: (data: { current_password: string; confirm: boolean }) =>
    request<void>('/api/auth/me', { method: 'DELETE', body: JSON.stringify(data) }, true),

  // ── Drives (authed) ──
  createDrive: (data: {
    name: string;
    domain: string;
    task_type: string;
    task_description?: string;
    question_level?: string;
    apply_deadline: string;
    task_deadline?: string | null;
    auto_invite?: boolean;
  }) => request<DriveResponse>('/api/drives', { method: 'POST', body: JSON.stringify(data) }, true),

  listDrives: () => request<DriveResponse[]>('/api/drives', {}, true),

  getDrive: (id: string) => request<DriveDetailResponse>(`/api/drives/${id}`, {}, true),

  updateDriveStatus: (id: string, status: 'active' | 'closed') =>
    request<DriveResponse>(`/api/drives/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }, true),

  /**
   * Edit a drive. Only the fields sent are applied.
   *
   * `task_type` is not editable server-side: switching a drive between the
   * task and GitHub flows mid-round would strand applicants who already went
   * down the other branch. `link_token` is likewise fixed, so rotating the
   * public link cannot silently break every share and QR code handed out.
   */
  updateDrive: (id: string, data: {
    name?: string;
    domain?: string;
    task_description?: string;
    question_level?: 'beginner' | 'intermediate' | 'advanced';
    apply_deadline?: string;
    task_deadline?: string | null;
    status?: 'active' | 'closed';
    auto_invite?: boolean;
  }) => request<DriveResponse>(`/api/drives/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }, true),

  /**
   * Delete a drive and every applicant under it.
   *
   * Owner-only. The API refuses with 409 when the drive has applicants unless
   * `confirm` is true, so a stray click cannot wipe a live round.
   */
  deleteDrive: (id: string, confirm = false) =>
    request<void>(
      `/api/drives/${id}${confirm ? '?confirm=true' : ''}`,
      { method: 'DELETE' },
      true,
    ),

  /**
   * Page through one drive's applicants.
   *
   * Drive detail embeds only a bounded preview, so this is how a client reads
   * the rest without pulling every candidate in one response.
   */
  listDriveApplicants: async (
    id: string,
    params: { limit?: number; offset?: number } = {},
  ): Promise<ApplicantPage> => {
    const query = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, String(v)]),
    ).toString();
    const { data, response } = await requestWithResponse<ApplicantResponse[]>(
      `/api/drives/${id}/applicants${query ? `?${query}` : ''}`, {}, true,
    );
    const total = Number(response.headers.get('X-Total-Count') ?? data.length);
    return { items: data, total: Number.isFinite(total) ? total : data.length };
  },

  // ── Apply (public) ──
  getDriveForApply: (token: string) =>
    request<DrivePublicResponse>(`/api/apply/${token}`),

  submitApplication: async (token: string, data: {
    name: string;
    email: string;
    reg_no?: string;
    skills: string[];
    primary_domain: string;
    github_url?: string;
    linkedin_url?: string;
    website_url?: string;
    confirm_age: boolean;
  }, resume: File): Promise<ApplyAcceptedResponse> => {
    // Multipart with a résumé of up to 5 MB, so it goes straight to the API
    // like the other public uploads rather than through the size-capped proxy.
    const form = new FormData();
    form.append('payload', JSON.stringify(data));
    form.append('resume', resume);
    const res = await fetch(`${API_DIRECT_BASE}/api/apply/${token}`, { method: 'POST', body: form });
    if (!res.ok) throw new ApiError(await failureMessage(res, 'Application failed'), res.status);
    return res.json();
  },

  // ── Submit (public) ──
  // Keyed on the submission token from the emailed link, never an applicant id.
  submitTask: (submitToken: string, data: {
    file_url?: string;
    github_url?: string;
    description?: string;
  }) => request<SubmissionResponse>(`/api/submit/${submitToken}`, { method: 'POST', body: JSON.stringify(data) }),

  /**
   * Upload a submission file and return the stored object key.
   *
   * The key is what `submitTask` expects in `file_url` — the server never
   * accepts a client-chosen path. Multipart, so it bypasses `request()`,
   * which forces a JSON content type. XHR rather than fetch, because fetch
   * cannot report upload progress and the page shows a progress bar.
   */
  uploadSubmissionFile: (
    submitToken: string,
    file: File,
    onProgress?: (fraction: number) => void,
  ): Promise<FileUploadResponse> =>
    new Promise((resolve, reject) => {
      const form = new FormData();
      form.append('file', file);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_DIRECT_BASE}/api/submit/${submitToken}/upload`);
      xhr.responseType = 'json';
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress?.(e.loaded / e.total);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(xhr.response as FileUploadResponse);
        } else {
          const detail = (xhr.response as { detail?: string } | null)?.detail;
          reject(new Error(detail || `Upload failed: ${xhr.status}`));
        }
      };
      xhr.onerror = () => reject(new Error('Upload failed: network error'));
      xhr.send(form);
    }),

  // ── Interview (public) ──
  getInterviewConfig: (token: string) =>
    request<InterviewConfig>(`/api/interview/${token}`),

  /**
   * Full interview detail for a recruiter — transcript, scores, flags.
   *
   * Keyed by applicant id: the API no longer hands recruiters the candidate's
   * interview token. Another organisation's applicant returns 404.
   */
  getInterviewDetail: (applicantId: string) =>
    request<InterviewDetail>(`/api/applicants/${applicantId}/interview`, {}, true),

  startInterview: (token: string) =>
    request<{
      interview_id: string;
      message: string;
      first_question: string;
      round_name: string;
      total_questions: number;
      phase: InterviewPhase;
    }>(`/api/interview/${token}/start`, { method: 'POST', body: '{}' }),

  /** What the interviewer says now, as speech (WAV), or null when voice is unavailable. */
  getQuestionAudio: async (token: string): Promise<Blob | null> => {
    const res = await fetch(`${API_DIRECT_BASE}/api/interview/${token}/question-audio`);
    if (res.status !== 200) return null;
    return res.blob();
  },

  /** One spoken answer in, its text out. Throws when transcription is unavailable. */
  transcribeAnswer: async (token: string, audio: Blob): Promise<{ text: string }> => {
    const form = new FormData();
    form.append('file', audio, audio.type.includes('mp4') ? 'answer.m4a' : 'answer.webm');
    const res = await fetch(`${API_DIRECT_BASE}/api/interview/${token}/transcribe`, { method: 'POST', body: form });
    if (!res.ok) throw new Error(`Transcription failed: ${res.status}`);
    return res.json();
  },

  /** One JPEG taken at a random moment; the server counts faces in camera frames. */
  /** A live camera check; the server keeps the frame only if it shows a problem. */
  checkInterviewFrame: async (token: string, image: Blob) => {
    const form = new FormData();
    form.append('file', image, 'camera.jpg');
    const res = await fetch(`${API_DIRECT_BASE}/api/interview/${token}/check`, { method: 'POST', body: form });
    if (!res.ok) throw new Error(`Camera check failed: ${res.status}`);
  },

  uploadInterviewSnapshot: async (token: string, image: Blob, kind: 'camera' | 'screen') => {
    const form = new FormData();
    form.append('file', image, `${kind}.jpg`);
    const res = await fetch(`${API_DIRECT_BASE}/api/interview/${token}/snapshot?kind=${kind}`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) throw new Error(`Snapshot upload failed: ${res.status}`);
  },

  /** Integrity flag (tab hidden, extra screen...). Fire-and-forget. */
  reportInterviewEvent: (token: string, type: string, detail = '') =>
    request<void>(`/api/interview/${token}/event`, {
      method: 'POST',
      body: JSON.stringify({ type, detail }),
    }).catch(() => undefined),

  /** intent "more": at the end-interview question, the candidate has something to add. */
  submitAnswer: (token: string, data: { answer_text: string; intent?: 'more' }) => request<InterviewAnswerResponse>(`/api/interview/${token}/answer`, { method: 'POST', body: JSON.stringify(data) }),

  endInterview: (token: string) =>
    request<InterviewEndResponse>(`/api/interview/${token}/end`, {
      method: 'POST',
      body: '{}',
    }),

  // ── Analytics (authed) ──
  // ── Applicants (organisation) ──
  listApplicants: async (params: {
    drive_id?: string;
    status?: string;
    q?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<ApplicantPage> => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][],
    ).toString();
    const { data, response } = await requestWithResponse<ApplicantResponse[]>(
      `/api/applicants${query ? `?${query}` : ''}`, {}, true,
    );
    // Falls back to the page length if the header is missing — which happens
    // when a proxy strips it, and is better than showing "of 0".
    const total = Number(response.headers.get('X-Total-Count') ?? data.length);
    return { items: data, total: Number.isFinite(total) ? total : data.length };
  },

  getApplicant: (id: string) =>
    request<ApplicantResponse>(`/api/applicants/${id}`, {}, true),

  /** Moves a submitted candidate on to the interview and emails them the link. */
  inviteToInterview: (id: string) =>
    request<ApplicantResponse>(`/api/applicants/${id}/invite`, { method: 'POST' }, true),

  decideApplicant: (id: string, decision: 'selected' | 'rejected') =>
    request<{ id: string; status: string; result_email_sent: boolean }>(
      `/api/applicants/${id}/decision`,
      { method: 'POST', body: JSON.stringify({ decision }) },
      true,
    ),

  bulkDecision: (applicant_ids: string[], decision: 'selected' | 'rejected') =>
    request<BulkDecisionResult>(
      '/api/applicants/bulk-decision',
      { method: 'POST', body: JSON.stringify({ applicant_ids, decision }) },
      true,
    ),

  resendEmail: (id: string, type: 'applied' | 'task' | 'interview' | 'result') =>
    request<void>(
      `/api/applicants/${id}/resend-email`,
      { method: 'POST', body: JSON.stringify({ type }) },
      true,
    ),

  getSubmissionFileLink: (id: string) =>
    request<StoredFileLink>(`/api/applicants/${id}/submission-file`, {}, true),

  /**
   * A playback link for an interview recording.
   *
   * `interview.recording_url` is an object key, not a URL, and recordings are
   * stored private — so the key has to be exchanged for a signed link. The
   * link expires in minutes, which is why this is called on demand rather
   * than rendered into the page.
   */
  getRecordingFileLink: (id: string) =>
    request<StoredFileLink>(`/api/applicants/${id}/recording-file`, {}, true),

  /** Short-lived signed link to the applicant's original résumé. */
  getResumeFileLink: (id: string) =>
    request<StoredFileLink>(`/api/applicants/${id}/resume-file`, {}, true),

  /** Interview snapshots with short-lived signed links. */
  getInterviewSnapshots: (id: string) =>
    request<{
      snapshots: Array<{ kind: 'camera' | 'screen'; at: string; faces: number | null; phones: number | null; url: string }>;
      expires_in_seconds: number;
    }>(`/api/applicants/${id}/snapshots`, {}, true),

  deleteApplicant: (id: string) =>
    request<void>(`/api/applicants/${id}`, { method: 'DELETE' }, true),

  /** CSV export, read as a blob; shares request()'s 401 and error handling. */
  exportApplicants: async (params: { drive_id?: string; status?: string; q?: string } = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][],
    ).toString();
    const { data } = await requestWithResponse<Blob>(
      `/api/applicants/export${query ? `?${query}` : ''}`, {}, true, true,
    );
    return data;
  },

  // ── Team ──
  listTeam: () => request<TeamMember[]>('/api/team', {}, true),

  inviteMember: (data: { name?: string; email: string; role: 'admin' | 'member' }) =>
    request<TeamMember>('/api/team', { method: 'POST', body: JSON.stringify(data) }, true),

  updateMemberRole: (id: string, role: 'owner' | 'admin' | 'member') =>
    request<TeamMember>(`/api/team/${id}`, { method: 'PATCH', body: JSON.stringify({ role }) }, true),

  removeMember: (id: string) =>
    request<void>(`/api/team/${id}`, { method: 'DELETE' }, true),

  // ── Audit ──
  /**
   * One page of the audit trail.
   *
   * The endpoint has always reported the unpaged total in X-Total-Count and
   * accepted an offset; this client sent neither, so the trail was silently
   * capped at whatever one request returned.
   */
  listAudit: async (params: {
    action?: string;
    entity_id?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<AuditPage> => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][],
    ).toString();
    const { data, response } = await requestWithResponse<AuditEntry[]>(
      `/api/audit${query ? `?${query}` : ''}`, {}, true,
    );
    // Falls back to the page length when a proxy strips the header, which is
    // better than claiming a total of zero while showing rows.
    const total = Number(response.headers.get('X-Total-Count') ?? data.length);
    return { items: data, total: Number.isFinite(total) ? total : data.length };
  },

  // ── Candidate self-service ──
  // Reuses the token the candidate already holds, so no new credential is
  // introduced. Backs the /status/[token] page.
  getOwnStatus: (submitToken: string) =>
    request<ApplicantStatusView>(`/api/status/${submitToken}`),

  // Data rights (India DPDP Act): access, correction, erasure.
  exportOwnData: (submitToken: string) =>
    request<Record<string, unknown>>(`/api/status/${submitToken}/export`),

  requestCorrection: (submitToken: string, message: string) =>
    request<{ status: string; grievance_email: string }>(`/api/status/${submitToken}/correction`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),

  eraseOwnData: (submitToken: string) =>
    request<void>(`/api/status/${submitToken}/erasure`, { method: 'POST' }),

  getAnalytics: (days: 7 | 30 = 7) => request<AnalyticsResponse>(`/api/analytics/dashboard?days=${days}`, {}, true),
};
