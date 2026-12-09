// Review window: the session's changed files with their zone and level, the factory check results, a Monaco side-by-side diff, and the button that opens a draft pull request once every check passes.
import { useEffect, useRef, useState } from "react";
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/basic-languages/monaco.contribution";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import type { DeskEvent, FileChange, SessionView } from "./state.ts";
import { Window } from "./windows.tsx";

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };

monaco.editor.defineTheme("factory", {
  base: "vs",
  inherit: true,
  rules: [],
  colors: {
    "editor.background": "#FFFFFF",
    "diffEditor.insertedTextBackground": "#D9E8A880",
    "diffEditor.removedTextBackground": "#A8322A33",
    "editorLineNumber.foreground": "#8A877D",
  },
});

const LETTER: Record<FileChange["status"], string> = { added: "A", modified: "M", deleted: "D" };

function Diff(props: { file?: FileChange }) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  useEffect(() => {
    if (!host.current) return;
    editor.current = monaco.editor.createDiffEditor(host.current, {
      readOnly: true,
      automaticLayout: true,
      theme: "factory",
      fontFamily: "VT323, monospace",
      fontSize: 17,
      renderSideBySide: true,
      minimap: { enabled: false },
    });
    return () => {
      editor.current?.dispose();
      editor.current = null;
    };
  }, []);
  useEffect(() => {
    const e = editor.current;
    if (!e || !props.file) return;
    const uri = (side: string) => monaco.Uri.parse(`desk:/${side}/${props.file!.path}`);
    const language = (props.file.path.split(".").pop() ?? "").replace(/^ts$|^tsx$/, "typescript").replace(/^md$/, "markdown").replace(/^yml$/, "yaml");
    const original = monaco.editor.createModel(props.file.oldText, language, uri(`a${Date.now()}`));
    const modified = monaco.editor.createModel(props.file.newText, language, uri(`b${Date.now()}`));
    e.setModel({ original, modified });
    return () => {
      if (editor.current === e) e.setModel(null);
      original.dispose();
      modified.dispose();
    };
  }, [props.file]);
  return <div className="diff" ref={host} />;
}

export function ReviewWindow(props: { session: SessionView; send: (e: DeskEvent) => void }) {
  const s = props.session;
  const [selected, select] = useState(0);
  const files = s.files ?? [];
  const checksPass = s.checks?.ok === true;
  const allCommitted = files.length > 0 && files.every((f) => f.committed);
  const ask = (type: string) => props.send({ type, session: s.id });
  useEffect(() => {
    props.send({ type: "review.get", session: s.id });
  }, [s.id, s.status, s.checks]);
  return (
    <Window title={`Diff and checks · ${s.branch}`} className="agent review">
      <div className="review__top">
        <ul className="list review__files" aria-label="Changed files">
          {files.length === 0 && <li>No changes yet</li>}
          {files.map((f, i) => (
            <li key={f.path}>
              <button type="button" aria-current={i === selected} onClick={() => select(i)}>
                {LETTER[f.status]} {f.path} <span className="badge">{f.zone}:{f.level}</span>
                {!f.committed && <span className="warn"> uncommitted</span>}
              </button>
            </li>
          ))}
        </ul>
        <ul className="list review__checks" aria-label="Factory checks">
          {!s.checks && <li>Checks run after each agent turn</li>}
          {s.checks?.results.map((r) => (
            <li key={r.name} className={r.ok ? "ok" : "error"}>
              {r.ok ? "✓" : "✗"} {r.name}
              {r.details.map((d) => (
                <div key={d} className="review__detail">
                  {d}
                </div>
              ))}
            </li>
          ))}
        </ul>
      </div>
      <Diff file={files[selected]} />
      <div className="agent__controls">
        <button className="button" type="button" onClick={() => ask("review.get")}>
          Refresh
        </button>
        <button className="button" type="button" onClick={() => ask("checks.run")}>
          Run checks
        </button>
        <span className="label review__hint">
          {s.prUrl ? (
            <a href={s.prUrl} target="_blank" rel="noreferrer">
              Draft PR opened
            </a>
          ) : !allCommitted ? (
            "The agent must commit its changes first"
          ) : !checksPass ? (
            "Every check must pass first"
          ) : (
            "Ready for a draft PR"
          )}
        </span>
        <button className="button" type="button" onClick={() => ask("pr.open")} disabled={!checksPass || !allCommitted || Boolean(s.prUrl)}>
          Open draft PR
        </button>
      </div>
    </Window>
  );
}
