import type { Metadata } from 'next'

import { ProductPage } from '@/components/landing/product-page'

export const metadata: Metadata = {
  title: 'Run a hiring drive with one apply link',
  description:
    'Share one link or QR code, collect applications without candidate accounts, and select or reject in bulk with every decision kept in an audit trail.',
  alternates: { canonical: '/hiring-drives' },
}

export default function HiringDrivesPage() {
  return (
    <ProductPage
      path="/hiring-drives"
      title="Run a hiring drive with one apply link"
      lead="A drive is one role, one link and one place to read every application. Candidates apply without making an account, and you decide in bulk when you are ready."
      sections={[
        {
          heading: 'Set up a drive',
          paragraphs: [
            'Create a drive for a role and get a shareable link and a QR code. Put the link in a post or an email, or print the code for an event.',
          ],
        },
        {
          heading: 'What candidates see',
          paragraphs: [
            'They apply from the link, submit their work before your deadline, and follow their progress on a private status page. No account, no password.',
            'RECRUIT.AI is offered in India, to people aged 18 or older.',
          ],
        },
        {
          heading: 'Deciding in bulk',
          paragraphs: [
            'Select or reject one candidate or a hundred at once. Each person is emailed the outcome, and each decision is kept in the audit trail with who made it.',
          ],
        },
        {
          heading: 'Email that arrives',
          paragraphs: [
            'Confirmations, tasks, interview invitations and results leave through an outbox. If a message fails, it is retried until it is delivered.',
          ],
        },
      ]}
    />
  )
}
