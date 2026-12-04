import assert from "node:assert/strict";
import { test } from "node:test";
import { extractText } from "./wechat-clawbot.js";

test("extracts text and voice transcripts from WeChat messages", () => {
  assert.equal(extractText({ item_list: [
    { type: 1, text_item: { text: "hello" } },
    { type: 3, voice_item: { text: "voice transcript" } },
    { type: 2 },
  ] }), "hello\nvoice transcript");
});
test("ignores unsupported and empty message items", () => {
  assert.equal(extractText({ item_list: [{ type: 2 }, { type: 1, text_item: { text: " " } }] }), "");
});
