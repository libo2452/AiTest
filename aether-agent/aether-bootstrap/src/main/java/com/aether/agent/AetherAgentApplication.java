package com.aether.agent;

import com.aether.agent.core.model.ChatModelPort;
import com.aether.agent.core.runtime.AgentRuntime;
import com.aether.agent.core.tool.CalculatorTool;
import com.aether.agent.core.tool.ToolRegistry;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

@SpringBootApplication(scanBasePackages = "com.aether.agent")
public class AetherAgentApplication {
    public static void main(String[] args) {
        SpringApplication.run(AetherAgentApplication.class, args);
    }

    @Bean
    ChatModelPort chatModelPort(ChatClient.Builder builder) {
        ChatClient client = builder.build();
        return prompt -> client.prompt().user(prompt).call().content();
    }

    @Bean
    ToolRegistry toolRegistry(ObjectMapper mapper) {
        ToolRegistry registry = new ToolRegistry();
        registry.register(new CalculatorTool(mapper));
        return registry;
    }

    @Bean
    AgentRuntime agentRuntime(ChatModelPort model, ToolRegistry tools, ObjectMapper mapper) {
        return new AgentRuntime(model, tools, mapper);
    }
}
