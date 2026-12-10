# Metrics

What to measure so that decisions about agent autonomy rest on evidence. All of these can be computed from the repository and its pull requests; none needs data from outside the adopting company.

| Metric | Definition | Used for |
| --- | --- | --- |
| Proposal approval rate | Approved proposals ÷ proposals opened, per zone | Whether agents understand the work |
| First-pass verify rate | PRs verified on the first `/verify` ÷ PRs verified | Quality before human review |
| Merge approval rate | Agent PRs merged without requested changes ÷ agent PRs merged | Widening a zone's autonomy |
| Rework | Follow-up commits after the first review, per PR | Hidden review cost |
| Revert rate | Agent PRs reverted within 30 days ÷ agent PRs merged | Escaped defects |
| Lead time | Issue labelled `factory` to PR merged | Whether the factory helps |
| Rules turned into checks | Rules in `rules/` with an automated check ÷ all rules | How much is enforced by structure |

## Research use

These metrics describe how an organisation senses, seizes and reconfigures around agents. Adopters who take part in research share them only with consent, aggregated and anonymised, under the study's data management plan. The factory never sends metrics anywhere by itself.

What the factory records for a case study, and how to export it, is in [the research instrumentation proposal](../specs/instrumentation/proposal.md).
