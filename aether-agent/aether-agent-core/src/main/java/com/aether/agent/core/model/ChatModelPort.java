package com.aether.agent.core.model;

/** Port for an LLM provider; keeps the runtime independent from a vendor SDK. */
@FunctionalInterface
public interface ChatModelPort {
    String generate(String prompt);
}
