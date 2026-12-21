# ProofDrift Codegeist submission plan

ProofDrift helps QA teams spot changes that make a previous approval unreliable. Show judges how a test can return to Done while the change still needs fresh verification and QA.

# In scope

- **Display rename only.** Use ProofDrift on visible surfaces, the developer console listing and new reports. Keep `app.id`, all existing module, resource and function keys, KVS prefixes and integration identifiers unchanged. Verify old development records, Confluence snapshot titles and links after upgrading. Do not rewrite historical reports.

- Preserve the requirement for a fresh test result and QA approval after reopening. Block readiness when history cannot be verified.

- **First milestone — production distribution.** TraceGate is deployed only in development. Deploy to production, enable distribution and test the installation link as an administrator on a fresh site. Verify the Jira panel and matrix, a Rovo audit and a Confluence snapshot. Repeat the checks on the final build before submission. Use the available time within the [contest deadline](https://codegeist2026.devpost.com/rules).

- **Account separation test.** Assign MSD-20 to A. Verify that A cannot self-approve and B can sign after a Pass. Reopen MSD-21, return it to Done, record a fresh Pass with A and sign again with B. Explain the two-account setup once in the README and video, with one concise note in Limitations.

- **Configurable hard enforcement.** Administrators select the [Jira workflow transitions](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-workflow-validator/) that require all four gates. Block a protected transition when evidence is missing, stale or unverifiable. Explain how to resolve the block. Leave other transitions advisory. This rule does not control Fix Version releases.

- **Administrator-selected issue types.** Enforce all four gates only when both the issue type and transition are selected. For the demo, protect Stories moving to Done and leave Tasks outside the rule. Verify that MSD-21 can finish while MSD-20 remains blocked until fresh verification and QA. Test an unprotected Story transition too. Confirm that the validator can read the evidence in the demo project.

# Custom UI views

- **Interactive dependency graph.** Trace the selected requirement through changes, tests and approvals. Highlight the paths affected by a simulated edit and preserve the actual verdict.

- **Evidence timeline.** Show when QA signed, when a test reopened and when it returned to Done. Distinguish a recorded event from a missing history check.

- **Requirement comparison.** Highlight additions and deletions against the version tested. The current Jira fingerprint and Confluence version number cannot reconstruct the old wording on their own. Show an explicit unavailable state when the earlier text cannot be retrieved or verified.

- **5 × 5 risk heatmap.** Use the existing severity and probability scores. Let reviewers select a cell to see the corresponding changes.

# Requirement changes

- **Deterministic rules with human review.** Preserve approval for verified formatting-only edits. A material change, such as a new limit or a removed requirement, requires a new Pass and fresh QA. Route ambiguous wording to a human reviewer.

- **Unverifiable history.** Block readiness when the comparison cannot be verified. A review of wording cannot clear a reopened test or a missing history check.

- **Implementation constraint.** Both test results and QA seals currently depend on the raw revision. Apply the same change decision to both checks and keep the original signed evidence intact.

- **Confirmed equivalent wording.** Keep the existing Pass and QA approval when the reviewer confirms the same meaning. Record the reviewer, timestamp, both revisions and justification separately from the original approval. A later edit needs its own evaluation. Keep readiness blocked while the review is pending.

- **Authorized QA reviewers only.** Administrators select the QA role. Support direct user role members only for this version. Say so in the UI and setup instructions. Never count group actors as direct users. The assignee cannot approve an exception, even as a direct member.

- **Hybrid storage.** Retain bounded, canonical Jira wording and structural information alongside a full fingerprint. Store only the Confluence page ID and version for lookup. Check source permissions as the current user before displaying either side or accepting a review. Never reconstruct missing historical wording from current text.

# Signature demonstration

Show MSD-21 marked Done and attempt to move the linked Story MSD-20 to Done without first refreshing ProofDrift. Jira should block that transition. Use the timeline to show the original QA sign-off, the later reopening and the return to Done. Highlight the affected path in the graph. Show that a fresh Pass alone still leaves closure blocked. After the second account signs again, repeat the same transition successfully. This demonstrates issue closure only. The existing development run verified reopening detection and readiness changes. The validator and two-account sequence still need live verification.

# Implementation roadmap

**Schedule.** At 20:52 UTC on December 20, approximately 43 hours remained to the December 22 target of 16:00 UTC and 47 hours to the [20:00 UTC cutoff](https://codegeist2026.devpost.com/rules). Thirty focused hours leave roughly 13 hours total for rest, delays, debugging, uploads and processing before the target. Recalculate at kickoff. Keep the four-hour submission buffer separate.

**Order of work.** Prove that judges can install the app, then prove Jira can stop a stale approval from clearing a transition. Build the review tools on that same evidence. Keep the final seven focused hours for testing and submission. The time estimates are targets for one developer. Completing four Custom UI views and enforcement in this window carries significant delivery risk.

## 1. Establish a working installation · 3 hours

**Judge prerequisites.** Require a company-managed project and the new workflow editor for this tested setup. Use a Story for the change and a Task for the verification. Linked Stories also count as requirements in this build. Avoid unrelated Story blockers in the fixture. Use a direct QA role member for account B. Check admin access, registration, eligibility, rights, the clean site and the YouTube channel. Record the development version, run the baseline tests and retain a rollback copy.

Rename visible surfaces and the developer console listing to ProofDrift. Keep the existing app ID and internal keys. Follow [Forge distribution guidance](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app) to deploy a production baseline and generate the installation link. Never copy development data into production. Use fictional requirements, stories and tasks on the test site. MSD identifiers in this plan illustrate roles, not required issue keys.

**Five-minute fixture reset target.** 1. Return the fictional Story to an open state and assign A. 2. Restore the expected links, risk assessment and selected release. 3. Put the test in Done and record a new Pass with A. 4. Have B sign and confirm 100%. 5. Reopen and finish the test without re-signing or refreshing the panel. Start recording with the Story open. Keep history intact. Rehearse and time this once, and keep a spare fixture if it takes longer.

**Pass when** a fresh administrator can install from the link, open the sample without creating issues, evaluate a real fixture, ask Rovo for an audit and publish a test snapshot to an authorized Confluence space. Record the version, consent steps and any required admin setup. If access is blocked, resolve it before counting the app as distributable.

**Early Confluence check before Steps 2 and 3.** Isolate the reader in `revisions.ts`. Publish two fictional versions with different marker text. As both A and B, request the older body using [Get page by ID](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page/) at `GET /wiki/api/v2/pages/{id}?version=N&body-format=storage`. Require matching page ID, version number, complete storage body and the old marker in the test. Reject a current-body substitution. The [version details endpoint](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-version/) documents metadata only. Do not rely on it to return a body. If v2 cannot supply the historical body, test the permitted v1 historical route `/wiki/rest/api/content/{id}?status=historical&version=N&expand=body.storage,version` only if supported and authorized. Never retry a permission denial through another route. If neither yields verified content, block comparison and closure. Test missing Confluence separately.

## 2. Prove the Jira transition rule · 5 hours

**First prove the validator.** Attach a function validator to one Story transition in a company-managed test project. This is the [documented default](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-workflow-validator/) and the judge setup we will test. Verify access to current Jira history, KVS and linked Confluence evidence in the actual invocation context. If the user context is unavailable, stop the enforcement rollout until access can be verified safely.

Select by stable issue type ID and attached transition. Read only the affected change and dependencies, including every relevant history page since the Pass. Check pending edits or block when their effect cannot be verified. For the [25-second Forge runtime](https://developer.atlassian.com/platform/forge/limits-invocation/), target a 15-second internal deadline with bounded requests and a retry response before expiry. Use action-first messages under 180 characters, such as “Retest MSD-21 and get fresh QA approval before closing this change.”

**Pass when** both the status dropdown and board drag reject stale evidence with a readable message. Test a genuinely slow request, missing history, the successful path after fresh QA, an unprotected Story transition and Task completion. Keep `compatibility.confluence.required` false. Without Confluence, Jira-only evidence should still work. A required linked page that is unavailable must block safely with a retry message. Verify timeouts on the deployed version.

## 3. Add comparison and QA review · 5 hours

**Protect KVS writes.** Keep the full revision fingerprint. Cap the combined Jira snapshot payload per result at 64 KiB of serialized UTF-8, with a second 192 KiB whole-value check on both historical and latest writes. Both are below the [240 KiB raw value limit](https://developer.atlassian.com/platform/forge/limits-kvs-ce/). Omit oversized wording, retain the Pass and fingerprint, set `snapshotTruncated: true` and show “Prior wording exceeded storage limit — comparison unavailable”. Never compare partial text. If the minimal record itself cannot fit, return an explicit save failure. Test multiple requirements and multibyte data at each boundary.

For legacy records a matching full fingerprint can confirm unchanged evidence. A changed fingerprint without prior wording requires a fresh Pass and QA. Keep a temporary access failure retryable.

**Formatting allowlist.** Ignore ADF object key order, absent versus empty marks, strong/em styling, a heading level change within the same heading and repeated or trailing horizontal whitespace in ordinary prose. Keep inline text boundaries, whitespace in code, punctuation, links, line breaks, tables, lists and unsupported structures significant. Never auto-clear a token addition or removal. Changes to limits, units, comparisons or negation require retesting when material. Route uncertain changes to QA. If the structure cannot be verified, block.

**Review authorization.** Derive the reviewer and project from trusted context. Use `api.asApp()` only for the [project role lookup](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-project-roles/) at `/rest/api/3/project/{projectIdOrKey}/role/{id}`. Verify app permissions on the test site. Match direct `actorUser.accountId` only and check assignment separately. Return only an eligibility boolean to the client. Never log or expose the actor list. Deny review on lookup failure. Use `api.asUser()` for Jira and Confluence content. Recheck role, assignee, visibility and revision pair at save time. Bind justification to the original result, approval and exact revisions. Reject stale and duplicate decisions.

**Pass when** tests cover key reordering, bold 5 → plain 5, emphasis, heading level, empty-mark round trip and whitespace. Negative pairs include 5 → 10, 5 mg → 5 g, not required → required, changes to no, never, except and unless, each of <, >, ≤, ≥ and =, table or list changes and token insertion or deletion. Test group-only membership, an unauthorized user, an assignee in the QA role, a direct non-admin reviewer, revoked access and a concurrent edit.

## 4. Build all four Custom UI views · 7 hours

**Hybrid UI.** Keep project settings, risk entry, verification and sign-off in UI Kit. Build one project page with Vite, React DOM compatible with React 18, relative asset paths and Forge Bridge. Reuse `project-page-res` for the built bundle and remove native rendering only for that page. Keep release selection, sample mode, filters and snapshot actions. Use inline SVG for graph and timeline, CSS Grid for the heatmap and escaped tokens for the diff. Avoid a charting dependency. Add an issue-panel Frame only if it adds value after the project page passes.

**Timeline and graph · 3.5 hours.** Start on the blocked Story. Select the affected test to reveal its approval, reopening and return to Done in chronological order. Show the direct path from requirement to change, test and approval. Let users switch between actual evidence and a read-only projection. Keep the ten-change sample separate from real Jira evidence.

**Comparison and heatmap · 3.5 hours.** Show old and new wording with additions and removals, review status and the authorized decision form. Select a severity × probability cell to filter the same release. Show missing risk assessments separately. Keep the underlying risk calculation unchanged.

**Pass when** a reviewer can trace a blocker to the correct issue, distinguish a forecast from the actual verdict, compare both sources and reconcile all heatmap counts with the release. Exercise all four screens in Jira with both accounts. Check narrow panels, keyboard focus and long text.

## 5. Integrate Rovo and check performance · 3 hours

Use one evaluator for the Jira panel, validator, matrix, Rovo and Confluence. Have Rovo explain the reopening time, affected test, approval status and recovery steps. Keep Pass, sign-off and equivalence decisions human controlled. Run simulations without writes. Treat the previous 460 ms preview measurement as historical data and remeasure the final interface.

**Pass when** Jira and Rovo agree before and after recovery on the same visible data. Check multiple changelog pages, shared tests, delayed responses, rate limits and partial permissions. Deduplicate status lookups within a request and bound concurrency. Never reuse a cached green release score to authorize closure.

## 6. Verify the release candidate · 3 hours

Freeze feature work by December 22 at 09:00 UTC or when only seven focused hours remain, whichever comes first. Run build, lint, the original 24 tests, new regression cases and the Vite production build. Deploy the final candidate. Check the actual production major version and scope changes. Verify a fresh install and a separate upgrade from the baseline, including any administrator consent, role permissions, validator setup and access to older records. Repeat both account paths. Step 1 alone cannot establish final compatibility.

**Pass when** a judge can reproduce the blocked and successful transitions from the written setup steps. Capture the app version, observed verdicts, actual issue keys and any limits. If the candidate regresses, restore the last verified compatible build and retest. Keep prior evidence intact and document how an administrator can remove the test rule.

## 7. Record and submit · 4 hours

Record the final working build in English. Aim for 3–4 minutes of live footage with captions. Open with the failed closure, reveal the reopening, then show the fresh Pass, second account and successful closure. Briefly show the comparison, heatmap and Rovo explanation. Check audio, readability, rights and privacy. The previous narrated screenshot video documents the earlier development build.

Prepare the public YouTube link and Devpost entry with the installation link, complete setup steps, Forge implementation, user benefit, supported scope, known limits and relevant bonus explanation. Verify video playback while signed out and installation through a separate administrator. Target submission by 16:00 UTC and retain the receipt. Keep the link working through judging. Public posting and final submission require explicit authorization.

# Technical handoff

**Evidence and permissions.** Keep Jira and Confluence as the sources for current content and history. Use Forge storage for versioned results, signed evidence, review decisions and configuration. Separate retrieval from the decision logic in `src/services/traceabilityService.ts`. Reuse `jiraService.ts` for history, `revisions.ts` for comparison, `auditHashService.ts` for original fingerprints and `impact.ts` for simulations. Preserve the original signed revision and record equivalence separately.

**Decision contract.** Return scope, four gate outcomes, reason, affected keys, evidence timestamp and next action from the evaluator. Keep sensitive comparison text behind a separate permission check. Bind the validator in `manifest.yml`. Its decision must be based on fresh evidence available at transition time. Treat unreadable evidence as a temporary block and keep the existing approval record for a retry. No UI or Rovo response may override a server decision.

## Acceptance checks for the protected Story

Assume a linked requirement and completed risk assessment throughout. Check scores on the issue and the one-change release. Rehearse successful closure on a separate copy or reset the fixture before recording.

| Test | Expected result |
|---|---|
| Current Pass and approval | 100%. The protected transition succeeds. |
| Test reopens and returns to Done | 50%. Closure fails even without a dashboard refresh. Show the reopening time. |
| New Pass recorded | 75%. Closure still fails. The assignee cannot sign. |
| Other account signs | 100%. Closure succeeds. Rovo agrees. |
| History unavailable | Closure pauses. Retry after access returns without losing the original record. |
| Wording changes during QA review | Reject the stale review. Compare the new revision before a decision. |
| QA confirms equivalent wording | Preserve the original Pass and approval if all other checks still hold. Show the separate justification. |
| Risk or requirement is missing | Keep closure blocked even after an equivalence decision. |
| Unselected type or transition | ProofDrift does not block the transition. Other Jira rules still apply. |
| Linked Confluence page denied, revoked, deleted or app absent | Hide wording, reject equivalence and block closure with a retry or restore-access message. No uncaught error. |
| Board drag versus status dropdown | Both block the same protected transition with readable action-first messages under 180 characters. |
| Reviewer outside QA role or assignee inside QA role | Both rejected by the server. Verify a direct non-admin QA member who is not the assignee can review. |
| Oversized or legacy comparison data | Preserve a verifiable unchanged Pass. Once revised, require fresh verification and QA if earlier wording is unavailable. |
| Final production clean install and upgrade | Both paths reach the recorded candidate version. Confirm consent and existing evidence links. |

# Deadline contingencies

**If the validator cannot evaluate trusted evidence**, try a supported workflow on the clean test site. If it still fails, retain the working advisory build and bring the scope change back for approval. Never present a simulated refusal as an enforced Jira transition.

**If work runs late**, preserve installation, the two-account workflow, timeline, graph and recording time. Simplify styling and animations first. All four views remain in scope. Flag any proposed feature cut for approval and keep the submission accurate about what runs.

**Bonus work.** Target Apps for Specialized Industries and Best Agents. Keep [read-only MCP](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/) parked until all of Step 6 is green and recording time is protected. Only proceed if there is time to verify a real authorized invocation and repeat Step 6 on the resulting build. Otherwise omit the bonus claim.

**Limitations.** This is an account separation test with one operator and two accounts. The graph shows direct links. Jira wording changes reverted between checks can escape comparison. Test reopening detection uses Jira history. Only configured issue transitions are protected. Risk and framework labels do not establish certification.
