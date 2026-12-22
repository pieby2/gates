# ProofDrift · What changed after approval?

A medical device team has a signed change and a completed test. Someone reopened the test after approval and moved it back to Done. The board looks the same. Should the team still ship?

ProofDrift checks the evidence behind a Jira change. It catches the reopening, identifies the affected test and blocks a configured transition until a fresh result and approval are recorded. If history is unavailable, the decision waits for verification.

## How it works

Forge UI Kit handles risk, testing, sign-off and project settings. A Custom UI dashboard shows dependencies, evidence history, requirement differences and a risk heatmap. A Jira workflow validator checks protected changes when someone tries to close them. Forge storage retains evidence records and bounded Jira wording. Confluence page versions supply historical page text.

A local Git scanner compares mapped code and tests, including disabled tests and changed assertions. A project administrator can review the findings and require new evidence on the linked change. The evidence inbox prioritizes blocked changes. Reviewers can replay recent events and attach suggested boundary cases to Jira verification tasks.

Ask the ProofDrift Rovo agent which test reopened and when. The agent uses the same checks as the matrix. People record test results and sign approvals. A read-only simulation previews which changes a revised requirement would affect.

The demonstration uses fictional data and a simulated reviewer. The rule applies to selected issue types and configured workflow transitions. It does not intercept Jira's release button.

## Before submitting

- [ ] Confirm [contest rules](https://codegeist2026.devpost.com/rules), registration, eligibility, rights and submission deadline. Consider Apps for Specialized Industries and Best Agents.
- [ ] Test the production installer and upgrade on a clean tenant. Complete the [outstanding live checks](PROOFDRIFT_LIVE.md).
- [ ] Include the [judge setup](../README.md) and the signed URL from the private local file `demo/ProofDrift-install.txt` in the appropriate submission fields.
- [x] Demo video finalized and shared: [Watch ProofDrift demo](https://drive.google.com/file/d/1p0YRril54z-KrQQUq1lL0WgkzMvnHh6N/view?usp=sharing). Confirm signed-out/public playback and mirror to YouTube/Vimeo if required by Devpost's video embed field.
- [ ] Add the actual video link and submit. Save the confirmation.

[Privacy notice](https://github.com/pieby2/gates/blob/main/PRIVACY.md) · [Support](https://github.com/pieby2/gates/issues)
