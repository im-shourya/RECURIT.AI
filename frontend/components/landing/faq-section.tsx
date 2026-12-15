import Link from 'next/link'
import { ChevronDownIcon } from '@/components/icons'

import { Reveal } from './motion'

// Every answer restates the /ai and /subprocessors pages; change those first.
const FAQ = [
  {
    q: 'Does the AI decide who gets hired?',
    a: 'No. AI helps you read applications and run a first interview, but nobody is selected or rejected automatically. You can choose to have good fits invited to interview automatically; otherwise you invite each person yourself.',
  },
  {
    q: 'What happens in an AI interview?',
    a: 'The AI writes questions for the role and the candidate’s application, speaks them, and turns the spoken answers into text. Each section gets an advisory score with a short reason, and you can read the full transcript.',
  },
  {
    q: 'Do candidates need an account?',
    a: 'No. Candidates apply from the drive link or QR code, submit their work before your deadline, and follow their progress on a private status page.',
  },
  {
    q: 'How do you catch cheating?',
    a: 'Interview photos are checked on our own server for extra faces or phones, and anything unusual is flagged for a person to review. There is no face recognition and no emotion, personality or lie detection.',
  },
  {
    q: 'How do you keep scoring fair?',
    a: 'The models are instructed not to judge on name, gender, age, nationality, college or writing style, résumés are summarised with contact details removed, and every score comes with the reason behind it.',
  },
  {
    q: 'Who can use RECRUIT.AI, and where does data go?',
    a: 'RECRUIT.AI is offered in India, to people aged 18 or older. The providers that store or process data are listed on the sub-processors page.',
    link: { href: '/subprocessors', label: 'See sub-processors' },
  },
] as const

export function FaqSection() {
  return (
    <section id="faq" className="faq scroll-mt-16 bg-background py-24 sm:py-32">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-12 text-center">
          <h2 className="section-title text-foreground">Questions, answered.</h2>
        </Reveal>

        <Reveal>
          <div className="divide-y divide-border border-y border-border">
            {FAQ.map((item) => (
              <details key={item.q} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-left text-lg font-medium text-foreground transition-colors hover:text-link [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <ChevronDownIcon className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                </summary>
                <p className="pb-6 pr-10 text-base leading-relaxed text-muted-foreground">
                  {item.a}
                  {'link' in item && (
                    <>
                      {' '}
                      <Link href={item.link.href} className="text-link hover:underline">{item.link.label}</Link>
                    </>
                  )}
                </p>
              </details>
            ))}
          </div>
        </Reveal>

        <p className="mt-8 text-center text-sm text-muted-foreground">
          More on how AI is used:{' '}
          <Link href="/ai" className="text-link hover:underline">read the full page</Link>
        </p>
      </div>
    </section>
  )
}
