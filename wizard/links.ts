// Which links the Wizard window may open in the system browser: only https web pages, so a page can never start a local program.
export function external(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}
