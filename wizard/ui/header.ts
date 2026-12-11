// Header bar text for the Wizard: an error from the agent gets a plain next step when it is about signing in.
const SIGN_IN = "Sign in first: run `claude` and type /login, or set ANTHROPIC_API_KEY. Then restart the Wizard.";

export function explain(error: string): string {
  return /auth/i.test(error) ? `${error}. ${SIGN_IN}` : error;
}
