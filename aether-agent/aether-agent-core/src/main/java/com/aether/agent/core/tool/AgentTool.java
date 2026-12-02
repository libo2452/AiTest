package com.aether.agent.core.tool;

import com.fasterxml.jackson.databind.JsonNode;

public interface AgentTool {
    String name();
    String description();

    /**
     * JSON Schema describing the tool input. The runtime includes this schema in the
     * model prompt; implementations should keep it aligned with validateInput().
     */
    default String inputSchema() {
        return """
            {"type":"object"}
            """.trim();
    }

    /**
     * Validate untrusted model-generated input before executing the tool.
     * Tools with a richer schema should override this method.
     */
    default void validateInput(JsonNode input) {
        if (input == null || !input.isObject()) {
            throw new IllegalArgumentException("Tool input must be a JSON object");
        }
    }

    JsonNode execute(JsonNode input) throws Exception;
}
