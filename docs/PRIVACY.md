# TraceGate Privacy Policy

**Effective Date:** December 13, 2026

TraceGate ("the App") is built 100% natively on Atlassian Forge ("Runs on Atlassian"). Protecting sensitive regulated engineering, medical device, financial, and audit data is the core design principle of TraceGate.

## 1. Zero External Servers & Zero Data Egress
- TraceGate executes exclusively inside Atlassian's Forge runtime (`nodejs24.x`) within Atlassian Cloud.
- TraceGate operates with **zero external backend servers**, **zero external databases**, and **zero third-party LLM or analytics APIs**.
- Customer Jira issues, Confluence pages, risk assessments, QA sign-off records, and user identifiers never leave Atlassian Cloud.

## 2. Data Accessed and Processed
TraceGate accesses Jira and Confluence data strictly on behalf of the authenticated Atlassian user (`api.asUser()`), respecting all Jira and Confluence workspace permissions:
- **Jira Work & User Data:** Issue summaries, statuses, status change history, issue types, labels, Fix Versions, remote links, issue links, subtasks, and user display names/account IDs (for Segregation of Duties enforcement and audit attribution).
- **Confluence Content & Spaces:** Confluence space keys/IDs and page creation for publishing Traceability Matrix & Audit Snapshot pages.

## 3. Data Stored in Forge Storage
TraceGate stores only compliance metadata required to operate the change-control gates inside Atlassian-hosted Forge Key-Value Storage (`@forge/kvs`):
- Project compliance settings (`config:project:<projectKey>`)
- Issue risk assessments (`risk:issue:<issueKey>`)
- Verification results, notes, tester identities, timestamps, prior versions and records of invalidation
- QA sign-off records and SHA-256 evidence fingerprints (`signoff:issue:<issueKey>`)
- Latest published Confluence audit snapshot metadata (`snapshot:latest:<projectKey>:<fixVersion>`)

## 4. AI / Rovo Processing
When invoked, the agent uses Atlassian Rovo to process the question and action responses. Responses can include Jira summaries, test links, approval status and reasons for blocked gates.

## 5. Data Retention & Deletion
TraceGate retains prior test results and approval versions in Forge storage. Deleting a Jira issue does not automatically remove those records. Atlassian manages storage retention after uninstall.

## 6. Contact
For privacy inquiries or data deletion requests, please open an issue in our public support repository or contact the TraceGate maintainer team.
