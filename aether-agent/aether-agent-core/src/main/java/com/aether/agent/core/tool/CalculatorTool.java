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
        return "Performs basic arithmetic.";
    }

    @Override
    public String inputSchema() {
        return """
            {
              "type": "object",
              "properties": {
                "operation": {"type": "string", "enum": ["add", "subtract", "multiply", "divide"]},
                "a": {"type": "number"},
                "b": {"type": "number"}
              },
              "required": ["operation", "a", "b"],
              "additionalProperties": false
            }
            """.trim();
    }

    @Override
    public void validateInput(JsonNode input) {
        AgentTool.super.validateInput(input);
        requiredText(input, "operation");
        requiredNumber(input, "a");
        requiredNumber(input, "b");
        String operation = input.get("operation").asText();
        if (!java.util.Set.of("add", "subtract", "multiply", "divide").contains(operation)) {
            throw new IllegalArgumentException("Unsupported operation: " + operation);
        }
        var fields = input.fieldNames();
        while (fields.hasNext()) {
            String field = fields.next();
            if (!java.util.Set.of("operation", "a", "b").contains(field)) {
                throw new IllegalArgumentException("Unknown calculator input field: " + field);
            }
        }
    }

    @Override
    public JsonNode execute(JsonNode input) {
        validateInput(input);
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
            throw new IllegalArgumentException("Missing or invalid text field: " + field);
        }
        return node.get(field).asText();
    }

    private static double requiredNumber(JsonNode node, String field) {
        if (node == null || !node.has(field) || !node.get(field).isNumber()) {
            throw new IllegalArgumentException("Missing or invalid numeric field: " + field);
        }
        return node.get(field).asDouble();
    }
}
