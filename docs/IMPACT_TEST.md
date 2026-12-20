# TraceGate 2.4.0 | Development verification

Tested on 20 December 2026 UTC in the development installation. All records use fictional data and one account. This tests application behavior only. No independent reviewer or physical device participated.

## Reproduce the live walkthrough

1. In the MSD project, open TraceGate Release Matrix and select **TraceGate Demo 2.4**. The final state has one change (MSD-20), one task (MSD-21), and two requirements (MSD-19 and PAGE-295380).
2. Select a requirement and choose **Simulate revision**. Compare the forecast with the actual decision underneath. **Clear simulation** returns to the current view. A simulation assumes every directly linked test covers every requirement on that change. It does not traverse indirect dependencies.
3. Ask the TraceGate Rovo agent “What if PAGE-295380 changes in project MSD, fixVersion TraceGate Demo 2.4? Simulate the impact without saving.” Expect 100% → 50%, one approval at risk and MSD-21 to retest. Repeat with MSD-19.
4. For a disposable demo only, edit the Jira requirement summary or description, or publish a revision to the linked Confluence requirement. Refresh the issue and matrix. Ask Rovo for a fresh release audit. Record a simulated Pass with observations and then a separate simulated QA rationale. Refresh again.
5. Choose **Explore sample release**, select REQ-101, then **Show all changes** and **Simulate revision**. Return to Jira releases after the preview.

## Live observations

| Scenario | Result |
|---|---|
| Prior result without a revision baseline | Blocked at 50%. New Pass gave 75% and new QA gave 100% after reload. |
| MSD-19 preview in Jira and Rovo | Both projected 100% → 50%. Clearing the preview preserved 100%. |
| Edited only the MSD-19 summary | 21de5ea49 → 24660b1be. Jira showed 50%, OPEN and INVALID. Rovo returned NO-GO and named MSD-21. |
| Restored evidence | Pass alone reached 75%. Fresh QA reached 100%. Both matrix and Rovo reported GO. |
| Added Confluence requirement | PAGE-295380 added → v1. New Pass and QA required. |
| Published a new warning criterion without editing Jira | v1 → v2. Score returned to 50%, then 75% and finally 100% after fresh evidence. |
| Rovo preview for the next Confluence edit | Projected 50%, NO-GO and one approval to renew. Actual matrix remained GO. |
| Ten-change sample in deployed Jira | 3 affected, 7 unaffected, 2 results and 2 approvals to renew. Rounded mean 83% → 73%. |

Jira content is compared at evaluation time. An edit reverted before any evaluation may go undetected. Confluence uses the published version number of a same-site page. Use the full canonical page URL. Inaccessible versions block verification. An unavailable history, description-only edit, multiple reviewers and larger real releases were not independently exercised in this live run.

## Measured workflow comparison

Task: identify the change and test downstream of MSD-19. Check the linked change on the requirement, then read the verification link on the change. Compare with reading the complete path in the matrix. Both routes resolved MSD-20 and MSD-21. All views were preloaded. Six alternating paired trials timed accessibility snapshot retrieval and key matching in milliseconds.

| Route | Views | Observations in ms | Median |
|---|---:|---|---:|
| Requirement then change | 2 | 740, 610, 800, 937, 894, 543 | 770 ms |
| Dependency path | 1 | 311, 210, 250, 236, 402, 200 | 243 ms |

Five automated runs from **Simulate revision** to the visible **Clear simulation** control took 623, 407, 637, 460 and 371 ms. Median was 460 ms. A single matrix refresh after the Jira edit took 3,007 ms to display 50%. These figures include browser automation overhead. They do not estimate human labor savings or service-level guarantees.

## Local calculation benchmark

Run `npm run benchmark` after installing dependencies. Each size repeats the sample rows with unique change keys, warms up 30 times, and collects 200 in-memory projections for REQ-101. Assertions check the impact count and rounded average. This excludes API traffic, rendering and storage.

| Synthetic changes | Affected | Median ms | p95 ms |
|---:|---:|---:|---:|
| 10 | 3 | 0.018 | 0.109 |
| 100 | 30 | 0.072 | 0.254 |
| 1,000 | 300 | 0.591 | 2.032 |

The local build and 24 tests passed. The narrated video uses cropped captures from this run, explanatory graphics and synthetic speech. The page and QA changes are demo fixtures. The release decision is advisory.
