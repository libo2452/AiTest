import test from "node:test";
import assert from "node:assert/strict";
import { extractDocumentText } from "./document-parser.js";

test("extracts UTF-8 text and normalizes JSON",async()=>{
 const txt=await extractDocumentText("note.txt",Buffer.from("hello Aether"));
 assert.equal(txt.text,"hello Aether");
 const json=await extractDocumentText("data.json",Buffer.from('{"a":1}'));
 assert.equal(json.text,'{\n  "a": 1\n}');
});
test("rejects unsupported, invalid and oversized files",async()=>{
 await assert.rejects(()=>extractDocumentText("sample.exe",Buffer.from("x")),/不支持/);
 await assert.rejects(()=>extractDocumentText("bad.json",Buffer.from("{")),/JSON/);
 await assert.rejects(()=>extractDocumentText("big.txt",Buffer.alloc(12),{maxBytes:10}),/大小限制/);
});
test("validates PDF signature",async()=>{
 await assert.rejects(()=>extractDocumentText("bad.pdf",Buffer.from("not a pdf")),/PDF 文件头/);
});
