import { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage, Section } from '@/components/legal-page'

export const metadata: Metadata = {
  title: 'Terms of Service',
  alternates: { canonical: '/terms' },
  description: 'The terms for organisations and candidates using RECRUIT.AI.',
}

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <Section title="1. Who these terms are with">
        <p>
          RECRUIT.AI is provided by Shourya Parashar, India. By using it you agree to these terms. If you
          use it for an organisation, you confirm you may bind that organisation.
        </p>
      </Section>

      <Section title="2. Where and who">
        <p>
          The service is offered in India only, for hiring in India, to people aged 18 or older. It is not
          offered to candidates or organisations in the European Union, the United Kingdom or the United
          States.
        </p>
      </Section>

      <Section title="3. The service">
        <p>
          Organisations run recruitment drives: application forms, task submissions, interviews in the
          browser and decisions. We may change or improve the service; we will not remove features an
          organisation relies on without reasonable notice.
        </p>
      </Section>

      <Section title="4. AI is advisory">
        <p>
          AI writes questions, transcribes answers and gives scores and suggestions. These can be wrong.
          A person at the organisation makes every hiring decision and must review the evidence before
          deciding. Integrity signals (for example a second face or a phone in a photo) are flags for a
          person to review, never an automatic rejection. See{' '}
          <Link href="/ai" className="underline">How AI is used</Link>.
        </p>
      </Section>

      <Section title="5. Organisations">
        <p>
          You decide why and how candidate data is used for your hiring, and you are responsible for that
          use under Indian law, including telling candidates and handling their requests. We process
          candidate data only on your instructions under our data processing agreement. You must not use
          the service to discriminate on grounds such as religion, caste, gender, disability, age or place
          of birth, or for any unlawful purpose.
        </p>
      </Section>

      <Section title="6. Candidates">
        <p>
          Give accurate information and do your own work. Keep your application, status and interview
          links private: anyone with them can act on your application. If integrity signals are raised,
          the organisation reviews them and decides.
        </p>
      </Section>

      <Section title="7. Content and ownership">
        <p>
          You keep the rights in what you upload. You allow us to store and process it only to run the
          service for the organisation concerned. Organisations own the results of their drives, including
          AI scores and reports. The RECRUIT.AI software is ours; the AI models it uses belong to their
          providers (see our <Link href="/subprocessors" className="underline">sub-processors</Link>) and
          the third-party components listed in our notices belong to their owners.
        </p>
      </Section>

      <Section title="8. Your data">
        <p>
          The <Link href="/privacy" className="underline">Privacy Policy</Link> explains what we collect,
          how long we keep it and your rights.
        </p>
      </Section>

      <Section title="9. Ending use">
        <p>
          Organisations can delete their account at any time; their drives and candidate data are deleted
          with it. Candidates can delete their application from their status link. We may suspend an
          account that breaks these terms or puts others at risk.
        </p>
      </Section>

      <Section title="10. Liability">
        <p>
          The service is provided as it is, without warranties beyond those the law requires. Limits of
          liability will be set out here after legal review. Nothing in these terms limits liability that
          cannot be limited by law.
        </p>
      </Section>

      <Section title="11. Law and disputes">
        <p>
          These terms are governed by the laws of India. Disputes are for the courts at [city to be
          confirmed], India.
        </p>
      </Section>

      <Section title="12. Contact">
        <p>
          <a className="underline" href="mailto:support@shouryaparashar.in">support@shouryaparashar.in</a>
        </p>
      </Section>
    </LegalPage>
  )
}
