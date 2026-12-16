// Welcome window page: plain HTML for a data: URL, with no script. It says what a factory repo is and offers Set up a new factory
// (welcome:setup), Open a factory repo (welcome:open), the setup guide and Quit (welcome:quit); a note, such as "not a factory repo", shows as an alert. No Electron here, so unit tests can render it.
export const GUIDE = "https://github.com/lauPhilip/au-btech-agentic-software-factory/blob/main/docs/getting-started-windows.md";
export const NOT_A_REPO = "That folder has no factory/ folder, so it is not a factory repo. Pick the top folder of a repo set up with the template.";

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function welcomeHtml(logo: string, note = ""): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Welcome to Factory Wizard</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
body{margin:0;background:#4E6E46;font:15px/1.5 system-ui,sans-serif;color:#2B2B28;display:grid;place-items:center;min-height:100vh}
main{width:min(560px,92vw);background:#D6D3C8;padding:3px;box-shadow:inset -1px -1px 0 #2B2B28,inset 1px 1px 0 #fff,inset -2px -2px 0 #8A877D,inset 2px 2px 0 #ECE9DF}
h1{margin:0;background:#3F5F3A;color:#D9E8A8;font-size:15px;padding:4px 8px;display:flex;gap:8px;align-items:center}
h1 img{width:20px;height:20px;image-rendering:pixelated}
section{padding:14px 18px}p{margin:0 0 10px}
.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
a{color:#2B2B28;text-decoration:none;background:#D6D3C8;padding:6px 12px;box-shadow:inset -1px -1px 0 #2B2B28,inset 1px 1px 0 #fff,inset -2px -2px 0 #8A877D,inset 2px 2px 0 #ECE9DF}
a:focus-visible{outline:2px dotted #1B2A1E;outline-offset:2px}
a.main{font-weight:600}
.note{background:#F3E3B5;padding:8px 10px;margin-top:12px}
</style></head><body><main aria-labelledby="title">
<h1 id="title"><img src="${logo}" alt="">Welcome to Factory Wizard</h1>
<section>
<p>Factory Wizard runs coding agents on your code, under your company's rules. A person approves every plan and every change.</p>
<p>It works on a <b>factory repo</b>: your repository with the template's <code>factory/</code> folder and rules added.</p>
<p>No factory repo yet? Set one up here in a few minutes: pick your repo, answer three questions, and the Wizard does the rest.</p>
${note ? `<p class="note" role="alert">${esc(note)}</p>` : ""}
<div class="row">
<a class="main" href="welcome:setup">Set up a new factory</a>
<a href="welcome:open">Open a factory repo</a>
<a href="${GUIDE}" target="_blank" rel="noreferrer">Set up in a terminal</a>
<a href="welcome:quit">Quit</a>
</div>
</section></main></body></html>`;
}
