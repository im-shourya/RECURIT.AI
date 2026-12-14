# BE-104: Logout says "ok" even when nothing was logged out

**Reported by:** Mobile team

The app calls logout with an expired or wrong token and gets `200 {"ok": true}`,
so it thinks the user is signed out when the server never matched a session.
A logout that does not match a live session should say so (401).
