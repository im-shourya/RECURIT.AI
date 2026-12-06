import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Metadata } from 'next'

import { LegalPage } from '@/components/legal-page'
import { REPOSITORY } from '@/components/footer'
import { parseInline, parseMarkdown } from '@/lib/markdown'

export const metadata: Metadata = {
  title: 'Third-party notices | RECRUIT.AI',
  description: 'Open-source software and files RECRUIT.AI uses, and their licences.',
  alternates: { canonical: '/third-party-notices' },
}

// Read at build time from the repo root, so the markdown file stays the only copy.
const SOURCE = readFileSync(path.join(process.cwd(), '..', 'THIRD_PARTY_NOTICES.md'), 'utf8')

function Inline({ text }: { text: string }) {
  return parseInline(text).map((part, i) => {
    if (part.kind === 'code') return <code key={i} className="text-foreground">{part.text}</code>
    if (part.kind === 'bold') return <strong key={i} className="text-foreground">{part.text}</strong>
    if (part.kind === 'link') {
      const href = /^https?:/.test(part.href) ? part.href : `${REPOSITORY}/blob/main/${part.href}`
      return <a key={i} href={href} target="_blank" rel="noopener noreferrer" className="text-link hover:underline">{part.text}</a>
    }
    return part.text
  })
}

export default function ThirdPartyNoticesPage() {
  // The file's own "# Third-party notices" title is the page title.
  const blocks = parseMarkdown(SOURCE).filter((b) => !(b.type === 'heading' && b.level === 1))

  return (
    <LegalPage title="Third-party notices">
      {blocks.map((block, i) => {
        if (block.type === 'heading') {
          const Tag = block.level === 2 ? 'h2' : 'h3'
          return <Tag key={i} className={block.level === 2 ? 'text-2xl font-semibold text-foreground' : 'text-lg font-semibold text-foreground'}><Inline text={block.text} /></Tag>
        }
        if (block.type === 'paragraph') return <p key={i}><Inline text={block.text} /></p>
        if (block.type === 'list') return <ul key={i}>{block.items.map((item) => <li key={item}><Inline text={item} /></li>)}</ul>
        return (
          <div key={i} className="not-prose overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-foreground">
                  {block.head.map((h) => <th key={h} className="py-2 pr-4 font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r} className="border-t border-border/50 align-top">
                    {row.map((cell, c) => <td key={c} className="py-2 pr-4"><Inline text={cell} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
    </LegalPage>
  )
}
