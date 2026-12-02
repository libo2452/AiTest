package com.aether.agent.core.tool;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

public class CalculatorTool implements AgentTool {
    private final ObjectMapper mapper;

    public CalculatorTool(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    @Override public String name() { return "calculator"; }
    @Override public String description() {
        return "Performs basic arithmetic. Input JSON: {\"operation\":\"add|subtract|multiply|divide\",\"a\":number,\"b\":number}.";
    }

    @Override
    public JsonNode execute(JsonNode input) {
        String operation = requiredText(input, "operation");
        double a = requiredNumber(input, "a");
        double b = requiredNumber(input, "b");
        double result = switch (operation) {
            case "add" -> a + b;
            case "subtract" -> a - b;
            case "multiply" -> a * b;
            case "divide" -> {
                if (b == 0) throw new IllegalArgumentException("Division by zero");
                yield a / b;
            }
            default -> throw new IllegalArgumentException("Unsupported operation: " + operation);
        };
        return mapper.createObjectNode().put("result", result);
    }

    private static String requiredText(JsonNode node, String field) {
        if (node == null || !node.hasNonNull(field) || !node.get(field).isTextual()) {
            throw new IllegalArgumentException("Missing text field: " + field);
        }
        return node.get(field).asText();
    }

    private static double requiredNumber(JsonNode node, String field) {
        if (node == null || !node.has(field) || !node.get(field).isNumber()) {
            throw new IllegalArgumentException("Missing numeric field: " + field);
        }
        return node.get(field).asDouble();
    }
}
