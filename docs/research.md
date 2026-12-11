# Research use

The factory can record how work is split between people and agents, for a case study. It records nothing for research unless a participant says yes, and it never sends data anywhere. The design is in [the proposal](../specs/instrumentation/proposal.md).

## What is recorded

| Source | Events | Where |
| --- | --- | --- |
| Factory Wizard | Prompts, tool calls, permission and proposal decisions, checks, thread states | `.factory/wizard/<session>.jsonl` on the developer's machine |
| Git history | Autonomy level changes per zone, new decision records | The repository |
| GitHub | The PR metrics in [metrics.md](metrics.md) | The repository's pull requests |

Every event says who decided: a person, the agent, the zone gate or the config. See `factory/events.schema.json`.

## Take part

1. The researcher gives each participant a code, such as `p-03`, and a link to the study information.
2. The participant sets this in `factory/wizard.yaml`:

   ```yaml
   event_log: research
   research:
     participant: p-03
     study: https://example.org/study
   ```

3. On the next start, the Wizard asks once if it may mark the log with the code. No means it logs as `local`, without the code.
4. To hand over data, the participant runs:

   ```sh
   npm run factory -- export-events
   ```

   This writes `.factory/export/events.csv` and `events.ocel.json` (OCEL 2.0, for process mining). Names become `person-1`, `person-2`. Prompts, file content and paths are left out. Add `--content` only if the participant agrees to share them. In a project with several repos, each thread event has a `repo` column, so you can compare repos in one organisation.
5. The participant reads the files and sends them to the researcher. Nothing is sent by the factory.

To stop, set `event_log: local` or `off`, or delete `.factory/wizard/consent.json`.

## Consent template

Adapt this to your university's rules and the study's data management plan.

> **Study:** <title>, <researcher>, <university>. More information: <link>.
>
> I agree that:
>
> - [ ] the Factory Wizard marks its local event log with my participant code
> - [ ] I may send the researcher the exported file, after I have read it
> - [ ] the export may include prompts and file content (optional)
>
> I know that:
>
> - the export does not contain my name, and the researcher stores it as the data management plan says
> - I can stop at any time, and ask for my data to be deleted, without giving a reason
> - the event log is one source next to interviews and observation, and is not used to judge my work
>
> Participant code: ______  Date: ______  Signature: ______

The organisation should also agree, once, before any developer is asked.
