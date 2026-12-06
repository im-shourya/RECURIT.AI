# Sender logo in the inbox (BIMI)

The round picture next to the sender name in Gmail, Apple Mail and Yahoo is not
part of the email. Mail providers look it up in the sending domain's DNS, using
a standard called BIMI. This page lists exactly what to add for RECRUIT.AI.

## Where things stand (checked 7 December 2026)

DNS for `shouryaparashar.in` is on Cloudflare.

| Record | Current value | Needed for BIMI |
|---|---|---|
| Resend DKIM `resend._domainkey` | present | yes, OK |
| Resend return path `send` MX and SPF | Amazon SES, ap-northeast-1 | yes, OK |
| Root SPF | `v=spf1 include:zoho.in ~all` | OK |
| Zoho DKIM `zmail._domainkey` | present | OK |
| DMARC `_dmarc` | `v=DMARC1; p=none;` | **must be `quarantine` or `reject`** |
| BIMI `default._bimi` | none | **missing** |

## Send from a subdomain first

Mail is currently sent from an address at `shouryaparashar.in`, the same domain
your personal Zoho mail uses. A BIMI logo applies to every message from the
domain, so the RECRUIT.AI logo would also appear on personal mail.

Send RECRUIT.AI mail from **`recruitai.shouryaparashar.in`** instead, for
example `noreply@recruitai.shouryaparashar.in`. It gets its own DMARC and its
own logo. The existing Vercel CNAME on that name is not affected: every record
below sits on a name under it, not on the name itself.

## Step 1: verify the subdomain in Resend

In Resend, **Domains → Add domain → `recruitai.shouryaparashar.in`**, region
**Tokyo (ap-northeast-1)** to match the current domain. Resend then shows three
records. Add them in Cloudflare with **DNS only** (grey cloud):

| Type | Name | Value |
|---|---|---|
| TXT | `resend._domainkey.recruitai` | the `p=…` key Resend shows (unique to your account) |
| MX | `send.recruitai` | `feedback-smtp.ap-northeast-1.amazonses.com`, priority `10` |
| TXT | `send.recruitai` | `v=spf1 include:amazonses.com ~all` |

Wait until Resend marks the domain **Verified**.

## Step 2: DMARC for the subdomain

Start by monitoring, so a wrong setting cannot send real mail to spam:

| Type | Name | Value |
|---|---|---|
| TXT | `_dmarc.recruitai` | `v=DMARC1; p=none; rua=mailto:dmarc@shouryaparashar.in; adkim=r; aspf=r` |

Create the `dmarc@shouryaparashar.in` mailbox or alias in Zoho to receive the
daily reports. After about a week of reports showing every RECRUIT.AI message
passing, switch to enforcement, which BIMI requires:

```
v=DMARC1; p=quarantine; pct=100; rua=mailto:dmarc@shouryaparashar.in; adkim=r; aspf=r
```

## Step 3: DMARC for the root domain

BIMI also checks the policy of the parent domain, `shouryaparashar.in`, which is
`p=none` today. Your Zoho mail already has SPF and DKIM, so it should pass once
enforced, but monitor it the same way first. Change the existing record:

| Type | Name | Value |
|---|---|---|
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:dmarc@shouryaparashar.in` |

After a week with no unexpected failures in the reports, set it to:

```
v=DMARC1; p=quarantine; pct=100; rua=mailto:dmarc@shouryaparashar.in
```

## Step 4: the logo file

BIMI needs a square SVG in the restricted **SVG Tiny PS** profile. It is
already in the repository at `frontend/public/bimi/recruitai.svg` and, once
deployed, is served at:

```
https://recruitai.shouryaparashar.in/bimi/recruitai.svg
```

What was converted from `frontend/public/icon.svg`:

- root element `version="1.2" baseProfile="tiny-ps"` with a `<title>`
- solid square background; inboxes crop it to a circle or rounded square
  themselves, so the rounded corners and the hairline border were removed
- the mark is moved to the centre of the square so the circle crop does not
  clip it
- no scripts, images, animation or external references; under 32 KB

Check it after deploying with a BIMI validator, such as the BIMI Group's
inspector at bimigroup.org.

## Step 5: the BIMI record

| Type | Name | Value |
|---|---|---|
| TXT | `default._bimi.recruitai` | `v=BIMI1; l=https://recruitai.shouryaparashar.in/bimi/recruitai.svg; a=;` |

With `a=` empty this is a self-asserted logo. **Yahoo and AOL** show it once
DMARC is enforced.

## Step 6: Gmail and Apple Mail need a certificate

Gmail and Apple Mail only show the logo when the BIMI record also points to a
mark certificate:

- **VMC** (Verified Mark Certificate): needs a registered trademark for the logo.
  Gmail shows the logo with a blue verified tick.
- **CMC** (Common Mark Certificate): needs proof the logo has been in public use
  for at least a year, no trademark. Accepted by Gmail.

Both are bought from a certificate authority such as DigiCert or Sectigo and
renewed yearly. Check current prices and which mail providers accept which
certificate with the authority before buying. Once issued, host the `.pem` file
and fill in `a=`:

```
v=BIMI1; l=https://recruitai.shouryaparashar.in/bimi/recruitai.svg; a=https://recruitai.shouryaparashar.in/bimi/recruitai.pem;
```

## Step 7: switch the sender

On Render, set:

```
RESEND_FROM_EMAIL=noreply@recruitai.shouryaparashar.in
```

Redeploy, send a test, and open **Show original** in Gmail: SPF, DKIM and DMARC
should all read `PASS`.
