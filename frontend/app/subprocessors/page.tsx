import { Metadata } from 'next'
import { LegalPage, Section } from '@/components/legal-page'

export const metadata: Metadata = {
  title: 'Sub-processors',
  alternates: { canonical: '/subprocessors' },
  description: 'The service providers that store or process data for RECRUIT.AI.',
}

const VENDORS = [
  ['MongoDB Atlas', 'Database: applications, accounts, transcripts, scores', 'All application data'],
  ['Amazon Web Services (S3)', 'File storage', 'Résumés, submissions, interview photos, logos'],
  ['Render', 'Runs the API and the AI services', 'All data passing through the API'],
  ['Vercel', 'Hosts the website', 'Pages and requests forwarded to the API'],
  ['Resend', 'Sends email', 'Names, email addresses, message content'],
  ['Modal Labs', 'Runs our own AI model, Metron: questions, scoring, résumé summaries', 'Answers, résumé text without contact details, submission notes'],
  ['Google (Gemini API)', 'AI fallback and speech when our own model is unavailable: questions, scoring, résumé summaries', 'Answers, résumé text without contact details, submission notes, repository content'],
  ['Groq', 'AI fallback and speech-to-text', 'Answers and answer audio'],
  ['GitHub', 'Reads public repositories a candidate submits', 'Repository address'],
  ['Sentry', 'Error reports (personal data turned off)', 'Technical error details'],
]

export default function SubprocessorsPage() {
  return (
    <LegalPage title="Sub-processors">
      <Section title="Who processes data for us">
        <p>
          These providers store or process personal data for RECRUIT.AI under their own data protection
          terms. Some process data outside India. We update this list before adding a new provider.
        </p>
        <div className="solid-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-foreground">
                <th className="py-2 pr-4">Provider</th><th className="py-2 pr-4">Purpose</th><th className="py-2">Data</th>
              </tr>
            </thead>
            <tbody>
              {VENDORS.map(([name, purpose, data]) => (
                <tr key={name} className="border-t border-border/50 align-top">
                  <td className="py-2 pr-4 text-foreground">{name}</td><td className="py-2 pr-4">{purpose}</td><td className="py-2">{data}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </LegalPage>
  )
}
