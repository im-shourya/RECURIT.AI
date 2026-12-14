# LinkUp: support queue (sessions)

You have joined the team that maintains **LinkUp**, a professional network. Its
account API is a small Django app (`accounts/`). Customers reported the issues
in `tickets/`. Investigate them, decide the expected behaviour, make safe fixes
and show they work.

## The API

| Method | Path | Body / header | What it does |
| --- | --- | --- | --- |
| POST | `/api/login` | `{"username", "password"}` | Starts a session, returns `{"token"}` |
| GET | `/api/me` | `Authorization: Bearer <token>` | The signed-in user |
| POST | `/api/password` | `{"old", "new"}` + bearer token | Changes the password |
| POST | `/api/logout` | bearer token | Ends this session |

## Commands

- Run the tests: `python manage.py test`
- Start the server: `python manage.py runserver 0.0.0.0:8000` (open it in the Browser tab)

You may use the AI assistant. Say what you are doing as you go; you will be
asked to walk through your changes afterwards.
