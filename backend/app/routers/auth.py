"""
RECRUIT.AI — Auth Router
POST /auth/register          — Start a sign-up; emails a confirmation link
POST /auth/verify-email      — Use that link: create the organisation, sign in
POST /auth/login             — Sets the session cookie, or asks for a 2FA code
POST /auth/login/2fa         — The authenticator code; sets the session cookie
POST /auth/2fa/setup         — A new authenticator secret to scan
POST /auth/2fa/enable        — Confirm it with a code; returns recovery codes
POST /auth/2fa/disable       — Turn it off with password and code
POST /auth/logout            — Clears the session cookie
POST /auth/switch            — Move the session to another of your organisations
GET  /auth/me                — Current org profile
PATCH /auth/me               — Update org profile
POST /auth/me/logo           — Upload the organisation logo
DELETE /auth/me/logo         — Remove the organisation logo
POST /auth/change-password   — Change the signed-in user's password
POST /auth/forgot-password   — Request a reset link
POST /auth/reset-password    — Consume a reset token, set a new password
"""

import logging
from datetime import datetime, timedelta, timezone
from functools import partial
from typing import NoReturn
from uuid import UUID

import pyotp
from anyio import to_thread
from fastapi import (
    APIRouter, BackgroundTasks, Depends, File, HTTPException, Request, Response,
    UploadFile, status,
)
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.models.documents import (
    AuditAction,
    Organisation,
    PasswordResetToken,
    PendingSignup,
    User,
    UserRole,
)
from app.services.auth_service import require_role
from app.models.schemas import (
    AccountDeleteRequest,
    ForgotPasswordRequest,
    MembershipSummary,
    OrgLoginRequest,
    OrgProfileResponse,
    OrgProfileUpdate,
    OrgRegisterRequest,
    PasswordChangeRequest,
    RecoveryCodesResponse,
    ResetPasswordRequest,
    SwitchOrganisationRequest,
    TwoFactorCodeRequest,
    TwoFactorDisableRequest,
    TwoFactorEnableRequest,
    TwoFactorSetupResponse,
    VerifyEmailRequest,
)
from app.services import audit, cascade, oauth, storage_service
from app.services.auth_service import (
    CSRF_HEADER,
    encrypt_totp_secret,
    accepted_memberships,
    clear_session_cookie,
    decode_token,
    session_token,
    generate_reset_token,
    get_current_org,
    get_current_user,
    hash_password,
    hash_reset_token,
    inherit_second_factor,
    second_factor_holder,
    memberships_for,
    new_recovery_codes,
    set_password,
    set_second_factor,
    set_session_cookie,
    totp_step,
    use_second_factor,
    verify_password,
)
from app.services.email_service import (
    send_account_exists_email,
    send_password_reset_email,
    send_signup_confirmation_email,
)
from app.services.rate_limit import RateLimit

settings = get_settings()
log = logging.getLogger("recruit.auth")
router = APIRouter(prefix="/auth", tags=["Authentication"])

# Account lockout, on top of the per-caller limit on the route: a guesser
# spread over many addresses still meets this one. Five failed passwords or
# codes in a row lock the address for 15 minutes after the last one; a
# successful sign-in clears it. Keyed on the address as typed, whether or not
# an account has it, so being locked says nothing about who is signed up.
_login_per_email = RateLimit("login_email", limit=5, window_seconds=900)

# Proof of the password while the authenticator code is asked for. Held in a
# cookie rather than the body so no script can read it.
MFA_COOKIE = "recruit_mfa"
MFA_PURPOSE = "mfa"
MFA_TTL = timedelta(minutes=5)
TOTP_SETUP_PURPOSE = "totp_setup"
_DUMMY_HASH = hash_password("timing-equaliser")

_register_per_email = RateLimit("register_email", limit=5, window_seconds=3600)

SIGNUP_TOKEN_TTL_HOURS = 24
_CHECK_INBOX = {"detail": "Check your inbox to confirm your email address."}


# ──────────────────────────────────────────────
# REGISTER
# ──────────────────────────────────────────────
@router.post(
    "/register",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(RateLimit("register", limit=5, window_seconds=3600))],
)
async def register(body: OrgRegisterRequest, background_tasks: BackgroundTasks):
    """
    Creates nothing yet: the account exists only once the emailed link is
    used. The answer is identical whether or not the address already has an
    account, so this cannot be used to learn who is signed up (#179).
    """
    # Per address too, so one inbox cannot be flooded from many callers.
    _register_per_email.check(body.email)
    # Every lookup, hash and write happens after the response, so how long
    # this takes says nothing about the address or the password.
    background_tasks.add_task(_start_signup, body)
    return _CHECK_INBOX


async def _start_signup(body: OrgRegisterRequest) -> None:
    # Someone who already belongs to an organisation may register another,
    # but only with their existing password: the new organisation shares
    # their one credential. Anyone else gets a notice, not a link.
    existing = await accepted_memberships(body.email)
    if existing and not verify_password(body.password, existing[0].password_hash or ""):
        await send_account_exists_email(to_email=body.email)
        return

    # Only the newest link works.
    await PendingSignup.find(PendingSignup.email == body.email).delete()
    plaintext, token_hash = generate_reset_token()
    await PendingSignup(
        email=body.email,
        name=body.name,
        password_hash=hash_password(body.password),
        description=body.description,
        domain_tags=body.domain_tags,
        logo_url=body.logo_url,
        token_hash=token_hash,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=SIGNUP_TOKEN_TTL_HOURS),
    ).insert()

    await send_signup_confirmation_email(
        to_email=body.email,
        to_name=body.name,
        org_name=body.name,
        confirm_link=f"{settings.FRONTEND_URL}/auth/verify-email?token={plaintext}",
        ttl_hours=SIGNUP_TOKEN_TTL_HOURS,
    )


@router.post(
    "/verify-email",
    response_model=OrgProfileResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(RateLimit("verify_email", limit=10, window_seconds=3600))],
)
async def verify_email(body: VerifyEmailRequest, response: Response):
    """Use a sign-up link: create the organisation and owner, and sign in."""
    invalid = HTTPException(
        status_code=400, detail="This confirmation link is invalid or has expired"
    )
    pending = await PendingSignup.find_one(
        PendingSignup.token_hash == hash_reset_token(body.token)
    )
    if not pending or _aware(pending.expires_at) <= datetime.now(timezone.utc):
        raise invalid
    # Single use: only the request that removes the record goes on, so two
    # clicks at once cannot create two organisations.
    deleted = await PendingSignup.find(PendingSignup.id == pending.id).delete()
    if not deleted or deleted.deleted_count != 1:
        raise invalid

    # Memberships share one password; keep the one already in use.
    existing = await accepted_memberships(pending.email)
    password_hash = existing[0].password_hash if existing else pending.password_hash

    org = Organisation(
        name=pending.name,
        email=pending.email,
        description=pending.description,
        domain_tags=pending.domain_tags,
        logo_url=pending.logo_url,
    )
    await org.insert()

    owner = User(
        org_id=org.id,
        name=pending.name,
        email=pending.email,
        password_hash=password_hash,
        role=UserRole.OWNER,
        # The link was mailed to the address, so using it proves the address.
        email_verified=True,
    )
    # A new organisation is not a way around the person's second factor.
    await inherit_second_factor(owner)
    await owner.insert()

    await audit.record(
        org_id=org.id,
        action=AuditAction.ORG_REGISTERED,
        entity_type="organisation",
        entity_id=org.id,
        entity_label=org.name,
        detail={"changed_by": owner.email},
    )

    if owner.totp_enabled:
        return mfa_challenge(JSONResponse({"mfa_required": True}, status_code=202), owner)
    set_session_cookie(response, owner)
    return await _profile(org, owner)


# ──────────────────────────────────────────────
# LOGIN
# ──────────────────────────────────────────────
@router.post(
    "/login",
    response_model=OrgProfileResponse,
    # Sign-in is the brute-force target; keep this tight.
    dependencies=[Depends(RateLimit("login", limit=10, window_seconds=300))],
)
async def login(body: OrgLoginRequest, response: Response):
    """
    Sets the session cookie and returns the profile. The token itself is
    never in the body: anything a script can read, an XSS can steal.
    """
    _login_per_email.refuse_if_exhausted(body.email)

    # An invited member who has not set a password has no hash, so a pending
    # invitation is never a match. It fails exactly like a wrong password, so
    # the response cannot be used to work out which addresses have an
    # invitation pending.
    accepted = await accepted_memberships(body.email)
    memberships = [
        m for m in accepted
        if verify_password(body.password, m.password_hash or "")
    ]
    if not accepted:
        # Same bcrypt cost as a real account, so timing does not tell them apart.
        verify_password(body.password, _DUMMY_HASH)
    if not memberships:
        # Recorded in every organisation the address belongs to, so an owner
        # can see someone trying a colleague's password. An address with no
        # account has no organisation to record it in.
        for m in accepted:
            await audit.record(
                org_id=m.org_id,
                action=AuditAction.SIGN_IN_FAILED,
                entity_type="user",
                entity_id=m.id,
                entity_label=m.email,
            )
        _failed_attempt(body.email, HTTPException(401, "Invalid email or password"))

    active = [m for m in memberships if m.is_active]
    if not active:
        raise HTTPException(status_code=401, detail="This account is disabled")

    # Only password signups from before #197 are unverified. Anyone could have
    # typed that address, so the reset link proves it and replaces the password.
    if not any(m.email_verified for m in memberships):
        raise HTTPException(
            status_code=403,
            detail="Confirm your email address first: use \"Forgot password\" "
            "to get a link.",
        )

    # Someone in several organisations lands in the one they used last and
    # can switch from there.
    oldest = datetime.min.replace(tzinfo=timezone.utc)
    active.sort(key=lambda m: _aware(m.last_login_at) or oldest, reverse=True)
    for user in active:
        org = await Organisation.get(user.org_id)
        if org is not None:
            break
    else:
        raise HTTPException(status_code=401, detail="Invalid email or password")

    if any(m.totp_enabled for m in accepted):
        return mfa_challenge(
            JSONResponse({"mfa_required": True}, status_code=202), user, body.remember_me
        )
    return await _finish_sign_in(response, user, org, body.remember_me)


def _failed_attempt(email: str, error: HTTPException) -> NoReturn:
    """Count a failed password or code; the one that locks says so."""
    _login_per_email.fail(email.lower())
    _login_per_email.refuse_if_exhausted(email.lower())
    raise error


def mfa_challenge(response: Response, user: User, remember: bool = False) -> Response:
    """Password (or provider) accepted; the code decides. Shared with oauth."""
    response.set_cookie(
        key=MFA_COOKIE,
        value=oauth.sign(
            MFA_PURPOSE, MFA_TTL,
            uid=str(user.id), ver=user.token_version, round=user.mfa_round,
            rem=remember,
        ),
        max_age=int(MFA_TTL.total_seconds()),
        path="/api/auth",
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
    )
    return response


async def _finish_sign_in(
    response: Response, user: User, org: Organisation, remember: bool = False
):
    _login_per_email.clear(user.email.lower())
    # Only this field: a whole-document save would undo the used-code update.
    await user.set({User.last_login_at: datetime.now(timezone.utc)})

    await audit.record(
        org_id=user.org_id,
        action=AuditAction.SIGNED_IN,
        entity_type="user",
        entity_id=user.id,
        entity_label=user.email,
    )

    set_session_cookie(response, user, remember)
    return await _profile(org, user)


@router.post(
    "/login/2fa",
    response_model=OrgProfileResponse,
    dependencies=[Depends(RateLimit("login_2fa", limit=10, window_seconds=300))],
)
async def login_second_factor(
    body: TwoFactorCodeRequest, request: Request, response: Response
):
    # The challenge is an ambient cookie, so this needs the CSRF header too.
    if not request.headers.get(CSRF_HEADER):
        raise HTTPException(status_code=403, detail="Missing CSRF header")

    expired = HTTPException(401, "Your sign-in has expired. Please sign in again.")
    claims = oauth.verify(request.cookies.get(MFA_COOKIE), MFA_PURPOSE)
    user = await User.get(UUID(claims["uid"])) if claims else None
    # A password change, or a sign-in already finished with it, voids it.
    if (
        not user
        or not user.is_active
        or claims.get("ver") != user.token_version
        or claims.get("round") != user.mfa_round
    ):
        raise expired
    org = await Organisation.get(user.org_id)
    if not org:
        raise expired

    _login_per_email.refuse_if_exhausted(user.email.lower())
    if not await use_second_factor(user.email, body.code):
        await audit.record(
            org_id=user.org_id,
            action=AuditAction.SIGN_IN_FAILED,
            entity_type="user",
            entity_id=user.id,
            entity_label=user.email,
        )
        _failed_attempt(user.email, HTTPException(400, "That code is not right"))

    # Single use: only the request that moves the round on gets a session.
    burned = await User.find(
        User.id == user.id, User.mfa_round == user.mfa_round
    ).update({"$inc": {"mfa_round": 1}})
    if not burned or not burned.modified_count:
        raise expired

    response.delete_cookie(MFA_COOKIE, path="/api/auth")
    return await _finish_sign_in(response, user, org, bool(claims.get("rem")))


# ──────────────────────────────────────────────
# TWO-FACTOR SETTINGS
# ──────────────────────────────────────────────
@router.post(
    "/2fa/setup",
    response_model=TwoFactorSetupResponse,
    dependencies=[Depends(RateLimit("totp_setup", limit=10, window_seconds=300))],
)
async def two_factor_setup(user: User = Depends(get_current_user)):
    """A fresh secret to scan. Nothing is stored until a code confirms it."""
    if await second_factor_holder(user.email):
        raise HTTPException(status_code=409, detail="Two-factor is already on")
    secret = pyotp.random_base32()
    return TwoFactorSetupResponse(
        secret=secret,
        otpauth_uri=pyotp.TOTP(secret).provisioning_uri(
            name=user.email, issuer_name="RECRUIT.AI"
        ),
        setup_token=oauth.sign(
            TOTP_SETUP_PURPOSE, timedelta(minutes=15), uid=str(user.id), secret=secret
        ),
    )


@router.post(
    "/2fa/enable",
    response_model=RecoveryCodesResponse,
    dependencies=[Depends(RateLimit("totp_enable", limit=10, window_seconds=300))],
)
async def two_factor_enable(
    body: TwoFactorEnableRequest, user: User = Depends(get_current_user)
):
    claims = oauth.verify(body.setup_token, TOTP_SETUP_PURPOSE)
    if not claims or claims.get("uid") != str(user.id):
        raise HTTPException(status_code=400, detail="Setup expired. Please start again.")
    # Any membership: a newer one must not overwrite the person's secret.
    if await second_factor_holder(user.email):
        raise HTTPException(status_code=409, detail="Two-factor is already on")
    _login_per_email.refuse_if_exhausted(user.email.lower())
    if not verify_password(body.password, user.password_hash or ""):
        _failed_attempt(user.email, HTTPException(400, "Password is incorrect"))
    step = totp_step(claims["secret"], body.code.strip())
    if step is None:
        raise HTTPException(status_code=400, detail="That code is not right")

    codes = new_recovery_codes()
    await set_second_factor(
        user.email,
        totp_enabled=True,
        totp_secret=encrypt_totp_secret(claims["secret"]),
        totp_recovery_hashes=[hash_reset_token(c.replace("-", "")) for c in codes],
        totp_last_step=step,
    )
    await audit.record(
        org_id=user.org_id,
        action=AuditAction.TWO_FACTOR_ENABLED,
        entity_type="user",
        entity_id=user.id,
        entity_label=user.email,
    )
    return RecoveryCodesResponse(recovery_codes=codes)


@router.post(
    "/2fa/disable",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(RateLimit("totp_disable", limit=10, window_seconds=300))],
)
async def two_factor_disable(
    body: TwoFactorDisableRequest, user: User = Depends(get_current_user)
):
    """Password and a code, so a borrowed session alone cannot remove it."""
    _login_per_email.refuse_if_exhausted(user.email.lower())
    if not (
        verify_password(body.password, user.password_hash or "")
        and await use_second_factor(user.email, body.code)
    ):
        _failed_attempt(user.email, HTTPException(400, "Password or code is incorrect"))

    await set_second_factor(
        user.email,
        totp_enabled=False,
        totp_secret=None,
        totp_recovery_hashes=[],
        totp_last_step=0,
    )
    await audit.record(
        org_id=user.org_id,
        action=AuditAction.TWO_FACTOR_DISABLED,
        entity_type="user",
        entity_id=user.id,
        entity_label=user.email,
    )
    return None


# ──────────────────────────────────────────────
# SWITCH ORGANISATION
# ──────────────────────────────────────────────
@router.post(
    "/switch",
    response_model=OrgProfileResponse,
    dependencies=[Depends(RateLimit("switch_org", limit=30, window_seconds=300))],
)
async def switch_organisation(
    body: SwitchOrganisationRequest,
    response: Response,
    user: User = Depends(get_current_user),
    token: str = Depends(session_token),
):
    """
    Move this session to another organisation the same person belongs to.

    No password is asked for: accepted memberships share one, and the caller
    has just proved they hold this session. Anything that is not an accepted,
    active membership of theirs answers 404, so this cannot be used to find
    out which organisations exist.
    """
    target = next(
        (m for m in await memberships_for(user.email) if m.org_id == body.org_id), None
    )
    org = await Organisation.get(body.org_id) if target else None
    if not target or target.password_hash is None or not target.is_active or not org:
        raise HTTPException(status_code=404, detail="Organisation not found")

    target.last_login_at = datetime.now(timezone.utc)
    await target.save()

    set_session_cookie(response, target, bool(decode_token(token).get("rem")))
    return await _profile(org, target)


def _aware(value: datetime | None) -> datetime | None:
    """MongoDB hands datetimes back without a timezone; they are UTC."""
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


# ──────────────────────────────────────────────
# LOGOUT
# ──────────────────────────────────────────────
@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(RateLimit("logout", limit=30, window_seconds=300))],
)
async def logout(response: Response):
    """
    Unauthenticated on purpose: clearing a cookie needs no proof of who you
    are, and an expired session must still be able to sign out.
    """
    clear_session_cookie(response)
    return None


# ──────────────────────────────────────────────
# PROFILE
# ──────────────────────────────────────────────
async def _profile(org: Organisation, user: User) -> OrgProfileResponse:
    """The organisation, plus who is looking at it and where else they belong."""
    memberships = [m for m in await accepted_memberships(user.email) if m.is_active]
    names = {
        o.id: o.name
        for o in await Organisation.find(
            {"_id": {"$in": [m.org_id for m in memberships]}}
        ).to_list()
    }
    organisations = sorted(
        (
            MembershipSummary(org_id=m.org_id, name=names[m.org_id], role=m.role.value)
            for m in memberships
            if m.org_id in names
        ),
        key=lambda o: o.name.lower(),
    )

    return OrgProfileResponse(
        id=org.id,
        name=org.name,
        email=org.email,
        description=org.description,
        domain_tags=org.domain_tags,
        # An uploaded logo is a private object key, so it is signed for display
        # here rather than handed over raw. A directly supplied URL passes
        # through untouched.
        logo_url=storage_service.resolve_logo_url(org.logo_url),
        created_at=org.created_at,
        notify_on_interview=org.notify_on_interview,
        user_id=user.id,
        user_name=user.name,
        user_email=user.email,
        role=user.role.value,
        organisations=organisations,
        two_factor_enabled=user.totp_enabled,
        profile_complete=org.profile_complete,
    )


@router.get("/me", response_model=OrgProfileResponse)
async def get_me(
    org: Organisation = Depends(get_current_org),
    user: User = Depends(get_current_user),
):
    return await _profile(org, user)


@router.patch(
    "/me",
    response_model=OrgProfileResponse,
    # The name and logo appear on every public apply page, so a read-only
    # member must not be able to rewrite them.
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def update_me(
    body: OrgProfileUpdate,
    org: Organisation = Depends(get_current_org),
    user: User = Depends(get_current_user),
):
    if body.name is not None:
        org.name = body.name
    if body.description is not None:
        org.description = body.description
    if body.domain_tags is not None:
        org.domain_tags = body.domain_tags
    if body.logo_url is not None:
        org.logo_url = body.logo_url
    if body.notify_on_interview is not None:
        org.notify_on_interview = body.notify_on_interview

    await org.save()
    return await _profile(org, user)


# ──────────────────────────────────────────────
# LOGO
# ──────────────────────────────────────────────
@router.post(
    "/me/logo",
    response_model=OrgProfileResponse,
    # The logo appears at the top of every public apply page, so replacing it
    # is a change to how the organisation presents itself to candidates.
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def upload_logo(
    file: UploadFile = File(...),
    org: Organisation = Depends(get_current_org),
    user: User = Depends(get_current_user),
):
    """
    Replace the organisation's logo.

    There was no upload path at any layer before this: `logo_url` could only
    be set by sending a URL string to PATCH /auth/me, so the settings page's
    "Upload new" button had nothing to call.
    """
    if not storage_service.is_configured():
        raise HTTPException(
            status_code=503,
            detail="Logo uploads are not available: object storage is not configured",
        )

    try:
        # Blocking S3 I/O: run it in a worker thread so one slow upload does
        # not stall every other request on this worker.
        key = await to_thread.run_sync(
            partial(
                storage_service.upload_org_logo,
                org_id=org.id, filename=file.filename or "", stream=file.file
            )
        )
    except storage_service.UnsupportedFileType as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except storage_service.UploadTooLarge as exc:
        raise HTTPException(status_code=413, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except storage_service.StorageError as exc:
        # Not surfaced verbatim: it can carry bucket names and credential detail.
        log.error("logo upload failed", extra={"org_id": str(org.id), "error": str(exc)})
        raise HTTPException(status_code=502, detail="Upload failed, please try again")

    previous = org.logo_url
    org.logo_url = key
    await org.save()

    # After the document is saved: a storage error here must not lose the new
    # logo, and an orphaned object is cheaper than a broken avatar.
    _discard_old_logo(previous)

    return await _profile(org, user)


@router.delete(
    "/me/logo",
    response_model=OrgProfileResponse,
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def remove_logo(
    org: Organisation = Depends(get_current_org),
    user: User = Depends(get_current_user),
):
    """Clear the logo and remove the stored object, if we own one."""
    previous = org.logo_url
    org.logo_url = ""
    await org.save()

    _discard_old_logo(previous)
    return await _profile(org, user)


def _discard_old_logo(stored: str) -> None:
    """
    Best-effort cleanup of a replaced logo.

    Only ever deletes a key this service wrote — delete_object refuses
    anything outside its own prefixes, so a directly supplied URL is left
    alone. Never raises: losing the old object is not worth failing the
    request that already succeeded.
    """
    if not stored:
        return
    try:
        storage_service.delete_object(stored)
    except Exception as exc:
        log.error(
            "previous logo left behind in storage",
            extra={"key": stored, "error": type(exc).__name__},
        )


# ──────────────────────────────────────────────
# CHANGE PASSWORD
# ──────────────────────────────────────────────
@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    body: PasswordChangeRequest,
    response: Response,
    user: User = Depends(get_current_user),
    token: str = Depends(session_token),
):
    """
    Requires the current password even though the caller is authenticated, so
    a leaked or borrowed token alone cannot lock the owner out.

    Every other session is signed out. The caller gets a fresh session cookie
    so the browser they changed it from stays signed in.
    """
    if not verify_password(body.current_password, user.password_hash or ""):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    if body.current_password == body.new_password:
        raise HTTPException(
            status_code=400, detail="New password must differ from the current password"
        )

    # Applies to every organisation this person belongs to, and signs out
    # every session in all of them.
    await set_password(user, body.new_password)

    await audit.record(
        org_id=user.org_id,
        action=AuditAction.PASSWORD_CHANGED,
        entity_type="user",
        entity_id=user.id,
        entity_label=user.email,
    )

    set_session_cookie(response, user, bool(decode_token(token).get("rem")))
    return None


# ──────────────────────────────────────────────
# FORGOT PASSWORD
# ──────────────────────────────────────────────
@router.post(
    "/forgot-password",
    status_code=status.HTTP_204_NO_CONTENT,
    # Each call sends mail to a third party, so this doubles as abuse control.
    dependencies=[Depends(RateLimit("forgot_password", limit=5, window_seconds=3600))],
)
async def forgot_password(body: ForgotPasswordRequest, background_tasks: BackgroundTasks):
    """
    Always returns 204, whether or not the email is registered. Reporting "no
    such account" would turn this into an enumeration oracle.
    """
    # Any one membership will do: accepted memberships share a password, so
    # resetting through one resets them all. An accepted one is preferred so
    # the link does not quietly accept a pending invitation instead.
    candidates = await memberships_for(body.email)
    candidates.sort(key=lambda m: m.password_hash is None)
    user = candidates[0] if candidates else None

    if user:
        now = datetime.now(timezone.utc)

        # Invalidate outstanding tokens so only the newest link works.
        await PasswordResetToken.find(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at == None,  # noqa: E711 — Beanie needs ==
        ).set({PasswordResetToken.used_at: now})

        plaintext, token_hash = generate_reset_token()
        await PasswordResetToken(
            org_id=user.org_id,
            user_id=user.id,
            token_hash=token_hash,
            expires_at=now
            + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_TTL_MINUTES),
        ).insert()

        background_tasks.add_task(
            send_password_reset_email,
            to_email=user.email,
            to_name=user.name or user.email,
            reset_link=f"{settings.FRONTEND_URL}/auth/reset-password?token={plaintext}",
        )

    return None


# ──────────────────────────────────────────────
# RESET PASSWORD
# ──────────────────────────────────────────────
@router.post(
    "/reset-password",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(RateLimit("reset_password", limit=10, window_seconds=3600))],
)
async def reset_password(body: ResetPasswordRequest):
    """
    Looked up by hash, so the plaintext is never compared against anything
    stored. Unknown, expired and already-used tokens all report identically,
    so this cannot be used to probe token state.
    """
    record = await PasswordResetToken.find_one(
        PasswordResetToken.token_hash == hash_reset_token(body.token)
    )

    now = datetime.now(timezone.utc)
    invalid = HTTPException(
        status_code=400, detail="This reset link is invalid or has expired"
    )

    if not record or record.used_at is not None:
        raise invalid

    # Stored datetimes come back from MongoDB without a timezone, so compare
    # against a naive UTC value rather than crashing on the mismatch.
    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        raise invalid

    user = await User.get(record.user_id) if record.user_id else None
    if not user:
        raise invalid

    # Setting a password is also how an invited member activates.
    user.is_active = True
    # Someone resetting may believe an attacker has their session, so every
    # existing token stops working, in every organisation they belong to.
    # The link was mailed to the address, so using it proves the address.
    await set_password(user, body.new_password, proves_email=True)

    # Burn the token before returning, so a replayed link cannot set the
    # password a second time.
    record.used_at = now
    await record.save()

    return None


# ──────────────────────────────────────────────
# DELETE ACCOUNT
# ──────────────────────────────────────────────
@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(
    body: AccountDeleteRequest,
    response: Response,
    user: User = Depends(require_role(UserRole.OWNER)),
):
    """
    Permanently delete the organisation and everything under it.

    Owner only, and the password is required even though the caller is signed
    in: this erases every drive, candidate, transcript and audit entry, so a
    borrowed session should not be enough to trigger it.

    MongoDB has no cascading delete, so the removal runs through
    services/cascade.py. The audit log goes too — once the account is gone
    nobody is left with standing to read it, and keeping it would mean
    retaining records about candidates after the controller has been removed.
    """
    if not body.confirm:
        raise HTTPException(status_code=400, detail="Confirmation is required")

    if not verify_password(body.current_password, user.password_hash or ""):
        raise HTTPException(status_code=400, detail="Password is incorrect")

    org = await Organisation.get(user.org_id)
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found")

    # The trail is deleted with the organisation, so the deletion itself can
    # only be recorded in the application log.
    log.warning(
        "organisation deleted",
        extra={"org_id": str(org.id), "user_id": str(user.id)},
    )
    await cascade.delete_organisation(org)
    clear_session_cookie(response)
    return None
