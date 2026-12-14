from django.urls import path

from . import views

urlpatterns = [
    path("login", views.login),
    path("me", views.me),
    path("password", views.change_password),
    path("logout", views.logout),
]
