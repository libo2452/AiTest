package com.aether.agent.core.tool;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public class ToolRegistry {
    private final Map<String, AgentTool> tools = new ConcurrentHashMap<>();

    public void register(AgentTool tool) {
        if (tool == null || tool.name() == null || tool.name().isBlank()) {
            throw new IllegalArgumentException("Tool and tool name must not be blank");
        }
        if (tools.putIfAbsent(tool.name(), tool) != null) {
            throw new IllegalArgumentException("Duplicate tool: " + tool.name());
        }
    }

    public AgentTool get(String name) {
        return name == null ? null : tools.get(name);
    }

    public Collection<AgentTool> all() {
        return List.copyOf(tools.values());
    }
}
