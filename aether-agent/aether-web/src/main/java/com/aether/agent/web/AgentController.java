package com.aether.agent.web;

import com.aether.agent.core.runtime.AgentResult;
import com.aether.agent.core.runtime.AgentRuntime;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/agent")
public class AgentController {
    private final AgentRuntime runtime;

    public AgentController(AgentRuntime runtime) {
        this.runtime = runtime;
    }

    @PostMapping("/run")
    public AgentResult run(@Valid @RequestBody RunRequest request) {
        return runtime.run(request.message());
    }

    public record RunRequest(@NotBlank String message) { }
}
