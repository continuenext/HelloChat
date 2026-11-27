/**
 * 轻量 Markdown 渲染器（无第三方依赖）。
 * 安全策略：先转义全部 HTML，再生成受控标签；链接只允许 http/https。
 * 支持：标题、段落、换行、粗体/斜体/删除线、行内代码、代码块、列表、引用、分割线、链接。
 */
(function (global) {
  'use strict';

  var ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ESCAPE_MAP[ch];
    });
  }

  function renderInline(escaped) {
    var codeSpans = [];
    var text = escaped.replace(/`([^`\n]+)`/g, function (match, code) {
      var token = '\u0000IC' + codeSpans.length + '\u0000';
      codeSpans.push('<code>' + code + '</code>');
      return token;
    });
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (match, label, url) {
      if (!/^https?:\/\//i.test(url)) {
        return match;
      }
      return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
    });
    text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    text = text.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    text = text.replace(/\u0000IC(\d+)\u0000/g, function (match, index) {
      return codeSpans[Number(index)] || '';
    });
    return text;
  }

  function render(source) {
    if (source == null || source === '') {
      return '';
    }
    var codeBlocks = [];
    var text = String(source)
      .replace(/\r\n?/g, '\n')
      .replace(/\u0000/g, '')
      .replace(/```([^\n`]*)\n([\s\S]*?)```/g, function (match, lang, code) {
        var token = '\u0000CB' + codeBlocks.length + '\u0000';
        var language = String(lang || '').trim().replace(/[^\w+-]/g, '');
        codeBlocks.push('<pre class="md-code"><code' +
          (language ? ' class="language-' + language + '"' : '') + '>' +
          escapeHtml(code.replace(/\n$/, '')) + '</code></pre>');
        return '\n' + token + '\n';
      });
    text = escapeHtml(text);

    var html = [];
    var paragraph = [];
    var listType = null;
    var quote = [];

    function flushParagraph() {
      if (!paragraph.length) return;
      html.push('<p>' + paragraph.map(renderInline).join('<br>') + '</p>');
      paragraph = [];
    }

    function closeList() {
      if (!listType) return;
      html.push('</' + listType + '>');
      listType = null;
    }

    function flushQuote() {
      if (!quote.length) return;
      html.push('<blockquote>' + quote.map(renderInline).join('<br>') + '</blockquote>');
      quote = [];
    }

    function flushAll() {
      flushParagraph();
      closeList();
      flushQuote();
    }

    var lines = text.split('\n');
    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i];
      var trimmed = line.trim();
      if (/^\u0000CB\d+\u0000$/.test(trimmed)) {
        flushAll();
        html.push(trimmed);
        continue;
      }
      if (!trimmed) {
        flushAll();
        continue;
      }
      if (trimmed.charAt(0) === '>' || trimmed.indexOf('&gt;') === 0) {
        flushParagraph();
        closeList();
        quote.push(trimmed.replace(/^(&gt;|>)\s?/, ''));
        continue;
      }
      flushQuote();
      var heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (heading) {
        flushParagraph();
        closeList();
        var level = heading[1].length;
        html.push('<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>');
        continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        flushParagraph();
        closeList();
        html.push('<hr>');
        continue;
      }
      var unordered = trimmed.match(/^[-*+]\s+(.+)$/);
      var ordered = trimmed.match(/^\d+\.\s+(.+)$/);
      if (unordered || ordered) {
        flushParagraph();
        var nextType = unordered ? 'ul' : 'ol';
        if (listType && listType !== nextType) {
          closeList();
        }
        if (!listType) {
          listType = nextType;
          html.push('<' + listType + '>');
        }
        html.push('<li>' + renderInline(unordered ? unordered[1] : ordered[1]) + '</li>');
        continue;
      }
      closeList();
      paragraph.push(trimmed);
    }
    flushAll();

    var result = html.join('');
    result = result.replace(/\u0000CB(\d+)\u0000/g, function (match, index) {
      return codeBlocks[Number(index)] || '';
    });
    return result;
  }

  global.HCMarkdown = { render: render, escapeHtml: escapeHtml };
})(typeof window !== 'undefined' ? window : globalThis);
