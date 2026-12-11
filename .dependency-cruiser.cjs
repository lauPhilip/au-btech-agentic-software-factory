// Architecture rules for this repo, checked by dependency-cruiser (see rules/architecture.md). Each rule names the layers that may not
// depend on each other at run time (type-only imports do not count). Adopters replace these with their own layers; the check runs as "architecture" in factory/wizard.yaml.
module.exports = {
  forbidden: [
    { name: "ui-not-server", severity: "error", comment: "The Wizard window talks to the main process only through the preload bridge.", from: { path: "^wizard/ui/" }, to: { path: "^wizard/(server|main|preload)" } },
    { name: "server-not-ui", severity: "error", comment: "The Wizard server does not reach into the window code.", from: { path: "^wizard/server/" }, to: { path: "^wizard/ui/" } },
    { name: "no-test-code", severity: "error", comment: "Shipped code does not import tests.", from: { path: "^(src|wizard)/" }, to: { path: "^test/" } },
    { name: "no-circular", severity: "error", comment: "Modules do not import each other in a circle.", from: { path: "^(src|wizard)/" }, to: { circular: true } },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: false,
  },
};
