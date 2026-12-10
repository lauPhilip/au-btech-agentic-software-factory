// Zoom keys for the Wizard window: Ctrl (or Cmd) with + or = zooms in, - zooms out, 0 resets. The app has no menu on Windows and Linux,
// so these keys would do nothing without it.
export interface Keys {
  type: string;
  key: string;
  control: boolean;
  meta: boolean;
}

export function zoomStep(input: Keys): number | undefined {
  if (input.type !== "keyDown" || !(input.control || input.meta)) return undefined;
  if (input.key === "+" || input.key === "=") return 0.5;
  if (input.key === "-" || input.key === "_") return -0.5;
  if (input.key === "0") return 0;
  return undefined;
}
