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
test("validates PDF and legacy Office signatures",async()=>{
 await assert.rejects(()=>extractDocumentText("bad.pdf",Buffer.from("not a pdf")),/PDF 文件头/);
 await assert.rejects(()=>extractDocumentText("bad.doc",Buffer.from("not an OLE file")),/旧版 Office 文件头/);
});
test("reports a clear error when LibreOffice is not installed",async()=>{
 const previous=process.env.LIBREOFFICE_PATH;
 process.env.LIBREOFFICE_PATH="/path/that/does/not/exist/soffice";
 const ole=Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]);
 try{
   await assert.rejects(()=>extractDocumentText("legacy.doc",ole),/未安装 LibreOffice/);
 }finally{
   if(previous===undefined)delete process.env.LIBREOFFICE_PATH;
   else process.env.LIBREOFFICE_PATH=previous;
 }
});
