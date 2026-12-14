# BE-102: Changing a password does not sign out other devices

**Reported by:** a customer whose laptop was stolen

They changed their password from their phone, but the stolen laptop stayed
signed in. After a password change, every other session of that user should
stop working. The session used to make the change can stay signed in.
