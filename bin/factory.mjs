#!/usr/bin/env node
// The `factory` command when a company installs this repo as a dev dependency (npm i -D github:lauPhilip/au-btech-agentic-software-factory#<ref>).
// It runs src/cli.ts through tsx, so a git install needs no build step and no Electron.
import { register } from "tsx/esm/api";

register();
await import("../src/cli.ts");
