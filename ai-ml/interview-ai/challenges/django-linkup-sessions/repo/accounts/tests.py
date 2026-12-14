from django.contrib.auth import get_user_model
from django.test import TestCase


class AccountApiTests(TestCase):
    def setUp(self):
        get_user_model().objects.create_user("ada", password="correct-horse")

    def login(self, password="correct-horse"):
        return self.client.post("/api/login", {"username": "ada", "password": password},
                                content_type="application/json")

    def test_login_returns_a_token(self):
        r = self.login()
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["token"])

    def test_wrong_password_is_refused(self):
        self.assertEqual(self.login("nope").status_code, 401)

    def test_me_needs_a_token(self):
        token = self.login().json()["token"]
        self.assertEqual(self.client.get("/api/me").status_code, 401)
        r = self.client.get("/api/me", HTTP_AUTHORIZATION=f"Bearer {token}")
        self.assertEqual(r.json()["username"], "ada")
