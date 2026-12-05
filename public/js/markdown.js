import { esc } from './ui.js';

const LIST_RE = /^(\s*)([-+*]|\d+\.)\s+(.*)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;

function safeUrl(url) {
  const value = String(url || '').trim();
  if (/^(https?:\/\/|mailto:|\/api\/|#)/i.test(value)) return value;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(value)) return value;
  return '#';
}

function renderLink(text, url, title = '') {
  return `<a href="${esc(safeUrl(url))}" target="_blank" rel="noopener noreferrer"${title ? ` title="${esc(title)}"` : ''}>${text}</a>`;
}

function inline(raw) {
  if (raw === undefined || raw === null) return '';
  let text = esc(raw);
  const codes = [];
  const links = [];

  text = text.replace(/`([^`\n]+)`/g, (_, code) => {
    codes.push(`<code class="inline-code">${code}</code>`);
    return `\u0001${codes.length - 1}\u0001`;
  });

  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, alt, url, title) => {
    const src = (() => {
      const clean = url.replace(/&amp;/g, '&');
      return safeUrl(clean);
    })();
    links.push(`<img class="md-image" src="${esc(src)}" alt="${esc(alt)}" loading="lazy"${title ? ` title="${esc(title)}"` : ''} />`);
    return `\u0002${links.length - 1}\u0002`;
  });

  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, label, url, title) => {
    links.push(renderLink(label, url.replace(/&amp;/g, '&'), title || ''));
    return `\u0002${links.length - 1}\u0002`;
  });

  text = text.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  text = text.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
  text = text.replace(/(^|[\s(])(https?:\/\/[^\s<>\u0001\u0002]+)/g, (_, lead, url) => {
    return `${lead}<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });

  text = text.replace(/\u0002(\d+)\u0002/g, (_, index) => links[Number(index)] || '');
  text = text.replace(/\u0001(\d+)\u0001/g, (_, index) => codes[Number(index)] || '');
  return text;
}

function renderCode(lang, code) {
  const language = (lang || 'text').replace(/[^\w#+.-]/g, '') || 'text';
  return `<div class="code-block">
    <div class="code-head"><span>CUTI / ${esc(language)}</span><button type="button" class="code-copy" data-copy-code>复制</button></div>
    <pre><code>${esc(code.replace(/\n$/, ''))}</code></pre>
  </div>`;
}

function splitRow(line) {
  let value = String(line || '').trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|')) value = value.slice(0, -1);
  return value.split('|').map((cell) => cell.trim());
}

function parseList(lines, start) {
  const first = lines[start].match(LIST_RE);
  if (!first) return { html: '', next: start };
  const baseIndent = first[1].length;
  const ordered = /^\d/.test(first[2]);
  const tag = ordered ? 'ol' : 'ul';
  let html = `<${tag} class="md-list">`;
  let i = start;

  while (i < lines.length) {
    const match = lines[i].match(LIST_RE);
    if (!match || match[1].length !== baseIndent) break;
    if (/^\d/.test(match[2]) !== ordered) break;
    const itemParts = [match[3]];
    i += 1;

    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        let j = i + 1;
        while (j < lines.length && !lines[j].trim()) j += 1;
        const nextList = lines[j]?.match(LIST_RE);
        if (nextList && nextList[1].length > baseIndent) { i = j; continue; }
        break;
      }
      const nextList = line.match(LIST_RE);
      if (nextList) break;
      if (/^\s+/.test(line)) {
        itemParts.push(line.trim());
        i += 1;
        continue;
      }
      break;
    }

    let nested = '';
    if (i < lines.length) {
      const nestedMatch = lines[i].match(LIST_RE);
      if (nestedMatch && nestedMatch[1].length > baseIndent) {
        const nestedIndent = nestedMatch[1].length;
        const collected = [];
        while (i < lines.length) {
          const line = lines[i];
          if (!line.trim()) { collected.push(''); i += 1; continue; }
          const indent = (line.match(/^\s*/) || [''])[0].length;
          if (indent < nestedIndent) break;
          collected.push(line.slice(nestedIndent));
          i += 1;
        }
        nested = parseBlocks(collected).html;
      }
    }

    if (ordered) {
      html += `<li>${inline(itemParts.join('\n')).replace(/\n/g, '<br>')}${nested}</li>`;
    } else {
      const checkbox = itemParts[0].match(/^\[( |x|X)\]\s+(.*)$/);
      if (checkbox) {
        html += `<li class="task-item"><span class="task-box ${checkbox[1].toLowerCase() === 'x' ? 'checked' : ''}">${checkbox[1].toLowerCase() === 'x' ? '✓' : ''}</span>${inline(checkbox[2])}${nested}</li>`;
      } else {
        html += `<li>${inline(itemParts.join('\n')).replace(/\n/g, '<br>')}${nested}</li>`;
      }
    }

    while (i < lines.length && !lines[i].trim()) i += 1;
    if (i < lines.length && !LIST_RE.test(lines[i])) break;
  }
  return { html: html + `</${tag}>`, next: i };
}

function renderTable(lines, start) {
  const header = splitRow(lines[start]);
  const alignRow = splitRow(lines[start + 1]);
  const aligns = alignRow.map((cell) => {
    if (/^:-+:$/.test(cell)) return 'center';
    if (/^:-+$/.test(cell)) return 'left';
    if (/^-+:$/.test(cell)) return 'right';
    return '';
  });
  let i = start + 2;
  const rows = [];
  while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
    rows.push(splitRow(lines[i]));
    i += 1;
  }
  const head = header.map((cell, index) => `<th${aligns[index] ? ` style="text-align:${aligns[index]}"` : ''}>${inline(cell)}</th>`).join('');
  const body = rows.map((row) => `<tr>${header.map((_, index) => `<td${aligns[index] ? ` style="text-align:${aligns[index]}"` : ''}>${inline(row[index] || '')}</td>`).join('')}</tr>`).join('');
  return {
    html: `<div class="table-wrap"><table><thead><tr>${head}</tr></thead>${body ? `<tbody>${body}</tbody>` : ''}</table></div>`,
    next: i
  };
}

function parseBlocks(lines) {
  let html = '';
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const text = line.trim();
    if (!text) { i += 1; continue; }

    if (/^\u0003BLOCK\d+\u0003$/.test(text)) {
      html += text;
      i += 1;
      continue;
    }

    if (/^```/.test(text)) {
      const lang = text.slice(3).trim();
      i += 1;
      const codeLines = [];
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      html += renderCode(lang, codeLines.join('\n'));
      continue;
    }

    const heading = text.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = Math.min(4, heading[1].length);
      html += `<h${level}>${inline(heading[2])}</h${level}>`;
      i += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(text)) {
      html += '<hr />';
      i += 1;
      continue;
    }

    if (/^>\s?/.test(text)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quote.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      html += `<blockquote>${parseBlocks(quote).html}</blockquote>`;
      continue;
    }

    if (text.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      const result = renderTable(lines, i);
      html += result.html;
      i = result.next;
      continue;
    }

    if (LIST_RE.test(line)) {
      const result = parseList(lines, i);
      if (result.next === i) {
        html += `<p>${inline(text)}</p>`;
        i += 1;
      } else {
        html += result.html;
        i = result.next;
      }
      continue;
    }

    const paragraph = [line];
    i += 1;
    while (i < lines.length) {
      const next = lines[i];
      const nextText = next.trim();
      if (!nextText) break;
      if (/^(#{1,6})\s+/.test(nextText) || /^```/.test(nextText)
        || /^>\s?/.test(nextText) || /^(-{3,}|\*{3,}|_{3,})\s*$/.test(nextText)
        || LIST_RE.test(next)) break;
      if (nextText.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) break;
      paragraph.push(next);
      i += 1;
    }
    html += `<p>${inline(paragraph.join('\n')).replace(/\n/g, '<br>')}</p>`;
  }
  return { html, next: i };
}

export function renderMarkdown(source) {
  let text = String(source ?? '').replace(/\r\n/g, '\n');
  if (!text.trim()) return '';
  const fenceCount = (text.match(/^```/gm) || []).length;
  if (fenceCount % 2 === 1) text += '\n```';
  const blocks = [];
  text = text.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push(renderCode(lang, code));
    return `\u0003BLOCK${blocks.length - 1}\u0003`;
  });
  let html = parseBlocks(text.split('\n')).html;
  html = html.replace(/\u0003BLOCK(\d+)\u0003/g, (_, index) => blocks[Number(index)] || '');
  return `<div class="md">${html}</div>`;
}
