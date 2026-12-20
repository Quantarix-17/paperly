// Paperly Markdown import: .md / .markdown file -> document editor HTML.
// Self-contained (no CDN) so it works offline. Supports headings, paragraphs,
// bold/italic/strike, inline code, links, images, nested + task lists,
// blockquotes, horizontal rules, pipe tables, fenced code, and LaTeX math
// ($...$ and $$...$$, kept as-is for the KaTeX math renderer).
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function safeUrl(url) {
    var u = String(url || '').trim();
    if (/^(https?:|mailto:|tel:|#|\/|\.)/i.test(u)) return u;
    if (/^data:image\//i.test(u)) return u;
    // Relative path with no scheme (images/a.png, docs/note.md): allowed.
    // A colon or a leading // would make it scheme/protocol-relative: refused.
    if (/^[A-Za-z0-9._~%/-]+(?:[?#][^\s]*)?$/.test(u) && u.indexOf('//') !== 0) return u;
    return '';
  }

  // Inline formatting. Code spans and math are stashed first so their
  // contents are never reinterpreted as markdown.
  function inline(text) {
    var stash = [];
    function keep(html) { stash.push(html); return '\u0001' + (stash.length - 1) + '\u0002'; }
    var s = String(text == null ? '' : text);
    s = s.replace(/`([^`\n]+)`/g, function (_, c) { return keep('<code>' + esc(c) + '</code>'); });
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, function (_, m) { return keep('$$' + m + '$$'); });
    // Inline math, but NOT prices: "$5 and $10" / "$5-$10" stay literal.
    // A closing $ immediately followed by a digit, content starting or
    // ending with a space, or pure number+words price text is not math.
    s = s.replace(/\$([^$\n]+?)\$(\d)?/g, function (whole, m, digitAfter) {
      if (digitAfter) return whole;
      if (/^\s|\s$/.test(m)) return whole;
      if (/^\d[\d,.]*\s+(and|to|-|–|—)\s*$/i.test(m)) return whole;
      if (/^\d[\d,.]*$/.test(m)) return whole;
      return keep('$' + m + '$');
    });
    s = s.replace(/\\\(([\s\S]+?)\\\)/g, function (_, m) { return keep('\\(' + m + '\\)'); });
    s = esc(s);
    // images then links
    s = s.replace(/!\[([^\]]*)\]\((?:&lt;([^&]+?)&gt;|((?:[^()\s]|\([^()\s]*\))+))(?:\s+&quot;[^&]*&quot;)?\)/g, function (_, alt, angleUrl, url) {
      url = angleUrl || url;
      var u = safeUrl(url.replace(/&amp;/g, '&'));
      return u ? '<img src="' + esc(u) + '" alt="' + alt + '" style="max-width:100%;height:auto;">' : alt;
    });
    s = s.replace(/\[([^\]]+)\]\((?:&lt;([^&]+?)&gt;|((?:[^()\s]|\([^()\s]*\))+))(?:\s+&quot;[^&]*&quot;)?\)/g, function (_, label, angleUrl, url) {
      url = angleUrl || url;
      var u = safeUrl(url.replace(/&amp;/g, '&'));
      return u ? '<a href="' + esc(u) + '">' + label + '</a>' : label;
    });
    // Bare URLs: stash before emphasis so underscores stay literal and
    // the URL becomes a real link. Trailing sentence punctuation stays out.
    s = s.replace(/(^|[\s(>])(https?:\/\/[^\s<>"']+)/g, function (_, pre, u) {
      var trail = '';
      var m = u.match(/([.,;:!?]+)$/);
      if (m) { trail = m[1]; u = u.slice(0, -trail.length); }
      if (u.endsWith(')') && (u.split(')').length > u.split('(').length)) { trail = ')' + trail; u = u.slice(0, -1); }
      var safe = safeUrl(u.replace(/&amp;/g, '&'));
      return pre + (safe ? keep('<a href="' + esc(safe) + '">' + u + '</a>') + trail : u + trail);
    });
    s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<b><i>$1</i></b>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    s = s.replace(/__([^_]+)__/g, '<b>$1</b>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
    s = s.replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<i>$2</i>');
    s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>');
    s = s.replace(/==([^=]+)==/g, '<mark>$1</mark>');
    s = s.replace(/\u0001(\d+)\u0002/g, function (_, i) { return stash[+i] || ''; });
    return s;
  }

  function splitRow(line) {
    var t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    var cells = [], cur = '', i, inCode = false, inMath = false, inDisplay = false;
    for (i = 0; i < t.length; i++) {
      var c = t[i], two = t.slice(i, i + 2);
      if (c === '\\' && t[i + 1] === '|') { cur += '|'; i++; continue; }
      if (two === '$$') { inDisplay = !inDisplay; cur += two; i++; continue; }
      if (two === '\\(' || two === '\\)') { inMath = two === '\\('; cur += two; i++; continue; }
      if (c === '`' && !inMath && !inDisplay) inCode = !inCode;
      else if (c === '$' && !inCode && !inDisplay) inMath = !inMath;
      // A pipe inside code/math (e.g. $a|b$, `x|y`) is cell content, not a separator.
      if (c === '|' && !inCode && !inMath && !inDisplay) { cells.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    cells.push(cur.trim());
    return cells;
  }
  function isTableSep(line) {
    return /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.indexOf('-') >= 0 && line.indexOf('|') >= 0;
  }

  function markdownToHTML(md) {
    var src = String(md == null ? '' : md).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    var title = '';
    // YAML (---) or TOML (+++) front matter: keep title, drop the rest.
    var fm = src.match(/^---\n([\s\S]*?)\n(?:---|\.\.\.)\n?/) ||
             src.match(/^\+\+\+\n([\s\S]*?)\n\+\+\+\n?/);
    if (fm) {
      var tm = fm[1].match(/^\s*title\s*[:=]\s*(?:"([^"]+)"|'([^']+)'|(.+?))\s*$/im);
      if (tm) title = (tm[1] || tm[2] || tm[3] || '').trim();
      src = src.slice(fm[0].length);
    }
    var lines = src.split('\n');
    var out = [];   // front-matter title is added at the end, only if the body has no identical h1
    var i = 0, para = [];
    function flushPara() {
      if (!para.length) return;
      out.push('<p>' + para.map(inline).join('<br>') + '</p>');
      para = [];
    }
    while (i < lines.length) {
      var line = lines[i];
      var trimmed = line.trim();

      // fenced code
      var fence = trimmed.match(/^(```+|~~~+)\s*([\w+-]*)\s*$/);
      if (fence) {
        flushPara();
        var marker = fence[1][0], buf = [];
        i++;
        while (i < lines.length && lines[i].trim().indexOf(marker.repeat(3)) !== 0) { buf.push(lines[i]); i++; }
        i++; // closing fence
        out.push('<pre><code' + (fence[2] ? ' class="language-' + esc(fence[2]) + '"' : '') + '>' + esc(buf.join('\n')) + '</code></pre>');
        continue;
      }
      // display math block
      if (/^\$\$/.test(trimmed)) {
        flushPara();
        var mbuf = [trimmed];
        if (!/\$\$\s*$/.test(trimmed.slice(2))) {
          i++;
          while (i < lines.length) { mbuf.push(lines[i].trim()); if (/\$\$\s*$/.test(lines[i].trim())) break; i++; }
        }
        i++;
        out.push('<p>' + esc(mbuf.join('\n')) + '</p>');
        continue;
      }
      if (!trimmed) { flushPara(); i++; continue; }
      // heading (ATX)
      var h = trimmed.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (h) {
        flushPara();
        var lvl = Math.min(h[1].length, 6);
        out.push('<h' + lvl + '>' + inline(h[2]) + '</h' + lvl + '>');
        i++; continue;
      }
      // setext heading
      if (para.length === 1 && /^(=+|-+)\s*$/.test(trimmed)) {
        var sl = trimmed[0] === '=' ? 1 : 2;
        out.push('<h' + sl + '>' + inline(para[0]) + '</h' + sl + '>');
        para = []; i++; continue;
      }
      // horizontal rule
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed.replace(/\s/g, ''))) {
        flushPara(); out.push('<hr>'); i++; continue;
      }
      // table
      if (trimmed.indexOf('|') >= 0 && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        flushPara();
        var head = splitRow(line);
        var sepCells = splitRow(lines[i + 1]);
        var aligns = sepCells.map(function (c) {
          return /^:-+:$/.test(c) ? 'center' : /^-+:$/.test(c) ? 'right' : 'left';
        });
        var dashTotal = sepCells.reduce(function (a, c) { return a + Math.max(3, (c.match(/-/g) || []).length); }, 0);
        var colgroup = '<colgroup>' + head.map(function (_, j) {
          var w = Math.max(3, ((sepCells[j] || '').match(/-/g) || []).length);
          return '<col style="width:' + (dashTotal ? (w / dashTotal * 100).toFixed(1) : (100 / head.length).toFixed(1)) + '%">';
        }).join('') + '</colgroup>';
        i += 2;
        var rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].indexOf('|') >= 0) { rows.push(splitRow(lines[i])); i++; }
        var th = head.map(function (c, j) { return '<th style="text-align:' + (aligns[j] || 'left') + '">' + inline(c) + '</th>'; }).join('');
        var tb = rows.map(function (r) {
          return '<tr>' + head.map(function (_, j) {
            return '<td style="text-align:' + (aligns[j] || 'left') + '">' + inline(r[j] || '') + '</td>';
          }).join('') + '</tr>';
        }).join('');
        out.push('<table>' + colgroup + '<thead><tr>' + th + '</tr></thead><tbody>' + tb + '</tbody></table>');
        continue;
      }
      // blockquote
      if (/^>/.test(trimmed)) {
        flushPara();
        var q = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
        out.push('<blockquote>' + markdownToHTML(q.join('\n')) + '</blockquote>');
        continue;
      }
      // lists (nested by indent, task items)
      if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
        flushPara();
        var items = [];
        while (i < lines.length) {
          var m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
          if (m) {
            items.push({ indent: m[1].replace(/\t/g, '  ').length, ordered: /\d/.test(m[2]),
              num: /\d/.test(m[2]) ? parseInt(m[2], 10) : null, text: m[3] });
            i++;
          } else if (!lines[i].trim()) {
            // Loose list: a blank line between items (or before an indented
            // continuation) does not end the list.
            var j = i + 1;
            while (j < lines.length && !lines[j].trim()) j++;
            if (j < lines.length && (/^\s*([-*+]|\d+[.)])\s+/.test(lines[j]) || /^\s{2,}\S/.test(lines[j]))) i = j;
            else break;
          } else if (/^\s{2,}\S/.test(lines[i]) && items.length) {
            items[items.length - 1].text += '\n' + lines[i].trim(); i++;
          } else break;
        }
        var li = 0;
        while (li < items.length) {
          var part = renderList(items, li, items[li].indent);
          out.push(part.html);
          li = part.next;
        }
        continue;
      }
      // Indented code block: 4 spaces / tab at block start.
      if (!para.length && /^(?: {4}|\t)/.test(line) && trimmed) {
        var cbuf = [];
        while (i < lines.length && (/^(?: {4}|\t)/.test(lines[i]) || !lines[i].trim())) {
          cbuf.push(lines[i].replace(/^(?: {4}|\t)/, ''));
          i++;
        }
        while (cbuf.length && !cbuf[cbuf.length - 1].trim()) cbuf.pop();
        out.push('<pre><code>' + esc(cbuf.join('\n')) + '</code></pre>');
        continue;
      }
      para.push(trimmed);
      i++;
    }
    flushPara();
    if (title) {
      var norm = function (x) { return String(x || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().toLowerCase(); };
      var firstH1 = out.join('\n').match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      if (!firstH1 || norm(firstH1[1]) !== norm(inline(title))) out.unshift('<h1>' + inline(title) + '</h1>');
    }
    return out.join('\n');
  }

  function renderList(items, start, baseIndent) {
    var ordered = items[start].ordered;
    var tag = ordered ? 'ol' : 'ul';
    var startAttr = ordered && items[start].num != null && items[start].num !== 1
      ? ' start="' + items[start].num + '"' : '';
    var html = '<' + tag + startAttr + '>', i = start;
    while (i < items.length && items[i].indent >= baseIndent) {
      if (items[i].indent > baseIndent) break;
      if (i > start && items[i].ordered !== ordered) break;
      var text = items[i].text, task = text.match(/^\[( |x|X)\]\s+(.*)$/);
      var inner = task
        ? (task[1].toLowerCase() === 'x' ? '☑ ' : '☐ ') + task[2].split('\n').map(inline).join('<br>')
        : text.split('\n').map(inline).join('<br>');
      i++;
      if (i < items.length && items[i].indent > baseIndent) {
        var sub = renderList(items, i, items[i].indent);
        inner += sub.html; i = sub.next;
      }
      html += '<li>' + inner + '</li>';
    }
    return { html: html + '</' + tag + '>', next: i };
  }

  function isMarkdownFile(name) {
    return /\.(md|markdown|mdown|mkd)$/i.test(String(name || ''));
  }

  // Convert attached markdown file(s) into the document editor.
  // Returns true when a document was built.
  async function paperlyMarkdownToDocument(entries) {
    var mdEntries = (entries || []).filter(function (e) { return e && isMarkdownFile(e.name) && e.content; });
    if (!mdEntries.length) return false;
    // An AI JSON envelope handed over as markdown unwraps to its inner
    // content; a broken envelope is refused, never rendered raw.
    if (typeof paperlyUnwrapAiEnvelope === 'function') {
      var _badEnvelope = false;
      mdEntries = mdEntries.map(function (e) {
        var u = paperlyUnwrapAiEnvelope(String(e.content || ''));
        if (!u.ok) { _badEnvelope = true; return e; }
        return u.envelope ? Object.assign({}, e, { content: u.text }) : e;
      });
      if (_badEnvelope) return false;
    }
    var html = mdEntries.map(function (e) {
      var body = markdownToHTML(e.content);
      // No heading in the file: use the file name as the title.
      if (!/<h1[\s>]/.test(body)) {
        var t = e.name.replace(/\.(md|markdown|mdown|mkd)$/i, '').replace(/[-_]+/g, ' ').trim();
        if (t) body = '<h1>' + esc(t) + '</h1>\n' + body;
      }
      return body;
    }).join('\n<div class="manual-page-break"></div>\n');
    if (typeof paperlySwitchCreationMode === 'function') { try { paperlySwitchCreationMode('pdf'); } catch (_) {} }
    else if (typeof setCreationMode === 'function') { try { setCreationMode('pdf'); } catch (_) {} }
    if (typeof setDocumentHTMLAndPaginate === 'function') {
      await setDocumentHTMLAndPaginate(html, true, true);
    }
    if (typeof setMobileView === 'function') setMobileView('editor');
    if (typeof switchPreviewTabDesktop === 'function') switchPreviewTabDesktop('editor');
    return true;
  }

  window.paperlyMarkdownToHTML = markdownToHTML;
  window.paperlyIsMarkdownFile = isMarkdownFile;
  window.paperlyMarkdownToDocument = paperlyMarkdownToDocument;
})();
