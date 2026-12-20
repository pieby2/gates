# TraceGate live test · 20 December 2026

The development installation on the Forge demo site used fictional data. This was a single-account workflow simulation. The demo change had a different Jira assignee, but one person recorded the test and the simulated QA approvals.

## Evidence

- [MSD-19 · Requirement](https://one-atlas-z1q1m.atlassian.net/browse/MSD-19)
- [MSD-20 · Change and approval history](https://one-atlas-z1q1m.atlassian.net/browse/MSD-20)
- [MSD-21 · Verification and transition history](https://one-atlas-z1q1m.atlassian.net/browse/MSD-21)

These links require access to the demo site. For a fresh installation, follow the setup in README.md and substitute the new keys.

| Check | Observed |
| --- | --- |
| Rovo audited the blank change | 0%, all four gates missing |
| Linked the requirement and saved risk | 50%, severity 3 × probability 2 |
| Rovo proposed a test and waited for confirmation | Created MSD-21 and linked it to MSD-20 |
| Moved the test to Done | 50%, explicit result required |
| Recorded Fail | 50%, QA locked |
| Recorded Pass | 75%, QA available |
| Recorded simulated approval | 100%, sealed |
| Changed Done to In Progress and back to Done between checks | 50%, prior approval invalidated |
| Asked Rovo why the change was blocked | Identified MSD-21 and the reopening at 15:24:59 UTC |
| Recorded a new Pass | 75%, prior approval still invalid |
| Recorded a fresh simulated approval and refreshed | 100%, confirmed independently by the Jira panel and Rovo |

## Recording guidance

Show the Jira Done status and the historical reopening side by side. Ask Rovo to explain the decision. Show the two separate recovery steps. Keep the simulation label visible. Do not imply clinical testing or independent human review took place.

## Release-level checks

- Created TraceGate Demo 2.4 and assigned MSD-20. The live matrix and TraceGate Rovo agent both returned GO with one visible change, four passing gates and zero blockers.
- Opened Explore sample release and verified NO-GO, six of ten ready, one invalidation, gate counts of 10, 9, 8 and 6, and disabled publishing. Returned to live data without modifying the sample.
- Checked the issue timeline for the reopening and latest simulated signature.
- Confirmed Rovo publication and opened [the Confluence snapshot](https://one-atlas-z1q1m.atlassian.net/wiki/spaces/~7120204edc8f10f9aa4a14a1a6130582b12cf8/pages/2981890). Verified the links to MSD-19 and MSD-21 and the 100% result. This snapshot predates the explicit simulation label in the report.

A second reviewer and a clean production installation still require separate validation.
