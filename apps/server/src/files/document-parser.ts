import { OfficeParser } from "officeparser";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const execFile = promisify(execFileCallback);

export const DOCUMENT_EXTENSIONS = [
  "txt","log","md","markdown","csv","json","xml","html","htm",
  "pdf","doc","docx","xls","xlsx","ppt","pptx","rtf","odt","ods","odp","odg","epub","tex"
] as const;
export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
export const MAX_EXTRACTED_CHARS = 1_000_000;
const directText = new Set(["txt","log","md","markdown","json","xml"]);
const legacyOffice = new Set(["doc","xls","ppt"]);
const normalizeExtension = (name:string) => name.toLowerCase().split(".").pop()?.replace(/^\./,"") ?? "";
const LEGACY_OFFICE_SIGNATURE = Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]);

export interface ExtractedDocument {
  text:string;
  format:string;
  warnings:string[];
}

async function convertLegacyOfficeToText(ext:string,buffer:Buffer,timeoutMs:number):Promise<string>{
  const executable=process.env.LIBREOFFICE_PATH?.trim()||"soffice";
  const directory=await mkdtemp(join(tmpdir(),"aether-office-"));
  const input=join(directory,`source.${ext}`);
  try{
    await writeFile(input,buffer,{mode:0o600});
    try{
      await execFile(executable,["--headless","--nologo","--nodefault","--nolockcheck","--convert-to","txt:Text","--outdir",directory,input],{
        timeout:timeoutMs,
        maxBuffer:1024*1024,
        windowsHide:true
      });
    }catch(error){
      const code=(error as NodeJS.ErrnoException).code;
      if(code==="ENOENT")throw new Error("检测到旧版 Office 文件，但未安装 LibreOffice。请安装 LibreOffice，或通过 LIBREOFFICE_PATH 指定 soffice 可执行文件");
      if(code==="ETIMEDOUT"||code==="ERR_CHILD_PROCESS_STDIO_MAXBUFFER")throw new Error("LibreOffice 转换超时或输出过大");
      throw new Error("LibreOffice 无法转换该旧版 Office 文件，请确认文件未损坏且格式受支持");
    }
    let output:Buffer;
    try{output=await readFile(join(directory,"source.txt"));}
    catch{throw new Error("LibreOffice 转换未生成文本文件，文件可能已损坏或格式不受支持");}
    try{return new TextDecoder("utf-8",{fatal:true}).decode(output);}
    catch{throw new Error("LibreOffice 输出不是有效的 UTF-8 文本");}
  }finally{
    await rm(directory,{recursive:true,force:true});
  }
}

export async function extractDocumentText(name:string,buffer:Buffer,options:{maxBytes?:number;maxChars?:number;timeoutMs?:number}={}):Promise<ExtractedDocument>{
  const maxBytes=options.maxBytes??MAX_DOCUMENT_BYTES,maxChars=options.maxChars??MAX_EXTRACTED_CHARS;
  if(!buffer.length)throw new Error("文件为空");
  if(buffer.length>maxBytes)throw new Error(`文件超过大小限制（${Math.floor(maxBytes/1024/1024)} MiB）`);
  const ext=normalizeExtension(name);
  if(!DOCUMENT_EXTENSIONS.includes(ext as typeof DOCUMENT_EXTENSIONS[number]))throw new Error(`暂不支持 .${ext||"unknown"} 格式`);
  let text:string,warnings:string[]=[];
  if(directText.has(ext)){
    try{text=new TextDecoder("utf-8",{fatal:true}).decode(buffer);}catch{throw new Error("文本文件不是有效的 UTF-8 编码");}
    if(ext==="json"){try{text=JSON.stringify(JSON.parse(text),null,2);}catch{throw new Error("JSON 文件格式无效");}}
  }else if(legacyOffice.has(ext)){
    if(!buffer.subarray(0,8).equals(LEGACY_OFFICE_SIGNATURE))throw new Error("旧版 Office 文件头校验失败");
    text=await convertLegacyOfficeToText(ext,buffer,options.timeoutMs??20000);
    warnings.push("旧版 Office 文件由 LibreOffice 转换为纯文本；复杂排版、图表和部分表格结构不会保留");
  }else{
    if(ext==="pdf"&&buffer.subarray(0,5).toString("ascii")!=="%PDF-")throw new Error("PDF 文件头校验失败");
    if(["docx","xlsx","pptx","odt","ods","odp","odg","epub"].includes(ext)&&!(buffer[0]===0x50&&buffer[1]===0x4b))throw new Error("Office 文件压缩包签名校验失败");
    const ast=await OfficeParser.parseOffice(buffer,{fileType:(ext==="markdown"?"md":ext==="htm"?"html":ext) as never,abortSignal:AbortSignal.timeout(options.timeoutMs??20000)});
    const result=await ast.to("text");
    text=typeof result.value==="string"?result.value:String(result.value??"");
    warnings=(result.messages??[]).map((x:any)=>String(x.message??x.code??"解析提示")).slice(0,20);
  }
  text=text.replace(/\u0000/g,"").trim();
  if(!text)throw new Error("未能从文件中提取到可用文本；扫描版 PDF 需要后续配置 OCR");
  if(text.length>maxChars)throw new Error(`提取文本超过长度限制（${maxChars} 字符）`);
  return {text,format:ext,warnings};
}
