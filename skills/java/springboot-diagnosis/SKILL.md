---
name: springboot-diagnosis
description: Diagnose Spring Boot application exceptions using logs, traces, deployed source and configuration evidence.
---
# Spring Boot diagnosis

1. Establish environment, service, affected endpoint, time window and request/trace identifier.
2. Search logs with narrow filters: trace ID, service, environment and time window.
3. Read the complete exception chain. Distinguish the first causal exception from downstream wrapping exceptions.
4. Correlate timestamps and trace/span identifiers across services.
5. Identify the deployed build or commit before inspecting source. Do not assume the default branch matches production.
6. Inspect the exact code path, configuration snapshot and recent configuration changes.
7. Separate confirmed evidence, likely explanations and items still requiring verification.

Cite log, trace, source and configuration identifiers. Never invent unavailable evidence. Do not change configuration, restart services or deploy code as part of diagnosis.
