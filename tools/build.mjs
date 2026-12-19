#!/usr/bin/env node
// Builds the handbook: Markdown -> HTML (marked + highlight.js + Mermaid) -> Chrome PDF (two passes for
// page numbers) -> pypdf finishing (running headers/footers, bookmarks, page labels, metadata).
//
//   node build.mjs                 full build
//   node build.mjs --html          HTML only (build/book.html)
//   node build.mjs --only=1,4,A    subset of chapters/appendices (for quick checks)
//   node build.mjs --keep-tags     keep Chrome's accessibility tags (about 25 MB larger)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Marked } from 'marked';
import hljs from 'highlight.js';
import puppeteer from 'puppeteer-core';
import { BOOK, FILE_TO_CHAPTER, MAJOR_TO_CHAPTER, SECTION_ALIASES } from './manifest.mjs';
import { CSS, OVERLAY_CSS, coverHtml } from './style.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TOOLS, '..');
const BUILD = path.join(ROOT, 'build');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PDF_NAME = 'Complete_Full_Stack_Development_Industry_Readiness_Handbook.pdf';
const argv = process.argv.slice(2);
const HTML_ONLY = argv.includes('--html');
const KEEP_TAGS = argv.includes('--keep-tags');
const ONLY = new Set(((argv.find((a) => a.startsWith('--only=')) || '').slice(7)).split(',').filter(Boolean));
const SOL_MARK = '<!-- SOLUTIONS -->';
const warn = (...a) => console.warn('WARN', ...a);
fs.mkdirSync(BUILD, { recursive: true });

// ---------------------------------------------------------------- helpers
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const stripTags = (s) => decode(String(s).replace(/<span class="(pri|tag)[^"]*">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());

// Mark which lines are inside fenced code blocks.
function markFences(lines) {
  let fence = null;
  return lines.map((line) => {
    if (!fence) {
      const m = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
      if (m) { fence = { ch: m[1][0], len: m[1].length }; return { line, code: true }; }
      return { line, code: false };
    }
    const m = line.trim().match(/^(`{3,}|~{3,})\s*$/);
    if (m && m[1][0] === fence.ch && m[1].length >= fence.len) fence = null;
    return { line, code: true };
  });
}
const mapText = (md, fn) => markFences(md.split('\n')).map(({ line, code }) => (code ? line : fn(line))).join('\n');

// Priority markers and interview-era symbols -> print-friendly badges.
function badges(s) {
  return s
    .replace(/🔴️?\s*P1/g, '<span class="pri p1">P1</span>')
    .replace(/🟡️?\s*P2/g, '<span class="pri p2">P2</span>')
    .replace(/🔵️?\s*P3/g, '<span class="pri p3">P3</span>')
    .replace(/🔴️?/g, '<span class="pri p1">P1</span>')
    .replace(/🟡️?/g, '<span class="pri p2">P2</span>')
    .replace(/🔵️?/g, '<span class="pri p3">P3</span>')
    .replace(/<\/span>\s*\/\s*<span class="pri/g, '</span><span class="pri');
}
function headingBadges(line) {
  return badges(line).replace(/\s+[—–-]\s+(?=<span class="pri)/, ' ');
}
const SYMBOL_RULES = [
  [/^### 🗣️? What to say/, '### Explain it'],
  [/^### ↪️? Follow-ups/, '### Discussion questions'],
  [/^### ⚠️? (?:Common mistakes|Mistakes)( & gotchas)?/, (m, g) => '### Common mistakes' + (g ? ' and gotchas' : '')],
  [/^### ⚡️? Revision/, '### Revision notes'],
  [/^(#+) ⚡️? /, '$1 '],
  [/🗣️? \*\*Say:\*\*/g, '**Explain it:**'],
  [/🗣️? \*\*(\d+) sec:\*\*/g, '**Explain it ($1 seconds):**'],
  [/^(\s*[-*] )🗣️? /, '$1*Explain it:* '],
  [/🗣️? ?/g, ''],
  [/^(\s*[-*] )↪️? /, '$1*Follow-up:* '],
  [/↪️? \*\*Follow-up:/g, '**Follow-up:'],
  [/↪️? ?/g, ''],
  [/^> ⚠️? \*\*([^*]+?):\*\*/, '> **Pitfall — $1:**'],
  [/^> ⚠️? /, '> **Pitfall:** '],
  [/⚠️?/g, '<span class="sym warn">!</span>'],
  [/✅️?/g, '<span class="sym ok">✓</span>'],
  [/❌️?/g, '<span class="sym no">✗</span>'],
  [/🔥️? ?/g, '<span class="tag hot">Frequent</span> '],
  [/🎯️? ?/g, '<span class="tag tricky">Tricky</span> '],
  [/\*\*⭐️? Strong candidate also mentions:\*\*/g, '**Strong answers also mention:**'],
  [/⭐️? ?/g, ''],
  [/💰💰💰/g, 'High'], [/💰💰/g, 'Medium'], [/💰/g, 'Low'],
  [/💥️?/g, '<span class="sym warn">!</span>'],
  [/🚀️?/g, ''],
  [/⚡️? ?/g, ''],
];
const TEXT_FIXES = [
  [/Re-learn tonight; it's top priority\./g, "Re-learn it; it's top priority."],
];
function commonLine(line) {
  if (/^---+\s*$/.test(line)) return '';                     // drop horizontal rules
  if (/^#{2,6} /.test(line)) line = headingBadges(line);
  for (const [re, to] of SYMBOL_RULES) line = line.replace(re, to);
  line = badges(line);
  for (const [re, to] of TEXT_FIXES) line = line.replace(re, to);
  line = line.replace(/<details>\s*<summary>(.*?)<\/summary>/g, '<div class="answer"><div class="answer-label">$1</div>')
             .replace(/<\/details>/g, '</div>');
  return line;
}

// ---------------------------------------------------------------- sources
function readNew(rel) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) { warn('missing', rel); return null; }
  let md = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  let sol = '';
  const at = md.indexOf(SOL_MARK);
  if (at >= 0) { sol = md.slice(at + SOL_MARK.length); md = md.slice(0, at); }
  let title = null;
  const m = md.match(/^\s*# (.+)\n/);
  if (m) { title = m[1].trim(); md = md.slice(m.index + m[0].length); }
  return { title, md: mapText(md, commonLine), sol: sol.trim() ? mapText(sol, commonLine) : '' };
}

function readReused(spec) {
  const file = path.join(ROOT, 'reused', spec.reuse);
  let lines = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
  // drop the H1, the intro blockquote and the first rule
  let i = 0;
  const skipBlank = () => { while (i < lines.length && lines[i].trim() === '') i++; };
  skipBlank(); if (/^# /.test(lines[i])) i++;
  skipBlank(); while (i < lines.length && /^>/.test(lines[i])) i++;
  skipBlank(); if (/^---+\s*$/.test(lines[i] || '')) i++;
  lines = lines.slice(i);
  // promote numbered h3s (DSA file) and drop grouping h2s
  lines = markFences(lines).flatMap(({ line, code }) => {
    if (code) return [line];
    if (spec.dropH2 && /^## /.test(line) && spec.dropH2.test(line.slice(3))) return [];
    const h3 = line.match(/^### (\d+\.\d+) (.*)$/);
    if (spec.promoteH3 && h3 && spec.promoteH3.test(h3[1])) return [`## ${h3[1]} ${h3[2]}`];
    if (/^\| F · Your project/.test(line) || /^\*\*You've got this\./.test(line)) return [];
    return [line];
  });
  // split into "## " sections
  const pre = []; const sections = []; let cur = null;
  for (const { line, code } of markFences(lines)) {
    if (!code && /^## /.test(line)) { cur = { raw: line.slice(3).trim(), body: [] }; sections.push(cur); continue; }
    (cur ? cur.body : pre).push(line);
  }
  const out = spec.dropPre ? [] : [...pre];
  for (const s of sections) {
    const nm = s.raw.match(/^(\d+\.\d+)\s+(.*)$/);
    const oldNum = nm ? nm[1] : null;
    if (spec.keep && !spec.keep(oldNum, s.raw)) continue;
    let text = nm ? nm[2] : s.raw;
    text = text.replace(/^Q\d+\.\s+/, '').replace(/^\d+\.\s+/, '').replace(/^[A-H] · /, '');
    out.push(`## ${oldNum ? `⟦${oldNum}⟧ ` : ''}${text}`, ...s.body);
  }
  return { title: null, md: mapText(out.join('\n'), commonLine), sol: '', reused: true };
}

// ---------------------------------------------------------------- assemble chapters
const chapters = [];   // {key, num, label, title, part, md, sol, sections, reused, appendix}
const parts = [];
let chNo = 0;
BOOK.parts.forEach((p, pi) => {
  const part = { idx: pi, label: p.label, title: p.title, id: `part-${pi}`, chapters: [] };
  parts.push(part);
  for (const c of p.chapters) {
    chNo++;
    if (ONLY.size && !ONLY.has(String(chNo))) continue;
    chapters.push(loadChapter(c, String(chNo), `Chapter ${chNo}`, part, false));
    part.chapters.push(chapters.at(-1));
  }
});
const appendixPart = { idx: parts.length, label: 'Appendices', title: 'Appendices', id: 'part-app', chapters: [], appendix: true };
for (const a of BOOK.appendices) {
  if (ONLY.size && !ONLY.has(a.letter)) continue;
  const ch = loadChapter({ ...a }, a.letter, `Appendix ${a.letter}`, appendixPart, true);
  ch.solutions = !!a.solutions;
  chapters.push(ch); appendixPart.chapters.push(ch);
}
if (appendixPart.chapters.length) parts.push(appendixPart);

function loadChapter(c, num, label, part, appendix) {
  const pieces = c.src.map((s) => (typeof s === 'string' ? readNew(s) : readReused(s))).filter(Boolean);
  const title = c.title || pieces.find((p) => p.title)?.title || `${label} (missing)`;
  return {
    num, label, title, part, appendix, id: `ch-${num}`,
    md: pieces.map((p) => p.md).join('\n\n'),
    sol: pieces.map((p) => p.sol).filter(Boolean).join('\n\n'),
    reused: pieces.some((p) => p.reused), sections: [], missing: pieces.length === 0,
  };
}

// Appendix A collects solutions from every chapter.
const solApp = chapters.find((c) => c.solutions);
if (solApp) {
  const blocks = chapters.filter((c) => c.sol && !c.appendix)
    .map((c) => `## Chapter ${c.num}: ${c.title} {#sol-${c.num}}\n\n${c.sol}`);
  solApp.md += '\n\n' + blocks.join('\n\n');
  for (const c of chapters) if (c.sol && !c.appendix) {
    c.md += `\n\n> **Solutions:** worked solutions for this chapter's exercises are in [Appendix A](#sol-${c.num}).`;
  }
}

// ---------------------------------------------------------------- numbering + cross references
const secMap = new Map();   // old section number -> {label, id}
for (const ch of chapters) {
  let k = 0;
  const fl = markFences(ch.md.split('\n'));
  ch.md = fl.map(({ line, code }) => {
    if (code || !/^#{1,2} /.test(line)) return line;
    let text = line.replace(/^#{1,2} /, '');
    const fixed = text.match(/\s*\{#([\w-]+)\}\s*$/);
    if (fixed) {                                 // pre-assigned id: unnumbered section
      text = text.slice(0, fixed.index);
      ch.sections.push({ id: fixed[1], label: null, text });
      return `## ${text} {#${fixed[1]}}`;
    }
    let old = null;
    const om = text.match(/^⟦([^⟧]+)⟧\s*/);
    if (om) { old = om[1]; text = text.slice(om[0].length); }
    k++;
    const id = `sec-${ch.num}-${k}`, label = `${ch.num}.${k}`;
    if (old) secMap.set(old, { label, id });
    ch.sections.push({ id, label, text });
    return `## ${text} {#${id}}`;
  }).join('\n');
}
for (const [alias, old] of Object.entries(SECTION_ALIASES)) if (secMap.has(old)) secMap.set(alias, secMap.get(old));
const validChapters = new Set(chapters.map((c) => c.num));

function secRef(old, file) {
  const hit = secMap.get(old);
  if (hit) return `[§${hit.label}](#${hit.id})`;
  const n = file ? FILE_TO_CHAPTER[file] : MAJOR_TO_CHAPTER[Number(String(old).split('.')[0])];
  return n ? `Chapter ${n}` : `§${old}`;
}
function rewriteReusedRefs(line) {
  return line
    .replace(/`(\d\d[a-d]?)`\s+§(D\d)/g, (m, f, d) => secRef(d, f))
    .replace(/(?:`(\d\d[a-d]?)`\s+)?§(\d+\.\d+)/g, (m, f, o) => secRef(o, f))
    .replace(/(?:`(\d\d[a-d]?)`\s+)?§(\d+)(?![.\d])/g, (m, f, o) => (f && FILE_TO_CHAPTER[f] ? `Chapter ${FILE_TO_CHAPTER[f]}` : `Chapter ${MAJOR_TO_CHAPTER[Number(o)] ?? o}`))
    .replace(/(^|[\s(,–-])`(0[1-9][a-d]?|10)`(?!\s*\|)(?=[\s).,;:]|$)/g, (m, pre, f) => (FILE_TO_CHAPTER[f] ? `${pre}Chapter ${FILE_TO_CHAPTER[f]}` : m));
}
function linkChapters(line) {
  if (/^#{1,6} /.test(line) || /^\s*\|?\s*:?-{3,}/.test(line)) return line;
  return line.split(/(`[^`]*`)/).map((seg, i) => {
    if (i % 2) return seg;
    return seg
      .replace(/(?<![\[#\w])Chapters ((?:\d+)(?:\s*(?:,|and|–|-|to|&)\s*\d+)*)/g, (m, list) =>
        'Chapters ' + list.replace(/\d+/g, (d) => (validChapters.has(d) ? `[${d}](#ch-${d})` : d)))
      .replace(/(?<![\[#\w])Chapter (\d+)(?![\d\]])/g, (m, d) => (validChapters.has(d) ? `[Chapter ${d}](#ch-${d})` : m))
      .replace(/(?<![\[#\w])Appendix ([A-E])\b(?!\])/g, (m, l) => (validChapters.has(l) ? `[Appendix ${l}](#ch-${l})` : m));
  }).join('');
}
for (const ch of chapters) {
  ch.md = mapText(ch.md, (line) => linkChapters(ch.reused ? rewriteReusedRefs(line) : line));
}

// ---------------------------------------------------------------- markdown rendering
const LANG_LABEL = { js: 'JavaScript', javascript: 'JavaScript', jsx: 'JSX', ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TSX', java: 'Java', cs: 'C#', csharp: 'C#', py: 'Python', python: 'Python', sql: 'SQL', bash: 'Shell', sh: 'Shell', shell: 'Shell', zsh: 'Shell', console: 'Terminal', yaml: 'YAML', yml: 'YAML', json: 'JSON', http: 'HTTP', dockerfile: 'Dockerfile', nginx: 'Nginx', html: 'HTML', xml: 'XML', css: 'CSS', scss: 'SCSS', groovy: 'Groovy', ini: 'INI', toml: 'TOML', proto: 'Protocol Buffers', protobuf: 'Protocol Buffers', graphql: 'GraphQL', hcl: 'HCL', powershell: 'PowerShell', kotlin: 'Kotlin', go: 'Go', diff: 'Diff', properties: 'Properties', csv: 'CSV', promql: 'PromQL', regex: 'Regex', cpp: 'C++', c: 'C', makefile: 'Makefile', angular: 'Angular template', razor: 'Razor', jsonc: 'JSON' };
const HL_ALIAS = { yml: 'yaml', sh: 'bash', zsh: 'bash', shell: 'bash', console: 'bash', proto: 'protobuf', hcl: 'ini', jsonc: 'json', promql: 'plaintext', angular: 'xml', razor: 'xml', regex: 'plaintext', csv: 'plaintext' };
let diagramCount = 0, hCount = 0;
const CALLOUTS = [
  [/^(Chapter goal|Learning objectives?)/i, 'goal'], [/^Analogy/i, 'analogy'], [/^In the enterprise/i, 'enterprise'],
  [/^(Common mistake|Pitfall|Anti-pattern)/i, 'mistake'], [/^(Professional note|Senior tip|Team lead note|Code review)/i, 'pro'],
  [/^(Production failure|Incident|War story)/i, 'failure'], [/^(When not to use|Trade-off|Caution)/i, 'caution'],
  [/^(Security|Security note)/i, 'security'], [/^(Your turn|Try it|Exercise)/i, 'try'], [/^(Solutions?)\b/i, 'solution'],
  [/^(Verified|Hypothesis|Status)/i, 'pro'], [/^(Interview|Discussion)/i, 'discuss'], [/^(Note|Tip|Remember|Rule of thumb)/i, 'note'],
];
const marked = new Marked({ gfm: true });
marked.use({
  renderer: {
    heading(tok) {
      let inner = this.parser.parseInline(tok.tokens);
      let id = null;
      const m = inner.match(/\s*\{#([\w-]+)\}\s*$/);
      if (m) { id = m[1]; inner = inner.slice(0, m.index); }
      const depth = Math.max(2, tok.depth);
      if (!id) id = `h-${++hCount}`;
      const sm = id.match(/^sec-([\w]+)-(\d+)$/);
      const num = depth === 2 && sm ? `<span class="num">${sm[1]}.${sm[2]}</span>` : '';
      return `<h${depth} id="${id}">${num}${inner}</h${depth}>\n`;
    },
    code(tok) {
      const lang = (tok.lang || '').trim().split(/\s+/)[0].toLowerCase();
      if (lang === 'mermaid') { diagramCount++; return `<div class="diagram"><pre class="mmd">${esc(tok.text)}</pre></div>\n`; }
      const hl = HL_ALIAS[lang] || lang;
      let body;
      try { body = hl && hljs.getLanguage(hl) ? hljs.highlight(tok.text, { language: hl, ignoreIllegals: true }).value : esc(tok.text); }
      catch { body = esc(tok.text); }
      const lines = tok.text.split('\n').length;
      const label = LANG_LABEL[lang] ? `<span class="code-lang">${LANG_LABEL[lang]}</span>` : '';
      return `<pre class="code${lines <= 18 ? ' keep' : ''}">${label}<code>${body}</code></pre>\n`;
    },
    blockquote(tok) {
      const inner = this.parser.parse(tok.tokens);
      const lm = inner.match(/^\s*<p><strong>([^<:]+)/);
      let cls = '';
      if (lm) for (const [re, c] of CALLOUTS) if (re.test(lm[1].trim())) { cls = ` class="c-${c}"`; break; }
      return `<blockquote${cls}>\n${inner}</blockquote>\n`;
    },
    table(tok) {
      const head = tok.header.map((c) => `<th${c.align ? ` style="text-align:${c.align}"` : ''}>${this.parser.parseInline(c.tokens)}</th>`).join('');
      const rows = tok.rows.map((r) => '<tr>' + r.map((c) => `<td${c.align ? ` style="text-align:${c.align}"` : ''}>${this.parser.parseInline(c.tokens)}</td>`).join('') + '</tr>').join('\n');
      const cols = tok.header.length;
      return `<table class="cols-${cols}"><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table>\n`;
    },
  },
});

let words = 0;
const htmlChapters = new Map();
for (const ch of chapters) {
  words += ch.md.split(/\s+/).length;
  htmlChapters.set(ch.num, marked.parse(ch.md));
}

// ---------------------------------------------------------------- page assembly
const PG = (id) => `<span class="pg" data-for="${id}">000</span>`;
const frontParts = BOOK.front.map((f) => ({ ...f, data: readNew(f.src) })).filter((f) => f.data);
const tocGlance = parts.map((p) => `
  <div class="tg-part"><a href="#${p.id}"><span class="t">${p.appendix ? 'Appendices' : `${p.label} · ${esc(p.title)}`}</span><span class="dots"></span>${PG(p.id)}</a></div>
  ${p.chapters.map((c) => `<div class="tg-ch"><a href="#${c.id}"><span class="n">${c.appendix ? c.num : c.num}</span><span class="t">${esc(c.title)}</span><span class="dots"></span>${PG(c.id)}</a></div>`).join('')}`).join('');
const tocDetail = parts.map((p) => `
  <div class="td-part">${p.appendix ? 'Appendices' : `${p.label} · ${esc(p.title)}`}</div>
  ${p.chapters.map((c) => `<div class="td-ch"><a href="#${c.id}"><span class="n">${c.num}</span><span class="t">${esc(c.title)}</span><span class="dots"></span>${PG(c.id)}</a></div>
    ${c.sections.map((s) => `<div class="td-sec${s.label ? '' : ' nonum'}"><a href="#${s.id}"><span class="n">${s.label || ''}</span><span class="t">${esc(stripTags(marked.parseInline(s.text)))}</span><span class="dots"></span>${PG(s.id)}</a></div>`).join('')}`).join('')}`).join('');

const body = [];
body.push(coverHtml(BOOK));
for (const f of frontParts) {
  body.push(`<section class="front" id="${f.id}-wrap"><h1 class="front-title" id="${f.id}">${esc(f.data.title || 'About This Handbook')}</h1>\n${marked.parse(f.data.md)}</section>`);
}
body.push(`<section class="front toc"><h1 class="front-title" id="toc-glance">Contents at a Glance</h1><div class="toc-glance">${tocGlance}</div></section>`);
body.push(`<section class="front toc"><h1 class="front-title" id="toc-detail">Detailed Contents</h1><div class="toc-detail">${tocDetail}</div></section>`);
for (const p of parts) {
  body.push(`<section class="part-page"><div class="part-band"><div class="part-label">${p.appendix ? 'Back matter' : p.label}</div><h1 class="part-title" id="${p.id}">${esc(p.title)}</h1></div>
    <div class="part-list"><div class="part-list-h">In this part</div>${p.chapters.map((c) => `<div class="pl-item"><span class="n">${c.appendix ? c.num : c.num}</span><span class="t">${esc(c.title)}</span></div>`).join('')}</div></section>`);
  for (const c of p.chapters) {
    body.push(`<section class="chapter${c.appendix ? ' appendix' : ''}" data-ch="${c.num}">
      <header class="chapter-head"><div class="chapter-label">${c.label}</div><h1 class="chapter-title" id="${c.id}">${esc(c.title)}</h1>
      <div class="chapter-part">${p.appendix ? 'Appendices' : `${p.label} · ${esc(p.title)}`}</div></header>
      ${c.missing ? '<p class="missing">[Chapter source not written yet]</p>' : htmlChapters.get(c.num)}</section>`);
  }
}
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(BOOK.title)}</title>
<style>${CSS}</style><script src="${pathToFileURL(path.join(TOOLS, 'vendor/mermaid.min.js')).href}"></script><script>mermaid.initialize({ startOnLoad: false });</script></head>
<body>${body.join('\n')}</body></html>`;
const htmlPath = path.join(BUILD, 'book.html');
fs.writeFileSync(htmlPath, html);
console.log(`chapters: ${chapters.length}  words: ${words.toLocaleString()}  diagrams: ${diagramCount}  html: ${(html.length / 1e6).toFixed(1)} MB`);
if (HTML_ONLY) process.exit(0);

// ---------------------------------------------------------------- print
const t0 = Date.now();
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 60 * 60 * 1000, args: ['--allow-file-access-from-files'] });
const page = await browser.newPage();
page.on('pageerror', (e) => warn('page error:', e.message));
await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load', timeout: 0 });
const diag = await page.evaluate(async () => {
  await document.fonts.ready;
  const mermaid = window.mermaid;
  mermaid.initialize({
    startOnLoad: false, theme: 'base', securityLevel: 'loose',
    fontFamily: '"Avenir Next", "Helvetica Neue", Arial, sans-serif',
    flowchart: { htmlLabels: true, useMaxWidth: true, curve: 'basis', padding: 10 },
    sequence: { useMaxWidth: true, mirrorActors: false }, er: { useMaxWidth: true }, state: { useMaxWidth: true },
    themeVariables: {
      fontSize: '13px', primaryColor: '#E8F0FB', primaryTextColor: '#13263f', primaryBorderColor: '#2f6db5',
      secondaryColor: '#EAF6F0', secondaryBorderColor: '#2E7D4F', secondaryTextColor: '#13263f',
      tertiaryColor: '#FFF6E5', tertiaryBorderColor: '#C98A12', tertiaryTextColor: '#13263f',
      lineColor: '#4a5a6c', textColor: '#13263f', clusterBkg: '#F5F8FC', clusterBorder: '#9fb3c8',
      noteBkgColor: '#FFF8E1', noteBorderColor: '#E0B03A', actorBkg: '#E8F0FB', actorBorder: '#2f6db5',
      signalColor: '#13263f', signalTextColor: '#13263f', edgeLabelBackground: '#ffffff',
    },
  });
  const errors = [];
  const nodes = [...document.querySelectorAll('pre.mmd')];
  for (const n of nodes) {
    const src = n.textContent;
    try { await mermaid.parse(src); }
    catch (e) {
      const ch = n.closest('section.chapter')?.dataset.ch;
      errors.push({ ch, msg: String(e.message || e).slice(0, 300), head: src.slice(0, 120) });
      n.outerHTML = `<pre class="code mermaid-error">Diagram failed to render</pre>`;
    }
  }
  const ok = [...document.querySelectorAll('pre.mmd')];
  for (let i = 0; i < ok.length; i += 20) await mermaid.run({ nodes: ok.slice(i, i + 20), suppressErrors: true });
  const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => ({ id: h.id, tag: h.tagName, text: h.textContent.trim() }));
  return { errors, count: nodes.length, headings };
});
console.log(`diagrams rendered: ${diag.count - diag.errors.length}/${diag.count} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
for (const e of diag.errors) warn(`mermaid error in chapter ${e.ch}: ${e.msg}\n   ${e.head.replace(/\n/g, ' | ')}`);

const pdfOpts = { printBackground: true, preferCSSPageSize: true, outline: true, tagged: true, timeout: 0 };
const outlineOf = (pdf) => JSON.parse(execFileSync('python3', [path.join(TOOLS, 'pdftool.py'), 'outline', pdf], { maxBuffer: 64 * 1024 * 1024 }).toString());
function pagesById(info) {
  const norm = (s) => s.replace(/[^A-Za-z0-9]+/g, '').toLowerCase();
  if (info.outline.length !== diag.headings.length) throw new Error(`outline has ${info.outline.length} entries, DOM has ${diag.headings.length} headings`);
  const map = {};
  diag.headings.forEach((h, i) => {
    const o = info.outline[i];
    if (!norm(o.title).includes(norm(h.text).slice(0, 8))) warn(`outline mismatch at ${i}: "${o.title}" vs "${h.text}"`);
    map[h.id] = o.page;
  });
  return map;
}
const roman = (n) => { const r = [['m', 1000], ['cm', 900], ['d', 500], ['cd', 400], ['c', 100], ['xc', 90], ['l', 50], ['xl', 40], ['x', 10], ['ix', 9], ['v', 5], ['iv', 4], ['i', 1]]; let s = ''; for (const [k, v] of r) while (n >= v) { s += k; n -= v; } return s; };
const labelsFrom = (start) => (p) => (p >= start ? String(p - start + 1) : p === 0 ? '' : roman(p));
// The contents pages print the page numbers of a previous layout. Chrome's first print layout
// can differ from later ones, so lay out again until no heading moves; the last layout is used.
const MAX_PASSES = 5;
let passNo = 1;
let pass2 = path.join(BUILD, 'pass1.pdf');
await page.pdf({ ...pdfOpts, path: pass2 });
let info2 = outlineOf(pass2);
let pg2 = pagesById(info2);
let mainStart = pg2[parts[0].id];
for (;;) {
  const printed = pg2;
  const labelOfPrinted = labelsFrom(mainStart);
  await page.evaluate((labels) => {
    for (const el of document.querySelectorAll('.pg[data-for]')) el.textContent = labels[el.dataset.for] ?? '';
  }, Object.fromEntries(Object.entries(printed).map(([id, p]) => [id, labelOfPrinted(p)])));
  passNo += 1;
  pass2 = path.join(BUILD, `pass${passNo}.pdf`);
  await page.pdf({ ...pdfOpts, path: pass2 });
  info2 = outlineOf(pass2);
  pg2 = pagesById(info2);
  const moved = Object.keys(printed).filter((id) => printed[id] !== pg2[id]);
  const startMoved = pg2[parts[0].id] !== mainStart;
  if (!moved.length && !startMoved) break;
  mainStart = pg2[parts[0].id];
  if (passNo >= MAX_PASSES) {
    warn(`${moved.length} headings still moving after ${passNo} passes (e.g. ${moved.slice(0, 3).join(', ')}): contents page numbers may be wrong`);
    break;
  }
  console.log(`pass ${passNo}: ${moved.length} headings moved; laying out again`);
}
const labelOf = labelsFrom(mainStart);
const N = info2.pages;
console.log(`pages: ${N} (main matter starts at physical page ${mainStart + 1}) (${((Date.now() - t0) / 1000).toFixed(0)} s)`);

// ---------------------------------------------------------------- running heads, bookmarks, labels
const partStart = new Set(parts.map((p) => pg2[p.id]));
const chapterStarts = chapters.map((c) => ({ c, page: pg2[c.id] })).filter((x) => x.page != null).sort((a, b) => a.page - b.page);
const overlayPages = []; const stamp = [];
for (let p = 0; p < N; p++) {
  let hd = null, ft = null;
  if (p === 0 || partStart.has(p)) { /* cover and part pages: clean */ }
  else if (p < mainStart) ft = labelOf(p);
  else {
    ft = labelOf(p);
    const cur = chapterStarts.filter((x) => x.page <= p).at(-1);
    if (cur && cur.page !== p) hd = { l: `${cur.c.label} · ${cur.c.title}`, r: cur.c.part.appendix ? 'Appendices' : `${cur.c.part.label} · ${cur.c.part.title}` };
  }
  overlayPages.push(`<div class="pg">${hd ? `<div class="hd"><span class="l">${esc(hd.l)}</span><span class="r">${esc(hd.r)}</span></div>` : ''}${ft ? `<div class="ft">${ft}</div>` : ''}</div>`);
  if (hd || ft) stamp.push(p);
}
const ov = await browser.newPage();
await ov.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${OVERLAY_CSS}</style></head><body>${overlayPages.join('')}</body></html>`, { waitUntil: 'load' });
const overlayPdf = path.join(BUILD, 'overlay.pdf');
await ov.evaluate(() => document.fonts.ready);
await ov.pdf({ path: overlayPdf, printBackground: false, preferCSSPageSize: true, timeout: 0 });
await browser.close();

const bookmarks = [];
for (const f of frontParts) bookmarks.push({ key: f.id, title: f.data.title || 'About This Handbook', page: pg2[f.id] });
bookmarks.push({ key: 'toc-glance', title: 'Contents at a Glance', page: pg2['toc-glance'] });
bookmarks.push({ key: 'toc-detail', title: 'Detailed Contents', page: pg2['toc-detail'] });
for (const p of parts) {
  bookmarks.push({ key: p.id, title: p.appendix ? 'Appendices' : `${p.label} · ${p.title}`, page: pg2[p.id] });
  for (const c of p.chapters) {
    if (pg2[c.id] == null) continue;
    bookmarks.push({ key: c.id, parent: p.id, title: `${c.appendix ? 'Appendix ' : ''}${c.num} ${c.title}`, page: pg2[c.id] });
    for (const s of c.sections) if (pg2[s.id] != null) bookmarks.push({ key: s.id, parent: c.id, title: `${s.label ? s.label + ' ' : ''}${stripTags(marked.parseInline(s.text))}`, page: pg2[s.id] });
  }
}
const spec = {
  stamp, bookmarks, keepTags: KEEP_TAGS,
  labels: [
    { from: 0, to: 0, prefix: 'Cover' },
    ...(mainStart > 1 ? [{ from: 1, to: mainStart - 1, style: '/r', start: 1 }] : []),
    { from: mainStart, to: N - 1, style: '/D', start: 1 },
  ],
  metadata: {
    '/Title': BOOK.title,
    '/Subject': 'A textbook-style learning resource for full stack development: frontend, backend, databases, APIs, testing, DevOps, cloud, security, system design, enterprise manufacturing software and AI integration, with exercises, solutions and projects.',
    '/Keywords': 'full stack, JavaScript, TypeScript, React, Angular, Node.js, NestJS, Spring Boot, ASP.NET Core, SQL, PostgreSQL, MongoDB, Redis, REST, OAuth 2.0, OpenID Connect, Docker, Kubernetes, CI/CD, AWS, OWASP, system design, ERP, MES, IIoT, RAG',
    '/Creator': 'Markdown, marked, highlight.js, Mermaid, Google Chrome, pypdf',
  },
};
const specPath = path.join(BUILD, 'finalize.json');
fs.writeFileSync(specPath, JSON.stringify(spec));
const outPdf = path.join(ROOT, ONLY.size ? 'build/partial.pdf' : PDF_NAME);
execFileSync('python3', [path.join(TOOLS, 'pdftool.py'), 'finalize', pass2, overlayPdf, specPath, outPdf], { stdio: 'inherit' });
console.log(`done: ${outPdf} (${(fs.statSync(outPdf).size / 1e6).toFixed(1)} MB, ${N} pages, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
