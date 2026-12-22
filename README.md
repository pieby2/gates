# ProofDrift

A verification task can reopen and return to Done after QA signs. ProofDrift checks Jira history before accepting the old result. The change needs a new Pass and fresh approval. When history is unavailable, closure waits for a retry.

[Demo video](https://drive.google.com/file/d/1p0YRril54z-KrQQUq1lL0WgkzMvnHh6N/view?usp=sharing) · [Developer workflow](docs/DEVELOPER_WORKFLOW.md) · [Live test report](docs/PROOFDRIFT_LIVE.md) · [Submission checklist](docs/SUBMISSION.md)

## Judge setup

**Use a company-managed Jira software project for hard enforcement.** The rule protects selected issue types on the workflow transitions where you add it. Jira's Fix Version release action remains independent.

1. As a site administrator, use the private installation link supplied by the entrant. Install on Jira, accept the requested permissions and complete user consent. Connect Confluence on the same site for page evidence and publishing. Rovo access is needed for the agent. Use fictional data.
2. Open **ProofDrift Release Matrix → Explore sample release**. Under Dependencies, simulate REQ-101 and compare affected and unaffected paths. Explore the evidence timeline, requirement diff and 5×5 risk heatmap. Return to Jira releases for live checks.
3. As a project administrator, open **Space settings → Apps → ProofDrift Compliance Settings**. Enter the numeric Story type ID from **Work items → Types → Story** on your site. Keep verification Tasks outside protection. Keep segregation of duties enabled.
4. In **Workflows → Edit workflow → Add rule**, select **ProofDrift approval required**, choose **Any status → Done**, add and publish the workflow update. Check the workflow's scope before changing shared projects.
5. For equivalence reviews, configure the numeric QA project role ID and add reviewers directly. Group actors do not qualify. Blank disables this review. The app needs permission to read the project role. The server checks membership as the app and returns no roster. Content is read as the user.

## Reproduce the decision

1. Enable releases and issue links. Put only a fictional change Story in a new Fix Version. Assign the change. Link a separate requirement Story. Every linked Story can count as a requirement, so avoid unrelated Story blockers. For Confluence, use a full same-site page link with a numeric page ID.
2. Open **ProofDrift Audit Readiness**. Record severity 4 and probability 3 with mitigation “Check the boundary independently.” Scores of 10 and up require at least ten characters of mitigation. Create a verification task in the panel or link a Task labeled `verification-test`.
3. Move the task to Done. Record notes and an explicit Pass. Expect 75%. For the **account separation test**, A owns the change and attempts self-approval, which must fail. B independently reviews and signs for 100%. Give both users access to the evidence and the necessary issue permissions.
4. Move the test out of Done and back. Without refreshing the dashboard, attempt to close the change using the status menu and board. Expect both to fail. Ask ProofDrift in Rovo “Why is MSD-20 blocked and when did its test reopen?” Substitute your key.
5. Refresh the matrix. Each of requirement, risk, verification and approval contributes 25 points. A reopening leaves 50%. Retest and record Pass for 75%. Close only after fresh approval restores 100%. Every visible change must be ready for GO.
6. Change a tested numeric boundary. Inspect **Requirement diff**. Material changes require retesting. For eligible wording changes, a direct QA member other than the assignee can document equivalence and retain valid evidence. Unverified history or missing prior wording cannot justify equivalence.
7. For snapshots configure a writable Confluence space and verify the returned page opens. A fallback report alone does not demonstrate publication.

## Local development

Use Node.js 24 and the Forge CLI. Preserve the registered app ID, existing module keys and storage prefixes when upgrading. Historical fixtures and reports may still say TraceGate.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
npm.cmd run benchmark
npm.cmd install -g @forge/cli
forge login
forge whoami
forge lint
forge deploy -e development
forge install -e development -p Jira -s YOUR-SITE.atlassian.net
```

Build the Vite dashboard before deploying. Use the registered app owner's account or a contributor account. For an independent fork, register your own app first. See [Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/) and the [live report](docs/PROOFDRIFT_LIVE.md) before production use.

## Limitations

The account separation test still needs two signed-in accounts. The recorded review was simulated. Release results reflect visible issues. Jira and storage changes are separate operations, so refresh after a failed write. Test large projects against the validator time budget. ProofDrift is an audit aid and makes no certification or qualified electronic signature claim.
