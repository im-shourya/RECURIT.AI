import type { Metadata } from 'next'

import { ProductPage } from '@/components/landing/product-page'

export const metadata: Metadata = {
  title: 'Task and project submissions for hiring',
  description:
    'Give candidates a private link to upload their work or share a repository before your deadline, then review every submission in one place.',
  alternates: { canonical: '/task-submissions' },
}

export default function TaskSubmissionsPage() {
  return (
    <ProductPage
      path="/task-submissions"
      title="Task and project submissions for hiring"
      lead="Set a task and a deadline. Candidates upload their work or share a repository from a private link, and you review it next to the rest of their application."
      sections={[
        {
          heading: 'How a candidate submits',
          paragraphs: [
            'After applying, each candidate gets a private link. They can upload files or share a repository, and the link stops accepting work at the deadline you set.',
            'They do not need an account. Their private status page shows where their application stands.',
          ],
        },
        {
          heading: 'How you review',
          paragraphs: [
            'Submissions sit beside the résumé and, later, the interview transcript, so you judge the whole application in one place.',
            'You choose who moves on. Nothing is rejected or selected automatically.',
          ],
        },
        {
          heading: 'What reaches the candidate',
          paragraphs: [
            'Task details, reminders and results go out by email through an outbox that keeps retrying until each message is delivered.',
          ],
        },
      ]}
    />
  )
}
