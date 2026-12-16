// Step 3 of the setup page: the questions. The Copier questions come from the template's own copier.yml (setup.ts bundles it), so a new
// question there shows up here with its help text: a list of choices becomes a dropdown, anything else a text field. The owner starts as
// your GitHub handle from gh. Under them: the first project's name and one line about it, and the extra hosts the build needs, if any.
import { html, nothing, type TemplateResult } from "lit";
import { parse } from "yaml";

export interface Question {
  key: string;
  help: string;
  choices?: string[];
  default?: string;
}

export interface Answers {
  values: Record<string, string>;
  name: string;
  description: string;
  hosts: boolean;
}

export function questions(text: string): Question[] {
  const raw = (parse(text) ?? {}) as Record<string, { help?: string; choices?: string[]; default?: string } | undefined>;
  return Object.entries(raw)
    .filter(([key, q]) => !key.startsWith("_") && q && typeof q === "object")
    .map(([key, q]) => ({ key, help: q?.help ?? key, ...(q?.choices ? { choices: q.choices } : {}), ...(q?.default ? { default: q.default } : {}) }));
}

export function answersProblem(a: Answers, github: string | undefined, qs: Question[]): string | undefined {
  const missing = qs.find((q) => !(a.values[q.key] ?? q.default ?? "").trim());
  if (missing) return `Answer: ${missing.help}.`;
  if (a.values.owner !== undefined && !/^@[A-Za-z0-9-]+(\/[A-Za-z0-9._-]+)?$/.test(a.values.owner))
    return "The owner is a GitHub handle or team that starts with @.";
  if (!/^[a-z0-9-]+$/.test(a.name)) return "A project name uses small letters, digits and dashes only.";
  if (!a.description.trim()) return "Say in one line what the project is for.";
  if (!github) return "The repo has no GitHub remote, so the project has no repo to point to. Add one with git remote add origin, then pick the folder again.";
  return undefined;
}

export function questionsBody(a: Answers, hosts: string[], set: (a: Answers) => void, qs: Question[]): TemplateResult {
  const value = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
  const answer = (key: string) => (e: Event) => set({ ...a, values: { ...a.values, [key]: value(e) } });
  const field = (q: Question) =>
    q.choices
      ? html`<select class="field" aria-label=${q.key} @change=${answer(q.key)}>
          ${q.choices.map((c) => html`<option value=${c} ?selected=${(a.values[q.key] ?? q.default) === c}>${c}</option>`)}
        </select>`
      : html`<input class="field" aria-label=${q.key} .value=${a.values[q.key] ?? q.default ?? ""} @input=${answer(q.key)} />`;
  return html`<p>These go into the factory's files. You can change every one later.</p>
    ${qs.map((q) => html`<p class="setup-question"><label>${q.help}<br />${field(q)}</label></p>`)}
    <h3>First project</h3>
    <p class="setup-question"><label>Project name<br />
      <input class="field" aria-label="Project name" .value=${a.name} @input=${(e: Event) => set({ ...a, name: value(e) })} /></label></p>
    <p class="setup-question"><label>What is it for, in one line<br />
      <input class="field" aria-label="What the project is for" .value=${a.description} @input=${(e: Event) => set({ ...a, description: value(e) })} /></label></p>
    ${
      hosts.length
        ? html`<p><label><input type="checkbox" .checked=${a.hosts} @change=${(e: Event) => set({ ...a, hosts: (e.target as HTMLInputElement).checked })} />
            Your build fetches from ${hosts.join(", ")}. Let agents reach them.</label></p>`
        : nothing
    }`;
}
