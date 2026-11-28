import { esc } from './dom.js';

export function citationHtml(citations) {
  if (!citations || !citations.length) return '';
  return '<div class="ai-citations"><div class="ai-citations-title">参考资料</div>' +
    citations.map((citation, index) => {
      const location = captureCitationLocation(citation);
      const title = (citation.folderPath ? citation.folderPath + ' / ' : '')
        + (citation.title || '知识库');
      return '<div class="ai-citation" role="button" tabindex="0" data-action="toggle-citation" ' +
        'title="' + esc(citation.snippet || '') + '">' +
        '<span class="ai-citation-index">' + (index + 1) + '</span>' +
        '<span class="ai-citation-body">' +
          '<span class="ai-citation-title" title="' + esc(title) + '">' + esc(title) +
          (location ? ' · ' + esc(location) : '') + '</span>' +
          (citation.snippet
            ? '<span class="ai-citation-snippet">' + esc(citation.snippet) + '</span>'
            : '') +
        '</span>' +
      '</div>';
    }).join('') + '</div>';
}

function captureCitationLocation(citation) {
  const parts = [];
  if (citation.pageNo != null) parts.push('第 ' + citation.pageNo + ' 页');
  if (citation.sectionTitle) parts.push(citation.sectionTitle);
  return parts.join(' · ');
}
