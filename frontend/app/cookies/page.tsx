import type { Metadata } from 'next'
import { LegalPage, Section } from '@/components/legal-page'

export const metadata: Metadata = {
  title: 'Cookie Policy | RECRUIT.AI',
  description: 'The cookies RECRUIT.AI sets and why. Strictly necessary only.',
}

const COOKIES = [
  ['recruit_session', 'Keeps an organisation user signed in (http-only, not readable by scripts)', 'Until sign-out or the session expires'],
  ['recruit_signed_in', 'Tells the website a user is signed in, so the dashboard loads', 'Same as the session'],
  ['recruit_mfa', 'Holds a sign-in in progress while the two-factor code is entered', '5 minutes'],
  ['recruit_oauth, recruit_oauth_signup', 'Protects Google or GitHub sign-in from forgery and completes sign-up', '10 and 30 minutes'],
]

export default function CookiesPage() {
  return (
    <LegalPage title="Cookie Policy">
      <Section title="Strictly necessary cookies only">
        <p>
          RECRUIT.AI sets only the cookies it needs to sign people in safely. There are no analytics,
          advertising or tracking cookies, and no third-party cookies. Candidates applying or taking an
          interview get no cookies at all; their private links identify them instead.
        </p>
        <div className="not-prose overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-foreground">
                <th className="py-2 pr-4">Cookie</th><th className="py-2 pr-4">Purpose</th><th className="py-2">Lasts</th>
              </tr>
            </thead>
            <tbody>
              {COOKIES.map(([name, purpose, lasts]) => (
                <tr key={name} className="border-t border-border/50 align-top">
                  <td className="py-2 pr-4 font-mono text-foreground">{name}</td><td className="py-2 pr-4">{purpose}</td><td className="py-2">{lasts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Theme setting">
        <p>
          Your light or dark theme choice is saved in your browser&apos;s local storage, not in a cookie,
          and is never sent to us.
        </p>
      </Section>

      <Section title="Managing cookies">
        <p>
          You can block or delete cookies in your browser settings. Organisation users cannot sign in
          without the session cookie.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          <a className="underline" href="mailto:support@shouryaparashar.in">support@shouryaparashar.in</a>
        </p>
      </Section>
    </LegalPage>
  )
}
