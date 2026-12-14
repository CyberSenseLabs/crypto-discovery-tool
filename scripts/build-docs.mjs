// Builds docs/*.pdf from docs/*.md. Run with: npm run docs:pdf
// Needs Playwright's Chromium: npx playwright install chromium-headless-shell
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";
import { chromium } from "@playwright/test";

const docsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docs");
const DOCUMENTS = ["solution-architecture", "user-manual"];

const CSS = `
  @page { size: A4; margin: 20mm 18mm 22mm; }
  * { box-sizing: border-box; }
  body { font: 10.5pt/1.5 system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #111a28; margin: 0; }
  h1 { font-size: 24pt; line-height: 1.15; margin: 0 0 4pt; letter-spacing: -0.01em; }
  h1 + p { font-size: 12pt; color: #4b5a70; margin: 0 0 14pt; }
  h2 { font-size: 15pt; margin: 22pt 0 6pt; padding-top: 10pt; border-top: 1px solid #c9d1dc; break-after: avoid; }
  h3 { font-size: 11.5pt; margin: 14pt 0 4pt; break-after: avoid; }
  p, ul, ol { margin: 0 0 8pt; }
  ul, ol { padding-left: 18pt; }
  li { margin-bottom: 2pt; break-inside: avoid; }
  p { orphans: 3; widows: 3; }
  table { width: 100%; border-collapse: collapse; margin: 6pt 0 12pt; font-size: 9.5pt; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th, td { text-align: left; vertical-align: top; padding: 4pt 6pt; border-bottom: 1px solid #dde3ea; }
  th { border-bottom: 1.5px solid #4b5a70; font-weight: 600; }
  th:empty { display: none; }
  code { font: 9pt ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: #f1f4f8; padding: 0.5pt 3pt; border-radius: 2pt; overflow-wrap: anywhere; }
  blockquote { margin: 8pt 0 12pt; padding: 8pt 12pt; border-left: 3pt solid #0a6f74; background: #f1f7f7; break-inside: avoid; }
  blockquote p:last-child { margin-bottom: 0; }
  figure { margin: 8pt 0 12pt; break-inside: avoid; }
  figure svg { width: 100%; height: auto; display: block; }
`;

function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function toHtml(name) {
  const markdown = await readFile(path.join(docsDir, `${name}.md`), "utf8");
  let body = await marked.parse(markdown, { gfm: true });
  // Inline local SVG images so the PDF needs no file access.
  const images = [...body.matchAll(/<p><img src="([^"]+\.svg)" alt="([^"]*)"[^>]*><\/p>/g)];
  for (const [tag, src] of images) {
    const svg = await readFile(path.join(docsDir, src), "utf8");
    body = body.replace(tag, `<figure>${svg}</figure>`);
  }
  const title = /^# (.+)$/m.exec(markdown)?.[1] ?? name;
  return `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
}

const browser = await chromium.launch();
try {
  for (const name of DOCUMENTS) {
    const html = await toHtml(name);
    const title = /<title>(.*?)<\/title>/.exec(html)[1];
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const footer = (inner) =>
      `<div style="width:100%;padding:0 18mm;font:8pt system-ui,sans-serif;color:#4b5a70;display:flex;justify-content:space-between">${inner}</div>`;
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: footer(
        `<span>${title}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>`,
      ),
    });
    await writeFile(path.join(docsDir, `${name}.pdf`), pdf);
    await page.close();
    console.log(`docs/${name}.pdf`);
  }
} finally {
  await browser.close();
}
