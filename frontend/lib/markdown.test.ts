import { describe, expect, it } from 'vitest'

import { parseInline, parseMarkdown } from './markdown'

describe('parseMarkdown', () => {
  it('reads headings, wrapped paragraphs, lists and tables', () => {
    const blocks = parseMarkdown(
      ['# Title', '', 'one', 'two', '', '- a', '  more', '- b', '', '| A | B |', '|:--|:--|', '| 1 | 2 |'].join('\n'),
    )
    expect(blocks).toEqual([
      { type: 'heading', level: 1, text: 'Title' },
      { type: 'paragraph', text: 'one two' },
      { type: 'list', items: ['a more', 'b'] },
      { type: 'table', head: ['A', 'B'], rows: [['1', '2']] },
    ])
  })

  it('splits inline code, bold and links', () => {
    expect(parseInline('see `x` **y** [z](LICENSE)').map((p) => p.kind)).toEqual([
      'text', 'code', 'text', 'bold', 'text', 'link',
    ])
    expect(parseInline('see <https://x.org>')[1]).toEqual({ kind: 'link', text: 'https://x.org', href: 'https://x.org' })
  })
})
