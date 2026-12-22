import { Metadata } from 'next'
import { LegalPage, Section } from '@/components/legal-page'

export const metadata: Metadata = {
  title: 'How AI is used',
  alternates: { canonical: '/ai' },
  description: 'What AI does in RECRUIT.AI, what it does not do, and who decides.',
}

export default function AiPage() {
  return (
    <LegalPage title="How AI is used">
      <Section title="A person decides">
        <p>
          AI helps the organisation read applications and run a first interview. Nobody is selected or
          rejected automatically: a person at the organisation makes that decision, and can read the
          transcript and the reasons behind any score.
        </p>
        <p>
          Interview invitations can be automatic. If the recruiter chooses, AI invites candidates whose
          work looks like a good fit. Anyone it does not invite waits for a person to review them.
        </p>
      </Section>

      <Section title="What AI does">
        <ul className="list-disc pl-5 space-y-1">
          <li>Summarises your résumé (after contact details are removed) and matches it to the role.</li>
          <li>Writes interview questions for the role and your application, and chooses the next one, and how many to ask, from your answers.</li>
          <li>Reads code you write in an interview. It does not run it.</li>
          <li>Speaks the questions and turns your spoken answers into text.</li>
          <li>Gives each interview section an advisory score with a short reason.</li>
          <li>Suggests whether a submission fits the role. If the recruiter turns on automatic invitations, a good fit is invited to interview. Nobody is rejected.</li>
          <li>Summarises a GitHub repository you submit.</li>
          <li>Counts faces and phones in interview photos, on our own server, to flag possible integrity issues for a person to review.</li>
        </ul>
      </Section>

      <Section title="What AI does not do">
        <ul className="list-disc pl-5 space-y-1">
          <li>No emotion, personality or lie detection.</li>
          <li>No face recognition: photos are never matched to an identity.</li>
          <li>The models are instructed not to judge on name, gender, age, nationality, college or writing style.</li>
          <li>No continuous video recording.</li>
        </ul>
      </Section>

      <Section title="Which models">
        <p>
          Text: Metron, our own model, run for us by Modal; Google Gemini, with Groq, takes over when it is unavailable. Speech: Google Gemini and Groq. Face and phone counting: open-source
          models (YuNet, NanoDet-Plus) run on our servers. Your name and email address are not sent with
          your answers, and contact details are removed from your résumé before it is summarised.
        </p>
      </Section>

      <Section title="Limits">
        <p>
          AI can misread an answer, mishear an accent or miss context. Scores are a starting point for a
          person, not a result. If you think something was assessed wrongly, use &ldquo;Request a
          correction&rdquo; on your status link.
        </p>
      </Section>

      <Section title="Your choice">
        <p>
          The interview needs a camera, a microphone and screen sharing. You can speak or type your
          answers. You can delete your application at any time from your status link.
        </p>
      </Section>
    </LegalPage>
  )
}
