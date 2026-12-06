// shortcut: covers only what THIRD_PARTY_NOTICES.md uses (headings, paragraphs,
// "- " lists, pipe tables); swap for a markdown library if richer files appear.
export type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'table'; head: string[]; rows: string[][] }

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = []
  const lines = source.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const heading = line.match(/^(#{1,6})\s+(.*)$/)
    if (!line.trim()) continue
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] })
    } else if (line.startsWith('|')) {
      const head = cells(line)
      const rows: string[][] = []
      i += 1 // skip the |:--| divider
      while (lines[i + 1]?.startsWith('|')) rows.push(cells(lines[++i]))
      blocks.push({ type: 'table', head, rows })
    } else if (line.startsWith('- ')) {
      const items = [line.slice(2)]
      while (lines[i + 1]?.match(/^(- |\s+\S)/)) {
        const next = lines[++i]
        if (next.startsWith('- ')) items.push(next.slice(2))
        else items[items.length - 1] += ' ' + next.trim()
      }
      blocks.push({ type: 'list', items })
    } else {
      let text = line.trim()
      while (lines[i + 1]?.trim() && !/^(#|\||- )/.test(lines[i + 1])) text += ' ' + lines[++i].trim()
      blocks.push({ type: 'paragraph', text })
    }
  }
  return blocks
}

/** Splits text into plain, `code`, **bold**, [link](href) and <https://autolink> pieces. */
export function parseInline(text: string) {
  return text
    .split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|<https?:[^>]+>)/)
    .filter(Boolean)
    .map((part) => {
      if (part.startsWith('<')) return { kind: 'link' as const, text: part.slice(1, -1), href: part.slice(1, -1) }
      if (part.startsWith('`')) return { kind: 'code' as const, text: part.slice(1, -1) }
      if (part.startsWith('**')) return { kind: 'bold' as const, text: part.slice(2, -2) }
      const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      if (link) return { kind: 'link' as const, text: link[1], href: link[2] }
      return { kind: 'text' as const, text: part }
    })
}
