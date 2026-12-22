import type { Metadata } from 'next'

import { ProductPage } from '@/components/landing/product-page'

export const metadata: Metadata = {
  title: 'How RECRUIT.AI works, from apply link to decision',
  description:
    'Create a drive, share the link, review submissions and AI interview transcripts, then make the final call yourself. See what happens at each step and who decides.',
  alternates: { canonical: '/how-it-works' },
}

export default function HowItWorksPage() {
  return (
    <ProductPage
      path="/how-it-works"
      title="How RECRUIT.AI works, from apply link to decision"
      lead="Five steps take a role from an open drive to a decision. At each step the page says what the software does and what stays with you."
      sections={[
        {
          heading: '1. Create a drive',
          paragraphs: [
            'You describe the role and set the deadline. RECRUIT.AI gives you a link and a QR code.',
          ],
        },
        {
          heading: '2. Candidates apply and submit',
          paragraphs: [
            'Candidates apply from the link without an account and submit their work before the deadline. Each one gets a private status page.',
          ],
        },
        {
          heading: '3. You invite people to interview',
          paragraphs: [
            'You review the work and invite the candidates worth talking to. Invitations are automatic only if you switch that on.',
          ],
        },
        {
          heading: '4. The AI interview',
          paragraphs: [
            'The candidate answers spoken questions in the browser. You read the transcript and an advisory score for each section, with the reason for it.',
          ],
        },
        {
          heading: '5. You decide',
          paragraphs: [
            'Select or reject candidates, one at a time or in bulk. Each person is emailed the outcome and the decision is kept in the audit trail.',
            'AI never makes this call. The list of providers that handle data is on the sub-processors page.',
          ],
        },
      ]}
    />
  )
}
