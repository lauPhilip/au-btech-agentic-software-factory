// Monaco side-by-side diff for the review tab. Loaded on demand (dynamic import from review.ts), so the app starts without the editor,
// and only the languages a factory repo uses are bundled.
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/languages/definitions/typescript/register";
import "monaco-editor/languages/definitions/javascript/register";
import "monaco-editor/languages/definitions/markdown/register";
import "monaco-editor/languages/definitions/yaml/register";
import "monaco-editor/languages/definitions/scss/register";
import "monaco-editor/languages/definitions/css/register";
import "monaco-editor/languages/definitions/html/register";
import "monaco-editor/languages/definitions/python/register";
import "monaco-editor/languages/definitions/shell/register";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
monaco.editor.defineTheme("factory", {
  base: "vs",
  inherit: true,
  rules: [],
  colors: { "editor.background": "#FFFFFF", "diffEditor.insertedTextBackground": "#D9E8A880", "diffEditor.removedTextBackground": "#A8322A33", "editorLineNumber.foreground": "#8A877D" },
});

const LANGUAGE: Record<string, string> = {
  ts: "typescript", tsx: "typescript", js: "javascript", mjs: "javascript", md: "markdown", yml: "yaml", yaml: "yaml", json: "json",
  scss: "scss", css: "css", html: "html", py: "python", sh: "shell",
};

export interface Diff {
  show(path: string, oldText: string, newText: string): void;
  dispose(): void;
}

export function createDiff(host: HTMLElement): Diff {
  const editor = monaco.editor.createDiffEditor(host, { readOnly: true, automaticLayout: true, theme: "factory", fontFamily: "VT323, monospace", fontSize: 17, minimap: { enabled: false } });
  const drop = () => {
    const model = editor.getModel();
    model?.original.dispose();
    model?.modified.dispose();
  };
  return {
    show(path, oldText, newText) {
      const old = editor.getModel();
      const language = LANGUAGE[path.split(".").pop() ?? ""] ?? "plaintext";
      editor.setModel({ original: monaco.editor.createModel(oldText, language), modified: monaco.editor.createModel(newText, language) });
      old?.original.dispose();
      old?.modified.dispose();
    },
    dispose() {
      drop();
      editor.dispose();
    },
  };
}
