package com.aether.agent.core.runtime;

import com.aether.agent.core.model.ChatModelPort;
import com.aether.agent.core.tool.AgentTool;
import com.aether.agent.core.tool.ToolRegistry;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;

/**
 * Small ReAct-style loop. Tool failures are returned to the model as observations,
 * while iteration limits prevent unbounded execution.
 */
public class AgentRuntime {
    private static final int MAX_ITERATIONS = 6;
    private final ChatModelPort model;
    private final ToolRegistry tools;
    private final ObjectMapper mapper;

    public AgentRuntime(ChatModelPort model, ToolRegistry tools, ObjectMapper mapper) {
        this.model = model;
        this.tools = tools;
        this.mapper = mapper;
    }

    public AgentResult run(String userMessage) {
        if (userMessage == null || userMessage.isBlank()) {
            throw new IllegalArgumentException("userMessage must not be blank");
        }
        List<String> trace = new ArrayList<>();
        String observation = "No tool has been called.";
        for (int iteration = 1; iteration <= MAX_ITERATIONS; iteration++) {
            String prompt = buildPrompt(userMessage, observation);
            String raw = model.generate(prompt);
            JsonNode decision;
            try {
                decision = mapper.readTree(stripCodeFence(raw));
            } catch (Exception ex) {
                trace.add("Model returned invalid JSON: " + safeMessage(ex));
                observation = "Your previous response was not valid JSON. Return one JSON object with either " +
                    "\"action\":\"final\",\"answer\":\"...\" or " +
                    "\"action\":\"tool\",\"tool\":\"name\",\"input\":{}.";
                continue;
            }

            String action = decision.path("action").asText("");
            if ("final".equals(action)) {
                String answer = decision.path("answer").asText("");
                if (answer.isBlank()) answer = "The model returned an empty answer.";
                trace.add("Completed at iteration " + iteration);
                return new AgentResult(answer, AgentState.COMPLETED, iteration, List.copyOf(trace));
            }
            if (!"tool".equals(action)) {
                observation = "Unsupported action. Use action=tool or action=final.";
                trace.add(observation);
                continue;
            }

            String toolName = decision.path("tool").asText("");
            AgentTool tool = tools.get(toolName);
            if (tool == null) {
                observation = "Tool not found: " + toolName;
                trace.add(observation);
                continue;
            }
            try {
                JsonNode input = decision.has("input") ? decision.get("input") : mapper.createObjectNode();
                JsonNode output = tool.execute(input);
                observation = output == null ? "Tool returned no output." : output.toString();
                trace.add("Tool " + toolName + " => " + observation);
            } catch (Exception ex) {
                observation = "Tool " + toolName + " failed: " + safeMessage(ex);
                trace.add(observation);
            }
        }
        return new AgentResult("Reached the maximum number of reasoning iterations.", AgentState.FAILED,
            MAX_ITERATIONS, List.copyOf(trace));
    }

    private String buildPrompt(String task, String observation) {
        StringBuilder catalog = new StringBuilder();
        for (AgentTool tool : tools.all()) {
            catalog.append("- ").append(tool.name()).append(": ").append(tool.description()).append("\n");
        }
        return """
            You are Aether Agent, a careful personal assistant.
            Decide whether to call one available tool or return a final answer.
            Only use tools listed below. Never claim a tool succeeded unless its observation confirms it.
            Return exactly one JSON object without Markdown:
            {"action":"tool","tool":"tool_name","input":{...}}
            or {"action":"final","answer":"..."}
            
            Available tools:
            %s
            User task: %s
            Latest observation: %s
            """.formatted(catalog, task, observation);
    }

    private static String stripCodeFence(String value) {
        if (value == null) return "";
        String text = value.trim();
        if (text.startsWith("```")) {
            int firstNewline = text.indexOf('\n');
            int lastFence = text.lastIndexOf("```");
            if (firstNewline >= 0 && lastFence > firstNewline) {
                text = text.substring(firstNewline + 1, lastFence).trim();
            }
        }
        return text;
    }

    private static String safeMessage(Exception ex) {
        return ex.getMessage() == null ? ex.getClass().getSimpleName() : ex.getMessage();
    }
}
