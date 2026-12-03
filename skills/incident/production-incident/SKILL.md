---
name: production-incident
description: Perform evidence-based, read-only production incident diagnosis from a trace ID.
---
# Production incident diagnosis

## Required inputs
A trace ID is preferred. Also capture service, environment and incident time window. If the trace ID is missing, ask for it rather than widening the search.

## Investigation order
1. Query the distributed trace by the exact trace ID.
2. Identify the failing span, service boundary, status, latency and downstream calls.
3. Search logs using the exact trace ID and a bounded time window around the trace.
4. Identify the deployed artifact version or commit and inspect that exact source revision.
5. Query configuration snapshots and change history relevant to the incident.
6. Correlate trace, log, source and configuration evidence before proposing a root cause.

Production diagnosis is read-only. Do not update configuration, execute remediation commands, restart, scale, roll back or deploy. Any remediation proposal must be presented for human review and must not be executed by this workflow.

Separate confirmed facts, hypotheses and verification steps. Include trace/span IDs, log query references, source commit and configuration version when available. Explicitly disclose unavailable tools or missing evidence.
