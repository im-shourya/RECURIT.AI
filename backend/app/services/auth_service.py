"""
RECRUIT.AI — Authentication Service
Password hashing, JWT creation/verification, and the request dependencies.

The request dependencies are async and read through Beanie.
"""

import base64
import hashlib
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
import pyotp
from fastapi import Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordBearer
import jwt

from app.config import get_settings
from app.models.documents import ROLE_RANK, Organisation, User, UserRole

settings = get_settings()
log = logging.getLogger("recruit.auth")

# auto_error off: the browser authenticates with the session cookie, and the
# bearer header is only a fallback for API clients and the docs page.
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)

# Set by the frontend's fetch wrapper. A cross-site form cannot add a custom
# header, and a cross-site script that tries needs a CORS preflight the API
# refuses, so requiring it on cookie-authenticated writes closes CSRF even for
# a browser that ignores SameSite.
CSRF_HEADER = "X-Requested-With"
_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


# ── Password utilities ──
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    if not hashed:
        return False
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))


# ── JWT utilities ──
def create_access_token(data: dict, expires_delta: timedelta | None = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (
        expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


REMEMBER_ME_DAYS = 30


def session_lifetime(remember: bool) -> timedelta:
    return timedelta(days=REMEMBER_ME_DAYS) if remember else timedelta(
        minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )


def issue_token(user: User, remember: bool = False) -> str:
    """
    A session token for this user, bound to their current token_version.
    "rem" lets a re-issue (org switch, password change) keep the same lifetime.
    """
    data = {"sub": str(user.id), "ver": user.token_version}
    if remember:
        data["rem"] = True
    return create_access_token(data=data, expires_delta=session_lifetime(remember))


# The session cookie is scoped to /api, so the frontend proxy cannot see it.
# This hint only lets the proxy skip dashboard renders for signed-out
# visitors; it proves nothing, and the API still checks every request (#93).
SIGNED_IN_COOKIE = "recruit_signed_in"


def set_session_cookie(response: Response, user: User, remember: bool = False) -> None:
    """Sign the user in on this browser. The token never reaches JavaScript."""
    for key, value, path in (
        (settings.SESSION_COOKIE_NAME, issue_token(user, remember), "/api"),
        (SIGNED_IN_COOKIE, "1", "/"),
    ):
        response.set_cookie(
            key=key,
            value=value,
            max_age=int(session_lifetime(remember).total_seconds()),
            path=path,
            httponly=True,
            secure=settings.session_cookie_secure,
            samesite="lax",
        )


def clear_session_cookie(response: Response) -> None:
    for key, path in ((settings.SESSION_COOKIE_NAME, "/api"), (SIGNED_IN_COOKIE, "/")):
        response.delete_cookie(
            key=key,
            path=path,
            httponly=True,
            secure=settings.session_cookie_secure,
            samesite="lax",
        )


def revoke_sessions(user: User) -> None:
    """
    Invalidate every token issued to this user so far. The caller saves the
    user; nothing changes until it does.
    """
    user.token_version += 1


async def memberships_for(email: str) -> list[User]:
    """
    Every membership for this address, pending or accepted, ignoring case.

    New addresses are stored lower-cased, but rows written before that may
    still read "Name@Example.com"; an exact match would treat that person as
    a stranger.
    """
    return await User.find(_same_email(email)).to_list()


def _same_email(email: str) -> dict:
    # shortcut: a case-insensitive regex cannot use the email index tightly;
    # lower-case the stored rows and switch to equality if users grows large.
    return {"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}}


async def accepted_memberships(email: str) -> list[User]:
    """
    Every membership this email has accepted, across all organisations.

    A pending invitation has no password yet, so it is not a way in until the
    person sets one through the invitation link.
    """
    return [m for m in await memberships_for(email) if m.password_hash is not None]


async def set_password(user: User, password: str, *, proves_email: bool = False) -> None:
    """
    Set the password for this membership and every other accepted membership
    of the same email, and sign all of them out.

    One person has one password, however many organisations they belong to.
    Pending invitations are left alone: they are accepted one at a time through
    their own link. Saves `user`; the caller does not need to.

    `proves_email` is for callers that reached here through a link sent to the
    address: the shared credential now belongs to whoever reads that mailbox.
    """
    password_hash = hash_password(password)
    for other in await accepted_memberships(user.email):
        if other.id == user.id:
            continue
        other.password_hash = password_hash
        revoke_sessions(other)
        if proves_email:
            other.email_verified = True
        await other.save()

    user.password_hash = password_hash
    revoke_sessions(user)
    if proves_email:
        user.email_verified = True
    await user.save()


# ── Two-factor (authenticator app) ──
RECOVERY_CODE_COUNT = 8


_ENCRYPTED = "enc:v1:"


def _totp_cipher():
    from cryptography.fernet import Fernet

    s = get_settings()
    material = (s.TOTP_ENCRYPTION_KEY or s.SECRET_KEY).encode()
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(b"recruit-totp:" + material).digest()))


def encrypt_totp_secret(secret: str) -> str:
    """What is stored: a database leak alone does not hand out working codes."""
    return _ENCRYPTED + _totp_cipher().encrypt(secret.encode()).decode()


def decrypt_totp_secret(stored: str) -> str | None:
    """The plain secret, or None when the key changed or the value is damaged."""
    if not stored.startswith(_ENCRYPTED):
        return None
    from cryptography.fernet import InvalidToken

    try:
        return _totp_cipher().decrypt(stored[len(_ENCRYPTED):].encode()).decode()
    except InvalidToken:
        log.error("authenticator secret could not be decrypted; check TOTP_ENCRYPTION_KEY")
        return None


def totp_step(secret: str, code: str) -> int | None:
    """The time step `code` is valid for, allowing one step of clock drift."""
    totp = pyotp.TOTP(secret)
    now = totp.timecode(datetime.now(timezone.utc))
    for step in (now - 1, now, now + 1):
        if secrets.compare_digest(totp.generate_otp(step), code):
            return step
    return None


def new_recovery_codes() -> list[str]:
    return [
        "-".join(c[i:i + 5] for i in range(0, 20, 5))
        for c in (secrets.token_hex(10) for _ in range(RECOVERY_CODE_COUNT))
    ]


def _normalise_code(code: str) -> str:
    return re.sub(r"[\s-]", "", code).lower()


TOTP_FIELDS = ("totp_enabled", "totp_secret", "totp_recovery_hashes", "totp_last_step")


async def second_factor_holder(email: str) -> User | None:
    """A membership carrying this person's two-factor, if they have it on."""
    return next((m for m in await memberships_for(email) if m.totp_enabled), None)


async def inherit_second_factor(user: User) -> None:
    """
    Give a membership about to be inserted the person's two-factor, so a new
    organisation or invitation is not a way around it. The caller inserts.
    """
    holder = await second_factor_holder(user.email)
    if holder is not None:
        for field in TOTP_FIELDS:
            setattr(user, field, getattr(holder, field))


async def set_second_factor(email: str, **fields) -> None:
    """Write two-factor state to every membership of this email."""
    await User.find(_same_email(email)).update({"$set": fields})


async def use_second_factor(email: str, code: str) -> bool:
    """
    Check an authenticator or recovery code for this person. Each is accepted
    once: the update only matches while the step is newer, or the recovery
    hash is still there, so two requests racing with one code cannot both win.
    """
    holder = await second_factor_holder(email)
    if holder is None or not holder.totp_secret:
        return False
    code = _normalise_code(code)
    mine = {**_same_email(email), "totp_enabled": True}
    secret = decrypt_totp_secret(holder.totp_secret)
    step = totp_step(secret, code) if secret else None
    if step is not None:
        result = await User.find({**mine, "totp_last_step": {"$lt": step}}).update(
            {"$set": {"totp_last_step": step}}
        )
    else:
        hashed = hash_reset_token(code)
        result = await User.find({**mine, "totp_recovery_hashes": hashed}).update(
            {"$pull": {"totp_recovery_hashes": hashed}}
        )
    return bool(result and result.modified_count)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )


# ── Password reset tokens ──
def generate_reset_token() -> tuple[str, str]:
    """
    Mint a reset token.

    Returns (plaintext, sha256_hash). Only the hash is persisted; the
    plaintext exists solely in the emailed link, so a database leak cannot be
    replayed to seize accounts.
    """
    plaintext = secrets.token_urlsafe(32)
    return plaintext, hash_reset_token(plaintext)


def hash_reset_token(plaintext: str) -> str:
    """
    SHA-256 rather than bcrypt: the token is 32 random bytes with no guessable
    structure to slow down, and lookup must be an indexed equality match.
    """
    return hashlib.sha256(plaintext.encode("utf-8")).hexdigest()


# ── Request dependencies ──
_not_signed_in = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Not authenticated",
    headers={"WWW-Authenticate": "Bearer"},
)


async def session_token(
    request: Request, bearer: str | None = Depends(oauth2_scheme)
) -> str:
    """
    The caller's token: the session cookie, or a bearer header for clients
    that are not a browser.
    """
    if bearer:
        # A header has to be attached deliberately, so it cannot be forged
        # cross-site the way an ambient cookie can.
        return bearer

    cookie = request.cookies.get(settings.SESSION_COOKIE_NAME)
    if not cookie:
        raise _not_signed_in

    if request.method not in _SAFE_METHODS and not request.headers.get(CSRF_HEADER):
        raise HTTPException(status_code=403, detail="Missing CSRF header")

    return cookie


async def get_current_user(token: str = Depends(session_token)) -> User:
    """
    Resolve the signed-in user.

    Tokens carry a user id. One minted before users existed carried an
    organisation id and will not resolve here, so those holders must sign in
    again — accepting it would mean an old token kept full access with no role
    attached.
    """
    payload = decode_token(token)
    user_id = payload.get("sub")
    if user_id is None:
        raise HTTPException(status_code=401, detail="Invalid token payload")

    user = await User.get(user_id)
    if user is None:
        raise HTTPException(status_code=401, detail="Session is no longer valid")

    if not user.is_active:
        # Deactivation takes effect on the next request, not when the token
        # happens to expire.
        raise HTTPException(status_code=401, detail="This account is disabled")

    # A token minted before token_version existed has no "ver"; it counts as
    # version 0, so deploying this does not sign everyone out.
    if payload.get("ver", 0) != user.token_version:
        raise HTTPException(status_code=401, detail="Session is no longer valid")

    return user


async def get_current_org(user: User = Depends(get_current_user)) -> Organisation:
    """
    The organisation the signed-in user belongs to.

    Keeps its original name and return type so every route that depends on it
    is unchanged. Routes that need to know *who* acted use get_current_user.
    """
    org = await Organisation.get(user.org_id)
    if org is None:
        # The user document outlived its organisation, which the cascades are
        # meant to prevent. Refuse rather than serve a half-resolved session.
        raise HTTPException(status_code=401, detail="Organisation no longer exists")
    return org


def require_role(minimum: UserRole):
    """
    Dependency factory enforcing a minimum role.

    Compared by rank rather than equality, so OWNER satisfies an ADMIN
    requirement without every call site listing both.
    """

    async def _guard(user: User = Depends(get_current_user)) -> User:
        if ROLE_RANK[user.role] < ROLE_RANK[minimum]:
            raise HTTPException(
                status_code=403,
                detail=f"This action requires the {minimum.value} role",
            )
        return user

    return _guard
