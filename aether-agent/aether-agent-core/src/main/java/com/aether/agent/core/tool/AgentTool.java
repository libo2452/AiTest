package com.aether.agent.core.tool;

import com.fasterxml.jackson.databind.JsonNode;

public interface AgentTool {
    String name();
    String description();
    JsonNode execute(JsonNode input) throws Exception;
}
