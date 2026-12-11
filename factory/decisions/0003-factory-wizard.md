---
id: ADR-0003
title: "Factory Desk becomes Factory Wizard, a desktop app on Electron + Lit, with a wizard zone"
status: accepted
date: 2026-12-10
decision-makers: ["@lauPhilip"]
supersedes: [ADR-0002]
---

# 0003: Factory Desk becomes Factory Wizard, a desktop app on Electron + Lit, with a wizard zone

## Context

Factory Desk (decision 0002) ran as a local web server with a React page in the browser. Lau asked for three changes:

- a program that runs as its own window instead of in the browser
- no React
- the name Factory Wizard, chosen over Factory GUI

The proposal compared four options (https://claude.ai/artifact/A2aSZSoxjox2CRmAKzTGLy):

- Electron
- Tauri with a Node sidecar
- Slint native UI
- Electrobun

The tracking issue is #53.

## Decision

- **Shell:** Electron. The Node main process runs the agent server code. The window is sandboxed and talks to it over IPC through a small preload bridge.
- **Browser mode removed:** the localhost HTTP server, token cookie and WebSocket are gone.
- **UI:** moves from React to Lit web components. The SCSS design system, xterm terminal and Monaco diff view stay.
- **Code location:** `wizard/`, with config in `factory/wizard.yaml`.
- **Zone:** the `desk` zone becomes `wizard`. It covers `wizard/**`, plus `desk/**` until the UI has moved. It keeps level 2 and the gates `ci` and `human-review`.

## Evidence needed to widen

As in 0001: 20 merged agent PRs in the zone, with an approval rate of at least 90% and no revert.

## Consequences

The app is about 100 MB because it ships Chromium. In return, it is one language (TypeScript), and it has no network surface. It keeps the terminal and diff tooling. Later work on projects, a lead agent and threads (#72 to #90) builds on the same main process.
