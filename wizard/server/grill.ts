// Grill station in the Wizard: the lead grills one issue against factory/intent.yaml with skills/grill and gives a verdict; the Wizard does the writing.
// go and reshape post the lead's result as a comment. kill adds the `killed` label, posts the reason and closes the issue as not planned.
// Every verdict is logged as intent.grilled. Uses the person's own `gh` sign-in, like the Classify station.
import type { Gh } from "./classify.ts";
import type { Log } from "./log.ts";

const GRILL_VERDICTS = ["go", "reshape", "kill"] as const;
type GrillVerdict = (typeof GRILL_VERDICTS)[number];
const KILLED = "killed";

const HEAD: Record<GrillVerdict, string> = { go: "Grill: go", reshape: "Grill: reshape", kill: "Grill: kill" };

export async function grillIssue(gh: Gh, log: Log, args: Record<string, unknown>, session = "classify"): Promise<string> {
  const issue = Number(args.issue);
  const verdict = String(args.verdict) as GrillVerdict;
  const reason = String(args.reason ?? "").trim();
  const goals = Array.isArray(args.goals) ? args.goals.map(String) : [];
  if (!Number.isInteger(issue) || issue <= 0) throw new Error("grill_issue needs the issue number");
  if (!GRILL_VERDICTS.includes(verdict)) throw new Error(`verdict is one of ${GRILL_VERDICTS.join(", ")}`);
  if (!reason) throw new Error("grill_issue needs a reason");
  const fit = goals.length > 0 ? `\n\nGoals: ${goals.join(", ")}` : "";
  await gh([
    "issue",
    "comment",
    String(issue),
    "--body",
    `${HEAD[verdict]}: ${reason}${fit}\n\n_Grilled against factory/intent.yaml by the lead agent in Factory Wizard._`,
  ]);
  if (verdict === "kill") {
    await gh(["label", "create", KILLED]).catch(() => undefined);
    await gh(["issue", "edit", String(issue), "--add-label", KILLED]);
    await gh(["issue", "close", String(issue), "--reason", "not planned"]);
  }
  log(session, "intent.grilled", { issue, verdict, goals, reason }, { actor: "agent" });
  return verdict === "kill" ? `issue #${issue}: kill, labelled ${KILLED} and closed as not planned` : `issue #${issue}: ${verdict}, result posted`;
}
