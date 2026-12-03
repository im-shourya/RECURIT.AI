"""
RECRUIT.AI — Authentication Service
Password hashing, JWT creation/verification, and the request dependencies.

The request dependencies are async and read through Beanie.
"""

import hashlib
import re
import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
from fastapi import Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt

from app.config import get_settings
from app.models.documents import ROLE_RANK, Organisation, User, UserRole

settings = get_settings()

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


def issue_token(user: User) -> str:
    """A session token for this user, bound to their current token_version."""
    return create_access_token(data={"sub": str(user.id), "ver": user.token_version})


# The session cookie is scoped to /api, so the frontend proxy cannot see it.
# This hint only lets the proxy skip dashboard renders for signed-out
# visitors; it proves nothing, and the API still checks every request (#93).
SIGNED_IN_COOKIE = "recruit_signed_in"


def set_session_cookie(response: Response, user: User) -> None:
    """Sign the user in on this browser. The token never reaches JavaScript."""
    for key, value, path in (
        (settings.SESSION_COOKIE_NAME, issue_token(user), "/api"),
        (SIGNED_IN_COOKIE, "1", "/"),
    ):
        response.set_cookie(
            key=key,
            value=value,
            max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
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
    # shortcut: a case-insensitive regex cannot use the email index tightly;
    # lower-case the stored rows and switch to equality if users grows large.
    pattern = f"^{re.escape(email)}$"
    return await User.find({"email": {"$regex": pattern, "$options": "i"}}).to_list()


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


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except JWTError:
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
