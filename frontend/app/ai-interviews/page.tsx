import type { Metadata } from 'next'

import { ProductPage } from '@/components/landing/product-page'

export const metadata: Metadata = {
  title: 'AI voice interviews for first-round screening',
  description:
    'Candidates answer role-specific questions by voice in the browser. You read the transcript and an advisory score with the reason behind it, then decide.',
  alternates: { canonical: '/ai-interviews' },
}

export default function AiInterviewsPage() {
  return (
    <ProductPage
      path="/ai-interviews"
      title="AI voice interviews for first-round screening"
      lead="Each candidate answers a structured interview in the browser with their camera on. You get the full transcript and a score for every section, with the reason written next to it."
      sections={[
        {
          heading: 'What the candidate does',
          paragraphs: [
            'The interview asks questions written for the role and for that candidate’s own application. The questions are spoken aloud and the candidate answers out loud.',
            'Spoken answers are turned into text, so you read what was said instead of listening to hours of audio.',
          ],
        },
        {
          heading: 'What you get',
          paragraphs: [
            'Every section has an advisory score and a short reason for it. The full transcript is one click away, so you can check the score against what the candidate actually said.',
            'The scores help you read faster. They are not a verdict.',
          ],
        },
        {
          heading: 'Checking that the candidate is alone',
          paragraphs: [
            'Photos taken during the interview are checked on our own servers for extra faces or a phone. Anything unusual is flagged for a person to review.',
            'There is no face recognition, and no emotion, personality or lie detection.',
          ],
        },
        {
          heading: 'Who decides',
          paragraphs: [
            'You do. Nobody is selected or rejected automatically. Interview invitations go out on their own only if you turn that on; otherwise you invite the candidates worth talking to.',
            'The page on how AI is used lists what the models do, what they do not do, and which providers process the data.',
          ],
        },
      ]}
    />
  )
}
