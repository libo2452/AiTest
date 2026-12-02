# Aether Agent

A Java 21, Spring Boot and Spring AI starter project for a tool-using personal assistant.

## Modules

- **aether-agent-core** — provider-independent ReAct runtime, tool contract, registry and calculator tool.
- **aether-web** — REST API.
- **aether-bootstrap** — Spring Boot entry point and OpenAI-compatible model adapter.

## Requirements

- JDK 21
- Maven 3.9+
- An OpenAI-compatible chat completion endpoint and API key

The initial dependency baseline is Spring Boot 3.4.5 and Spring AI 1.0.0. Keep these versions aligned through the root POM.

## Configure and run

From this directory:

```bash
cp .env.example .env
# Edit .env and set AI_BASE_URL, AI_API_KEY and AI_MODEL.
set -a && source .env && set +a
mvn clean package
mvn -pl aether-bootstrap -am spring-boot:run
```

The service listens on port 8080 by default.

## API

```bash
curl -X POST http://localhost:8080/api/v1/agent/run \
  -H 'Content-Type: application/json' \
  -d '{"message":"Calculate 128 multiplied by 256."}'
```

## Current scope and limitations

This is an educational first milestone, not a production autonomous agent. It includes a bounded ReAct-style loop and a calculator tool. It does not yet provide durable task storage, authentication/authorization, tool-level permission policies, approval workflows, distributed execution, RAG, long-term memory, or multi-agent coordination. Do not expose the endpoint publicly without adding appropriate security and rate limits.

The model is asked to return a small JSON decision object. Treat model output and tool arguments as untrusted input; add schema validation and per-tool authorization before registering tools with side effects.
