import { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage, Section } from '@/components/legal-page'

export const metadata: Metadata = {
  title: 'Privacy Policy',
  alternates: { canonical: '/privacy' },
  description: 'How RECRUIT.AI collects, uses, keeps and protects personal data.',
}

const DATA = [
  ['Name, email, registration number, skills, domain, GitHub link', 'Your application', 'Until the organisation deletes it, you delete it, or the organisation closes its account'],
  ['Résumé file', 'Shown to the organisation; read to match you to the role', 'Deleted 90 days after the drive closes'],
  ['Résumé text', 'Contact details removed, then summarised by AI', 'Deleted as soon as it has been summarised'],
  ['Task submission (files, GitHub link, notes)', 'Assessment by the organisation', 'With your application'],
  ['Interview transcript, AI scores and reasons', 'Advisory assessment for the organisation', 'With your application'],
  ['Interview camera photos and screenshots, face and phone counts', 'Integrity checks reviewed by a person', 'Deleted after 60 days'],
  ['Spoken answers (audio)', 'Turned into text', 'Not stored by RECRUIT.AI'],
  ['Repository analysis of a GitHub link you submit', 'Assessment', 'Deleted from the analysis service after 30 days; a short summary stays with your application'],
  ['Integrity events (tab switches, leaving fullscreen)', 'Reviewed by a person', 'With your application'],
  ['Activity log entries naming you', 'Accountability for decisions', 'Deleted after 2 years'],
  ['Organisation accounts: name, email, password hash, two-factor secret', 'Signing in', 'Until the account is deleted'],
]

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <Section title="1. Who is responsible">
        <p>
          RECRUIT.AI is run by Shourya Parashar in India. For candidates, the organisation you apply to
          decides how your data is used for its hiring (it is the data fiduciary); RECRUIT.AI processes the
          data on its behalf. For organisation accounts, RECRUIT.AI decides how account data is used.
        </p>
        <p>
          This policy is written for the Digital Personal Data Protection Act, 2023 and the Information
          Technology (Reasonable Security Practices and Procedures and Sensitive Personal Data or
          Information) Rules, 2011. The service is offered in India only and to people aged 18 or older.
        </p>
      </Section>

      <Section title="2. What we collect, why, and how long we keep it">
        <div className="solid-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-foreground">
                <th className="py-2 pr-4">Data</th><th className="py-2 pr-4">Purpose</th><th className="py-2">Kept</th>
              </tr>
            </thead>
            <tbody>
              {DATA.map(([data, purpose, kept]) => (
                <tr key={data} className="border-t border-border/50 align-top">
                  <td className="py-2 pr-4">{data}</td><td className="py-2 pr-4">{purpose}</td><td className="py-2">{kept}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Passwords, two-factor secrets and interview photos are sensitive personal data under the SPDI
          Rules. We collect them only for the purposes above.
        </p>
      </Section>

      <Section title="3. Consent">
        <p>
          When you apply you confirm you are 18 or older and that you have read this policy. Before an
          interview we ask you to agree to camera photos, screen sharing, and AI transcription and scoring.
          The interview cannot start without them. We record what you agreed to and when.
        </p>
      </Section>

      <Section title="4. AI and automated processing">
        <p>
          AI writes interview questions, transcribes spoken answers, and gives advisory scores and a fit
          suggestion. If the recruiter chooses, a good fit is invited to interview automatically. Nobody is
          selected or rejected automatically: a person makes that decision. There is no emotion detection and
          no face recognition: photos are only checked for how many faces and phones they show. See{' '}
          <Link href="/ai" className="underline">How AI is used</Link>.
        </p>
      </Section>

      <Section title="5. Who receives your data">
        <p>
          The organisation you applied to, and the service providers listed on our{' '}
          <Link href="/subprocessors" className="underline">sub-processors page</Link>, which store or
          process data for us under contract. Some of them process data outside India. We do not sell your
          personal data, and we do not use it for advertising.
        </p>
      </Section>

      <Section title="6. Your rights">
        <p>
          You can get a copy of your data, ask for a correction, and delete your application at any time
          from your application status link (&ldquo;Your data&rdquo;). You can also withdraw your consent by
          deleting your application. You may nominate someone to exercise these rights if you die or
          become unable to. Organisation users can change or delete their account in Settings.
        </p>
      </Section>

      <Section title="7. Grievances">
        <p>
          Grievance officer: Shourya Parashar,{' '}
          <a className="underline" href="mailto:support@shouryaparashar.in">support@shouryaparashar.in</a>.
          We reply within 30 days. If you are not satisfied, you may complain to the Data Protection Board
          of India.
        </p>
      </Section>

      <Section title="8. Security and breaches">
        <p>
          Passwords are hashed with bcrypt, two-factor secrets are encrypted, sessions use secure
          http-only cookies, all traffic uses HTTPS, files are stored privately and shared only through
          links that expire after five minutes, and access is limited to the organisation that owns the
          data. If a breach affects your data, we tell the organisation, you and the Data Protection Board
          as the law requires, and report it to CERT-In within 6 hours.
        </p>
      </Section>

      <Section title="9. Children">
        <p>
          RECRUIT.AI is not for anyone under 18. If we learn we hold a child&apos;s data, we delete it.
        </p>
      </Section>

      <Section title="10. Changes">
        <p>
          We change this policy when the product changes, and update the date above.
        </p>
      </Section>
    </LegalPage>
  )
}
