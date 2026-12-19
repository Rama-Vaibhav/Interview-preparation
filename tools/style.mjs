// Print stylesheet, running-head overlay stylesheet and the cover page.
const SERIF = 'Charter, "Bitstream Charter", "Iowan Old Style", Georgia, serif';
const SANS = '"Avenir Next", "Helvetica Neue", Helvetica, Arial, sans-serif';
const MONO = 'Menlo, "SF Mono", Consolas, monospace';
const INK = '#1b2129', NAVY = '#0f2a47', BLUE = '#1d5fa8', MUTED = '#6b7785', RULE = '#d5dde6';

export const CSS = `
@page { size: A4; margin: 21mm 19mm 21mm 21mm; }
@page cover { margin: 0; }
@page part { margin: 0; }
html { font-size: 10pt; }
body { margin: 0; font-family: ${SERIF}; color: ${INK}; line-height: 1.5; -webkit-print-color-adjust: exact; print-color-adjust: exact;
  hyphens: auto; font-kerning: normal; text-rendering: optimizeLegibility; }
a { color: ${BLUE}; text-decoration: none; }
p { margin: 0 0 0.62em; text-align: justify; orphans: 3; widows: 3; }
td p, th p, li p, blockquote p { text-align: left; }
strong { font-weight: 700; color: #111820; }
ul, ol { margin: 0.3em 0 0.85em; padding-left: 1.45em; }
li { margin: 0.16em 0; }
li > ul, li > ol { margin: 0.15em 0 0.25em; }
hr { display: none; }
img { max-width: 100%; }
sup, sub { line-height: 0; }

/* headings */
h1, h2, h3, h4, h5, h6 { font-family: ${SANS}; color: ${NAVY}; break-after: avoid; page-break-after: avoid; line-height: 1.25; }
h2 { font-size: 15pt; font-weight: 600; margin: 1.55em 0 0.55em; padding-top: 0.45em; border-top: 0.6pt solid ${RULE}; }
h2 .num { color: ${BLUE}; font-weight: 700; margin-right: 0.5em; font-variant-numeric: lining-nums; }
.chapter-head + h2, .chapter-head + p + h2 { border-top: 0; }
h3 { font-size: 12pt; font-weight: 600; margin: 1.3em 0 0.4em; color: #17375e; }
h4 { font-size: 10.5pt; font-weight: 600; margin: 1.1em 0 0.3em; color: #17375e; }
h5, h6 { font-size: 10pt; font-weight: 600; margin: 1em 0 0.3em; }
h2 + h3 { margin-top: 0.6em; }

/* priority badges and tags */
.pri { display: inline-block; font-family: ${SANS}; font-size: 0.56em; font-weight: 700; letter-spacing: 0.06em; color: #fff;
  padding: 0.16em 0.55em 0.1em; border-radius: 1em; vertical-align: 0.3em; margin-left: 0.45em; line-height: 1.3; }
.pri + .pri { margin-left: 0.2em; }
.pri.p1 { background: #b8322a; } .pri.p2 { background: #c98a12; } .pri.p3 { background: #5d7ca6; }
p .pri, li .pri, td .pri { font-size: 0.68em; vertical-align: 0.12em; margin-left: 0.2em; }
.tag { display: inline-block; font-family: ${SANS}; font-size: 0.66em; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase;
  padding: 0.05em 0.45em; border-radius: 0.3em; vertical-align: 0.12em; margin-right: 0.2em; }
.tag.hot { color: #a33a1c; border: 0.7pt solid #d98b6a; background: #fdf1ec; }
.tag.tricky { color: #6b4c9a; border: 0.7pt solid #b29ad6; background: #f6f1fc; }
.sym { font-family: "Apple Symbols", "Menlo", sans-serif; font-weight: 700; }
.sym.ok { color: #2e7d4f; } .sym.no { color: #b8322a; }
.sym.warn { display: inline-block; font-family: ${SANS}; font-size: 0.72em; color: #fff; background: #c0392b; border-radius: 50%;
  width: 1.25em; height: 1.25em; line-height: 1.3em; text-align: center; vertical-align: 0.1em; }

/* code */
code { font-family: ${MONO}; hyphens: manual; font-size: 0.82em; background: #f0f3f7; padding: 0.06em 0.28em; border-radius: 2pt; overflow-wrap: anywhere; }
pre.code { position: relative; font-family: ${MONO}; font-size: 7.7pt; line-height: 1.45; background: #f7f9fb; border: 0.5pt solid #dbe2ea;
  border-left: 2.4pt solid ${BLUE}; border-radius: 2.5pt; padding: 6.5pt 9pt; margin: 0.55em 0 0.95em; white-space: pre-wrap;
  overflow-wrap: anywhere; word-break: break-word; }
pre.code.keep { break-inside: avoid; }
pre.code code { background: none; padding: 0; font-size: inherit; border-radius: 0; }
.code-lang { position: absolute; top: 0; right: 0; font-family: ${SANS}; font-size: 6.2pt; letter-spacing: 0.08em; text-transform: uppercase;
  color: #8191a3; background: #eef2f6; padding: 1pt 5pt; border-bottom-left-radius: 2.5pt; }
.mermaid-error { border-left-color: #c0392b; color: #c0392b; }
.hljs-comment, .hljs-quote { color: #6a737d; font-style: italic; }
.hljs-keyword, .hljs-selector-tag, .hljs-literal, .hljs-doctag, .hljs-meta .hljs-keyword { color: #c2185b; }
.hljs-string, .hljs-regexp, .hljs-addition, .hljs-meta .hljs-string { color: #0b6e4f; }
.hljs-number, .hljs-attr, .hljs-variable.constant_, .hljs-symbol, .hljs-bullet { color: #1259a8; }
.hljs-title, .hljs-title.function_, .hljs-section { color: #6f42c1; }
.hljs-title.class_, .hljs-type, .hljs-built_in { color: #a0522d; }
.hljs-attribute, .hljs-name, .hljs-tag { color: #22863a; }
.hljs-variable, .hljs-template-variable, .hljs-params { color: #24292e; }
.hljs-meta { color: #735c0f; } .hljs-deletion { color: #b31d28; background: #ffeef0; }
.hljs-emphasis { font-style: italic; } .hljs-strong { font-weight: 700; }

/* tables */
table { width: 100%; border-collapse: collapse; margin: 0.6em 0 1.05em; font-size: 8.5pt; line-height: 1.38; break-inside: auto; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th { background: ${NAVY}; color: #fff; font-family: ${SANS}; font-weight: 600; text-align: left; padding: 4pt 5.5pt; vertical-align: bottom; }
th code { background: rgba(255,255,255,0.16); color: #fff; }
td { border-bottom: 0.5pt solid #dfe5ec; padding: 3.6pt 5.5pt; vertical-align: top; overflow-wrap: break-word; }
tbody tr:nth-child(even) td { background: #f6f8fb; }
td code { font-size: 0.86em; overflow-wrap: anywhere; }
table.cols-2 td:first-child { width: 30%; }

/* callouts */
blockquote { margin: 0.75em 0 1em; padding: 6.5pt 11pt 2.5pt; background: #f4f6f9; border-left: 3pt solid #8a99a8; border-radius: 0 3pt 3pt 0; break-inside: avoid; }
blockquote > :last-child { margin-bottom: 0.45em; }
blockquote p { margin-bottom: 0.4em; }
blockquote.c-goal { background: #eef3fa; border-left-color: ${NAVY}; font-size: 0.98em; }
blockquote.c-analogy { background: #eef5fc; border-left-color: #2f6db5; }
blockquote.c-enterprise { background: #edf7f1; border-left-color: #2e7d4f; }
blockquote.c-mistake { background: #fdf1f0; border-left-color: #c0392b; }
blockquote.c-pro { background: #f5f1fa; border-left-color: #6b4c9a; }
blockquote.c-failure { background: #fff4e6; border-left-color: #d9822b; }
blockquote.c-caution { background: #fff8e6; border-left-color: #c98a12; }
blockquote.c-security { background: #f1f4f8; border-left-color: #34495e; }
blockquote.c-try { background: #eefaf7; border-left-color: #12846c; }
blockquote.c-solution { background: #f3f7fb; border-left-color: ${BLUE}; }
blockquote.c-discuss { background: #f7f5ee; border-left-color: #8a7a3a; }
blockquote.c-note { background: #f4f6f9; border-left-color: #6b7785; }
.answer { border: 0.6pt solid #cfd8e3; border-radius: 3pt; padding: 6pt 10pt 1pt; margin: 0.45em 0 1.1em; background: #fbfcfd; }
.answer-label { font-family: ${SANS}; font-size: 7.6pt; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; color: #2e7d4f; margin-bottom: 3pt; }

/* diagrams */
.diagram { margin: 0.7em 0 1.1em; text-align: center; break-inside: avoid; }
.diagram p { text-align: center !important; margin: 0 !important; hyphens: none !important; orphans: 1; widows: 1; }
.diagram span, .diagram div { hyphens: none; }
pre.mmd { margin: 0; background: none; border: 0; padding: 0; white-space: normal; font-family: ${SANS}; }
.diagram svg { max-height: 228mm; height: auto; }

/* chapters */
.chapter { break-before: page; }
.chapter-head { margin: 6mm 0 9mm; padding-bottom: 5mm; border-bottom: 2pt solid ${NAVY}; }
.chapter-label { font-family: ${SANS}; font-size: 9.5pt; font-weight: 600; letter-spacing: 0.16em; text-transform: uppercase; color: ${BLUE}; }
h1.chapter-title { font-size: 25pt; font-weight: 700; margin: 2.5mm 0 2.5mm; line-height: 1.12; letter-spacing: -0.01em; }
.chapter-part { font-family: ${SANS}; font-size: 8.5pt; color: ${MUTED}; letter-spacing: 0.04em; }
.missing { color: #c0392b; font-family: ${SANS}; }

/* front matter */
.front { break-before: page; }
h1.front-title { font-size: 24pt; font-weight: 700; margin: 6mm 0 7mm; padding-bottom: 4mm; border-bottom: 2pt solid ${NAVY}; }

/* contents */
.toc a { color: ${INK}; display: flex; align-items: baseline; }
.toc .t { flex: 0 1 auto; } .toc .dots { flex: 1 1 auto; border-bottom: 0.7pt dotted #a7b1bc; margin: 0 4pt; min-width: 8pt; transform: translateY(-2.6pt); }
.toc .pg { flex: 0 0 auto; width: 2.4em; text-align: right; font-variant-numeric: tabular-nums lining-nums; font-family: ${SANS}; font-size: 0.95em; }
.toc .n { flex: 0 0 auto; font-family: ${SANS}; font-variant-numeric: tabular-nums lining-nums; color: ${BLUE}; font-weight: 600; }
.tg-part { margin: 3.2mm 0 1mm; font-family: ${SANS}; font-weight: 700; font-size: 10.5pt; break-after: avoid; }
.tg-part a { color: ${NAVY}; }
.tg-ch { font-size: 9.8pt; margin: 0.6mm 0 0.6mm 4mm; } .tg-ch .n { width: 2.1em; }
.td-part { margin: 4.5mm 0 1.2mm; font-family: ${SANS}; font-weight: 700; font-size: 9pt; letter-spacing: 0.12em; text-transform: uppercase; color: ${BLUE}; break-after: avoid; }
.td-ch { font-family: ${SANS}; font-weight: 600; font-size: 9.6pt; margin: 2.2mm 0 0.6mm; break-after: avoid; }
.td-ch .n { width: 2.1em; color: ${NAVY}; }
.td-sec { font-size: 8.7pt; margin: 0.25mm 0 0.25mm 2.1em; line-height: 1.32; }
.td-sec .n { width: 3.1em; font-weight: 500; font-size: 0.95em; }
.td-sec.nonum { margin-left: 2.1em; } .td-sec.nonum .n { width: 0; }

/* part pages */
.part-page { page: part; break-before: page; break-after: page; height: 296mm; position: relative; overflow: hidden; }
.part-band { background: ${NAVY}; color: #fff; padding: 62mm 24mm 18mm 26mm; position: relative; }
.part-band::after { content: ""; position: absolute; left: 26mm; bottom: 0; width: 38mm; height: 2.2mm; background: #f2b134; }
.part-label { font-family: ${SANS}; font-size: 11pt; letter-spacing: 0.22em; text-transform: uppercase; color: #9cc0ea; font-weight: 600; }
h1.part-title { color: #fff; font-size: 31pt; margin: 4mm 0 0; font-weight: 700; line-height: 1.1; }
.part-list { padding: 14mm 24mm 0 26mm; font-family: ${SANS}; }
.part-list-h { font-size: 8.5pt; letter-spacing: 0.18em; text-transform: uppercase; color: ${MUTED}; margin-bottom: 5mm; font-weight: 600; }
.pl-item { display: flex; font-size: 12pt; margin: 0 0 3.2mm; color: ${INK}; }
.pl-item .n { width: 2.4em; color: ${BLUE}; font-weight: 700; }

/* cover */
.cover { page: cover; height: 296mm; position: relative; overflow: hidden; background: #0b1d33; color: #fff; font-family: ${SANS}; break-after: page; }
.cover svg.art { position: absolute; right: -12mm; top: 40mm; width: 150mm; }
.cover .kicker { position: absolute; left: 22mm; top: 26mm; font-size: 9pt; letter-spacing: 0.28em; text-transform: uppercase; color: #9cc0ea; font-weight: 600; }
.cover .title { position: absolute; left: 22mm; right: 22mm; top: 168mm; font-size: 37pt; font-weight: 700; line-height: 1.06; letter-spacing: -0.015em; }
.cover .subtitle { position: absolute; left: 22mm; top: 213mm; font-size: 20pt; font-weight: 500; color: #f2b134; }
.cover .rule { position: absolute; left: 22mm; top: 229mm; width: 40mm; height: 1.6mm; background: #f2b134; }
.cover .desc { position: absolute; left: 22mm; right: 30mm; top: 238mm; font-size: 10.5pt; line-height: 1.55; color: #c9d6e6; font-family: ${SERIF}; }
.cover .foot { position: absolute; left: 22mm; right: 22mm; bottom: 16mm; font-size: 8.5pt; letter-spacing: 0.14em; text-transform: uppercase; color: #7f97b3; display: flex; justify-content: space-between; }
`;

export const OVERLAY_CSS = `
@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; }
.pg { width: 210mm; height: 297mm; position: relative; break-after: page; overflow: hidden; font-family: ${SANS}; }
.pg:last-child { break-after: auto; }
.hd { position: absolute; left: 21mm; right: 19mm; top: 10.5mm; display: flex; justify-content: space-between; align-items: baseline;
  font-size: 7.3pt; letter-spacing: 0.05em; color: ${MUTED}; border-bottom: 0.45pt solid #c9d2dc; padding-bottom: 1.6mm; }
.hd .l { max-width: 62%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #45556a; font-weight: 600; }
.hd .r { max-width: 36%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: right; }
.ft { position: absolute; left: 0; right: 0; bottom: 10mm; text-align: center; font-size: 8.5pt; color: #45556a; letter-spacing: 0.06em; font-variant-numeric: lining-nums; }
`;

// Cover: an isometric stack of four layers (interface, services, data, platform).
export function coverHtml(book) {
  const layers = [
    { y: 420, top: '#E4572E', side: '#9e3517', label: 'Platform' },
    { y: 330, top: '#F2B134', side: '#a87616', label: 'Data' },
    { y: 240, top: '#1FA187', side: '#127060', label: 'Services' },
    { y: 150, top: '#3B82E0', side: '#1f4f94', label: 'Interface' },
  ];
  const plate = ({ y, top, side, label }) => {
    const cx = 300, w = 200, h = 100, t = 22;
    return `<polygon points="${cx - w},${y} ${cx},${y + h} ${cx},${y + h + t} ${cx - w},${y + t}" fill="${side}"/>
      <polygon points="${cx},${y + h} ${cx + w},${y} ${cx + w},${y + t} ${cx},${y + h + t}" fill="${side}" opacity="0.8"/>
      <polygon points="${cx - w},${y} ${cx},${y - h} ${cx + w},${y} ${cx},${y + h}" fill="${top}"/>
      <polygon points="${cx - w},${y} ${cx},${y - h} ${cx + w},${y} ${cx},${y + h}" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="1.2"/>
      <text x="${cx + w + 26}" y="${y + 6}" fill="#c9d6e6" font-size="17" font-family="Avenir Next" letter-spacing="3">${label.toUpperCase()}</text>
      <line x1="${cx + w + 4}" y1="${y}" x2="${cx + w + 20}" y2="${y}" stroke="#c9d6e6" stroke-opacity="0.6"/>`;
  };
  const grid = Array.from({ length: 14 }, (_, i) => `<line x1="${-100 + i * 60}" y1="0" x2="${400 + i * 60}" y2="760" stroke="#ffffff" stroke-opacity="0.05"/>`).join('');
  return `<section class="cover">
  <svg class="art" viewBox="0 0 760 640" xmlns="http://www.w3.org/2000/svg">${grid}
    <line x1="300" y1="60" x2="300" y2="560" stroke="#9cc0ea" stroke-opacity="0.35" stroke-dasharray="4 6"/>
    ${layers.map(plate).join('')}
  </svg>
  <div class="kicker">Industry Readiness Handbook · First Edition</div>
  <div class="title">Complete Full Stack<br>Development</div>
  <div class="subtitle">Industry Readiness Handbook</div>
  <div class="rule"></div>
  <div class="desc">A textbook for new full stack developers in enterprise and industrial software: JavaScript and TypeScript, React and Angular, Node.js, Spring Boot and ASP.NET Core, SQL and NoSQL, APIs and security, testing, DevOps and cloud, system design, manufacturing systems and AI integration, with exercises, worked solutions and five guided projects.</div>
  <div class="foot"><span>Personal study edition</span><span>December 2026</span></div>
</section>`;
}
