// ESLint rule for rules/code.md: comments only in the header at the top of a file, so the editor flags what `factory check files` blocks in CI.
// A comment after the first line of code is reported, on its own line or at the end of a line. ESLint and TypeScript directives are allowed.
// Plain TypeScript with no imports, so eslint.config.js can load it with Node's own type stripping.
type Comment = { value: string; range?: [number, number]; loc?: unknown };
type Context = {
  sourceCode: { ast: { tokens: { range: [number, number] }[] }; getAllComments: () => Comment[] };
  report: (problem: { loc: unknown; messageId: string }) => void;
};

const DIRECTIVE = /^\s*(eslint|global|globals|exported|@ts-|istanbul|c8|prettier-ignore)/;

const rule = {
  meta: {
    type: "suggestion",
    docs: { description: "Allow comments only at the top of a file, describing what the file is for" },
    messages: { placement: "Comments are only allowed at the top of a file. Use a clearer name, or move the why into the file header." },
    schema: [],
  },
  create(context: Context) {
    const source = context.sourceCode;
    return {
      Program() {
        const start = source.ast.tokens[0]?.range[0] ?? Infinity;
        for (const comment of source.getAllComments()) {
          if ((comment.range?.[0] ?? 0) < start || DIRECTIVE.test(comment.value)) continue;
          context.report({ loc: comment.loc, messageId: "placement" });
        }
      },
    };
  },
};

export default { rules: { "top-comments": rule } };
