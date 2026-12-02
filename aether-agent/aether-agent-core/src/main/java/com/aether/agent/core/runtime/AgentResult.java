package com.aether.agent.core.runtime;

import java.util.List;

public record AgentResult(String answer, AgentState state, int iterations, List<String> trace) { }
