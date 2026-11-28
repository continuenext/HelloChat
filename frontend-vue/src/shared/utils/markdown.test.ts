import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown'

describe('renderMarkdown', () => {
  it('escapes raw HTML', () => {
    const html = renderMarkdown('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
  })

  it('renders headings, lists and code blocks', () => {
    const html = renderMarkdown('## 标题\n\n- one\n- two\n\n```ts\nconst x = 1\n```')
    expect(html).toContain('<h2>标题</h2>')
    expect(html).toContain('<ul><li>one</li><li>two</li></ul>')
    expect(html).toContain('<pre class="md-code"><code class="language-ts">')
  })

  it('does not create javascript links', () => {
    const html = renderMarkdown('[click](javascript:alert(1))')
    expect(html).not.toContain('<a ')
    expect(html).toContain('[click]')
  })

  it('keeps https links safe', () => {
    const html = renderMarkdown('[site](https://example.com?a=1&b=2)')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('https://example.com?a=1&amp;b=2')
  })
})
