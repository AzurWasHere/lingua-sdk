# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.

## Routing labels

Every issue that any skill (`groundwork:to-tickets` or `/triage`) labels `ready-for-agent` also gets exactly one routing label, or none:

| Label     | Use it for                                                    | Worker        |
| --------- | ------------------------------------------------------------- | ------------- |
| `ui`      | Visual or interface work that someone has to see              | Opus UI       |
| `chore`   | One mechanical pattern, applied as the issue names it         | Haiku         |
| `complex` | Cross-cutting, security- or data-sensitive, or risky work     | Opus          |
| none      | Everything else                                               | Sonnet        |

`/groundwork:work` classifies an issue that arrives without a routing label, so a missed label costs a guess, not a wrong worker. This repo has no interface (`interface` is `none` in `AGENTS.md`), so `ui` should not be needed.
