// The window frame: the header bar is also the title bar. On macOS the system traffic lights sit over its left end. On Windows and Linux
// the app draws its own Minimize, Maximize and Close buttons in the retro style (ui/caption.ts), since the system ones look flat and foreign.
// The UI asks for them with window.minimize, window.maximize (it toggles) and window.exit, which closes the window the same way the system would.
export const HEADER_HEIGHT = 48;

export interface Framed {
  minimize(): void;
  maximize(): void;
  unmaximize(): void;
  isMaximized(): boolean;
  close(): void;
}

export function windowAction(win: Framed, type: string | undefined): boolean {
  if (type === "window.minimize") win.minimize();
  else if (type === "window.maximize" && win.isMaximized()) win.unmaximize();
  else if (type === "window.maximize") win.maximize();
  else if (type === "window.exit") win.close();
  else return false;
  return true;
}
