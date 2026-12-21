# ProofDrift live verification · 21 December 2026

[Development matrix](https://one-atlas-z1q1m.atlassian.net/jira/software/projects/MSD/apps/a289091a-31af-4158-8184-95a74530191f/78aa3b88-532d-4731-8ed0-4190678fca70) · [Change MSD-20](https://one-atlas-z1q1m.atlassian.net/browse/MSD-20) · [Test MSD-21](https://one-atlas-z1q1m.atlassian.net/browse/MSD-21)

The live run used development 2.5.0 on the existing demo tenant. The final build deployed as development 2.6.0 and production 2.1.0. The complete live sequence has yet to be repeated on those versions. Forge reported production eligibility for Runs on Atlassian.

## Observed in Jira and Rovo

| Check | Observed result |
|---|---|
| Scope | The company-managed MSD workflow has ProofDrift on Any status → Done. Story 10022 is protected. The verification Task moved normally. |
| Hidden reopening | MSD-21 left Done and returned. Closing MSD-20 from the status menu failed before refreshing the matrix. Jira requested a retest and fresh QA. |
| Board | Dragging the Story to Done returned the card to In Progress and displayed the same corrective action. |
| Investigation | Timeline and Rovo identified the reopening. Rovo returned 2026-12-21T01:08:45.232Z and 50% readiness. |
| Retest | A new explicit Pass produced 75%. Jira still blocked closure and asked for QA approval. |
| Recovery | A simulated sign-off restored 100%. Jira accepted Done. Segregation stayed enabled. One signed-in tester used a change with a different assignee. |
| Confluence | Page 295380 changed from “Reject 6” to “Reject 7” in v2 → v3. Both versions appeared in the material diff. Readiness fell to 50%. Restoring “Reject 6” in v4 retained the detected invalidation. A new Pass and approval restored 100%. |
| Final state | MSD-20 and MSD-21 were Done. The matrix and Rovo agreed on 100%. |
| Sample data | The read-only sample preview changed 83% to 73%, with three affected changes, seven unaffected and two tests and approvals to renew. The critical heatmap cell selected two changes. |

## Five-minute retake reset

1. Return from the sample to the live Fix Version. Check Story protection and the Done rule.
2. Confirm the same linked requirement, page v4 wording and verification task. Avoid editing the page during a reopening retake.
3. Move the Story to In Progress. Check risk and finish the task. Refresh evidence.
4. If stale, repeat the fictional check, record Pass and obtain a new approval. Confirm 100% before the take.
5. Reopen the task and complete it again. Attempt Story closure before refreshing. Preserve the prior evidence history.

## Still pending

- Fresh production install, upgrade consent, and final-build cross-product smoke tests. The signed sharing link opened the installer, which listed only the already-installed site.
- A second signed-in account, independent QA signature and non-admin direct role membership. The demo role field is blank. Run authorized, non-member and assignee equivalence cases before claiming live coverage.
- Live missing Confluence, revoked/deleted page access, unavailable history and historical retrieval under the second account. Run those cases in an isolated fixture.
- Public video upload and Devpost submission. Keep the signed installer out of source control.

The [demo](../demo/ProofDrift.mp4) uses edited captures from the development run, explanatory graphics, local Kokoro synthetic narration and embedded English captions. The sample preview and simulated approval are labeled. This is a narrated walkthrough assembled from screenshots.
