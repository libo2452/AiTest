---
name: test-incident
description: Diagnose test and staging environment incidents using logs, configuration and source code.
---
# Test environment incident diagnosis

1. Confirm environment, service, endpoint, error and approximate occurrence time.
2. Query the configuration center for active configuration and relevant recent changes.
3. Search service logs and downstream logs around the incident.
4. Inspect the source version deployed to the test environment, not only the latest branch.
5. Correlate code, configuration and log evidence.
6. If a tool is unavailable, state that it was not queried and continue with available evidence.
7. Return confirmed evidence, likely root cause, confidence, verification steps and missing information.

Test automation may perform read-only queries. Any state-changing action still requires separate explicit approval.
