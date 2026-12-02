package com.aether.agent.core.tool;

import java.util.Collection;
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
        return tools.get(name);
    }

    public Collection<AgentTool> all() {
        return ListCopy.copyOf(tools.values());
    }

    private static final class ListCopy {
        private static <T> java.util.List<T> copyOf(Collection<T> values) {
            return java.util.List.copyOf(values);
        }
    }
}
