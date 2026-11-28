const ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

export function escapeHtml(value: unknown): string {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch])
}

function renderInline(escaped: string): string {
  const codeSpans: string[] = []
  let text = escaped.replace(/`([^`\n]+)`/g, (_, code: string) => {
    const token = `\u0000IC${codeSpans.length}\u0000`
    codeSpans.push(`<code>${code}</code>`)
    return token
  })
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, url: string) => {
    if (!/^https?:\/\//i.test(url)) return match
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
  })
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
  text = text.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
  text = text.replace(/\u0000IC(\d+)\u0000/g, (_, index: string) => codeSpans[Number(index)] || '')
  return text
}

export function renderMarkdown(source: unknown): string {
  if (source == null || source === '') return ''
  const codeBlocks: string[] = []
  let text = String(source)
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_match, lang: string, code: string) => {
      const token = `\u0000CB${codeBlocks.length}\u0000`
      const language = String(lang || '').trim().replace(/[^\w+-]/g, '')
      codeBlocks.push('<pre class="md-code"><code' +
        (language ? ` class="language-${language}"` : '') + '>' +
        escapeHtml(code.replace(/\n$/, '')) + '</code></pre>')
      return `\n${token}\n`
    })
  text = escapeHtml(text)

  const html: string[] = []
  let paragraph: string[] = []
  let listType: 'ul' | 'ol' | null = null
  let quote: string[] = []

  function flushParagraph() {
    if (!paragraph.length) return
    html.push(`<p>${paragraph.map(renderInline).join('<br>')}</p>`)
    paragraph = []
  }

  function closeList() {
    if (!listType) return
    html.push(`</${listType}>`)
    listType = null
  }

  function flushQuote() {
    if (!quote.length) return
    html.push(`<blockquote>${quote.map(renderInline).join('<br>')}</blockquote>`)
    quote = []
  }

  function flushAll() {
    flushParagraph()
    closeList()
    flushQuote()
  }

  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (/^\u0000CB\d+\u0000$/.test(trimmed)) {
      flushAll()
      html.push(trimmed)
      continue
    }
    if (!trimmed) {
      flushAll()
      continue
    }
    if (trimmed.startsWith('>') || trimmed.startsWith('&gt;')) {
      flushParagraph()
      closeList()
      quote.push(trimmed.replace(/^(&gt;|>)\s?/, ''))
      continue
    }
    flushQuote()
    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/)
    if (heading) {
      flushParagraph()
      closeList()
      const level = heading[1].length
      html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`)
      continue
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushParagraph()
      closeList()
      html.push('<hr>')
      continue
    }
    const unordered = trimmed.match(/^[-*+]\s+(.+)$/)
    const ordered = trimmed.match(/^\d+\.\s+(.+)$/)
    if (unordered || ordered) {
      flushParagraph()
      const nextType = unordered ? 'ul' : 'ol'
      if (listType && listType !== nextType) closeList()
      if (!listType) {
        listType = nextType
        html.push(`<${listType}>`)
      }
      html.push(`<li>${renderInline(unordered ? unordered[1] : ordered![1])}</li>`)
      continue
    }
    closeList()
    paragraph.push(trimmed)
  }
  flushAll()

  return html.join('').replace(/\u0000CB(\d+)\u0000/g, (_, index: string) =>
    codeBlocks[Number(index)] || '')
}
