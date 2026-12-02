package com.aether.agent.core.tool;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ToolRegistryTest {
    @Test
    void rejectsDuplicateToolNames() {
        ToolRegistry registry = new ToolRegistry();
        AgentTool tool = new StubTool("echo");
        registry.register(tool);

        assertThrows(IllegalArgumentException.class, () -> registry.register(new StubTool("echo")));
        assertSame(tool, registry.get("echo"));
    }

    @Test
    void returnsImmutableToolSnapshot() {
        ToolRegistry registry = new ToolRegistry();
        registry.register(new StubTool("echo"));

        assertThrows(UnsupportedOperationException.class, () -> registry.all().clear());
    }

    private record StubTool(String name) implements AgentTool {
        @Override public String description() { return "test tool"; }
        @Override public JsonNode execute(JsonNode input) { return input; }
    }
}
