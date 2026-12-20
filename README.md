# TraceGate

TraceGate helps QA teams see why a Jira change needs another review. It checks requirements, risk, verification results and approval. Each gate contributes 25 points. One blocked issue blocks the release, regardless of the average score.

## See the live development test

[Watch the narrated demo](demo/TraceGate.mp4) · [Captions](demo/TraceGate.srt) · [Live test and benchmark](docs/IMPACT_TEST.md)

Choose a requirement in **Requirement impact** and select **Simulate revision**. Expand **Show all changes** to compare affected paths with unaffected work. The preview leaves evidence unchanged. The TraceGate Rovo agent can run the same simulation with the project key, fix version and a linked Jira key or PAGE identifier.

A Pass records the linked Jira requirement content revisions and published Confluence page versions. On refresh, a changed baseline requires a new result and fresh QA. For Confluence requirements, connect Confluence on the same site and use full page URLs. Run `npm run benchmark` to measure the local simulation separately from the live workflow.

## Install for judging

Use the installation link supplied with the Devpost entry as a site administrator. Choose a test site with Jira, Confluence and Rovo access. Install on Jira and connect optional Confluence on the same site for publishing. Grant the requested permissions and complete the user consent prompts. Confirm that the Jira project shows TraceGate Release Matrix, the issue view offers TraceGate Audit Readiness, and project settings include TraceGate Compliance Settings. Use fictional data only.

Version 2.4.0 was tested in development. A production distribution link must still be generated and tested before submission. See [Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app).

## Try the dashboard in one click

Open TraceGate Release Matrix and select **Explore sample release**. The ten fictional changes run through the evidence evaluator. Review the four blockers, filter to Retest required and check the UTC evidence timeline. Use **Return to Jira releases** to leave the simulation. Sample mode creates no Jira tickets and cannot publish reports. Rovo audits actual Jira issues and versions.

For a live release, ask TraceGate “Audit project MSD, Fix Version TraceGate Demo 2.4. Which approvals are invalid and which changes need the fewest steps?” Substitute your project and version. GO describes visible evidence only. It does not certify a product or authorize deployment.

## Reproduce the release decision

1. Use a Jira software project with releases, issue linking and a workflow that allows reopening completed tasks. Create a version called v2.4.0. Give the tester browse, edit, transition, create and link permissions, and give the reviewer browse, edit and comment permissions. Use a project admin for settings.
2. Create a fictional change named “Update infusion pump rate limit” and assign it the version. Create a separate Story for the requirement and link it to the change. Leave the Story and test out of the version. Replace MED-104 and MED-109 below with the real issue keys.
3. In the change panel, record severity 4, probability 3 and mitigation “Enforce upper limit with an independent boundary check.” Create a verification task from the panel. If creating manually, link a Task labeled verification-test. Wait for Jira search to reflect the link and refresh.
4. Execute the fictional boundary check. Move the test to Done and refresh the change panel. Enter “Accepted the maximum value and rejected the next increment” and record Pass. Expect 75%. A Done task without Pass must stay blocked.
5. A reviewer other than the assignee records QA approval. For a one-account simulation, assign the change to yourself and first show the blocked approval. In project settings disable Enforce Segregation of Duties for this isolated demo only. Refresh, sign and point out Solo Demo Override. Expect 100%.
6. Move the test out of Done, then back to Done without refreshing TraceGate between transitions. Refresh the release matrix, filter by Retest required and open the change. Expect 50%. Ask TraceGate in Rovo “Why is MED-104 blocked and what should I do next?” Check the returned key and date against Jira history.
7. Record Fail with notes. Confirm approval remains blocked. Retest, record a new Pass and expect 75%. Review and sign again for 100%. Refresh once more to verify the old reopening no longer blocks this new result.
8. Set a writable Confluence space key in project settings. Publish from the release matrix and open the returned page. If only a fallback report appears, check Confluence installation, permissions and space key. A fallback is not proof of publication.
9. Restore segregation of duties. Remove sample issues, pages and the test version when finished. Prior records in Forge storage are separate from Jira issues. Use an isolated site and avoid personal or clinical data.

## Build and deploy from source

Use Node 24 and PowerShell in the project folder. Follow [Atlassian's setup instructions](https://developer.atlassian.com/platform/forge/getting-started/) for your account and test site. Never put a token in this repository or chat.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
npm.cmd install --prefix .tmp-test/forge-cli @forge/cli --no-audit --no-fund
$forge = ".\.tmp-test\forge-cli\node_modules\.bin\forge.cmd"
& $forge login
& $forge whoami
# Only for a new app with the placeholder ID
& $forge register
& $forge lint
& $forge deploy -e development
& $forge install -e development -p Jira -s YOUR-SITE.atlassian.net
```

Check that registration replaced the placeholder in manifest.yml. Use the same registered app for future deployments. Connect Confluence on the same site before recording. See [Forge app compatibility](https://developer.atlassian.com/platform/forge/app-compatibility/). See the [Forge install reference](https://developer.atlassian.com/platform/forge/cli-reference/install/). After development checks pass, deploy with `& $forge deploy -e production`, enable sharing in the developer console, and test the generated link on a clean site.

## Failure checks and limits

- Withhold history access in a test environment or simulate a failed page locally. Expect verification unavailable and blocked readiness. Retry after restoring access. An unchanged signature may recover. A confirmed reopening still requires a new Pass and signature.
- The shared evaluator reads Jira history on request. It pages through each passed test separately. Check runtime on large releases. The dashboard reflects the caller's visible Jira issues.
- A result belongs to one change and one linked test. The panel shows its latest record and up to four preceding outcomes. Approval and result versions are also stored separately. This is an audit aid, not a certification or a legally qualified signature.
- Concurrent operations across Jira and Forge storage are not a single transaction. Refresh after a write error before repeating a submission. Test using real permissions before production use.

See the [recording script](docs/DEMO_SCRIPT.md) and [submission checklist](docs/SUBMISSION.md).
