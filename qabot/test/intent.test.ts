import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyIntent } from "../src/services/intent.ts";

describe("classifyIntent", () => {
  it("detects greeting", () => {
    const result = classifyIntent("你好，在吗");
    assert.equal(result.type, "greeting");
  });

  it("detects knowledge questions", () => {
    const result = classifyIntent("OpenCode 怎么配置模型");
    assert.equal(result.type, "knowledge");
  });

  it("detects codegen", () => {
    const result = classifyIntent("帮我写一个 React 组件");
    assert.equal(result.type, "codegen");
  });

  it("asks for clarification on empty input", () => {
    const result = classifyIntent("   ");
    assert.equal(result.type, "clarify");
  });
});
