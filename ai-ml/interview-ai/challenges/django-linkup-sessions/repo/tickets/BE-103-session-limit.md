# BE-103: Sessions pile up without limit

**Reported by:** Infrastructure

Some accounts have thousands of live sessions (scripts logging in on a loop).
A user should have at most 5 live sessions; when a sixth starts, the oldest one
ends.
