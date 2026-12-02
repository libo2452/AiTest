package com.aether.agent.core.runtime;

import com.aether.agent.core.model.ChatModelPort;
import com.aether.agent.core.tool.CalculatorTool;
import com.aether.agent.core.tool.ToolRegistry;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayDeque;
import java.util.Queue;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class AgentRuntimeTest {
    private ObjectMapper mapper;
    private ToolRegistry tools;

    @BeforeEach
    void setUp() {
        mapper = new ObjectMapper();
        tools = new ToolRegistry();
        tools.register(new CalculatorTool(mapper));
    }

    @Test
    void completesSimpleFinalAnswer() {
        AgentRuntime runtime = new AgentRuntime(
            prompt -> "{\"action\":\"final\",\"answer\":\"Hello\"}", tools, mapper);

        AgentResult result = runtime.run("Say hello");

        assertEquals(AgentState.COMPLETED, result.state());
        assertEquals("Hello", result.answer());
        assertEquals(1, result.iterations());
    }

    @Test
    void executesToolThenReturnsFinalAnswer() {
        Queue<String> responses = new ArrayDeque<>();
        responses.add("{\"action\":\"tool\",\"tool\":\"calculator\","
            + "\"input\":{\"operation\":\"multiply\",\"a\":6,\"b\":7}}");
        responses.add("{\"action\":\"final\",\"answer\":\"42\"}");
        ChatModelPort model = prompt -> responses.remove();

        AgentResult result = new AgentRuntime(model, tools, mapper).run("What is 6 times 7?");

        assertEquals(AgentState.COMPLETED, result.state());
        assertEquals("42", result.answer());
        assertTrue(result.trace().stream().anyMatch(line -> line.contains("\"result\":42.0")));
    }

    @Test
    void rejectsInvalidToolInputBeforeExecutionAndCanRecover() {
        Queue<String> responses = new ArrayDeque<>();
        responses.add("{\"action\":\"tool\",\"tool\":\"calculator\","
            + "\"input\":{\"operation\":\"multiply\",\"a\":\"six\",\"b\":7}}");
        responses.add("{\"action\":\"final\",\"answer\":\"Input corrected\"}");

        AgentResult result = new AgentRuntime(prompt -> responses.remove(), tools, mapper)
            .run("Multiply six by seven");

        assertEquals(AgentState.COMPLETED, result.state());
        assertTrue(result.trace().stream().anyMatch(line -> line.contains("invalid numeric field: a")));
    }

    @Test
    void toolSchemaIsIncludedInModelPrompt() {
        AgentRuntime runtime = new AgentRuntime(prompt -> {
            assertTrue(prompt.contains("\"required\": [\"operation\", \"a\", \"b\"]"));
            assertTrue(prompt.contains("\"additionalProperties\": false"));
            return "{\"action\":\"final\",\"answer\":\"ok\"}";
        }, tools, mapper);

        assertEquals(AgentState.COMPLETED, runtime.run("test schema").state());
    }

    @Test
    void feedsToolFailureBackAndCanRecover() {
        Queue<String> responses = new ArrayDeque<>();
        responses.add("{\"action\":\"tool\",\"tool\":\"calculator\","
            + "\"input\":{\"operation\":\"divide\",\"a\":1,\"b\":0}}");
        responses.add("{\"action\":\"final\",\"answer\":\"Division by zero is not allowed.\"}");

        AgentResult result = new AgentRuntime(prompt -> responses.remove(), tools, mapper)
            .run("Divide one by zero");

        assertEquals(AgentState.COMPLETED, result.state());
        assertTrue(result.trace().stream().anyMatch(line -> line.contains("Division by zero")));
    }

    @Test
    void returnsFailedWhenModelRequestThrows() {
        AgentRuntime runtime = new AgentRuntime(prompt -> {
            throw new IllegalStateException("provider unavailable");
        }, tools, mapper);

        AgentResult result = runtime.run("Hello");

        assertEquals(AgentState.FAILED, result.state());
        assertEquals(1, result.iterations());
        assertTrue(result.trace().getFirst().contains("provider unavailable"));
    }

    @Test
    void rejectsBlankUserMessage() {
        AgentRuntime runtime = new AgentRuntime(prompt -> "{}", tools, mapper);
        assertThrows(IllegalArgumentException.class, () -> runtime.run(" "));
    }
}
