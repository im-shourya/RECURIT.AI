import json

from django.contrib.auth import get_user_model
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from .models import Session

User = get_user_model()


def _body(request):
    try:
        return json.loads(request.body or b"{}")
    except ValueError:
        return {}


def _session(request):
    header = request.headers.get("Authorization", "")
    token = header.removeprefix("Bearer ").strip()
    return Session.objects.select_related("user").filter(token=token).first() if token else None


@csrf_exempt
@require_POST
def login(request):
    data = _body(request)
    user = User.objects.filter(username=data.get("username", "")).first()
    if not user or not user.check_password(data.get("password", "")):
        return JsonResponse({"error": "invalid credentials"}, status=401)
    session = Session.objects.create(user=user)
    return JsonResponse({"token": session.token})


@require_GET
def me(request):
    session = _session(request)
    if not session:
        return JsonResponse({"error": "not signed in"}, status=401)
    return JsonResponse({"id": session.user.id, "username": session.user.username})


@csrf_exempt
@require_POST
def change_password(request):
    session = _session(request)
    if not session:
        return JsonResponse({"error": "not signed in"}, status=401)
    data = _body(request)
    if not session.user.check_password(data.get("old", "")):
        return JsonResponse({"error": "wrong password"}, status=400)
    if len(data.get("new", "")) < 8:
        return JsonResponse({"error": "password too short"}, status=400)
    session.user.set_password(data["new"])
    session.user.save()
    return JsonResponse({"ok": True})


@csrf_exempt
@require_POST
def logout(request):
    try:
        _session(request).delete()
    except Exception:
        pass
    return JsonResponse({"ok": True})
