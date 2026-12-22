# Reviewing a code change with ProofDrift

[Edited walkthrough](../demo/ProofDrift-Studio.mp4) · [Captions](../demo/ProofDrift-Studio.srt) · [Voice script](../demo/ElevenLabs-script.txt)

## Run the scanner

Use Node and install this project's dependencies with `npm ci`. In the target Git repository, commit a mapping file named `.proofdrift.json` in the **base** revision. For example, this change is linked to the requirement MSD-19.

```json
{
  "requirement": "MSD-19",
  "source": ["limit.cjs"],
  "tests": ["limit.test.cjs"]
}
```

From that repository's root run `node PATH_TO_PROOFDRIFT/scripts/proofdrift.cjs BASE HEAD`. Replace BASE and HEAD with commit IDs or local refs. An optional third argument names an alternate mapping file, so separate requirements can use separate mappings. A CI job can save standard output as a review artifact. It needs both commits and a trusted copy of the scanner. No repository connection or external API key is required.

The scanner compares committed trees and reads the mapping from the base revision. Mapped implementation changes, removed or disabled tests, removed or changed assertions and certain increased upper bounds are review signals. No code from the scanned trees is executed. The analyzer covers common JavaScript and TypeScript patterns including Node assert and Jest-style expect. It cannot establish intent, evaluate arbitrary expressions or prove test coverage. A renamed file or a legitimate refactor can trigger a review. Check line numbers against the base for changed assertions. A zero-finding report is never evidence of safety.

## Review and resolve

1. Check that the change in Jira links to the mapped requirement. Under **ProofDrift Release Matrix → Evidence review** select that change. Expand **Import Git findings** and paste the JSON. Review file names and sensitivity before sharing. Reviewers of this change can see these paths.
2. A project administrator confirms the findings. The selected change now requires fresh evidence. Existing Jira statuses stay intact. Only the latest report is shown. Each import is manual and scoped to that change. Repeat for other affected changes. The report is unsigned and user supplied. No background polling or repository merge protection is implied.
3. Inspect **Inbox** for blockers in the chosen release, ordered by recorded risk. **Assigned to me** filters that view. Matching approval text across visible changes is an advisory review prompt.
4. Under **Dependencies**, play the recorded events or select an event. The slider shows recent retained evidence. The graph is the current snapshot. Earlier scores cannot always be reconstructed.
5. Under **Evidence review**, inspect supported integer cases and check the source text. Changed or retired boundaries come first when prior wording is available. A retired value requires confirmation. The tool cannot infer a new accepted range from one rejected point. Standard phrases such as “Accepted 5” and “Rejected 6” help match outcomes. Missing notes are documentation gaps.
6. Attach the plan. Open the verification task's ProofDrift panel and check off cases locally. The linked plan is rechecked as the viewing user. A new revision, result or report can require regenerating it. Each test has one current attached plan. Checkboxes never grant a Pass.
7. After repairing code, import the repair findings if present. Verify the exact revision, rerun tests, record actual results and obtain fresh QA approval. The existing Jira rule checks only configured issue types and transitions.

## Agent tools

Use a single change key in prompts. For example, ask “Explain evidence drift for MSD-20. Include affected tests, Git findings and required cases.” The three read-only actions are also declared under `rovo:mcp`.

- `verify-proof-freshness` returns a point-in-time Jira evidence decision.
- `explain-evidence-drift` returns blockers, the current Git review and suggested cases.
- `get-required-retests` lists linked tests and suggested observations.

A site administrator controls [external MCP exposure](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/). No external agent connection is needed for the in-product Rovo test. Recheck at the protected transition. Never interpret an earlier answer as a deployment authorization.

## Reproduce the local fixture

The isolated worktree lives at `.tmp-test/git-demo` on branch `demo/proofdrift-local`. The main worktree stays on its original branch. From the project root:

```powershell
git diff 132922b 5246460 -- limit.cjs limit.test.cjs
node scripts/proofdrift.cjs 132922b 5246460
node scripts/proofdrift.cjs 5246460 19127d5
node --test .tmp-test/git-demo/limit.test.cjs
```

Commit 132922b checked 5 and 6. Commit 5246460 widened the implementation limit to 9 and replaced the assertion on 6 with 10. Both runs passed. Restoring the assertion before fixing the implementation failed. Commit 19127d5 restored the correct limit and verified 5, 6 and 10. The fixture is fictional and remains local.
