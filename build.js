// Trojan static site builder
// Walks C:\Users\kurtismc\OneDrive - Microsoft\Documents\hoops-coach\
// and renders an HTML site into ./dist
//
// Sections rendered:
//   - Home (overview + recent)
//   - Opponents (one page per opponent: profile + roster)
//   - Systems (offense, defense, actions, concepts, special-situations, transition)
//   - My Team (identity, roster, sets, season log)

const fs = require('fs');
const path = require('path');
const { ANIMS } = require('./animations');

const SRC = 'C:\\Users\\kurtismc\\OneDrive - Microsoft\\Documents\\hoops-coach';
const OUT = path.join(__dirname, 'dist');

// --- tiny markdown -> html (no deps)
function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeAttr(s) {
  return escapeHtml(String(s)).replace(/"/g, '&quot;');
}

// Extract a YouTube video ID from a markdown-link URL. Supports
// https://www.youtube.com/watch?v=ID, https://youtu.be/ID, /embed/ID, /shorts/ID.
function ytId(url) {
  if (!url) return null;
  const m1 = url.match(/(?:youtube\.com\/(?:watch\?[^"]*?\bv=|embed\/|shorts\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m1 ? m1[1] : null;
}

function slugify(s) {
  return String(s)
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'section';
}

function mdToHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let out = [];
  let inCode = false;
  let inList = false;
  let listType = null;
  let inTable = false;
  let tableHeaderDone = false;
  const usedIds = new Set();

  function closeList() {
    if (inList) {
      out.push(listType === 'ol' ? '</ol>' : '</ul>');
      inList = false; listType = null;
    }
  }
  function closeTable() {
    if (inTable) { out.push('</tbody></table>'); inTable = false; tableHeaderDone = false; }
  }
  let filmLvl = 0; // >0 when we're inside a "Film" heading section; tracks the heading's level
  let inFilmList = false; // true when an inline paragraph like "Verified clinic film:" opened a film-list wrap
  function closeFilm() {
    if (inFilmList) { out.push('</div>'); inFilmList = false; }
    if (filmLvl > 0) { out.push('</div>'); filmLvl = 0; }
  }
  function closeFilmList() {
    if (inFilmList) { out.push('</div>'); inFilmList = false; }
  }
  const FILM_HEADING_RE = /\b(film|video)\b/i;
  function stripMd(s) { return s.replace(/[*_`]/g, '').trim(); }
  function isFilmLabel(line) {
    const plain = stripMd(line);
    if (!plain || plain.length > 140) return false;
    if (/[:]\s*$/.test(plain)) return true;
    if (/\b(film|video|clips?)\b/i.test(plain) && /^[^.!?]*[.!?:]?$/.test(plain)) return true;
    return false;
  }
  function nextBlockIsYouTubeList(startIdx) {
    for (let j = startIdx; j < lines.length; j++) {
      const t = lines[j].trim();
      if (t === '') continue;
      if (/^[-*+]\s+/.test(t) || /^\d+\.\s+/.test(t)) {
        return /youtube\.com|youtu\.be|hoopsplaybook|fastmodelsports/.test(t);
      }
      return false;
    }
    return false;
  }
  const LIST_ITEM_FILM_RE = /^\s*\*{0,2}\s*(Film|Video|Clip|Channel)s?\*{0,2}\s*[:.]/i;

  function inline(s) {
    s = escapeHtml(s);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, label, url) => {
      const yt = ytId(url);
      const filmRef = yt || /^(reference|video|clip|film)\b/i.test(label.trim());
      const cls = filmRef ? ' class="film-ref-link"' : '';
      const icon = filmRef ? '<span class="film-ref-badge">VIDEO</span> ' : '';
      return `<a href="${url}"${cls} target="_blank" rel="noopener">${icon}${label}</a>`;
    });
    return s;
  }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw;

    if (/^```/.test(line)) {
      closeList(); closeTable();
      if (!inCode) { out.push('<pre><code>'); inCode = true; }
      else { out.push('</code></pre>'); inCode = false; }
      continue;
    }
    if (inCode) { out.push(escapeHtml(line)); continue; }

    // Animation directive: {{anim:name}} on its own line, emits raw SVG figure.
    const animMatch = line.match(/^\s*\{\{anim:([a-z0-9-]+)\}\}\s*$/i);
    if (animMatch) {
      closeList(); closeTable();
      const svg = ANIMS[animMatch[1]];
      out.push(svg || `<p><em>(animation "${escapeHtml(animMatch[1])}" not found)</em></p>`);
      continue;
    }

    // table row
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const next = lines[i + 1] || '';
      if (!inTable) {
        if (/^\s*\|[\s\-:|]+\|\s*$/.test(next)) {
          closeList();
          inTable = true;
          const cells = line.trim().slice(1, -1).split('|').map(c => c.trim());
          out.push('<table><thead><tr>' + cells.map(c => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>');
          tableHeaderDone = true;
          i++; // skip the separator
          continue;
        }
      } else {
        const cells = line.trim().slice(1, -1).split('|').map(c => c.trim());
        out.push('<tr>' + cells.map(c => `<td>${inline(c)}</td>`).join('') + '</tr>');
        continue;
      }
    } else if (inTable) {
      closeTable();
    }

    // headings
    let m;
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
      closeList(); closeTable();
      const lvl = m[1].length;
      const text = m[2].trim();
      let id = slugify(text);
      let n = 2;
      while (usedIds.has(id)) { id = slugify(text) + '-' + n++; }
      usedIds.add(id);
      // Close any open film section if this heading is at the same level OR higher (lower lvl number).
      if (filmLvl > 0 && lvl <= filmLvl) {
        closeFilm();
      }
      const isFilmHeading = FILM_HEADING_RE.test(text);
      const headingHtml = `<h${lvl} id="${id}"${isFilmHeading ? ' class="film-heading"' : ''}>${inline(text)}</h${lvl}>`;
      if (isFilmHeading && filmLvl === 0) {
        // Open a new film section. Heading itself goes inside the box for visual cohesion.
        out.push(`<div class="film-section">`);
        out.push(headingHtml);
        filmLvl = lvl;
      } else {
        out.push(headingHtml);
      }
      continue;
    }
    // hr
    if (/^---+$/.test(line)) { closeList(); closeTable(); out.push('<hr/>'); continue; }
    // blockquote
    if (/^>\s?/.test(line)) { closeList(); out.push('<blockquote>' + inline(line.replace(/^>\s?/, '')) + '</blockquote>'); continue; }
    // ordered list
    if ((m = line.match(/^\s*\d+\.\s+(.*)$/))) {
      if (!inList || listType !== 'ol') { closeList(); out.push('<ol>'); inList = true; listType = 'ol'; }
      out.push('<li>' + inline(m[1]) + '</li>');
      continue;
    }
    // unordered list
    if ((m = line.match(/^\s*[-*+]\s+(.*)$/))) {
      if (!inList || listType !== 'ul') { closeList(); out.push('<ul>'); inList = true; listType = 'ul'; }
      const itemTxt = m[1];
      const isFilmItem = LIST_ITEM_FILM_RE.test(itemTxt);
      out.push('<li' + (isFilmItem ? ' class="film-li"' : '') + '>' + inline(itemTxt) + '</li>');
      continue;
    }
    // blank
    if (line.trim() === '') {
      closeList();
      // closing list also ends an inline film-list wrap (only spans a single list)
      closeFilmList();
      out.push('');
      continue;
    }
    // paragraph
    closeList();
    closeFilmList();
    // Inline film-list label: short paragraph followed by a list of YouTube/film links.
    if (isFilmLabel(line) && nextBlockIsYouTubeList(i + 1)) {
      out.push('<div class="film-list">');
      out.push('<p class="film-list-label">' + inline(line) + '</p>');
      inFilmList = true;
      continue;
    }
    out.push('<p>' + inline(line) + '</p>');
  }
  closeList(); closeTable(); closeFilm();
  if (inCode) out.push('</code></pre>');
  return out.join('\n');
}

// --- layout
function layout({ title, body, breadcrumb = [], section = '', agent = true }) {
  const crumbs = [{ label: 'Trojan', href: '/index.html' }, ...breadcrumb];
  const crumbHtml = crumbs.map((c, i) =>
    i === crumbs.length - 1
      ? `<span>${escapeHtml(c.label)}</span>`
      : `<a href="${c.href}">${escapeHtml(c.label)}</a><span class="sep">›</span>`
  ).join('');
  const pageType = section || (breadcrumb[0] && breadcrumb[0].label) || 'Trojan';
  const agentHtml = agent ? renderTrojanAgentShell({
    pageTitle: title,
    pageType,
    pageSlug: slugify(title || pageType)
  }) : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(title)} — Trojan</title>
<link rel="stylesheet" href="/styles.css"/>
</head>
<body>
<header class="topbar">
  <a href="/index.html" class="brand">
    <span class="brand-logo">🏀</span>
    <span class="brand-name">TROJAN</span>
  </a>
  <nav class="topnav">
    <a class="nav-primary" href="/dashboard/index.html">Command Center</a>
    <a href="/opponents/index.html">Opponents</a>
    <a href="/systems/index.html">Systems</a>
    <a class="nav-how" href="/how-trojan-works/index.html">How Trojan Works</a>
  </nav>
</header>
<div class="crumbs">${crumbHtml}</div>
<main class="content">
${body}
</main>
${agentHtml}
<footer class="foot">
  <p>Trojan • Built for the SAIT Trojans men's basketball staff</p>
</footer>
</body>
</html>`;
}

// --- helpers
function readMd(p) { return fs.readFileSync(p, 'utf8'); }
function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); }
function writeFile(p, s) { ensureDir(path.dirname(p)); fs.writeFileSync(p, s); }
function listDirs(p) {
  if (!fs.existsSync(p)) return [];
  return fs.readdirSync(p, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
}
function listFiles(p, ext) {
  if (!fs.existsSync(p)) return [];
  return fs.readdirSync(p, { withFileTypes: true })
    .filter(d => d.isFile() && (!ext || d.name.endsWith(ext)))
    .map(d => d.name);
}
function titleize(slug) {
  return slug.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}
function firstHeading(md, fallback) {
  const m = md.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : fallback;
}

// Parse SAIT my-team/roster.md table into { slug: { name, jersey, mobile } }.
// Looks for a table where the second column is the player name and an optional
// "Mobile" column carries the phone number. Slug = lowercased last token of name.
function parseSaitRoster(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const result = {};
  let header = null;
  let nameIdx = -1, jerseyIdx = -1, mobileIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/^\s*\|.*\|\s*$/.test(line)) { header = null; continue; }
    const cells = line.trim().slice(1, -1).split('|').map(c => c.trim());
    const next = lines[i + 1] || '';
    if (header === null && /^\s*\|[\s\-:|]+\|\s*$/.test(next)) {
      header = cells.map(c => c.toLowerCase());
      nameIdx = header.findIndex(h => h === 'player' || h === 'name');
      jerseyIdx = header.findIndex(h => h === '#' || h === 'jersey' || h === 'no');
      mobileIdx = header.findIndex(h => h === 'mobile' || h === 'phone' || h === 'cell');
      i++; // skip separator
      continue;
    }
    if (header && nameIdx >= 0) {
      const name = (cells[nameIdx] || '').replace(/\[|\]/g, '').trim();
      if (!name || /^[\-–—]$/.test(name) || /\bTBD\b/i.test(name)) continue;
      const slug = slugify(name.split(/\s+/).slice(-1)[0]);
      const mobile = mobileIdx >= 0 ? (cells[mobileIdx] || '').replace(/[^\d+]/g, '') : '';
      result[slug] = {
        name,
        jersey: jerseyIdx >= 0 ? cells[jerseyIdx] : '',
        mobile: mobile && mobile.length >= 7 ? mobile : ''
      };
    }
  }
  return result;
}

// Extract H2/H3 headings from markdown, preserving order. Returns
// [{ level, text, id, children: [...] }]. H3 nest under their preceding H2.
function extractHeadings(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const flat = [];
  let inCode = false;
  const used = new Set();
  for (const raw of lines) {
    if (/^```/.test(raw)) { inCode = !inCode; continue; }
    if (inCode) continue;
    const m = raw.match(/^(#{2,3})\s+(.*)$/);
    if (!m) continue;
    const text = m[2].trim();
    let id = slugify(text);
    let n = 2;
    while (used.has(id)) { id = slugify(text) + '-' + n++; }
    used.add(id);
    flat.push({ level: m[1].length, text, id });
  }
  const tree = [];
  for (const h of flat) {
    if (h.level === 2) tree.push({ ...h, children: [] });
    else if (tree.length) tree[tree.length - 1].children.push(h);
    else tree.push({ ...h, children: [] });
  }
  return tree;
}

// Render a sticky on-page table of contents. Only shown when the page
// has enough sections to be worth navigating.
function buildToc(md) {
  const tree = extractHeadings(md);
  if (tree.length < 4) return '';
  const pills = tree.map(h =>
    `<a class="toc-pill" href="#${h.id}">${escapeHtml(h.text.replace(/^\d+(\.\d+)?\.?\s*/, ''))}</a>`
  ).join('');
  const fullList = tree.map(h => {
    const subs = h.children.map(c =>
      `<li><a href="#${c.id}">${escapeHtml(c.text)}</a></li>`
    ).join('');
    return `<li><a href="#${h.id}"><strong>${escapeHtml(h.text)}</strong></a>${subs ? `<ul>${subs}</ul>` : ''}</li>`;
  }).join('');
  return `
<div class="page-toc">
  <div class="toc-pills">${pills}</div>
  <details class="toc-full">
    <summary>📖 Full table of contents (${tree.reduce((n, h) => n + 1 + h.children.length, 0)} sections)</summary>
    <ul>${fullList}</ul>
  </details>
</div>`;
}

function parsePrepMatchups(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex(l => /^##\s+Personnel match-ups\s*$/i.test(l.trim()));
  if (start === -1) return [];
  const rows = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      if (rows.length) break;
      continue;
    }
    if (/^##\s+/.test(line)) break;
    if (!/^\|.*\|$/.test(line)) continue;
    if (/^\|[\s\-:|]+\|$/.test(line)) continue;
    const cells = line.slice(1, -1).split('|').map(c => c.trim());
    if (/^SAIT matchup$/i.test(cells[0] || '')) continue;
    if (cells.length >= 3) rows.push({ sait: cells[0], opponent: cells[1], notes: cells.slice(2).join(' | ') });
  }
  return rows;
}

function renderMatchupSendCenter(teamName, prepMd) {
  const rows = parsePrepMatchups(prepMd);
  if (!rows.length) return '';
  const entries = rows.map(r => {
    const message = [
      `SAIT vs ${teamName}`,
      `${r.sait}`,
      `Matchup: ${r.opponent}`,
      `Cue: ${r.notes}`,
      '- Trojan'
    ].join('\n');
    return { ...r, message };
  });
  const allMessages = entries.map(e => e.message).join('\n\n---\n\n');
  const cards = entries.map(e => `
    <article class="send-card send-card-compact">
      <h3>${escapeHtml(e.sait)} vs ${escapeHtml(e.opponent)}</h3>
      <p class="send-card-meta">${escapeHtml(e.notes)}</p>
      <div class="card-actions">
        <a class="sms-btn" href="sms:?body=${encodeURIComponent(e.message)}">📱 Open text</a>
        <button class="sms-btn sms-btn-copy" type="button" data-sms="${escapeAttr(e.message)}">📋 Copy</button>
      </div>
    </article>`).join('');
  return `<section class="send-center send-center-inline" id="send-center">
    <div class="send-center-head">
      <div>
        <h2>Player matchup send center</h2>
        <p>Built from the personnel match-ups above. Text or copy each player cue from here.</p>
      </div>
      <div class="send-center-actions">
        <button class="sms-btn sms-btn-copy" type="button" data-sms="${escapeAttr(allMessages)}">📋 Copy all</button>
      </div>
    </div>
    <div class="send-grid">${cards}</div>
  </section>
  <script>
  document.querySelectorAll('.sms-btn-copy[data-sms]').forEach(b=>b.addEventListener('click',async()=>{await navigator.clipboard.writeText(b.dataset.sms);const old=b.textContent;b.textContent='✅ Copied';setTimeout(()=>b.textContent=old,1600)}));
  <\/script>`;
}

function insertAfterPersonnelMatchupsTable(html, insertHtml) {
  if (!insertHtml) return html;
  const headingIdx = html.indexOf('id="personnel-match-ups"');
  if (headingIdx === -1) return html + insertHtml;
  const tableEnd = html.indexOf('</table>', headingIdx);
  if (tableEnd === -1) return html + insertHtml;
  const insertAt = tableEnd + '</table>'.length;
  return html.slice(0, insertAt) + insertHtml + html.slice(insertAt);
}

function extractH2Section(md, headingRe) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex(l => {
    const m = l.match(/^##\s+(.+)$/);
    return m && headingRe.test(m[1].trim());
  });
  if (start === -1) return '';
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n').trim();
}

function stripH2(md) {
  return md.replace(/^##\s+.+\n?/, '').trim();
}

function renderDashboardSection(id, title, body, open = false) {
  if (!body || !String(body).trim()) return '';
  return `<details class="opp-section" id="${id}"${open ? ' open' : ''}>
    <summary>${escapeHtml(title)}</summary>
    <div class="opp-section-body">${body}</div>
  </details>`;
}

function renderTrojanAgentShell({ pageTitle, pageType, pageSlug }) {
  return `<aside class="coach-agent" data-page-slug="${escapeAttr(pageSlug)}" data-page-title="${escapeAttr(pageTitle)}" data-page-type="${escapeAttr(pageType)}">
    <button class="coach-agent-toggle" type="button" aria-expanded="false">
      <span>Ask Trojan</span>
      <strong>POV mode</strong>
    </button>
    <section class="coach-agent-panel" aria-label="Trojan Coach Agent">
      <div class="coach-agent-head">
        <div>
          <h2>Trojan Coach Agent</h2>
          <p>Reading: <span class="coach-agent-context">${escapeHtml(pageTitle)}</span></p>
        </div>
        <button class="coach-agent-close" type="button" aria-label="Close coach agent">×</button>
      </div>
      <div class="coach-agent-log" aria-live="polite">
        <div class="coach-agent-msg agent">Ask me anything about what is on this screen. Press Enter to send, Shift+Enter for a new line.</div>
      </div>
      <form class="coach-agent-form">
        <textarea name="coachPrompt" placeholder="Ask a context-rich question about this screen." required></textarea>
        <div class="coach-agent-actions">
          <button class="coach-agent-copy" type="button">Copy chat thread</button>
          <button class="coach-agent-clear" type="button">Clear</button>
        </div>
      </form>
    </section>
  </aside>
  <script>
  (() => {
    const widget = document.querySelector('.coach-agent');
    if (!widget) return;
    const toggle = widget.querySelector('.coach-agent-toggle');
    const panel = widget.querySelector('.coach-agent-panel');
    const closeBtn = widget.querySelector('.coach-agent-close');
    const form = widget.querySelector('.coach-agent-form');
    const input = widget.querySelector('textarea[name="coachPrompt"]');
    const log = widget.querySelector('.coach-agent-log');
    const copyBtn = widget.querySelector('.coach-agent-copy');
    const clearBtn = widget.querySelector('.coach-agent-clear');
    let latestDraft = '';
    const storageKey = 'trojan-agent-thread-v1';

    function loadThread() {
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
        if (!Array.isArray(saved) || !saved.length) return;
        log.innerHTML = '';
        saved.slice(-12).forEach(m => addMessage(m.kind, m.text, false));
      } catch (_) {}
    }
    function saveThread() {
      const messages = Array.from(log.querySelectorAll('.coach-agent-msg')).map(m => ({
        kind: m.classList.contains('coach') ? 'coach' : m.classList.contains('error') ? 'agent error' : 'agent',
        text: m.textContent
      }));
      localStorage.setItem(storageKey, JSON.stringify(messages.slice(-12)));
    }
    function openPanel() {
      widget.classList.add('open');
      toggle.setAttribute('aria-expanded', 'true');
      setTimeout(() => input.focus(), 0);
    }
    function closePanel() {
      widget.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    }
    function addMessage(kind, text, persist = true) {
      const msg = document.createElement('div');
      msg.className = 'coach-agent-msg ' + kind;
      msg.textContent = text;
      log.appendChild(msg);
      log.scrollTop = log.scrollHeight;
      if (persist) saveThread();
      return msg;
    }
    function textOf(el) {
      return el ? el.innerText.replace(/\\s+/g, ' ').trim().slice(0, 4500) : '';
    }
    function titleOf(el, fallback) {
      const summary = el.querySelector('summary');
      const heading = el.querySelector('h1,h2,h3');
      return textOf(summary || heading).replace(/\\s+/g, ' ').slice(0, 80) || fallback;
    }
    function collectPageSections() {
      const content = document.querySelector('.content');
      if (!content) return [];
      const structured = Array.from(content.querySelectorAll('details.opp-section, .my-team-section, .hero, .film-tagger-hero, .tagger-panel, .scout-doc, .player-card, .film-section'))
        .map((el, idx) => ({ title: titleOf(el, 'Page section ' + (idx + 1)), text: textOf(el) }))
        .filter(s => s.text);
      if (structured.length) return structured;

      const headings = Array.from(content.querySelectorAll('h1,h2'));
      const sections = [];
      headings.forEach((heading, idx) => {
        const parts = [textOf(heading)];
        let node = heading.nextElementSibling;
        while (node && !/^H[12]$/.test(node.tagName)) {
          parts.push(textOf(node));
          node = node.nextElementSibling;
        }
        const text = parts.join(' ').replace(/\\s+/g, ' ').trim();
        if (text) sections.push({ title: textOf(heading) || 'Page section ' + (idx + 1), text: text.slice(0, 4500) });
      });
      return sections.length ? sections : [{ title: document.title, text: textOf(content) }];
    }
    function collectLinks() {
      const content = document.querySelector('.content');
      if (!content) return [];
      return Array.from(content.querySelectorAll('a[href]')).map(a => ({
        text: textOf(a).slice(0, 160),
        href: new URL(a.getAttribute('href'), location.href).href
      })).filter(link => link.text && link.href).slice(0, 120);
    }
    function collectContext() {
      const selectedText = String(window.getSelection ? window.getSelection() : '').trim().slice(0, 3000);
      const activeSectionEl = document.activeElement && document.activeElement.closest
        ? document.activeElement.closest('details.opp-section, .my-team-section, .hero, .film-tagger-hero, .tagger-panel, .scout-doc, .player-card, .film-section')
        : null;
      return {
        pageSlug: widget.dataset.pageSlug,
        pageTitle: widget.dataset.pageTitle,
        pageType: widget.dataset.pageType,
        pageUrl: location.href,
        selectedText,
        activeSection: activeSectionEl ? { title: titleOf(activeSectionEl, 'Active section'), text: textOf(activeSectionEl) } : null,
        links: collectLinks(),
        sections: collectPageSections()
      };
    }
    toggle.addEventListener('click', () => widget.classList.contains('open') ? closePanel() : openPanel());
    closeBtn.addEventListener('click', closePanel);
    clearBtn.addEventListener('click', () => {
      latestDraft = '';
      localStorage.removeItem(storageKey);
      log.innerHTML = '<div class="coach-agent-msg agent">Thread cleared. Ask me anything about what is on this screen.</div>';
    });
    copyBtn.addEventListener('click', async () => {
      const thread = Array.from(log.querySelectorAll('.coach-agent-msg')).map(m => {
        const speaker = m.classList.contains('coach') ? 'Coach' : 'Trojan';
        return speaker + ': ' + m.textContent.trim();
      }).join('\\n\\n');
      if (!thread) return;
      await navigator.clipboard.writeText(thread);
      const old = copyBtn.textContent;
      copyBtn.textContent = 'Copied';
      setTimeout(() => copyBtn.textContent = old, 1400);
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const prompt = input.value.trim();
      if (!prompt) return;
      addMessage('coach', prompt);
      input.value = '';
        const pending = addMessage('agent pending', 'Thinking...');
      try {
        const response = await fetch('/.netlify/functions/trojan-draft-agent', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt, context: collectContext(), history: Array.from(log.querySelectorAll('.coach-agent-msg')).slice(-8).map(m => ({ role: m.classList.contains('coach') ? 'coach' : 'agent', text: m.textContent })) })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Draft agent failed');
        latestDraft = data.response || data.draft || '';
        pending.className = 'coach-agent-msg agent';
        pending.textContent = latestDraft;
        saveThread();
      } catch (err) {
        pending.className = 'coach-agent-msg agent error';
        pending.textContent = 'I could not reach the draft agent. Copy your note and try again after the backend is configured. Detail: ' + err.message;
        saveThread();
      }
    });
    loadThread();
  })();
  <\/script>`;
}

function renderPracticeDays(prepMd) {
  const lines = prepMd.replace(/\r\n/g, '\n').split('\n');
  const dayStarts = [];
  lines.forEach((line, i) => {
    const m = line.match(/^##\s+((Monday|Tuesday|Wednesday|Thursday|Friday)\b.+)$/i);
    if (m) dayStarts.push({ i, title: m[1].trim() });
  });
  if (!dayStarts.length) return mdToHtml(prepMd);
  const days = dayStarts.map((day, idx) => {
    let next = idx + 1 < dayStarts.length ? dayStarts[idx + 1].i : lines.length;
    if (idx + 1 === dayStarts.length) {
      const nextH2 = lines.findIndex((line, i) => i > day.i && /^##\s+/.test(line));
      if (nextH2 !== -1) next = nextH2;
    }
    const dayMd = lines.slice(day.i + 1, next).join('\n').trim();
    return `<details class="practice-day"${idx === 0 ? ' open' : ''}>
      <summary>${escapeHtml(day.title)}</summary>
      <div class="practice-day-body">${mdToHtml(dayMd)}</div>
    </details>`;
  }).join('');
  const weeklyArc = extractH2Section(prepMd, /^Weekly arc$/i);
  return `${weeklyArc ? mdToHtml(weeklyArc) : ''}${days}`;
}

// --- clean dist
try {
  if (fs.existsSync(OUT)) fs.rmSync(OUT, { recursive: true, force: true });
} catch (e) {
  // OneDrive can lock dist — clean contents instead of removing
  if (fs.existsSync(OUT)) {
    const entries = fs.readdirSync(OUT, { withFileTypes: true });
    for (const entry of entries) {
      const p = path.join(OUT, entry.name);
      try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {}
    }
  }
}
ensureDir(OUT);

// --- styles
writeFile(path.join(OUT, 'styles.css'), `
:root{
  --bg:#0b0b0c;--fg:#ffffff;--muted:#9ca0a6;--accent:#C8102E;--accent2:#ffffff;--card:#15171a;--border:#2a2c30;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:var(--bg);color:var(--fg);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;line-height:1.55}
a{color:var(--accent2);text-decoration:none}
a:hover{text-decoration:underline}
.topbar{display:flex;justify-content:space-between;align-items:center;padding:14px 22px;background:#000;border-bottom:2px solid var(--accent);position:sticky;top:0;z-index:10;flex-wrap:wrap;gap:12px}
.brand{display:flex;align-items:baseline;gap:10px;color:var(--fg)}
.brand-logo{font-size:24px}
.brand-name{font-weight:900;letter-spacing:2px;font-size:22px;color:var(--accent)}
.topnav{display:flex;gap:18px;flex-wrap:wrap;align-items:center}
.topnav a{color:var(--fg);font-weight:600;font-size:14px;text-transform:uppercase;letter-spacing:1px}
.topnav a:hover{color:var(--accent2);text-decoration:none}
.topnav a.nav-primary{background:linear-gradient(135deg,var(--accent),#8b0b20);color:#fff;padding:8px 16px;border:1px solid rgba(255,255,255,.22);border-radius:999px;box-shadow:0 0 0 1px rgba(200,16,46,.35),0 6px 18px rgba(200,16,46,.22);font-weight:900;letter-spacing:1.2px}
.topnav a.nav-primary:hover{background:linear-gradient(135deg,#e11a3f,var(--accent));color:#fff;box-shadow:0 0 0 1px rgba(255,255,255,.35),0 8px 22px rgba(200,16,46,.3)}
.topnav a.nav-how{margin-left:auto;color:var(--accent2);padding:8px 16px;border:1px solid var(--accent2);border-radius:999px;box-shadow:0 0 0 1px rgba(124,196,255,.22);font-weight:900;letter-spacing:1.2px}
.topnav a.nav-how:hover{background:rgba(124,196,255,.12);color:#fff;text-shadow:0 0 12px rgba(124,196,255,.65);box-shadow:0 0 0 1px rgba(124,196,255,.5),0 6px 18px rgba(124,196,255,.18)}
.topnav a.nav-zoom{background:var(--accent);color:#fff;padding:6px 14px;border-radius:6px;border:2px solid var(--accent2);font-weight:700}
.topnav a.nav-zoom:hover{background:var(--accent2);color:#000;border-color:var(--accent)}
.topnav a.nav-daley{background:#0b0b0c;color:var(--accent2);padding:6px 14px;border-radius:6px;border:2px solid var(--accent);font-weight:700}
.topnav a.nav-daley:hover{background:var(--accent);color:#fff}
.crumbs{padding:10px 22px;color:var(--muted);font-size:13px;border-bottom:1px solid var(--border)}
.crumbs .sep{margin:0 8px;opacity:.5}
.content{max-width:980px;margin:0 auto;padding:28px 22px 60px}
.content h1{font-size:32px;line-height:1.2;margin:.2em 0 .4em;color:var(--accent2)}
.content h2{font-size:22px;margin:1.4em 0 .4em;color:var(--accent);border-bottom:1px solid var(--border);padding-bottom:6px}
.content h3{font-size:17px;margin:1.2em 0 .3em;color:var(--fg)}
.content p,.content li{font-size:15.5px}
.content code{background:#1c2026;padding:2px 6px;border-radius:4px;font-size:13.5px}
.content pre{background:#0e1115;border:1px solid var(--border);padding:14px;border-radius:8px;overflow-x:auto}
.content pre code{background:transparent;padding:0}
.content blockquote{border-left:3px solid var(--accent);padding:6px 14px;color:var(--muted);background:#0f1216;margin:14px 0}
.content table{border-collapse:collapse;margin:14px 0;width:100%;font-size:14.5px}
.content th,.content td{border:1px solid var(--border);padding:8px 10px;text-align:left;vertical-align:top}
.content th{background:#181c22;color:var(--accent2)}
.content hr{border:none;border-top:1px solid var(--border);margin:24px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;margin-top:18px}
.tile{display:block;padding:16px;background:var(--card);border:1px solid var(--border);border-radius:10px;transition:.15s}
.tile:hover{border-color:var(--accent);text-decoration:none;transform:translateY(-1px)}
.tile h3{margin:0 0 6px;color:var(--fg);font-size:16px}
.tile p{margin:0;color:var(--muted);font-size:13.5px;line-height:1.45}
.tile-film{background:linear-gradient(135deg,#08233d,#0f1216);border-color:#7cc4ff;box-shadow:0 0 0 1px rgba(124,196,255,.18)}
.tile-film:hover{border-color:#fff;box-shadow:0 0 0 1px rgba(124,196,255,.45),0 8px 22px rgba(124,196,255,.18)}
.tile-film h3{color:#bfe3ff}
.agent-hero{display:flex;justify-content:space-between;align-items:center;gap:18px;margin:22px 0 26px;padding:22px 24px;border:1px solid rgba(124,196,255,.36);border-radius:18px;background:radial-gradient(circle at top left,rgba(124,196,255,.18),transparent 34%),linear-gradient(135deg,#101820,#08090b)}
.agent-hero-kicker{display:inline-block;margin-bottom:8px;color:#bfe3ff;font-size:11px;font-weight:900;letter-spacing:1.4px;text-transform:uppercase}
.agent-hero h2{margin:0 0 6px;color:#fff;border:0;padding:0;font-size:24px}
.agent-hero p{margin:0;color:#cbd6e2;max-width:680px}
.agent-hero button{background:#1d6fd1;color:#fff;border:1px solid #7cc4ff;border-radius:999px;padding:11px 16px;font-weight:900;cursor:pointer;white-space:nowrap}
.agent-hero button:hover{border-color:#fff;box-shadow:0 8px 22px rgba(124,196,255,.18)}
.coach-agent{position:fixed;right:22px;bottom:22px;z-index:40;font-size:14px}
.coach-agent-toggle{display:flex;align-items:center;gap:10px;background:linear-gradient(135deg,#08233d,#15171a);color:#fff;border:1px solid #7cc4ff;border-radius:999px;padding:11px 15px;box-shadow:0 12px 32px rgba(0,0,0,.42),0 0 0 1px rgba(124,196,255,.25);font-weight:900;cursor:pointer}
.coach-agent-toggle strong{font-size:10px;text-transform:uppercase;letter-spacing:.8px;color:#bfe3ff;border:1px solid rgba(124,196,255,.45);border-radius:999px;padding:2px 7px}
.coach-agent-panel{display:none;width:min(460px,calc(100vw - 32px));height:min(720px,calc(100vh - 96px));background:#0d1014;border:1px solid #7cc4ff;border-radius:18px;box-shadow:0 18px 46px rgba(0,0,0,.55),0 0 0 1px rgba(124,196,255,.2);overflow:hidden}
.coach-agent.open .coach-agent-toggle{display:none}
.coach-agent.open .coach-agent-panel{display:flex;flex-direction:column}
.coach-agent-head{display:flex;justify-content:space-between;gap:12px;padding:14px 16px;background:linear-gradient(135deg,#08233d,#121923);border-bottom:1px solid rgba(124,196,255,.32)}
.coach-agent-head h2{margin:0;color:#fff;border:0;padding:0;font-size:17px}
.coach-agent-head p{margin:3px 0 0;color:#b9c7d4;font-size:12.5px;line-height:1.35}
.coach-agent-context{color:#fff;font-weight:800}
.coach-agent-close{background:transparent;border:0;color:#fff;font-size:24px;line-height:1;cursor:pointer}
.coach-agent-log{flex:1;overflow:auto;padding:14px 14px 8px;display:flex;flex-direction:column;gap:10px}
.coach-agent-msg{white-space:pre-wrap;border:1px solid var(--border);border-radius:12px;padding:10px 12px;line-height:1.45}
.coach-agent-msg.agent{align-self:flex-start;background:#111820;color:#e8f2ff;border-color:rgba(124,196,255,.26)}
.coach-agent-msg.coach{align-self:flex-end;background:#24080e;color:#fff;border-color:rgba(200,16,46,.45);max-width:92%}
.coach-agent-msg.pending{color:#9ca0a6}
.coach-agent-msg.error{border-color:rgba(200,16,46,.7);color:#ffd7df}
.coach-agent-prompts{display:flex;gap:6px;flex-wrap:wrap;padding:0 12px 10px;border-bottom:1px solid var(--border)}
.coach-agent-prompts button{background:#101820;color:#bfe3ff;border:1px solid rgba(124,196,255,.28);border-radius:999px;padding:5px 8px;font-size:11px;font-weight:800;cursor:pointer}
.coach-agent-prompts button:hover{border-color:#fff;color:#fff}
.coach-draft-queue{max-height:190px;overflow:auto;padding:0 12px 10px}
.coach-draft-card{margin-top:8px;background:#090b0e;border:1px solid rgba(124,196,255,.32);border-radius:12px;overflow:hidden}
.coach-draft-card-head{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;background:#111820;border-bottom:1px solid rgba(124,196,255,.2)}
.coach-draft-card-head strong{color:#fff}
.coach-draft-card-head span{font-size:10px;color:#bfe3ff;text-transform:uppercase;letter-spacing:.7px}
.coach-draft-card pre{white-space:pre-wrap;max-height:160px;overflow:auto;margin:0;padding:10px;background:#090b0e;border:0;color:#d7dde6;font-size:12.5px}
.coach-draft-card-actions{display:flex;gap:6px;flex-wrap:wrap;padding:8px 10px;border-top:1px solid var(--border)}
.coach-draft-card-actions button{background:#15171a;color:#fff;border:1px solid var(--border);border-radius:7px;padding:6px 8px;font-size:12px;font-weight:800;cursor:pointer}
.coach-draft-card-actions button:hover{border-color:#fff}
.coach-agent-form{border-top:1px solid var(--border);padding:12px;background:#090b0e}
.coach-agent-form textarea{width:100%;min-height:92px;resize:vertical;background:#0f1216;color:#fff;border:1px solid var(--border);border-radius:10px;padding:10px;font:inherit}
.coach-agent-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:9px}
.coach-agent-actions button{background:#15171a;color:#fff;border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-weight:800;cursor:pointer}
.coach-agent-actions .coach-agent-send{background:#1d6fd1;border-color:#7cc4ff}
.coach-agent-actions button:hover{border-color:#fff}
@media(max-width:640px){.agent-hero{align-items:flex-start;flex-direction:column}.coach-agent{right:12px;bottom:12px}.coach-agent-panel{width:calc(100vw - 24px);height:calc(100vh - 72px)}}
.section-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px;margin-top:14px}
.hero{background:linear-gradient(135deg,#1a0508,#0b0b0c);border:1px solid var(--accent);padding:24px;border-radius:12px;margin-bottom:22px}
.hero h1{margin:0 0 8px}
.hero p{color:var(--muted);margin:0}
.my-team-section{margin:0 0 28px;padding:0 0 22px;border-bottom:1px solid var(--border)}
.my-team-head{display:flex;align-items:center;gap:12px;margin:0 0 12px}
.my-team-head h2{margin:0;color:var(--accent2)}
.my-team-badge{font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#fff;background:var(--accent);padding:3px 8px;border-radius:4px}
.my-team-tile{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 22px;background:linear-gradient(135deg,#1a0508,#0f1216);border:1px solid var(--accent);border-radius:12px;transition:.15s;color:var(--fg)}
.my-team-tile:hover{border-color:#fff;transform:translateY(-1px);text-decoration:none;box-shadow:0 0 0 1px var(--accent),0 4px 14px rgba(200,16,46,.22)}
.my-team-tile-inner h3{margin:0 0 4px;color:var(--accent2);font-size:17px}
.my-team-tile-inner p{margin:0;color:var(--muted);font-size:14px;line-height:1.5}
.my-team-arrow{color:var(--accent);font-size:28px;font-weight:700;flex-shrink:0}
.foot{text-align:center;padding:30px;color:var(--muted);font-size:12.5px;border-top:1px solid var(--border)}

/* Film Tagger */
.film-tagger-hero{padding:24px;border:1px solid rgba(124,196,255,.35);border-radius:16px;background:linear-gradient(135deg,#15171a,#08090b);margin-bottom:18px}
.film-tagger-hero h1{margin-top:0}
.film-layout{display:grid;grid-template-columns:minmax(280px,1.1fr) minmax(320px,1fr);gap:18px;align-items:start}
.video-frame{width:100%;aspect-ratio:16/9;border:1px solid var(--border);border-radius:12px;background:#000}
.tagger-panel{background:#0f1216;border:1px solid var(--border);border-radius:12px;padding:16px}
.tagger-panel label{display:block;margin:10px 0 4px;color:var(--muted);font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.8px}
.tagger-panel input,.tagger-panel select,.tagger-panel textarea{width:100%;background:#090b0e;color:#fff;border:1px solid var(--border);border-radius:8px;padding:8px;font:inherit}
.tagger-panel textarea{min-height:70px;resize:vertical}
.tagger-actions{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}
.tagger-btn{background:var(--accent);border:1px solid var(--accent);color:#fff;border-radius:8px;padding:8px 12px;font-weight:800;cursor:pointer}
.tagger-btn.secondary{background:transparent;border-color:var(--border);color:#fff}
.tagger-btn.blue{background:#1d6fd1;border-color:#7cc4ff}
.tagger-table{font-size:13px}
.tagger-table th,.tagger-table td{white-space:nowrap}
.tagger-table td.notes{white-space:normal;min-width:240px}
.tagger-summary{white-space:pre-wrap;background:#090b0e;border:1px solid var(--border);border-radius:10px;padding:12px;color:#d7dde6}
.quick-stats{margin:22px 0}
.quick-stats textarea{min-height:94px}
.stat-btns{display:flex;gap:5px;flex-wrap:wrap}
.stat-btns button{background:#15171a;color:#fff;border:1px solid var(--border);border-radius:6px;padding:4px 7px;font-size:12px;font-weight:800;cursor:pointer}
.stat-btns button:hover{border-color:var(--accent)}
.stat-btns button.make{background:rgba(34,139,74,.22);border-color:rgba(34,139,74,.7)}
.stat-btns button.to{background:rgba(200,16,46,.22);border-color:rgba(200,16,46,.7)}
.quick-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin:10px 0}
.quick-summary-card{background:#090b0e;border:1px solid var(--border);border-radius:10px;padding:10px}
.quick-summary-card strong{display:block;color:#fff}
@media(max-width:900px){.film-layout{grid-template-columns:1fr}}

/* Dashboard */
.leader-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;margin:14px 0 28px}
.leader-card{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:14px 16px}
.leader-card h4{margin:0 0 8px;color:var(--accent);font-size:14px}
.leader-card .leader-line{display:block;font-size:13.5px;color:var(--fg);margin:3px 0}
.leader-card .leader-line strong{color:var(--accent2);margin-left:6px}
.chart-row{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:14px 0 28px}
.chart-box{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:16px;height:320px}
@media(max-width:800px){.chart-row{grid-template-columns:1fr}.chart-box{height:260px}}
.filter-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:12px 0 8px;font-size:13px}
.filter-bar label{color:var(--muted);font-weight:600;margin-right:4px}
.filter-btn{background:var(--card);border:1px solid var(--border);color:var(--fg);padding:4px 10px;border-radius:6px;cursor:pointer;font-size:12px;transition:.15s}
.filter-btn:hover,.filter-btn.active{background:var(--accent);border-color:var(--accent);color:#fff}
.filter-clear{background:transparent;border-color:var(--muted);color:var(--muted)}
.filter-sep{color:var(--border);margin:0 6px}
.tbl-scroll{overflow-x:auto;margin:8px 0}
#confTable{width:100%;font-size:13.5px}
#confTable th{cursor:pointer;user-select:none;white-space:nowrap;background:#181c22}
#confTable th:hover{color:var(--accent)}
#confTable td.num{text-align:right;font-variant-numeric:tabular-nums}
.dtag{display:inline-block;font-size:11px;padding:1px 6px;border-radius:8px;background:#1a2030;border:1px solid var(--border);color:var(--muted);margin:1px}
.tag-list{display:flex;flex-wrap:wrap;gap:2px}

/* Roster stats table */
.stats{width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;font-variant-numeric:tabular-nums}
.stats th,.stats td{padding:6px 10px;text-align:left;border-bottom:1px solid var(--border)}
.stats th{background:#1a1a1a;color:var(--accent);font-weight:700;text-transform:uppercase;font-size:11px;letter-spacing:.5px}
.stats td.num,.stats th.num{text-align:right}
.stats tr.top-scorer{background:rgba(200,16,46,.08)}
.stats tr.top-scorer td:first-child{border-left:3px solid var(--accent)}
.stats td.lead-stat{background:var(--accent);color:#fff;font-weight:900;border-radius:3px;box-shadow:inset 0 0 0 1px #fff3}

/* Collapsible "more" section for redundant or background detail */
.more-section{margin:24px 0;border:1px solid var(--border);border-radius:10px;background:#0f1216}
.more-section>summary{cursor:pointer;padding:14px 18px;color:var(--accent2);font-size:14px;list-style:none}
.more-section>summary::-webkit-details-marker{display:none}
.more-section>summary::before{content:"▸ ";color:var(--muted)}
.more-section[open]>summary::before{content:"▾ "}
.more-section .more-body{padding:4px 18px 18px;border-top:1px solid var(--border)}
.more-section .more-body h2{margin-top:1.2em;font-size:18px}
.stats tr.dnp td{color:var(--muted);font-style:italic}
.stats-meta{color:var(--muted);font-size:12px;margin:-4px 0 10px}

/* Opponent dashboard sections */
.opp-section{margin:18px 0;border:1px solid var(--border);border-radius:12px;background:#0f1216;overflow:hidden}
.opp-section>summary{cursor:pointer;list-style:none;padding:16px 20px;color:var(--accent2);font-size:18px;font-weight:900;letter-spacing:.3px;background:linear-gradient(135deg,#15171a,#0f1216)}
.opp-section>summary::-webkit-details-marker{display:none}
.opp-section>summary::before{content:"▸ ";color:var(--accent);margin-right:4px}
.opp-section[open]>summary::before{content:"▾ "}
.opp-section-body{padding:8px 20px 22px;border-top:1px solid var(--border)}
.opp-section-body>h2:first-child{display:none}
.practice-day{margin:12px 0;border:1px solid var(--border);border-radius:10px;background:#0b0b0c}
.practice-day>summary{cursor:pointer;list-style:none;padding:12px 14px;color:#fff;font-weight:800}
.practice-day>summary::-webkit-details-marker{display:none}
.practice-day>summary::before{content:"▸ ";color:var(--accent);margin-right:4px}
.practice-day[open]>summary::before{content:"▾ "}
.practice-day-body{padding:4px 16px 16px;border-top:1px solid var(--border)}

/* How Trojan Works */
.how-hero{padding:28px 30px;margin:0 0 24px;border:1px solid rgba(124,196,255,.35);border-radius:18px;background:radial-gradient(circle at top left,rgba(124,196,255,.18),transparent 34%),linear-gradient(135deg,#15171a,#08090b)}
.how-hero h1{margin:0 0 10px;font-size:42px;letter-spacing:.2px}
.how-hero p{max-width:920px;margin:0;color:#d7dde6;font-size:17px;line-height:1.65}
.how-kicker{display:inline-block;margin-bottom:12px;color:var(--accent2);font-size:12px;font-weight:900;letter-spacing:1.8px;text-transform:uppercase}
.how-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin:20px 0 28px}
.how-card{padding:18px;border:1px solid var(--border);border-radius:14px;background:linear-gradient(135deg,#11151b,#0b0b0c)}
.how-card h3{margin:0 0 8px;color:#fff;font-size:17px}
.how-card p{margin:0;color:var(--muted);line-height:1.55}
.how-section{margin:26px 0;padding:22px;border:1px solid var(--border);border-radius:16px;background:#0f1216}
.how-section h2{margin-top:0;color:var(--accent);border-bottom:1px solid var(--border);padding-bottom:10px}
.how-flow{counter-reset:flow;display:grid;gap:12px}
.how-step{position:relative;padding:15px 16px 15px 54px;border:1px solid var(--border);border-radius:12px;background:#0b0b0c}
.how-step:before{counter-increment:flow;content:counter(flow);position:absolute;left:15px;top:14px;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;background:var(--accent);color:#fff;font-weight:900}
.how-step h3{margin:0 0 5px;color:#fff}
.how-step p{margin:0;color:var(--muted);line-height:1.55}
.source-table td:first-child{font-weight:800;color:#fff;white-space:nowrap}
.source-pill{display:inline-block;margin:2px 4px 2px 0;padding:2px 7px;border-radius:999px;background:rgba(124,196,255,.12);border:1px solid rgba(124,196,255,.28);color:#bfe3ff;font-size:12px;font-weight:800}
.how-note{padding:14px 16px;border-left:4px solid var(--accent2);background:rgba(124,196,255,.08);color:#d7dde6}

/* Film section — any heading containing "Film" gets a boxed, color-distinct treatment */
.film-section{margin:18px 0;padding:12px 18px 14px;background:linear-gradient(135deg,#0a1628,#0f1216);border:1.5px solid #7CC4FF;border-left:4px solid #7CC4FF;border-radius:10px;box-shadow:0 0 0 1px rgba(124,196,255,.08) inset}
.film-section .film-heading{color:#7CC4FF !important;border-bottom:1px solid rgba(124,196,255,.25) !important;margin-top:.2em;padding-bottom:6px}
.film-section h3{color:#A8D5FF !important;background:transparent !important;border-left:none !important;padding:0 !important;margin-top:1em;font-size:14px !important;text-transform:uppercase;letter-spacing:.6px}
.film-section ul,.film-section ol{margin:8px 0}
.film-section li{padding:3px 0}
.film-section a{color:#A8D5FF;border-bottom:1px dashed rgba(124,196,255,.35)}
.film-section a:hover{color:#fff;border-bottom-color:#fff}
.film-section .yt-link{color:#A8D5FF;border-bottom:1px dashed rgba(124,196,255,.35)}
.film-section .yt-link:hover{color:#fff;border-bottom-color:#fff}
.film-section blockquote{background:rgba(124,196,255,.06);border-left:3px solid #7CC4FF;color:#cfd8e6}

/* Inline film-list — paragraph label like "Verified clinic film:" + the list right under it gets the same blue box */
.film-list{margin:14px 0;padding:10px 16px 12px;background:linear-gradient(135deg,#0a1628,#0f1216);border:1.5px solid #7CC4FF;border-left:4px solid #7CC4FF;border-radius:10px}
.film-list .film-list-label{margin:0 0 4px;color:#7CC4FF;font-weight:700;font-size:13px;letter-spacing:.4px}
.film-list ul,.film-list ol{margin:6px 0}
.film-list li{padding:3px 0}
.film-list a,.film-list .yt-link{color:#A8D5FF;border-bottom:1px dashed rgba(124,196,255,.35)}
.film-list a:hover,.film-list .yt-link:hover{color:#fff;border-bottom-color:#fff}

/* Per-list-item film highlight — for lines like "- Film: [link]..." inside any list */
li.film-li{background:rgba(124,196,255,.08);border-left:3px solid #7CC4FF;padding:4px 10px;margin:3px 0;border-radius:4px;list-style-position:inside}
li.film-li::marker{color:#7CC4FF}
li.film-li a,li.film-li .yt-link{color:#A8D5FF;border-bottom:1px dashed rgba(124,196,255,.35)}
li.film-li a:hover,li.film-li .yt-link:hover{color:#fff;border-bottom-color:#fff}

/* Film/video reference links */
.film-ref-link{display:inline-flex;align-items:center;gap:6px;color:#A8D5FF !important;background:rgba(124,196,255,.1);border:1px solid rgba(124,196,255,.35);border-radius:999px;padding:2px 9px;margin:0 2px;font-weight:700;text-decoration:none}
.film-ref-link:hover{color:#fff !important;background:rgba(124,196,255,.18);border-color:#fff;text-decoration:none}
.film-ref-badge{display:inline-block;background:#7CC4FF;color:#06111f;border-radius:999px;padding:1px 6px;font-size:10px;font-weight:900;letter-spacing:.8px;line-height:1.4}

/* Animated SVG play diagrams */
.anim-court{margin:18px 0;max-width:600px;background:#0e1115;border:1px solid var(--border);border-radius:10px;padding:10px;display:block}
.anim-court svg{width:100%;height:auto;display:block;border-radius:6px}
.anim-court figcaption{margin:8px 4px 2px;color:var(--muted);font-size:13px;font-style:italic}
.anim-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;margin:14px 0}
.anim-row .anim-court{margin:0}

/* Page table of contents (long system pages) */
html{scroll-behavior:smooth}
.content h2,.content h3{scroll-margin-top:90px}
.page-toc{margin:0 0 22px;padding:14px 16px;background:linear-gradient(135deg,#15171a,#0f1216);border:1px solid var(--border);border-radius:10px;position:sticky;top:78px;z-index:5}
.toc-pills{display:flex;flex-wrap:wrap;gap:6px}
.toc-pills .toc-pill{display:inline-block;padding:5px 12px;background:#0b0b0c;border:1px solid var(--border);border-radius:999px;color:var(--fg);font-size:12.5px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;transition:.15s}
.toc-pills .toc-pill:hover{background:var(--accent);border-color:var(--accent);color:#fff;text-decoration:none}
.toc-full{margin-top:10px;border-top:1px solid var(--border);padding-top:8px}
.toc-full summary{cursor:pointer;color:var(--muted);font-size:13px;list-style:none;user-select:none}
.toc-full summary::-webkit-details-marker{display:none}
.toc-full summary:hover{color:var(--fg)}
.toc-full[open] summary{color:var(--accent2)}
.toc-full ul{margin:8px 0 0;padding-left:18px;font-size:13.5px}
.toc-full ul ul{margin:4px 0 8px;padding-left:18px;font-size:13px;color:var(--muted)}
.toc-full a{color:var(--fg)}
.toc-full ul ul a{color:var(--muted)}
.toc-full a:hover{color:var(--accent)}
@media(max-width:700px){.page-toc{position:static}.toc-pills .toc-pill{font-size:11.5px;padding:4px 10px}}

/* Scout doc — make the long living scout readable */
.scout-doc{font-size:15.5px}
.scout-doc h2{margin-top:1.6em;color:var(--accent2);border-bottom:1px solid var(--border)}
.scout-doc h3{color:var(--fg);margin-top:1.2em;padding:6px 10px;background:#15171a;border-left:3px solid var(--accent);border-radius:4px}
.scout-doc blockquote{background:#0f1216;border-left:3px solid var(--accent);color:#cfd2d6}

/* Scout button + modal */
#confTable .scout-col{padding:6px 8px}
.scout-btn{background:var(--accent);color:#fff;border:1px solid var(--accent);font-size:12px;font-weight:700;padding:5px 10px;border-radius:6px;cursor:pointer;letter-spacing:.3px;white-space:nowrap;font-family:inherit}
.scout-btn:hover{background:#a00d24;border-color:#a00d24}
.scout-blank{color:var(--muted);font-size:13px}
.scout-modal{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.72);display:flex;align-items:flex-start;justify-content:center;padding:60px 18px 30px;overflow-y:auto}
.scout-modal[hidden]{display:none}
.scout-modal-card{background:#0f1216;border:1px solid var(--accent);border-radius:12px;max-width:640px;width:100%;padding:24px 26px 22px;position:relative;box-shadow:0 12px 40px rgba(0,0,0,.6)}
.scout-modal-card h2{color:var(--accent2);margin:0 0 8px;font-size:20px;border:none}
.scout-modal-close{position:absolute;top:10px;right:14px;background:transparent;color:var(--muted);border:none;font-size:24px;cursor:pointer;line-height:1;padding:4px 8px}
.scout-modal-close:hover{color:var(--accent)}
.scout-field{display:block;margin:12px 0}
.scout-field>span{display:block;font-size:12px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:var(--accent2);margin-bottom:4px}
.scout-field input[type=date],.scout-field input[type=text],.scout-field textarea{width:100%;padding:9px 11px;background:#0b0b0c;color:var(--fg);border:1px solid var(--border);border-radius:6px;font-size:14px;font-family:inherit;line-height:1.5;box-sizing:border-box}
.scout-field input:focus,.scout-field textarea:focus{outline:none;border-color:var(--accent)}
.scout-form-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:16px}
.scout-modal-foot{margin:14px 0 0;font-size:12px;color:var(--muted);line-height:1.5}

/* Featured systems tiles (Zoom / Daley / BLOB / SLOB / ATO) */
.featured-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin:14px 0 24px}
.featured-row .tile-featured{position:relative;padding:22px 22px 18px;background:linear-gradient(135deg,#1a0508,#0f1216);border:2px solid var(--accent)}
.featured-row .tile-featured h3{color:#fff;font-size:18px;margin:6px 0 8px}
.featured-row .tile-featured p{color:var(--muted);font-size:13.5px}
.featured-row .featured-tag{position:absolute;top:0;right:14px;transform:translateY(-50%);font-size:10px;font-weight:900;letter-spacing:1.5px;background:var(--accent);color:#fff;padding:3px 8px;border-radius:3px}
.featured-row .tile-featured:hover{border-color:#fff;transform:translateY(-1px);text-decoration:none;box-shadow:0 4px 14px rgba(200,16,46,.28)}
.featured-row .tile-zoom{background:linear-gradient(135deg,#2a070d,#0f1216)}
.featured-row .tile-daley{background:linear-gradient(135deg,#15171a,#0f1216);border-style:solid}
.featured-row .tile-ss{background:linear-gradient(135deg,#1a0508,#0f1216)}

.sec-head{margin-top:2em !important;color:var(--accent2) !important}

.cat-tile{padding:22px;background:linear-gradient(135deg,#15171a,#0f1216)}
.cat-tile h3{font-size:18px;color:var(--accent2)}

/* Command Center — highlight SAIT row */
#confTable tr.row-us td{background:linear-gradient(90deg,rgba(200,16,46,.22),rgba(200,16,46,.08)) !important;border-top:1px solid var(--accent);border-bottom:1px solid var(--accent)}
#confTable tr.row-us td:first-child{border-left:4px solid var(--accent);padding-left:10px}
#confTable tr.row-us a{color:#fff}
.us-pill{display:inline-block;font-size:10px;font-weight:900;letter-spacing:1.5px;background:var(--accent);color:#fff;padding:1px 6px;border-radius:3px;margin-left:6px;vertical-align:middle}
.leader-line.leader-us{color:#fff;background:rgba(200,16,46,.18);border-left:3px solid var(--accent);padding:2px 8px;border-radius:3px}
.leader-line.leader-us strong{color:#fff}

/* Player card — phone-friendly column, red/white/dark only */
.player-card{max-width:560px;margin:0 auto;font-size:16px;line-height:1.55}
.player-card h1{color:var(--fg);font-size:26px;border-bottom:3px solid var(--accent);padding-bottom:10px}
.player-card h2{font-size:13px;letter-spacing:.16em;text-transform:uppercase;color:var(--accent);margin-top:1.6em;border:none;padding:0}
.player-card blockquote{background:transparent;border-left:3px solid var(--accent);font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:var(--muted)}
.player-card ol,.player-card ul{padding-left:22px}
.player-card li{padding:4px 0}
.player-card strong{color:var(--accent2)}
.player-card hr{margin:24px 0 10px}

/* SMS / copy buttons on player card tiles + detail page */
.card-tile{display:flex;flex-direction:column;gap:10px;padding:14px}
.card-tile a:first-child{color:var(--fg);text-decoration:none}
.card-tile a:first-child h3{margin:0 0 4px;color:var(--fg);font-size:16px}
.card-tile a:first-child p{margin:0;color:var(--muted);font-size:13.5px}
.card-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:auto}
.card-actions-page{justify-content:center;margin:18px auto 0;max-width:560px}
.sms-btn{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;background:var(--accent);color:#fff;font-size:13px;font-weight:600;border:1px solid var(--accent);border-radius:6px;cursor:pointer;text-decoration:none;font-family:inherit;line-height:1.2}
.sms-btn:hover{background:#a00d24;border-color:#a00d24;color:#fff;text-decoration:none}
.sms-btn-copy{background:transparent;color:var(--accent2);border-color:var(--border)}
.sms-btn-copy:hover{background:#15171a;border-color:var(--accent);color:var(--accent2)}
.send-center{margin:18px 0 26px;padding:18px;background:linear-gradient(135deg,#15171a,#0f1216);border:1px solid var(--accent);border-radius:12px}
.send-center-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:14px}
.send-center-head h2{margin:0 !important;color:var(--accent2) !important;border:none !important;padding:0 !important}
.send-center-head p{margin:4px 0 0;color:var(--muted);font-size:13.5px}
.send-center-actions{display:flex;gap:8px;flex-wrap:wrap}
.send-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}
.send-card{background:#0b0b0c;border:1px solid var(--border);border-radius:10px;padding:14px}
.send-card h3{margin:0 0 4px;color:var(--fg);font-size:16px}
.send-card-meta{margin:0 0 10px;color:var(--muted);font-size:12.5px}
.send-card-preview{white-space:pre-wrap;background:#050607;border:1px solid var(--border);border-radius:8px;padding:10px;margin:10px 0;max-height:220px;overflow:auto;color:#e8ebef;font-size:12.5px;line-height:1.45}
.send-card .card-actions{margin-top:10px}
.phone-missing{display:inline-block;color:#ffcf70;border:1px solid rgba(255,207,112,.4);border-radius:999px;padding:1px 7px;font-size:11px;font-weight:700;margin-left:6px}

/* Opponent profile body + deep link */
.profile-deeplink{margin:-6px 0 14px;font-size:13.5px}
.profile-deeplink a{color:var(--accent2);border-bottom:1px dashed var(--border);padding-bottom:1px}
.profile-deeplink a:hover{color:var(--accent);border-bottom-color:var(--accent)}
.profile-body{font-size:15.5px;line-height:1.6}
.profile-body h2{font-size:19px;color:var(--accent2);border-bottom:1px solid var(--border);margin-top:1.6em}
.profile-body h3{font-size:15px;color:var(--fg);margin-top:1.2em;padding:6px 10px;background:#15171a;border-left:3px solid var(--accent);border-radius:4px}
.profile-body blockquote{background:#0f1216;border-left:3px solid var(--accent);color:#cfd2d6}
`);

// --- BUILD: home (cockpit IS home)
function buildHome() {
  // No-op. buildDashboard() writes both / and /dashboard/.
}

// --- per-team stats helpers
function loadTeamStats(slug) {
  const p = path.join(SRC, 'data', 'opponents', `${slug}-stats.json`);
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { return null; }
}

function fmtNum(n, dash = '-') {
  if (n === null || n === undefined) return dash;
  if (typeof n === 'number' && !Number.isFinite(n)) return dash;
  return String(n);
}

function fmtPct(n) {
  if (n === null || n === undefined) return '-';
  return Number(n).toFixed(1);
}

function fmtPg(n) {
  if (n === null || n === undefined) return '-';
  return Number(n).toFixed(1);
}

function renderStatsTable(stats, opts = {}) {
  if (!stats || !Array.isArray(stats.players) || stats.players.length === 0) return '';
  const players = stats.players.slice();
  // Find leading scorer (max ppg, ignoring DNPs)
  let leadIdx = -1, leadPpg = -1;
  players.forEach((p, i) => {
    if (!p.dnp && typeof p.ppg === 'number' && p.ppg > leadPpg) { leadPpg = p.ppg; leadIdx = i; }
  });

  // Per-column leader index. For most stats highest wins. For TO/G lowest wins,
  // but only among players with meaningful minutes (avoid bench-DNPs winning by default).
  function bestIdx(getter, opts2 = {}) {
    const minMpg = opts2.minMpg ?? 8;
    const lowest = !!opts2.lowest;
    let bIdx = -1, bVal = lowest ? Infinity : -Infinity;
    players.forEach((p, i) => {
      if (p.dnp) return;
      if (typeof p.mpg === 'number' && p.mpg < minMpg) return;
      const v = getter(p);
      if (typeof v !== 'number' || !Number.isFinite(v)) return;
      if (opts2.requireAtt && !opts2.requireAtt(p)) return;
      if (lowest ? v < bVal : v > bVal) { bVal = v; bIdx = i; }
    });
    return bIdx;
  }
  const lead = {
    ppg:    bestIdx(p => p.ppg),
    rpg:    bestIdx(p => p.rpg),
    apg:    bestIdx(p => p.apg),
    threes: bestIdx(p => p.threePtPct, { requireAtt: p => (p.threePtAtt || 0) >= 20 }),
    spg:    bestIdx(p => p.spg),
    topg:   bestIdx(p => p.topg, { lowest: true })
  };

  function cell(val, isLead) {
    const c = isLead ? 'num lead-stat' : 'num';
    return `<td class="${c}">${val}</td>`;
  }

  const rows = players.map((p, i) => {
    const cls = [];
    if (i === leadIdx) cls.push('top-scorer');
    if (p.dnp) cls.push('dnp');
    const display = p.fullName || p.name;
    const jersey = p.jersey ? `#${escapeHtml(String(p.jersey))}` : '';
    const nameCell = `<strong>${escapeHtml(display)}</strong>` +
      (p.fullName && p.fullName !== p.name ? ` <span style="color:var(--muted);font-size:12px">(${escapeHtml(p.name)})</span>` : '');
    if (p.dnp) {
      return `<tr class="${cls.join(' ')}"><td class="num">${jersey}</td><td>${nameCell}</td>` +
        `<td class="num">0</td><td class="num" colspan="7" style="text-align:left;color:var(--muted)">DNP - did not play</td></tr>`;
    }
    return `<tr class="${cls.join(' ')}">` +
      `<td class="num">${jersey}</td>` +
      `<td>${nameCell}</td>` +
      `<td class="num">${fmtNum(p.gp)}</td>` +
      `<td class="num">${fmtPg(p.mpg)}</td>` +
      cell(fmtPg(p.ppg), i === lead.ppg) +
      cell(fmtPg(p.rpg), i === lead.rpg) +
      cell(fmtPg(p.apg), i === lead.apg) +
      cell(p.threePtAtt ? fmtPct(p.threePtPct) : '-', i === lead.threes) +
      cell(fmtPg(p.spg), i === lead.spg) +
      cell(fmtPg(p.topg), i === lead.topg) +
      `</tr>`;
  }).join('');

  const heading = opts.heading || 'Roster Stats - 2025-26';
  const meta = stats.fetchedAt ? `<p class="stats-meta">Source: acac.ab.ca · pulled ${stats.fetchedAt.slice(0, 10)} · <span class="lead-stat" style="display:inline-block;padding:1px 6px">highlighted</span> = team leader (PPG, RPG, APG, 3PT%, SPG, fewest TO/G)</p>` : '';
  return `<h2>${escapeHtml(heading)}</h2>${meta}<div class="tbl-scroll"><table class="stats">` +
    `<thead><tr>` +
    `<th class="num">#</th><th>Player</th>` +
    `<th class="num">GP</th><th class="num">MPG</th><th class="num">PPG</th>` +
    `<th class="num">RPG</th><th class="num">APG</th><th class="num">3PT%</th>` +
    `<th class="num">SPG</th><th class="num">TO/G</th>` +
    `</tr></thead><tbody>${rows}</tbody></table></div>`;
}

// --- BUILD: opponents
function buildOpponents() {
  const dir = path.join(SRC, 'opponents');
  const teams = listDirs(dir);

  // Index page
  const tiles = teams.map(t => {
    const profPath = path.join(dir, t, 'profile.md');
    let blurb = 'Scouting profile';
    if (fs.existsSync(profPath)) {
      const md = readMd(profPath);
      const para = md.split('\n').find(l => l.trim() && !l.startsWith('#') && !l.startsWith('-'));
      if (para) blurb = para.replace(/[*_`]/g, '').slice(0, 110) + (para.length > 110 ? '…' : '');
    }
    return `<a class="tile" href="/opponents/${t}/index.html"><h3>${titleize(t)}</h3><p>${escapeHtml(blurb)}</p></a>`;
  }).join('');

  // SAIT trojans self-profile is in opponents/sait-trojans/sait-trojans-self-profile.md
  const filmTile = `<a class="tile tile-film" href="/film-tagger/index.html"><h3>Film Tagger</h3><p>For raw film that is not in Hudl or Synergy: quick roster stats, timestamp notes, CSV export, and scout-summary copyout.</p></a>`;
  const indexBody = `
<h1>Opponents</h1>
<p>Scouting reports for every ACAC men's basketball program. Click a team to view their profile and roster.</p>
<div class="grid">${filmTile}${tiles}</div>
`;
  writeFile(path.join(OUT, 'opponents', 'index.html'), layout({
    title: 'Opponents',
    body: indexBody,
    breadcrumb: [{ label: 'Opponents', href: '/opponents/index.html' }]
  }));

  // Per-team pages
  teams.forEach(t => {
    const teamDir = path.join(dir, t);
    const teamStats = loadTeamStats(t);
    const statsHtml = renderStatsTable(teamStats);

    // --- Latest scout (the merged "opponent profile" body)
    const scoutsDir = path.join(teamDir, 'scouts');
    const scoutFiles = fs.existsSync(scoutsDir) ? listFiles(scoutsDir, '.md') : [];
    scoutFiles.sort().reverse();
    const latestScoutFile = scoutFiles[0] || null;
    const latestScoutMd = latestScoutFile ? readMd(path.join(scoutsDir, latestScoutFile)) : '';
    const latestScoutSlug = latestScoutFile ? latestScoutFile.replace('.md', '') : null;

    // Strip sections from the latest scout that we render elsewhere on the page:
    //   §8 Five-day prep plan, §9 Coaching notes, §10 Player matchup cards, §11 Sources
    // Sources collapse into a more-section. Cards render as tiles. Prep + coaching notes go in the Practice Plan section.
    function stripScoutForProfile(md) {
      // remove the metadata header block (everything before the first ---)
      md = md.replace(/^[\s\S]*?\n---\s*\n/, '');
      // drop "What's changed since the last scout" block — noise on the dashboard
      md = md.replace(/##\s+What's changed since the last scout[\s\S]*?(?=\n##\s+|$)/i, '');
      // drop §3 Personnel — duplicates the roster stats table at the top of the page
      md = md.replace(/##\s+\d+\.\s+Personnel[\s\S]*?(?=\n##\s+\d+\.|\n---|$)/i, '');
      // drop §8, §9, §10, §11
      md = md.replace(/##\s+\d+\.\s+Five-day prep plan[\s\S]*?(?=\n##\s+\d+\.|\n---|$)/i, '');
      md = md.replace(/##\s+\d+\.\s+🧠?\s*Coaching notes[\s\S]*?(?=\n##\s+\d+\.|\n---|$)/i, '');
      md = md.replace(/##\s+\d+\.\s+Player matchup cards[\s\S]*?(?=\n##\s+\d+\.|\n---|$)/i, '');
      // strip trailing footer (--- and "Generated by build*scout.js...")
      md = md.replace(/\n---\s*\n[\s\S]*$/, '');
      return md.trim();
    }

    function extractScoutSection(md, headingRegex) {
      const re = new RegExp(`(##\\s+${headingRegex.source}[\\s\\S]*?)(?=\\n##\\s+\\d+\\.|\\n---|$)`, 'i');
      const m = md.match(re);
      return m ? m[1].trim() : '';
    }

    const sourcesSection = latestScoutMd ? extractScoutSection(latestScoutMd, /\d+\.\s+Sources/) : '';
    const coachingNotesSection = latestScoutMd ? extractScoutSection(latestScoutMd, /\d+\.\s+🧠?\s*Coaching notes/) : '';

    let profileHtml = '';
    if (latestScoutMd) {
      const merged = stripScoutForProfile(latestScoutMd);
      const scoutLink = latestScoutSlug
        ? `<p class="profile-deeplink"><a href="/opponents/${t}/scouts/${latestScoutSlug}.html">📋 Open full scout doc (printable single-page) →</a></p>`
        : '';
      const sourcesHtml = sourcesSection
        ? `<details class="more-section"><summary><strong>Sources</strong></summary><div class="more-body">${mdToHtml(sourcesSection)}</div></details>`
        : '';
      profileHtml = `<h2 id="profile">Opponent Profile</h2>${scoutLink}<div class="profile-body">${mdToHtml(merged)}</div>${sourcesHtml}`;
    } else {
      // Fallback: no scout yet, render profile.md if present (strip Roster + legacy)
      const profilePath = path.join(teamDir, 'profile.md');
      if (fs.existsSync(profilePath)) {
        let md = readMd(profilePath).replace(/^#\s+.+\n/, '');
        // Remove "## Roster" through to (but not including) the next H2.
        md = md.replace(/(^|\n)##\s+Roster\b[\s\S]*?(?=\n##\s+|\n*$)/i, '\n');
        // Remove the legacy "Tendencies / scouting nuggets (legacy section)" block.
        md = md.replace(/(^|\n)##\s+Tendencies\s*\/\s*scouting nuggets\s*\(legacy section\)[\s\S]*?(?=\n##\s+|\n*$)/i, '\n');
        profileHtml = `<h2 id="profile">Opponent Profile</h2><div class="profile-body">${mdToHtml(md)}</div>`;
      }
    }

    // Render each scout file as its own standalone page (for the deep link)
    scoutFiles.forEach(f => {
      const slug = f.replace('.md', '');
      const md = readMd(path.join(scoutsDir, f));
      const heading = firstHeading(md, slug);
      writeFile(path.join(OUT, 'opponents', t, 'scouts', slug + '.html'), layout({
        title: heading,
        body: '<div class="scout-doc">' + mdToHtml(md) + '</div>',
        breadcrumb: [
          { label: 'Opponents', href: '/opponents/index.html' },
          { label: titleize(t), href: `/opponents/${t}/index.html` },
          { label: heading, href: `/opponents/${t}/scouts/${slug}.html` }
        ]
      }));
    });

    // --- SAIT roster (for SMS button phone-number lookup)
    const saitRosterPath = path.join(SRC, 'my-team', 'roster.md');
    const saitRoster = fs.existsSync(saitRosterPath) ? parseSaitRoster(readMd(saitRosterPath)) : {};

    // --- Player matchup cards
    const cardsDir = path.join(teamDir, 'player-cards');
    const cardFiles = fs.existsSync(cardsDir) ? listFiles(cardsDir, '.md') : [];
    let cardsHtml = '';
    if (cardFiles.length) {
      cardFiles.sort();
      const cardEntries = cardFiles.map(f => {
        const slug = f.replace('.md', '');
        const md = readMd(path.join(cardsDir, f));
        const heading = firstHeading(md, slug);
        const txtPath = path.join(cardsDir, slug + '.txt');
        const sms = fs.existsSync(txtPath) ? readMd(txtPath) : '';
        const player = saitRoster[slug] || {};
        const phone = player.mobile || '';
        const smsHref = phone
          ? `sms:${phone}?body=${encodeURIComponent(sms)}`
          : `sms:?body=${encodeURIComponent(sms)}`;
        const playerName = player.name || heading.replace(/^.*?\s+vs\s+/i, '').trim() || titleize(slug);
        return { slug, md, heading, sms, player, phone, smsHref, playerName };
      });

      const tiles = cardEntries.map(entry => {
        const sms = entry.sms;
        const phoneLabel = entry.phone ? `📱 Text to ${escapeHtml(entry.playerName)}` : '📱 Text matchup card';
        const smsBtn = sms
          ? `<div class="card-actions">
              <a class="sms-btn" href="${escapeAttr(entry.smsHref)}">${phoneLabel}</a>
              <button class="sms-btn sms-btn-copy" type="button" data-sms="${escapeAttr(sms)}">📋 Copy text</button>
            </div>`
          : '';
        return `<div class="tile card-tile">
          <a href="/opponents/${t}/player-cards/${entry.slug}.html"><h3>${escapeHtml(entry.heading)}</h3><p>Player matchup card</p></a>
          ${smsBtn}
        </div>`;
      }).join('');
      cardsHtml = `<h2 id="player-cards">🎴 Player matchup cards</h2><p style="color:var(--muted);margin-top:0">Individual card pages remain available below.</p><div class="grid">${tiles}</div>`;
      cardEntries.forEach(entry => {
        const phoneLabel = entry.phone ? `📱 Text to ${escapeHtml(entry.playerName)}` : '📱 Text matchup card';
        const cardBody = '<div class="player-card">' + mdToHtml(entry.md) + '</div>' + (entry.sms
          ? `<div class="card-actions card-actions-page">
              <a class="sms-btn" href="${escapeAttr(entry.smsHref)}">${phoneLabel}</a>
              <button class="sms-btn sms-btn-copy" type="button" data-sms="${escapeAttr(entry.sms)}">📋 Copy text</button>
            </div>
            <script>document.querySelectorAll('.sms-btn-copy').forEach(b=>b.addEventListener('click',()=>{navigator.clipboard.writeText(b.dataset.sms);b.textContent='✅ Copied';setTimeout(()=>b.textContent='📋 Copy text',1600)}));</script>`
          : '');
        writeFile(path.join(OUT, 'opponents', t, 'player-cards', entry.slug + '.html'), layout({
          title: entry.heading,
          body: cardBody,
          breadcrumb: [
            { label: 'Opponents', href: '/opponents/index.html' },
            { label: titleize(t), href: `/opponents/${t}/index.html` },
            { label: entry.heading, href: `/opponents/${t}/player-cards/${entry.slug}.html` }
          ]
        }));
      });
    }

    // --- Practice plan (matchup considers, drills, system adjustments)
    let practiceHtml = '';
    let personnelHtml = '';
    let filmHtml = '';
    const prepPath = path.join(SRC, 'practice-plans', `prep-${t}.md`);
    if (fs.existsSync(prepPath)) {
      const prepMd = readMd(prepPath).replace(/^#\s+.+\n/, '');
      practiceHtml = renderPracticeDays(prepMd);
      const personnelMd = extractH2Section(prepMd, /^Personnel match-ups$/i);
      personnelHtml = personnelMd
        ? mdToHtml(personnelMd) + renderMatchupSendCenter(titleize(t), prepMd)
        : renderMatchupSendCenter(titleize(t), prepMd);
      const filmMd = extractH2Section(prepMd, /^Film to show team this week$/i);
      filmHtml = filmMd
        ? mdToHtml(filmMd)
        : '<p style="color:var(--muted)">No team film watch section has been generated yet for this opponent.</p>';
    }
    if (coachingNotesSection) {
      practiceHtml += `<details class="more-section"><summary><strong>🧠 Coaching notes (staff brief)</strong></summary><div class="more-body">${mdToHtml(coachingNotesSection)}</div></details>`;
    }

    const body = `<h1>${titleize(t)}</h1>
${renderDashboardSection('roster-stats-section', 'Roster Stats', statsHtml, true)}
${renderDashboardSection('opponent-profile-section', 'Opponent Profile', profileHtml)}
${renderDashboardSection('practice-plan-section', 'Practice Plan', practiceHtml)}
${renderDashboardSection('personnel-matchups-section', 'Personnel Match-ups', personnelHtml)}
${renderDashboardSection('team-film-section', 'Team Film Watch', filmHtml)}
${cardsHtml ? renderDashboardSection('player-cards-section', 'Individual Player Cards', cardsHtml) : ''}`;
    writeFile(path.join(OUT, 'opponents', t, 'index.html'), layout({
      title: titleize(t),
      body,
      breadcrumb: [
        { label: 'Opponents', href: '/opponents/index.html' },
        { label: titleize(t), href: `/opponents/${t}/index.html` }
      ]
    }));
  });
}

// --- BUILD: systems
function buildSystems() {
  const dir = path.join(SRC, 'systems');
  const subs = listDirs(dir);

  // Featured offense files pinned at the top.
  const FEATURED = ['purdue-two-big-zoom', 'daley'];
  const FEATURED_LABELS = {
    'purdue-two-big-zoom': { icon: '🏀', tag: 'OUR MAIN OFFENSE', blurb: 'Two-big motion off DHO/zoom action. Spacing, reads, drilling, counters.' },
    'daley': { icon: '📋', tag: 'OUR HALF-COURT SET', blurb: 'Coach Daley\'s named-set system. The base call when zoom isn\'t on.' }
  };

  // Categories we render. Concepts intentionally excluded.
  const CATS = subs.filter(s => s !== 'concepts');

  function tileFor(category, slug, label, blurb, klass) {
    return `<a class="tile ${klass||''}" href="/systems/${category}/${slug}.html"><h3>${escapeHtml(label)}</h3><p>${escapeHtml(blurb)}</p></a>`;
  }

  function readHeading(category, slug) {
    const p = path.join(dir, category, slug + '.md');
    if (!fs.existsSync(p)) return titleize(slug);
    return firstHeading(readMd(p), titleize(slug));
  }

  // ---- Systems root index. 3 categories: Offense, Defense, Special Situations.
  function rootCard(category, label, blurb) {
    return `<a class="tile cat-tile" href="/systems/${category}/index.html"><h3>${escapeHtml(label)}</h3><p>${escapeHtml(blurb)}</p></a>`;
  }
  const rootBody = `<h1>Systems Library</h1>
<p>The Trojan playbook. Click a category.</p>
<div class="grid">
  ${rootCard('offense', '⚔️ Offense', 'Half-court systems, actions, and transition. Our identity lives here.')}
  ${rootCard('defense', '🛡️ Defense', 'Base coverages, pick-and-roll schemes, zones, presses.')}
  ${rootCard('special-situations', '⏱️ Special Situations', 'BLOB, SLOB, ATO. Win the close ones.')}
</div>`;
  writeFile(path.join(OUT, 'systems', 'index.html'), layout({
    title: 'Systems',
    body: rootBody,
    breadcrumb: [{ label: 'Systems', href: '/systems/index.html' }]
  }));

  // ---- Per-category indexes
  CATS.forEach(s => {
    const sDir = path.join(dir, s);
    const files = listFiles(sDir, '.md').filter(f => !f.startsWith('_')); // hide files starting with _ (e.g. _principles.md)

    let body;

    if (s === 'offense') {
      // Featured at top, then half-court offenses, then Actions sub-grid, then Transition sub-grid.
      const offenseFiles = files.map(f => f.replace('.md', '')).filter(slug => !FEATURED.includes(slug));
      const featuredHtml = FEATURED
        .filter(slug => fs.existsSync(path.join(sDir, slug + '.md')))
        .map(slug => {
          const meta = FEATURED_LABELS[slug];
          const heading = readHeading('offense', slug);
          return `<a class="tile tile-featured tile-${slug === 'purdue-two-big-zoom' ? 'zoom' : 'daley'}" href="/systems/offense/${slug}.html">
            <span class="featured-tag">${meta.tag}</span>
            <h3>${meta.icon} ${escapeHtml(heading)}</h3>
            <p>${escapeHtml(meta.blurb)}</p>
          </a>`;
        }).join('');

      const halfCourtTiles = offenseFiles.map(slug => {
        const heading = readHeading('offense', slug);
        return `<a class="tile" href="/systems/offense/${slug}.html"><h3>${escapeHtml(heading)}</h3><p>${escapeHtml(titleize(slug))}</p></a>`;
      }).join('');

      // Actions sub-grid
      const actionFiles = listFiles(path.join(dir, 'actions'), '.md').filter(f => !f.startsWith('_'));
      const actionTiles = actionFiles.map(f => {
        const slug = f.replace('.md', '');
        const heading = readHeading('actions', slug);
        return `<a class="tile" href="/systems/actions/${slug}.html"><h3>${escapeHtml(heading)}</h3><p>Action / set piece</p></a>`;
      }).join('');

      // Transition sub-grid
      const transitionFiles = listFiles(path.join(dir, 'transition'), '.md').filter(f => !f.startsWith('_'));
      const transitionTiles = transitionFiles.map(f => {
        const slug = f.replace('.md', '');
        const heading = readHeading('transition', slug);
        return `<a class="tile" href="/systems/transition/${slug}.html"><h3>${escapeHtml(heading)}</h3><p>Transition / break</p></a>`;
      }).join('');

      body = `<h1>⚔️ Offense</h1>
<p style="color:var(--muted)">Our identity. Zoom is the spine, the Daley is the half-court call, actions and transition flow into both.</p>

<h2 class="sec-head">Featured</h2>
<div class="featured-row">${featuredHtml}</div>

<h2 class="sec-head">Half-court Offenses</h2>
<div class="grid">${halfCourtTiles}</div>

<h2 class="sec-head">⚡ Actions</h2>
<p style="color:var(--muted);margin-top:0">Building blocks. Plug into any offense.</p>
<div class="grid">${actionTiles}</div>

<h2 class="sec-head">🏃 Transition</h2>
<p style="color:var(--muted);margin-top:0">First 7-15 seconds. Where we're winning or losing the possession before the half-court call.</p>
<div class="grid">${transitionTiles}</div>`;
    } else if (s === 'special-situations') {
      // Three buttons: BLOB, SLOB, ATO.
      const SS_ORDER = [
        { slug: 'blob', icon: '⬇️', tag: 'BLOB', blurb: 'Baseline out of bounds. Layup or three. Never settle.' },
        { slug: 'slob', icon: '➡️', tag: 'SLOB', blurb: 'Sideline out of bounds. Hammer is the staple.' },
        { slug: 'ato', icon: '⏸️', tag: 'ATO', blurb: 'After timeout. Counter their expectation.' }
      ];
      const ssTiles = SS_ORDER
        .filter(item => fs.existsSync(path.join(sDir, item.slug + '.md')))
        .map(item => {
          const heading = readHeading('special-situations', item.slug);
          return `<a class="tile tile-featured tile-ss" href="/systems/special-situations/${item.slug}.html">
            <span class="featured-tag">${item.tag}</span>
            <h3>${item.icon} ${escapeHtml(heading)}</h3>
            <p>${escapeHtml(item.blurb)}</p>
          </a>`;
        }).join('');
      body = `<h1>⏱️ Special Situations</h1>
<p style="color:var(--muted)">5-10% of possessions, 15-20% of margin in close games. Win the close ones.</p>
<div class="featured-row">${ssTiles}</div>
<details class="more-section"><summary><strong>Background reading</strong> (combined principles)</summary><div class="more-body"><p><a href="/systems/special-situations/_principles.html">Open the original combined BLOB/SLOB/ATO principles document →</a></p></div></details>`;
      // Also render _principles.md as a hidden-but-linkable page
      const princPath = path.join(sDir, '_principles.md');
      if (fs.existsSync(princPath)) {
        const md = readMd(princPath);
        writeFile(path.join(OUT, 'systems', 'special-situations', '_principles.html'), layout({
          title: 'BLOB/SLOB/ATO Principles',
          body: mdToHtml(md),
          breadcrumb: [
            { label: 'Systems', href: '/systems/index.html' },
            { label: 'Special Situations', href: '/systems/special-situations/index.html' },
            { label: 'Principles', href: '/systems/special-situations/_principles.html' }
          ]
        }));
      }
    } else if (s === 'actions' || s === 'transition') {
      // These are still rendered (URLs preserved + linkable from Offense), but we
      // also keep a standalone index so deep links work.
      const tiles = files.map(f => {
        const slug = f.replace('.md', '');
        const heading = readHeading(s, slug);
        return `<a class="tile" href="/systems/${s}/${slug}.html"><h3>${escapeHtml(heading)}</h3><p>${escapeHtml(titleize(slug))}</p></a>`;
      }).join('');
      body = `<h1>${titleize(s)}</h1><p style="color:var(--muted)">Part of <a href="/systems/offense/index.html">Offense</a>.</p><div class="grid">${tiles}</div>`;
    } else {
      // defense + anything else: standard grid
      const tiles = files.map(f => {
        const slug = f.replace('.md', '');
        const heading = readHeading(s, slug);
        return `<a class="tile" href="/systems/${s}/${slug}.html"><h3>${escapeHtml(heading)}</h3><p>${escapeHtml(titleize(slug))}</p></a>`;
      }).join('');
      body = `<h1>${titleize(s)}</h1><div class="grid">${tiles}</div>`;
    }

    writeFile(path.join(OUT, 'systems', s, 'index.html'), layout({
      title: titleize(s),
      body,
      breadcrumb: [
        { label: 'Systems', href: '/systems/index.html' },
        { label: titleize(s), href: `/systems/${s}/index.html` }
      ]
    }));

    // each page (skip files starting with _ — those are rendered manually above)
    files.forEach(f => {
      const slug = f.replace('.md', '');
      const md = readMd(path.join(sDir, f));
      const heading = firstHeading(md, titleize(slug));
      const toc = buildToc(md);
      writeFile(path.join(OUT, 'systems', s, slug + '.html'), layout({
        title: heading,
        body: toc + mdToHtml(md),
        breadcrumb: [
          { label: 'Systems', href: '/systems/index.html' },
          { label: titleize(s), href: `/systems/${s}/index.html` },
          { label: heading, href: `/systems/${s}/${slug}.html` }
        ]
      }));
    });
  });
}

// --- BUILD: SAIT playbook
function splitH2Sections(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const sections = [];
  let intro = [];
  let current = null;
  lines.forEach(line => {
    const match = line.match(/^##\s+(.+)$/);
    if (match) {
      if (current) sections.push(current);
      current = { title: match[1].trim(), lines: [line] };
    } else if (current) {
      current.lines.push(line);
    } else {
      intro.push(line);
    }
  });
  if (current) sections.push(current);
  return { intro: intro.join('\n').trim(), sections };
}

function buildPlaybook() {
  const srcPath = path.join(SRC, 'my-team', 'sets.md');
  if (!fs.existsSync(srcPath)) return;

  const md = readMd(srcPath);
  const heading = firstHeading(md, 'SAIT Playbook');
  const { intro, sections } = splitH2Sections(md);
  const visibleSections = sections.filter(s => s.title && !/^sources$/i.test(s.title));
  const tiles = visibleSections.map(s => {
    const slug = slugify(s.title);
    return `<a class="tile" href="/playbook/${slug}.html"><h3>${escapeHtml(s.title)}</h3><p>SAIT-specific rules, teaching points, counters, and usage notes.</p></a>`;
  }).join('');

  const indexBody = `<h1>SAIT Playbook</h1>
<p style="color:var(--muted)">Our internal scout on ourselves: what we run, why we run it, how we teach it, and what we lean on when opponents adjust.</p>
${intro ? `<details class="more-section" open><summary><strong>${escapeHtml(heading)}</strong></summary><div class="more-body">${mdToHtml(intro)}</div></details>` : ''}
<div class="grid">${tiles}</div>`;

  writeFile(path.join(OUT, 'playbook', 'index.html'), layout({
    title: 'SAIT Playbook',
    body: indexBody,
    breadcrumb: [{ label: 'Playbook', href: '/playbook/index.html' }]
  }));

  visibleSections.forEach(s => {
    const slug = slugify(s.title);
    const sectionMd = s.lines.join('\n').trim();
    writeFile(path.join(OUT, 'playbook', slug + '.html'), layout({
      title: s.title,
      body: buildToc(sectionMd) + mdToHtml(sectionMd),
      breadcrumb: [
        { label: 'Playbook', href: '/playbook/index.html' },
        { label: s.title, href: `/playbook/${slug}.html` }
      ]
    }));
  });
}

// --- BUILD: film tagger
function buildFilmTagger() {
  const videoId = 'UNaAEwstADI';
  const videoUrl = 'https://www.youtube.com/watch?v=UNaAEwstADI';
  const body = `<section class="film-tagger-hero">
  <h1>Trojan Film Tagger</h1>
  <p style="color:var(--muted);margin:0">Pilot workflow for manual timestamp tagging. This does not pretend to be Hudl or Synergy. It gives staff a fast way to tag possessions from a public YouTube game, then turn those tags into scout notes, matchup cues, practice-plan ideas, and film-watch timestamps.</p>
</section>

<div class="film-layout">
  <div>
    <iframe id="filmFrame" class="video-frame" src="https://www.youtube.com/embed/${videoId}?start=0" title="Canada Games AB vs ON Gold" allowfullscreen></iframe>
    <p style="color:var(--muted)">Video: <a href="${videoUrl}" target="_blank" rel="noopener">Canada Games - Men's Basketball - AB vs ON - Gold - Day 7 | CBC Sports</a></p>
    <div class="tagger-actions">
      <button class="tagger-btn secondary" type="button" onclick="jumpVideo()">Jump video to timestamp</button>
      <button class="tagger-btn secondary" type="button" onclick="openTimestamp()">Open timestamp in YouTube</button>
    </div>
  </div>

  <div class="tagger-panel">
    <h2 style="margin-top:0">Tag a possession</h2>
    <label for="ts">YouTube timestamp</label>
    <input id="ts" placeholder="10:42 or 1:04:33" />
    <label for="team">Team on offense</label>
    <select id="team"><option>Alberta</option><option>Ontario</option><option>Unknown</option></select>
    <label for="phase">Phase</label>
    <select id="phase"><option>Half-court</option><option>Transition</option><option>BLOB</option><option>SLOB</option><option>ATO</option><option>Press break</option><option>Defense</option></select>
    <label for="action">Action / coverage</label>
    <input id="action" placeholder="Zoom, spread PNR, Spain, zone, switch, press..." />
    <label for="zone">Shot zone</label>
    <select id="zone"><option>No shot</option><option>Rim</option><option>Paint</option><option>Elbow / nail</option><option>Left corner 3</option><option>Right corner 3</option><option>Left wing 3</option><option>Right wing 3</option><option>Top 3</option><option>Midrange</option><option>Free throw</option></select>
    <label for="result">Result</label>
    <select id="result"><option>Make</option><option>Miss</option><option>Turnover</option><option>Foul drawn</option><option>Foul committed</option><option>Offensive rebound</option><option>Defensive stop</option><option>Other</option></select>
    <label for="player">Player / matchup</label>
    <input id="player" placeholder="# / name if known" />
    <label for="note">Coaching note</label>
    <textarea id="note" placeholder="Coverage rule, matchup cue, practice adjustment, film-watch point..."></textarea>
    <div class="tagger-actions">
      <button class="tagger-btn" type="button" onclick="addTag()">Add tag</button>
      <button class="tagger-btn secondary" type="button" onclick="clearForm()">Clear form</button>
    </div>
  </div>
</div>

<section class="tagger-panel quick-stats">
  <h2 style="margin-top:0">Quick opponent stat tracker</h2>
  <p style="color:var(--muted)">For raw film, this is more practical than full possession tagging. Paste the opponent roster, load it, then click Shot, Make, Reb, Ast, or TO while watching. Trojan will keep a simple box summary you can export.</p>
  <label for="rosterInput">Opponent roster paste box</label>
  <textarea id="rosterInput" placeholder="Paste one player per line. Examples:
#7 Taleh Wade
15, Jordan Horobetz-Simpson
Seth Johnson"></textarea>
  <div class="tagger-actions">
    <button class="tagger-btn" type="button" onclick="loadRoster()">Load roster</button>
    <button class="tagger-btn secondary" type="button" onclick="addBlankPlayer()">Add blank player</button>
    <button class="tagger-btn blue" type="button" onclick="exportStatsCsv()">Export stats CSV</button>
    <button class="tagger-btn secondary" type="button" onclick="clearStats()">Clear stats</button>
  </div>
  <div class="quick-summary" id="quickSummary"></div>
  <div class="tbl-scroll"><table class="tagger-table"><thead><tr><th>#</th><th>Player</th><th>FGM/FGA</th><th>FG%</th><th>REB</th><th>AST</th><th>TO</th><th>Click stats</th></tr></thead><tbody id="statRows"></tbody></table></div>
</section>

<h2>Tagged possessions</h2>
<div class="tagger-actions">
  <button class="tagger-btn blue" type="button" onclick="exportCsv()">Export CSV</button>
  <button class="tagger-btn secondary" type="button" onclick="copySummary()">Copy scout summary</button>
  <button class="tagger-btn secondary" type="button" onclick="clearTags()">Clear saved tags</button>
</div>
<div class="tbl-scroll"><table class="tagger-table"><thead><tr><th>#</th><th>Time</th><th>Team</th><th>Phase</th><th>Action</th><th>Zone</th><th>Result</th><th>Player</th><th>Notes</th><th>Link</th></tr></thead><tbody id="tagRows"></tbody></table></div>

<h2>Trojan scout summary</h2>
<pre class="tagger-summary" id="summaryBox">No tags yet. Add 10-20 possessions and Trojan can summarize tendencies, matchups, film-watch clips, and practice-plan cues.</pre>

<script>
const videoId = '${videoId}';
const storageKey = 'trojan-film-tags-' + videoId;
const statsKey = 'trojan-film-stats-' + videoId;
let tags = JSON.parse(localStorage.getItem(storageKey) || '[]');
let stats = JSON.parse(localStorage.getItem(statsKey) || '[]');
function secondsFromTimestamp(value){ const parts = String(value || '').trim().split(':').map(Number); if (parts.some(Number.isNaN)) return 0; if (parts.length === 3) return parts[0]*3600 + parts[1]*60 + parts[2]; if (parts.length === 2) return parts[0]*60 + parts[1]; return parts[0] || 0; }
function timestampLink(ts){ return 'https://www.youtube.com/watch?v=' + videoId + '&t=' + secondsFromTimestamp(ts) + 's'; }
function save(){ localStorage.setItem(storageKey, JSON.stringify(tags)); localStorage.setItem(statsKey, JSON.stringify(stats)); render(); }
function val(id){ return document.getElementById(id).value.trim(); }
function esc(s){ return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function parseRosterLine(line){ const cleaned = line.trim(); if (!cleaned) return null; const comma = cleaned.match(/^#?([^,]+),\\s*(.+)$/); if (comma) return {number: comma[1].trim(), name: comma[2].trim(), fga:0, fgm:0, reb:0, ast:0, tov:0}; const space = cleaned.match(/^#?(\\d+)\\s+(.+)$/); if (space) return {number: space[1], name: space[2].trim(), fga:0, fgm:0, reb:0, ast:0, tov:0}; return {number:'', name:cleaned, fga:0, fgm:0, reb:0, ast:0, tov:0}; }
function loadRoster(){ const rows = document.getElementById('rosterInput').value.split(/\\n+/).map(parseRosterLine).filter(Boolean); if (!rows.length) { alert('Paste at least one player first.'); return; } stats = rows; save(); }
function addBlankPlayer(){ stats.push({number:'', name:'Player '+(stats.length+1), fga:0, fgm:0, reb:0, ast:0, tov:0}); save(); }
function statClick(i,type){ const p = stats[i]; if (!p) return; if (type==='shot') p.fga++; if (type==='make') { p.fgm++; p.fga++; } if (type==='reb') p.reb++; if (type==='ast') p.ast++; if (type==='to') p.tov++; save(); }
function undoStat(i,type){ const p = stats[i]; if (!p) return; if (type==='shot') p.fga=Math.max(0,p.fga-1); if (type==='make') { p.fgm=Math.max(0,p.fgm-1); p.fga=Math.max(p.fgm,p.fga-1); } if (type==='reb') p.reb=Math.max(0,p.reb-1); if (type==='ast') p.ast=Math.max(0,p.ast-1); if (type==='to') p.tov=Math.max(0,p.tov-1); save(); }
function clearStats(){ if(confirm('Clear quick stats for this video?')){ stats=[]; save(); } }
function addTag(){ const tag = { ts: val('ts'), team: val('team'), phase: val('phase'), action: val('action'), zone: val('zone'), result: val('result'), player: val('player'), note: val('note') }; if (!tag.ts) { alert('Add a YouTube timestamp first.'); return; } tags.push(tag); save(); clearForm(); }
function clearForm(){ ['ts','action','player','note'].forEach(id => document.getElementById(id).value=''); }
function clearTags(){ if(confirm('Clear all saved tags for this video?')){ tags=[]; save(); } }
function jumpVideo(){ const sec = secondsFromTimestamp(val('ts')); document.getElementById('filmFrame').src = 'https://www.youtube.com/embed/' + videoId + '?start=' + sec + '&autoplay=1'; }
function openTimestamp(){ window.open(timestampLink(val('ts')), '_blank'); }
function deleteTag(i){ tags.splice(i,1); save(); }
function render(){
  document.getElementById('tagRows').innerHTML = tags.map((t,i) => '<tr><td>'+(i+1)+'</td><td>'+esc(t.ts)+'</td><td>'+esc(t.team)+'</td><td>'+esc(t.phase)+'</td><td>'+esc(t.action)+'</td><td>'+esc(t.zone)+'</td><td>'+esc(t.result)+'</td><td>'+esc(t.player)+'</td><td class="notes">'+esc(t.note)+'</td><td><a href="'+timestampLink(t.ts)+'" target="_blank">open</a> · <button type="button" onclick="deleteTag('+i+')">delete</button></td></tr>').join('');
  document.getElementById('statRows').innerHTML = stats.map((p,i) => { const pct = p.fga ? Math.round((p.fgm/p.fga)*1000)/10 + '%' : '-'; return '<tr><td contenteditable onblur="stats['+i+'].number=this.textContent.trim();save()">'+esc(p.number)+'</td><td contenteditable onblur="stats['+i+'].name=this.textContent.trim();save()">'+esc(p.name)+'</td><td>'+p.fgm+'/'+p.fga+'</td><td>'+pct+'</td><td>'+p.reb+'</td><td>'+p.ast+'</td><td>'+p.tov+'</td><td><div class="stat-btns"><button onclick="statClick('+i+',\\'shot\\')">Shot</button><button class="make" onclick="statClick('+i+',\\'make\\')">Make</button><button onclick="statClick('+i+',\\'reb\\')">Reb</button><button onclick="statClick('+i+',\\'ast\\')">Ast</button><button class="to" onclick="statClick('+i+',\\'to\\')">TO</button><button onclick="undoStat('+i+',\\'shot\\')">Undo Shot</button></div></td></tr>'; }).join('');
  document.getElementById('quickSummary').innerHTML = buildQuickSummary();
  document.getElementById('summaryBox').textContent = buildSummary();
}
function buildQuickSummary(){ if(!stats.length) return '<div class="quick-summary-card"><strong>No roster loaded</strong><span style="color:var(--muted)">Paste a roster to start tracking.</span></div>'; const byPts = stats.slice().sort((a,b)=>(b.fgm*2)-(a.fgm*2)).slice(0,3); const byReb = stats.slice().sort((a,b)=>b.reb-a.reb).slice(0,3); const byTo = stats.slice().sort((a,b)=>b.tov-a.tov).slice(0,3); const list = arr => arr.map(p=>esc((p.number?'#'+p.number+' ':'')+p.name)+' ('+p.fgm+'/'+p.fga+', '+p.reb+' reb, '+p.ast+' ast, '+p.tov+' TO)').join('<br/>'); return '<div class="quick-summary-card"><strong>Top shot makers</strong>'+list(byPts)+'</div><div class="quick-summary-card"><strong>Rebounding</strong>'+list(byReb)+'</div><div class="quick-summary-card"><strong>Turnovers</strong>'+list(byTo)+'</div>'; }
function buildSummary(){ if (!tags.length) return 'No tags yet. Add 10-20 possessions and Trojan can summarize tendencies, matchups, film-watch clips, and practice-plan cues.'; const actionCounts = {}; const resultCounts = {}; const zoneCounts = {}; tags.forEach(t => { actionCounts[t.action || 'Unlabeled'] = (actionCounts[t.action || 'Unlabeled'] || 0)+1; resultCounts[t.result] = (resultCounts[t.result] || 0)+1; zoneCounts[t.zone] = (zoneCounts[t.zone] || 0)+1; }); const top = obj => Object.entries(obj).sort((a,b)=>b[1]-a[1]).slice(0,5).map(x=>'- '+x[0]+': '+x[1]).join('\\n'); const clips = tags.slice(0,10).map((t,i)=>'- '+t.ts+' | '+t.team+' | '+t.phase+' | '+(t.action||'unlabeled')+' | '+t.result+' | '+t.note+' | '+timestampLink(t.ts)).join('\\n'); return 'TROJAN FILM TAG SUMMARY\\n\\nTagged possessions: '+tags.length+'\\n\\nTop actions / coverages:\\n'+top(actionCounts)+'\\n\\nShot/result profile:\\n'+top(resultCounts)+'\\n\\nShot zones:\\n'+top(zoneCounts)+'\\n\\nFilm watch candidates:\\n'+clips+'\\n\\nCoaching translation checklist:\\n- What does this tell us about their primary action?\\n- What SAIT system punishes it?\\n- Which player gets the matchup text?\\n- What drill should show up in practice?'; }
function exportCsv(){ const header = ['timestamp','team','phase','action','zone','result','player','note','youtube_link']; const rows = tags.map(t => [t.ts,t.team,t.phase,t.action,t.zone,t.result,t.player,t.note,timestampLink(t.ts)]); const csv = [header].concat(rows).map(r => r.map(v => '"' + String(v || '').replace(/"/g,'""') + '"').join(',')).join('\\n'); const blob = new Blob([csv], {type:'text/csv'}); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'trojan-film-tags-${videoId}.csv'; a.click(); }
function exportStatsCsv(){ const header = ['number','player','fgm','fga','fg_pct','reb','ast','turnovers']; const rows = stats.map(p => [p.number,p.name,p.fgm,p.fga,p.fga ? Math.round((p.fgm/p.fga)*1000)/10 : '',p.reb,p.ast,p.tov]); const csv = [header].concat(rows).map(r => r.map(v => '"' + String(v || '').replace(/"/g,'""') + '"').join(',')).join('\\n'); const blob = new Blob([csv], {type:'text/csv'}); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'trojan-quick-stats-${videoId}.csv'; a.click(); }
async function copySummary(){ await navigator.clipboard.writeText(buildSummary()); alert('Scout summary copied.'); }
render();
</script>`;

  writeFile(path.join(OUT, 'film-tagger', 'index.html'), layout({
    title: 'Film Tagger',
    body,
    breadcrumb: [{ label: 'Film Tagger', href: '/film-tagger/index.html' }]
  }));
}

// --- BUILD: how Trojan works
function buildHowTrojanWorks() {
  const polishedBody = `<section class="how-hero">
  <span class="how-kicker">Operating model</span>
  <h1>How Trojan Works</h1>
  <p>Trojan is the SAIT staff's basketball operating system. He turns opponent information into a coaching workflow: scout, matchup-to-system plan, practice plan, personnel cues, film watch, and post-game learning. He does not replace staff judgment; he shows the logic so coaches can challenge it, correct it, and make it better.</p>
</section>

<div class="how-grid">
  <div class="how-card"><h3>Read the opponent</h3><p>Roster, stats, profile notes, base defense, top actions, pressure points, film needs, and source links.</p></div>
  <div class="how-card"><h3>Match to SAIT</h3><p>Map what they do to what we run: Zoom, Daley, Spain, press break, special situations, and our personnel strengths.</p></div>
  <div class="how-card"><h3>Build the week</h3><p>Convert the matchup into practice days, scout-team rules, film blocks, player texts, and coach-review checkpoints.</p></div>
</div>

<section class="how-section">
  <h2>Decision workflow</h2>
  <div class="how-flow">
    <div class="how-step"><h3>Ingest opponent facts</h3><p>Trojan starts with opponent profiles, ACAC stats, roster pages, coaching notes, and any Hudl/Synergy/manual film notes the staff adds.</p></div>
    <div class="how-step"><h3>Identify the problem</h3><p>The question is not only what they run. The question is what they run that can hurt SAIT, and what weakness gives SAIT the best path to win.</p></div>
    <div class="how-step"><h3>Tag the coverage or style</h3><p>Each opponent is tagged as switch, drop, hedge, pack-line, zone, pressure, passive, or a hybrid. That tag drives the first tactical recommendation.</p></div>
    <div class="how-step"><h3>Map to our Playbook and Systems</h3><p>Trojan chooses the SAIT answer from our Playbook first, then uses the Systems library for teaching points, counters, and drill logic.</p></div>
    <div class="how-step"><h3>Translate into staff actions</h3><p>The output becomes practice priorities, scout-team rules, film watch items, personnel matchups, and text-ready player cues.</p></div>
    <div class="how-step"><h3>Coach review closes the loop</h3><p>Staff review decides what is right, wrong, too generic, or missing. Corrections should go back into profiles, Playbook, practice notes, or season log.</p></div>
  </div>
</section>

<section class="how-section">
  <h2>Basketball source inventory</h2>
  <p class="how-note">These are the basketball sources Trojan is currently built to use. Some are local repo files, some are public web sources, and some are private staff/film sources that require coaches to supply the clips or notes.</p>
  <table class="source-table">
    <thead><tr><th>Source</th><th>What Trojan pulls from it</th><th>How it is used</th></tr></thead>
    <tbody>
      <tr><td>ACAC stats pages</td><td>Team and player stats, GP, MPG, PPG, RPG, APG, 3PT%, steals, turnovers, opponent stat baselines.</td><td>Roster Stats, opponent danger map, top-player identification, matchup context.</td></tr>
      <tr><td>ACAC team/player pages</td><td>Opponent rosters, names, numbers, positions, and school pages where available.</td><td>Opponent profiles, personnel matchups, scout-team assignments.</td></tr>
      <tr><td>School athletics sites</td><td>Roster pages, coach names, bios, previews, recaps, and schedule context.</td><td>Profile verification and opponent page context.</td></tr>
      <tr><td>Hudl staff film</td><td>Game film, team scouting reports, player tendencies, clip notes, and SAIT team stats when exported.</td><td>Film watch list, scout confirmation, practice-plan emphasis, player text cues.</td></tr>
      <tr><td>Synergy / external film notes</td><td>Possession-level tendencies when staff has access or exports notes.</td><td>Coverage tags, action frequency, weakness validation, player-matchup detail.</td></tr>
      <tr><td>YouTube and public video</td><td>Public game clips, opponent uploads, teaching clips, and backup examples.</td><td>Team Film Watch and drill reference links when Hudl clips are unavailable.</td></tr>
      <tr><td>FastModel / Hoops Playbook references</td><td>Concept diagrams, action examples, and teaching language for common basketball actions.</td><td>Systems library teaching points and drill references.</td></tr>
      <tr><td>SAIT Playbook</td><td>Our internal sets, counters, BLOBs, SLOBs, ATOs, press break, late-clock, and 2-for-1 rules.</td><td>Primary source for the SAIT answer in the matchup-to-system plan.</td></tr>
      <tr><td>Systems library</td><td>General basketball concepts: Zoom, Spain, Princeton, press break, switch, drop, hedge, pack-line, zone attack, and special situations.</td><td>Teaching points, drill logic, counters, and terminology.</td></tr>
      <tr><td>My Team files</td><td>Roster, staff roles, identity, player-development notes, practice notes, and season log.</td><td>Player-specific cues, S&C context, identity fit, and post-game learning loop.</td></tr>
      <tr><td>Coach input</td><td>Matt/Kurtis/staff notes, corrections, preferences, walk-through emphasis, and game-plan calls.</td><td>Final tactical priority. Coach input overrides generated assumptions.</td></tr>
    </tbody>
  </table>
  <p><span class="source-pill">ACAC</span><span class="source-pill">Hudl</span><span class="source-pill">Synergy notes</span><span class="source-pill">School sites</span><span class="source-pill">YouTube</span><span class="source-pill">SAIT Playbook</span><span class="source-pill">Systems library</span><span class="source-pill">Coach input</span></p>

  <h3>Public basketball websites currently referenced</h3>
  <p class="how-note">This is the concrete public-source list Trojan can see in the repo today. If we have discussed other basketball sites in chat but they are not represented in the repo, they should be added to the Systems or Playbook source files so Trojan can keep using them consistently.</p>
  <table class="source-table">
    <thead><tr><th>Website</th><th>Current public URLs / patterns</th><th>Basketball use</th></tr></thead>
    <tbody>
      <tr>
        <td>ACAC</td>
        <td>
          <a href="https://acac.ab.ca/sports/mbkb/stats" target="_blank" rel="noopener">acac.ab.ca/sports/mbkb/stats</a><br/>
          <a href="https://www.acac.ab.ca/sports/mbkb/2025-26/standings" target="_blank" rel="noopener">acac.ab.ca/sports/mbkb/2025-26/standings</a><br/>
          <a href="https://www.acac.ab.ca/sports/mbkb/2025-26/teams" target="_blank" rel="noopener">acac.ab.ca/sports/mbkb/2025-26/teams</a><br/>
          <code>acac.ab.ca/sports/mbkb/2025-26/players?teamId=&lt;id&gt;</code>
        </td>
        <td>League standings, team pages, player stat pages, roster/stat baselines, opponent profiles.</td>
      </tr>
      <tr>
        <td>Hoops Playbook</td>
        <td>
          <a href="https://hoopsplaybook.ca/plays/zoom-action/" target="_blank" rel="noopener">zoom-action</a>,
          <a href="https://hoopsplaybook.ca/plays/spain-pick-and-roll/" target="_blank" rel="noopener">spain-pick-and-roll</a>,
          <a href="https://hoopsplaybook.ca/plays/pick-and-roll-vs-drop/" target="_blank" rel="noopener">pick-and-roll-vs-drop</a>,
          <a href="https://hoopsplaybook.ca/plays/short-roll-4-on-3/" target="_blank" rel="noopener">short-roll-4-on-3</a>,
          <a href="https://hoopsplaybook.ca/plays/twist-action/" target="_blank" rel="noopener">twist-action</a>,
          <a href="https://hoopsplaybook.ca/plays/zone-offense-high-low/" target="_blank" rel="noopener">zone-offense-high-low</a>,
          <a href="https://hoopsplaybook.ca/plays/blob-stack/" target="_blank" rel="noopener">blob-stack</a>,
          <a href="https://hoopsplaybook.ca/plays/slob-hammer/" target="_blank" rel="noopener">slob-hammer</a>,
          <a href="https://hoopsplaybook.ca/plays/ato-library/" target="_blank" rel="noopener">ato-library</a>,
          <a href="https://hoopsplaybook.ca/plays/late-clock/" target="_blank" rel="noopener">late-clock</a>,
          <a href="https://hoopsplaybook.ca/concepts/top-lock-counter/" target="_blank" rel="noopener">top-lock-counter</a>,
          <a href="https://hoopsplaybook.ca/concepts/screen-navigation/" target="_blank" rel="noopener">screen-navigation</a>,
          <a href="https://hoopsplaybook.ca/concepts/up-three-defense/" target="_blank" rel="noopener">up-three-defense</a>,
          <a href="https://hoopsplaybook.ca/concepts/numbered-break/" target="_blank" rel="noopener">numbered-break</a>,
          <a href="https://hoopsplaybook.ca/drills/shell-drill/" target="_blank" rel="noopener">shell-drill</a>,
          <a href="https://hoopsplaybook.ca/drills/closeout-drill/" target="_blank" rel="noopener">closeout-drill</a>,
          <a href="https://hoopsplaybook.ca/drills/post-defense/" target="_blank" rel="noopener">post-defense</a>,
          <a href="https://hoopsplaybook.ca/drills/ft-pressure/" target="_blank" rel="noopener">ft-pressure</a>
        </td>
        <td>Plays, actions, counters, concepts, and drill reference language for Systems and Practice Plans.</td>
      </tr>
      <tr>
        <td>YouTube</td>
        <td>
          <code>youtube.com/results?search_query=&lt;ACAC team&gt; basketball highlights</code><br/>
          Multiple saved <code>youtube.com/watch?v=...</code> teaching/reference clips in Systems and Practice Plans.
        </td>
        <td>Public film search, backup teaching clips, action examples, and team film watch references.</td>
      </tr>
      <tr>
        <td>Hudl public/report URL</td>
        <td><code>hudl.com/reports/teams/847718/scouting...</code></td>
        <td>SAIT team stats/scouting exports and film-derived notes when available to staff.</td>
      </tr>
    </tbody>
  </table>
</section>

<section class="how-section">
  <h2>How Trojan makes tactical decisions</h2>
  <table>
    <thead><tr><th>Opponent read</th><th>SAIT answer</th><th>Practice emphasis</th></tr></thead>
    <tbody>
      <tr><td>Switch-heavy defense</td><td>Zoom Flip into Chicago; slip Yopa; punish small-on-big seals.</td><td>Reject switch, slip timing, second-side seal.</td></tr>
      <tr><td>Drop coverage</td><td>Zoom plus high ball-screen; Spain if the big sits too deep.</td><td>Pocket pass, elbow pull-up, Spain back-screen timing.</td></tr>
      <tr><td>Pack-line or lane-load</td><td>Daley ball reversal into Zoom Spain.</td><td>Reversal discipline, high-low patience, slot pop reads.</td></tr>
      <tr><td>Hard hedge or blitz</td><td>Zoom flare into Yopa short roll.</td><td>Short-roll catches, slot lift, corner hold, first pass out of pressure.</td></tr>
      <tr><td>Pressure or traps</td><td>Press break into Zoom Twist.</td><td>Clean outlets, middle catches, twist counters after pressure releases.</td></tr>
      <tr><td>Zone</td><td>Princeton High-Post into Zoom high-low.</td><td>High-post catches, baseline runner timing, corner relocation.</td></tr>
    </tbody>
  </table>
</section>

<section class="how-section">
  <h2>What the practice plan is supposed to do</h2>
  <div class="how-grid">
    <div class="how-card"><h3>Monday</h3><p>Solve their primary action and install the first SAIT answer.</p></div>
    <div class="how-card"><h3>Tuesday</h3><p>Solve their secondary action and stress-test the same answer live.</p></div>
    <div class="how-card"><h3>Wednesday</h3><p>Practice counters to their counters plus special situations.</p></div>
    <div class="how-card"><h3>Thursday</h3><p>Clean personnel details, matchup rules, free throws, and walk-through tempo.</p></div>
    <div class="how-card"><h3>Friday</h3><p>Confirm keys, film, player cues, and light shooting.</p></div>
  </div>
</section>

<section class="how-section">
  <h2>What is automated vs coach-reviewed</h2>
  <table>
    <thead><tr><th>Trojan can automate</th><th>Staff must review</th></tr></thead>
    <tbody>
      <tr><td>Formatting scouts, plans, pages, and text-ready player cues.</td><td>Final tone, tactical call, and what actually gets sent to players.</td></tr>
      <tr><td>Mapping coverage tags to SAIT Playbook/System answers.</td><td>Whether the tag matches current film.</td></tr>
      <tr><td>Suggesting practice blocks and scout-team rules.</td><td>Load, injuries, fatigue, availability, and S&C constraints.</td></tr>
      <tr><td>Suggesting film themes.</td><td>The actual Hudl/Synergy clips and what staff wants the team to see.</td></tr>
    </tbody>
  </table>
</section>`;

  writeFile(path.join(OUT, 'how-trojan-works', 'index.html'), layout({
    title: 'How Trojan Works',
    body: polishedBody,
    breadcrumb: [{ label: 'How Trojan Works', href: '/how-trojan-works/index.html' }]
  }));
  return;

  const body = `<h1>How Trojan Works</h1>
<p style="color:var(--muted)">Trojan is the staff's basketball operating system. He does not replace coaching judgment; he organizes the inputs, shows his logic, and turns scout information into practice, film, and player-specific execution cues.</p>

<details class="opp-section" open>
  <summary>1. What Trojan reads</summary>
  <div class="opp-section-body">
    <p>Trojan works from the local hoops repo. The core inputs are:</p>
    <ul>
      <li><strong>Opponent profiles:</strong> tendencies, personnel, base defense, strengths, weaknesses, coaches, and sources.</li>
      <li><strong>Roster stats:</strong> ACAC player/team stats where available.</li>
      <li><strong>SAIT Playbook:</strong> our own sets, calls, counters, BLOBs, SLOBs, ATOs, press break, late-clock rules, and 2-for-1 rules.</li>
      <li><strong>Systems library:</strong> broader basketball concepts like Zoom, Spain PNR, press break, switch coverage, drop, pack-line, zone attack, and special situations.</li>
      <li><strong>My Team context:</strong> roster, staff, identity, player-development notes, practice notes, and season log.</li>
    </ul>
  </div>
</details>

<details class="opp-section" open>
  <summary>2. How Trojan builds a scout</summary>
  <div class="opp-section-body">
    <p>Trojan starts with opponent facts, then turns them into coachable problems. The question is not only "what do they do?" The better question is: <strong>what do they do that can hurt SAIT, and what can SAIT do that can hurt them?</strong></p>
    <ol>
      <li>Identify their primary action, secondary action, base defense, top players, and pressure points.</li>
      <li>Tag the opponent coverage or style: switch, drop, hedge, pack-line, zone, pressure, or passive.</li>
      <li>Map that tag to a SAIT answer from the Playbook and Systems library.</li>
      <li>Create practice priorities, personnel matchups, scout-team rules, film needs, and player text cues.</li>
    </ol>
  </div>
</details>

<details class="opp-section" open>
  <summary>3. How Trojan chooses the SAIT answer</summary>
  <div class="opp-section-body">
    <p>Trojan uses a matchup-to-system decision layer. Examples:</p>
    <table>
      <thead><tr><th>Opponent problem</th><th>SAIT answer</th><th>Practice emphasis</th></tr></thead>
      <tbody>
        <tr><td>Switch-heavy defense</td><td>Zoom Flip into Chicago; slip Yopa; punish small-on-big seals</td><td>Reject switch, slip timing, second-side seal</td></tr>
        <tr><td>Drop coverage</td><td>Zoom + high ball-screen; Spain if the big sits too deep</td><td>Pocket pass, elbow pull-up, Spain back-screen timing</td></tr>
        <tr><td>Pack-line / lane load</td><td>Daley ball reversal into Zoom Spain</td><td>Reversal discipline, high-low patience, slot pop reads</td></tr>
        <tr><td>Hard hedge or blitz</td><td>Zoom flare into Yopa short roll</td><td>Short-roll catches, slot lift, corner hold, first pass out</td></tr>
        <tr><td>Pressure / traps</td><td>Press break into Zoom Twist</td><td>Clean outlets, middle catches, twist counters</td></tr>
        <tr><td>Zone</td><td>Princeton High-Post into Zoom high-low</td><td>High-post catches, baseline runner, corner relocation</td></tr>
      </tbody>
    </table>
  </div>
</details>

<details class="opp-section" open>
  <summary>4. How Trojan builds the practice plan</summary>
  <div class="opp-section-body">
    <p>The weekly practice plan is meant to be a translation layer from scout to gym:</p>
    <ul>
      <li><strong>Monday:</strong> solve their primary action and install our first SAIT answer.</li>
      <li><strong>Tuesday:</strong> solve their secondary action and stress-test the same SAIT answer live.</li>
      <li><strong>Wednesday:</strong> add counters to their counters and special situations.</li>
      <li><strong>Thursday:</strong> clean execution, personnel details, free throws, and matchup rules.</li>
      <li><strong>Friday:</strong> walk-through, visual confirmation, film, player cues, and light shooting.</li>
    </ul>
    <p>The intent is that the plan does not just list drills. It explains <strong>why each drill exists</strong> against that opponent.</p>
  </div>
</details>

<details class="opp-section" open>
  <summary>5. How Trojan creates player matchup texts</summary>
  <div class="opp-section-body">
    <p>Player texts are built from the personnel match-up table and the matchup-to-system plan. Each text should be short enough to send and specific enough to coach:</p>
    <pre><code>SAIT vs Opponent
#4 Carter
Matchup: #9 Opponent Guard
Cue: Force left, no middle, reject switch, hit Yopa early
- Trojan</code></pre>
    <p>The rule: the matchup text should not only say who a player guards. It should say what that matchup means for our system.</p>
  </div>
</details>

<details class="opp-section" open>
  <summary>6. What is automated vs coach-reviewed</summary>
  <div class="opp-section-body">
    <table>
      <thead><tr><th>Trojan can automate</th><th>Staff should review</th></tr></thead>
      <tbody>
        <tr><td>Formatting scouts, plans, player texts, and pages</td><td>Final tactical call and tone</td></tr>
        <tr><td>Mapping opponent coverage tags to SAIT system answers</td><td>Whether that tag matches current film</td></tr>
        <tr><td>Generating practice blocks and scout-team rules</td><td>Time, load, and personnel availability</td></tr>
        <tr><td>Suggesting film themes and player cues</td><td>Actual Hudl/Synergy clip selection</td></tr>
      </tbody>
    </table>
    <p>Trojan should be challenged. If film says the opponent changed, update the profile and regenerate. The platform gets better when staff corrections become repo content.</p>
  </div>
</details>

<details class="opp-section" open>
  <summary>7. How staff should use Trojan</summary>
  <div class="opp-section-body">
    <ol>
      <li>Start in <strong>Command Center</strong>.</li>
      <li>Open the opponent.</li>
      <li>Check Roster Stats and Opponent Profile.</li>
      <li>Open Practice Plan and review the matchup-to-system logic.</li>
      <li>Use Personnel Match-ups to confirm assignments and send player cues.</li>
      <li>Use Team Film Watch to build the clip list.</li>
      <li>After the game, update Season Log and any Playbook rule we learned.</li>
    </ol>
  </div>
</details>`;

  writeFile(path.join(OUT, 'how-trojan-works', 'index.html'), layout({
    title: 'How Trojan Works',
    body,
    breadcrumb: [{ label: 'How Trojan Works', href: '/how-trojan-works/index.html' }]
  }));
}

// --- BUILD: my-team
function buildMyTeam() {
  const dir = path.join(SRC, 'my-team');
  const files = listFiles(dir, '.md');

  const renderTiles = (basePath) => files.map(f => {
    const slug = f.replace('.md', '');
    const md = readMd(path.join(dir, f));
    const heading = firstHeading(md, titleize(slug));
    const label = slug === 'roster' ? titleize(slug) : titleize(slug).replace(/\s+\d{4}\s+\d{2}\b/g, '');
    return `<a class="tile" href="${basePath}/${slug}.html"><h3>${escapeHtml(heading)}</h3><p>${escapeHtml(label)}</p></a>`;
  }).join('');
  const tiles = renderTiles('/my-team');
  const saitTiles = renderTiles('/team/sait-trojans');

  const saitStats = loadTeamStats('sait-trojans');
  const saitStatsHtml = renderStatsTable(saitStats, { heading: 'Trojans 2025-26 Stats' });
  const statsTile = saitStats
    ? `<a class="tile" href="#trojans-stats" style="border-color:var(--accent)"><h3>📊 Trojans 2025-26 Stats</h3><p>Per-player MPG, PPG, RPG, APG, 3PT%, SPG, TO/G - straight from ACAC.</p></a>`
    : '';
  const saitPlaybookTile = `<a class="tile" href="/playbook/index.html" style="border-color:var(--accent)"><h3>SAIT Playbook</h3><p>Our internal scout on ourselves: named calls, counters, special situations, press break, and late-clock rules.</p></a>`;
  const statsAnchor = saitStats ? `<div id="trojans-stats">${saitStatsHtml}</div>` : '';

  writeFile(path.join(OUT, 'my-team', 'index.html'), layout({
    title: 'My Team',
    body: `<h1>My Team — SAIT Trojans</h1><div class="grid">${statsTile}${tiles}</div>${statsAnchor}`,
    breadcrumb: [{ label: 'My Team', href: '/my-team/index.html' }]
  }));
  writeFile(path.join(OUT, 'team', 'sait-trojans', 'index.html'), layout({
    title: 'SAIT Trojans',
    body: `<h1>SAIT Trojans</h1><p style="color:var(--muted)">Our internal team hub: roster, staff, identity, season log, SAIT Playbook, and team stats.</p><div class="grid">${statsTile}${saitPlaybookTile}${saitTiles}</div>${statsAnchor}`,
    breadcrumb: [
      { label: 'Command Center', href: '/dashboard/index.html' },
      { label: 'SAIT Trojans', href: '/team/sait-trojans/index.html' }
    ]
  }));

  files.forEach(f => {
    const slug = f.replace('.md', '');
    const md = readMd(path.join(dir, f));
    const heading = firstHeading(md, titleize(slug));
    writeFile(path.join(OUT, 'my-team', slug + '.html'), layout({
      title: heading,
      body: mdToHtml(md),
      breadcrumb: [
        { label: 'My Team', href: '/my-team/index.html' },
        { label: heading, href: `/my-team/${slug}.html` }
      ]
    }));
    writeFile(path.join(OUT, 'team', 'sait-trojans', slug + '.html'), layout({
      title: heading,
      body: mdToHtml(md),
      breadcrumb: [
        { label: 'Command Center', href: '/dashboard/index.html' },
        { label: 'SAIT Trojans', href: '/team/sait-trojans/index.html' },
        { label: heading, href: `/team/sait-trojans/${slug}.html` }
      ]
    }));
  });

  // player-development subfolder
  const devDir = path.join(dir, 'player-development');
  const devFiles = listFiles(devDir, '.md').filter(f => f.toLowerCase() !== 'readme.md');
  if (devFiles.length) {
    const devTiles = devFiles.map(f => {
      const slug = f.replace('.md', '');
      const md = readMd(path.join(devDir, f));
      const heading = firstHeading(md, titleize(slug));
      return `<a class="tile" href="/my-team/player-development/${slug}.html"><h3>${escapeHtml(heading)}</h3><p>Strengths + edges</p></a>`;
    }).join('');
    writeFile(path.join(OUT, 'my-team', 'player-development', 'index.html'), layout({
      title: 'Player Development',
      body: `<h1>Player Development</h1><p>Living per-player files. Trojan reads these to build the "Lean on" / "Be sharp on" lines on each game-day player card.</p><div class="grid">${devTiles}</div>`,
      breadcrumb: [
        { label: 'My Team', href: '/my-team/index.html' },
        { label: 'Player Development', href: '/my-team/player-development/index.html' }
      ]
    }));
    devFiles.forEach(f => {
      const slug = f.replace('.md', '');
      const md = readMd(path.join(devDir, f));
      const heading = firstHeading(md, titleize(slug));
      writeFile(path.join(OUT, 'my-team', 'player-development', slug + '.html'), layout({
        title: heading,
        body: mdToHtml(md),
        breadcrumb: [
          { label: 'My Team', href: '/my-team/index.html' },
          { label: 'Player Development', href: '/my-team/player-development/index.html' },
          { label: heading, href: `/my-team/player-development/${slug}.html` }
        ]
      }));
    });
  }

  // practice-notes subfolder
  const noteDir = path.join(dir, 'practice-notes');
  const noteFiles = listFiles(noteDir, '.md').filter(f => f.toLowerCase() !== 'readme.md');
  if (noteFiles.length) {
    noteFiles.sort().reverse();
    const noteTiles = noteFiles.map(f => {
      const slug = f.replace('.md', '');
      const md = readMd(path.join(noteDir, f));
      const heading = firstHeading(md, slug);
      return `<a class="tile" href="/my-team/practice-notes/${slug}.html"><h3>${escapeHtml(heading)}</h3><p>${escapeHtml(slug)}</p></a>`;
    }).join('');
    writeFile(path.join(OUT, 'my-team', 'practice-notes', 'index.html'), layout({
      title: 'Practice Notes',
      body: `<h1>Practice Notes</h1><p>One file per practice. Drives the rolling coaching-notes section of every scout.</p><div class="grid">${noteTiles}</div>`,
      breadcrumb: [
        { label: 'My Team', href: '/my-team/index.html' },
        { label: 'Practice Notes', href: '/my-team/practice-notes/index.html' }
      ]
    }));
    noteFiles.forEach(f => {
      const slug = f.replace('.md', '');
      const md = readMd(path.join(noteDir, f));
      const heading = firstHeading(md, slug);
      writeFile(path.join(OUT, 'my-team', 'practice-notes', slug + '.html'), layout({
        title: heading,
        body: mdToHtml(md),
        breadcrumb: [
          { label: 'My Team', href: '/my-team/index.html' },
          { label: 'Practice Notes', href: '/my-team/practice-notes/index.html' },
          { label: heading, href: `/my-team/practice-notes/${slug}.html` }
        ]
      }));
    });
  }
}

// --- BUILD: practice plans
function buildPracticePlans() {
  const dir = path.join(SRC, 'practice-plans');
  if (!fs.existsSync(dir)) return { count: 0 };
  const files = listFiles(dir, '.md').filter(f => f.toLowerCase() !== 'readme.md');
  // Newest first (filenames usually start with YYYY-MM-DD).
  // Prep weeks are kept in alpha order in their own grouping (handled below).
  files.sort().reverse();

  // Pull title + blurb for a single file.
  function tileMeta(f) {
    const slug = f.replace('.md', '');
    const md = readMd(path.join(dir, f));
    const isPrep = /^prep-/i.test(slug);

    // Derive title.
    let heading = firstHeading(md, titleize(slug));
    if (isPrep) {
      // Clean up "Prep Week: SAIT Trojans vs NAIT Ooks" -> "Prep Week: vs NAIT Ooks"
      heading = heading
        .replace(/SAIT Trojans\s*vs\.?\s*/i, 'vs ')
        .replace(/^Prep Week:\s*/i, 'Prep Week: ');
      if (!/^Prep Week:/i.test(heading)) {
        heading = `Prep Week: vs ${titleize(slug.replace(/^prep-/, ''))}`;
      }
    }

    // Derive blurb.
    // For prep weeks, pull the Opponent quick-take. For others, pull Theme.
    let blurb = 'Practice plan';
    if (isPrep) {
      const qt = md.match(/##\s*Opponent quick-take[^\n]*\n+([^\n]+)/i);
      if (qt) blurb = qt[1].trim();
    } else {
      const themeMatch = md.match(/##\s*Theme\s*\n+>\s*(.+)/i);
      if (themeMatch) blurb = themeMatch[1].trim();
    }
    if (blurb.length > 220) blurb = blurb.slice(0, 217) + '...';

    return { slug, heading, blurb, isPrep };
  }

  const metas = files.map(tileMeta);
  const prepMetas = metas.filter(m => m.isPrep).sort((a, b) => a.heading.localeCompare(b.heading));
  const otherMetas = metas.filter(m => !m.isPrep); // already newest-first from above

  function tileHtml(m) {
    return `<a class="tile" href="/practice-plans/${m.slug}.html"><h3>${escapeHtml(m.heading)}</h3><p>${escapeHtml(m.blurb)}</p></a>`;
  }

  const prepSection = prepMetas.length
    ? `<h2>ACAC Opponent Prep Weeks</h2>
       <p style="color:var(--muted);margin-top:0">Five-day Mon to Fri install per opponent. Sourced from opponent profile + roster.</p>
       <div class="grid">${prepMetas.map(tileHtml).join('')}</div>`
    : '';

  const otherSection = otherMetas.length
    ? `<h2>Recent Plans</h2><div class="grid">${otherMetas.map(tileHtml).join('')}</div>`
    : '';

  const emptyMsg = (prepMetas.length === 0 && otherMetas.length === 0)
    ? `<p style="color:var(--muted);margin-top:18px">No practice plans yet. Ask Trojan to build one and it'll show up here.</p>`
    : '';

  // README intro if present
  const readmePath = path.join(dir, 'README.md');
  let intro = '';
  if (fs.existsSync(readmePath)) {
    const md = readMd(readmePath);
    intro = mdToHtml(md.replace(/^#\s.*\n/, '')); // strip top heading (we add our own)
  }

  writeFile(path.join(OUT, 'practice-plans', 'index.html'), layout({
    title: 'Practice Plans',
    body: `<h1>Practice Plans</h1>${intro}${prepSection}${otherSection}${emptyMsg}`,
    breadcrumb: [{ label: 'Practice Plans', href: '/practice-plans/index.html' }]
  }));

  files.forEach(f => {
    const slug = f.replace('.md', '');
    const md = readMd(path.join(dir, f));
    const heading = firstHeading(md, titleize(slug));
    writeFile(path.join(OUT, 'practice-plans', slug + '.html'), layout({
      title: heading,
      body: mdToHtml(md),
      breadcrumb: [
        { label: 'Practice Plans', href: '/practice-plans/index.html' },
        { label: heading, href: `/practice-plans/${slug}.html` }
      ]
    }));
  });

  return { count: files.length };
}

// --- BUILD: Trojan Command Center (reads JSON data layer; injects SAIT)
function buildDashboard() {
  const dataDir = path.join(SRC, 'data', 'opponents');
  const confPath = path.join(SRC, 'data', 'acac-2025-26.json');
  if (!fs.existsSync(confPath)) { console.log('⚠️  No conference JSON — skipping cockpit'); return; }

  const conference = JSON.parse(fs.readFileSync(confPath, 'utf8'));
  const teamData = conference.teams;

  // Inject SAIT from sait-trojans-stats.json if missing.
  if (!teamData.some(t => t.slug === 'sait-trojans')) {
    const saitStatsPath = path.join(dataDir, 'sait-trojans-stats.json');
    if (fs.existsSync(saitStatsPath)) {
      const sait = JSON.parse(fs.readFileSync(saitStatsPath, 'utf8'));
      const players = (sait.players || []).filter(p => !p.dnp && p.totals);
      const sum = (k) => players.reduce((a, p) => a + (p.totals[k] || 0), 0);
      const teamGp = Math.max(...players.map(p => p.gp || 0), 1);
      const fgm = sum('fgm'), fga = sum('fga'), tpm = sum('3pm'), tpa = sum('3pa');
      const ftm = sum('ftm'), fta = sum('fta');
      const pct = (n, d) => d > 0 ? Math.round((n / d) * 1000) / 10 : null;
      teamData.push({
        slug: 'sait-trojans',
        name: 'SAIT Trojans',
        division: 'SOUTH',
        headCoach: 'Matt Daley',
        record: null,
        completeness: 'partial',
        filmAvailable: true,
        tags: ['us'],
        stats: {
          ppg: Math.round((sum('pts') / teamGp) * 10) / 10,
          oppPpg: null,
          fgPct: pct(fgm, fga),
          threePtPct: pct(tpm, tpa),
          ftPct: pct(ftm, fta),
          threePtAtt: Math.round((tpa / teamGp) * 10) / 10,
          astPg: Math.round((sum('ast') / teamGp) * 10) / 10,
          toPg: Math.round((sum('to') / teamGp) * 10) / 10,
          stlPg: Math.round((sum('stl') / teamGp) * 10) / 10,
          blkPg: Math.round((sum('blk') / teamGp) * 10) / 10,
          orebPg: Math.round((sum('oreb') / teamGp) * 10) / 10,
          gp: teamGp
        }
      });
      conference.teamCount = teamData.length;
    }
  }

  // Recompute statLeaders so SAIT competes for every category.
  const statFields = [
    { key: 'ppg', dir: 'desc' },
    { key: 'fgPct', dir: 'desc' },
    { key: 'threePtPct', dir: 'desc' },
    { key: 'ftPct', dir: 'desc' },
    { key: 'astPg', dir: 'desc' },
    { key: 'stlPg', dir: 'desc' },
    { key: 'blkPg', dir: 'desc' },
    { key: 'orebPg', dir: 'desc' },
    { key: 'oppPpg', dir: 'asc' },
    { key: 'toPg', dir: 'asc' }
  ];
  conference.statLeaders = {};
  statFields.forEach(({ key, dir }) => {
    const ranked = teamData
      .filter(t => t.stats && t.stats[key] != null)
      .sort((a, b) => dir === 'asc' ? a.stats[key] - b.stats[key] : b.stats[key] - a.stats[key]);
    if (ranked.length) {
      conference.statLeaders[key] = ranked.slice(0, 5).map(t => ({
        team: t.name,
        slug: t.slug,
        value: typeof t.stats[key] === 'number' ? (key.endsWith('Pct') ? t.stats[key].toFixed(1) + '%' : t.stats[key].toFixed(1)) : t.stats[key]
      }));
    }
  });

  // Collect all unique tags
  // Build sortable table rows. SAIT row gets a marker class so we can highlight it.
  // Rightmost column is a "🎯 Scout" button (skipped for SAIT — that's us).
  const tableTeams = [
    ...teamData.filter(t => t.slug === 'sait-trojans'),
    ...teamData.filter(t => t.slug !== 'sait-trojans')
  ];
  const tableRows = tableTeams.map(t => {
    const s = t.stats || {};
    const isUs = t.slug === 'sait-trojans';
    const nameCell = isUs
      ? `<a href="/team/sait-trojans/index.html"><strong>${escapeHtml(t.name)}</strong> <span class="us-pill">US</span></a>`
      : `<a href="/opponents/${t.slug}/index.html">${escapeHtml(t.name)}</a>`;
    const scoutCell = isUs
      ? '<span class="scout-blank">—</span>'
      : `<button class="scout-btn" type="button" data-slug="${escapeHtml(t.slug)}" data-team="${escapeHtml(t.name)}" title="Build a fresh scout for ${escapeHtml(t.name)}">🎯 Scout</button>`;
    return `<tr class="${isUs ? 'row-us' : ''}" data-slug="${escapeHtml(t.slug)}">
      <td>${nameCell}</td>
      <td>${t.division}</td>
      <td>${t.headCoach || '—'}</td>
      <td class="num">${s.ppg != null ? s.ppg.toFixed(1) : '—'}</td>
      <td class="num">${s.oppPpg != null ? s.oppPpg.toFixed(1) : '—'}</td>
      <td class="num">${s.fgPct != null ? s.fgPct.toFixed(1) + '%' : '—'}</td>
      <td class="num">${s.threePtPct != null ? s.threePtPct.toFixed(1) + '%' : '—'}</td>
      <td class="num">${s.astPg != null ? s.astPg.toFixed(1) : '—'}</td>
      <td class="num">${s.toPg != null ? s.toPg.toFixed(1) : '—'}</td>
      <td class="num">${s.stlPg != null ? s.stlPg.toFixed(1) : '—'}</td>
      <td class="num">${s.orebPg != null ? s.orebPg.toFixed(1) : '—'}</td>
      <td class="scout-col">${scoutCell}</td>
    </tr>`;
  }).join('\n');

  // Stat leaders section
  const leaders = conference.statLeaders || {};
  const leaderSections = Object.entries(leaders).map(([stat, top]) => {
    const label = {
      ppg: '🏀 Scoring (PPG)', fgPct: '🎯 FG%', threePtPct: '🔥 3PT%',
      ftPct: '🏁 FT%', astPg: '🤝 Assists/G', stlPg: '🖐️ Steals/G',
      blkPg: '🚫 Blocks/G', orebPg: '💪 OREB/G', oppPpg: '🛡️ Best Defense (PPG Allowed)',
      toPg: '⚡ Ball Security (Low TO/G)', threePtMade: '🎯 3PM/G'
    }[stat] || stat;
    const items = top.slice(0, 3).map((t, i) => {
      const usCls = t.slug === 'sait-trojans' ? ' leader-us' : '';
      return `<span class="leader-line${usCls}">${i+1}. ${escapeHtml(t.team)} <strong>${t.value}</strong></span>`;
    }).join('');
    return `<div class="leader-card"><h4>${label}</h4>${items}</div>`;
  }).join('');

  const body = `
<h1>Trojan Command Center: ${conference.season}</h1>
<p style="color:var(--muted)">${conference.teamCount} teams · Last updated ${conference.lastUpdated} · SAIT highlighted in red</p>
<section class="agent-hero">
  <div>
    <span class="agent-hero-kicker">Agent-first workspace</span>
    <h2>Start with the question, then let Trojan pull the page context.</h2>
    <p>Ask about an opponent, a matchup, the playbook, film notes, or what to prep next. The persistent agent follows you across the site and turns coach input into draft updates.</p>
  </div>
  <button type="button" onclick="document.querySelector('.coach-agent-toggle')?.click()">Ask Trojan</button>
</section>

<h2>ACAC Conference</h2>
<div class="tbl-scroll">
<table id="confTable">
  <thead>
    <tr>
      <th data-sort="text">Team</th>
      <th data-sort="text">Div</th>
      <th data-sort="text">HC</th>
      <th data-sort="num">PPG</th>
      <th data-sort="num">Opp PPG</th>
      <th data-sort="num">FG%</th>
      <th data-sort="num">3PT%</th>
      <th data-sort="num">AST</th>
      <th data-sort="num">TO</th>
      <th data-sort="num">STL</th>
      <th data-sort="num">OREB</th>
      <th>Scout</th>
    </tr>
  </thead>
  <tbody>
${tableRows}
  </tbody>
</table>
</div>

<!-- Scout request modal -->
<div id="scoutModal" class="scout-modal" hidden>
  <div class="scout-modal-card">
    <button class="scout-modal-close" type="button" aria-label="Close">×</button>
    <h2 id="scoutModalTitle">Request a scout</h2>
    <p style="color:var(--muted);margin:0 0 14px">Add anything you want Trojan to focus on for this opponent. Free-form. Coverage you want, players to highlight, things to drill in practice. Hit "Send to Trojan" and the request goes to Kurtis to run through the SCOUT workflow.</p>
    <form id="scoutForm">
      <input type="hidden" name="slug" id="scoutSlug"/>
      <input type="hidden" name="team" id="scoutTeam"/>

      <label class="scout-field">
        <span>Game date</span>
        <input type="date" name="date" id="scoutDate" required>
      </label>

      <label class="scout-field">
        <span>Free-form thoughts on the opponent</span>
        <textarea name="notes" id="scoutNotes" rows="6" placeholder="What do you want Trojan to dig into? e.g. 'Their PG is left-hand only — top-lock him.' 'They run a lot of horns flare.' 'Last time we played them we got hammered on the boards.'"></textarea>
      </label>

      <label class="scout-field">
        <span>What you want covered in practice this week</span>
        <textarea name="practice" id="scoutPractice" rows="5" placeholder="Drills you want emphasized. Matchup considerations. Plays we should install. e.g. 'Spend Tuesday on press break, they trap hard.' 'Get reps on hammer SLOB defense.'"></textarea>
      </label>

      <label class="scout-field">
        <span>Hudl/Synergy clips you've dropped (optional file paths)</span>
        <input type="text" name="film" id="scoutFilm" placeholder="e.g. sources/lakeland-rustlers/hudl-2026-02-08.pdf">
      </label>

      <div class="scout-form-actions">
        <button type="button" class="sms-btn sms-btn-copy" id="scoutCancel">Cancel</button>
        <button type="submit" class="sms-btn">📨 Send to Trojan</button>
      </div>
    </form>
    <p class="scout-modal-foot">This opens an email to Matt Daley (matthew.daley@sait.ca) with your request. Trojan picks it up from there and runs the full SCOUT workflow: profile + roster + scout + player cards + 5-day prep plan.</p>
  </div>
</div>

<h2>Stat Leaders</h2>
<p style="color:var(--muted);margin-top:0;font-size:13px">Top 3 conference-wide for each category. SAIT in red where we crack the top 3.</p>
<div class="leader-grid">${leaderSections}</div>

<script>
// --- Sortable table ---
document.querySelectorAll('#confTable th[data-sort]').forEach(th => {
  th.style.cursor = 'pointer';
  th.addEventListener('click', () => {
    const table = document.getElementById('confTable');
    const tbody = table.querySelector('tbody');
    const rows = [...tbody.querySelectorAll('tr')];
    const col = th.cellIndex;
    const type = th.dataset.sort;
    const asc = th.dataset.dir !== 'asc';
    th.dataset.dir = asc ? 'asc' : 'desc';
    table.querySelectorAll('th').forEach(h => { if (h !== th) h.dataset.dir = ''; });
    rows.sort((a, b) => {
      let va = a.cells[col].textContent.trim().replace('%','');
      let vb = b.cells[col].textContent.trim().replace('%','');
      if (type === 'num') {
        va = va === '—' ? -999 : parseFloat(va);
        vb = vb === '—' ? -999 : parseFloat(vb);
        return asc ? va - vb : vb - va;
      }
      return asc ? va.localeCompare(vb) : vb.localeCompare(va);
    });
    rows.forEach(r => tbody.appendChild(r));
  });
});

// --- Scout request modal ---
(function(){
  const modal = document.getElementById('scoutModal');
  if (!modal) return;
  const slugInput = document.getElementById('scoutSlug');
  const teamInput = document.getElementById('scoutTeam');
  const dateInput = document.getElementById('scoutDate');
  const titleEl = document.getElementById('scoutModalTitle');
  const form = document.getElementById('scoutForm');
  const closeBtn = modal.querySelector('.scout-modal-close');
  const cancelBtn = document.getElementById('scoutCancel');

  function openFor(slug, team) {
    slugInput.value = slug;
    teamInput.value = team;
    titleEl.textContent = '🎯 Scout request — ' + team;
    // default date = next Saturday
    const d = new Date();
    d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7));
    dateInput.value = d.toISOString().slice(0, 10);
    document.getElementById('scoutNotes').value = '';
    document.getElementById('scoutPractice').value = '';
    document.getElementById('scoutFilm').value = '';
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    setTimeout(() => document.getElementById('scoutNotes').focus(), 50);
  }
  function close() {
    modal.hidden = true;
    document.body.style.overflow = '';
  }
  document.querySelectorAll('.scout-btn').forEach(btn => {
    btn.addEventListener('click', () => openFor(btn.dataset.slug, btn.dataset.team));
  });
  closeBtn.addEventListener('click', close);
  cancelBtn.addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) close(); });

  form.addEventListener('submit', e => {
    e.preventDefault();
    const team = teamInput.value;
    const slug = slugInput.value;
    const date = dateInput.value;
    const notes = document.getElementById('scoutNotes').value.trim();
    const practice = document.getElementById('scoutPractice').value.trim();
    const film = document.getElementById('scoutFilm').value.trim();

    const subject = 'Trojan: scout ' + team + ' for ' + date;
    const body =
      'Trojan, please run the SCOUT workflow.\\n\\n' +
      'Opponent: ' + team + ' (' + slug + ')\\n' +
      'Game date: ' + date + '\\n\\n' +
      '--- Free-form thoughts on the opponent ---\\n' +
      (notes || '(none)') + '\\n\\n' +
      '--- What I want covered in practice this week ---\\n' +
      (practice || '(none)') + '\\n\\n' +
      '--- Film dropped ---\\n' +
      (film || '(none — pull from public ACAC + recent games on file)') + '\\n\\n' +
      'Output: profile.md update + roster.md confirm + scouts/' + date + '-vs-sait.md + player cards + prep-' + slug + '.md refresh. Then publish.\\n\\n' +
      '— Sent from the Trojan Command Center';

    const mailto = 'mailto:matthew.daley@sait.ca?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
    window.location.href = mailto;
    setTimeout(close, 200);
  });
})();
<\/script>
`;

  writeFile(path.join(OUT, 'dashboard', 'index.html'), layout({
    title: 'Trojan Command Center',
    body,
    breadcrumb: [{ label: 'Command Center', href: '/dashboard/index.html' }]
  }));
  // Command Center IS the home page.
  writeFile(path.join(OUT, 'index.html'), layout({
    title: 'Trojan Command Center',
    body,
    breadcrumb: []
  }));
  console.log('Built command center (also home) with', teamData.length, 'teams');
}

// --- run
buildHome();
buildOpponents();
buildSystems();
buildPlaybook();
buildFilmTagger();
buildHowTrojanWorks();
buildMyTeam();
buildDashboard();
console.log('Built site to', OUT);
