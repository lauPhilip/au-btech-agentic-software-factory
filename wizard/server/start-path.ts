// Imported by wizard/main.ts for its side effect, like consoles.ts: the installed app on Mac and Linux reads PATH from the login shell
// (shell-path.ts) before anything else runs, so agents, git and gh started later see the user's own tools.
import { app } from "electron";
import { fixPath } from "./shell-path.ts";

fixPath(app.isPackaged);
