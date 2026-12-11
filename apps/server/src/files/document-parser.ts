import { OfficeParser } from "officeparser";

export const DOCUMENT_EXTENSIONS = [
  "txt","log","md","markdown","csv","json","xml","html","htm",
  "pdf","docx","xlsx","pptx","rtf","odt","ods","odp","odg","epub","tex"
] as const;
export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
export const MAX_EXTRACTED_CHARS = 1_000_000;
const directText = new Set(["txt","log","md","markdown","json","xml"]);
const normalizeExtension = (name:string) => name.toLowerCase().split(".").pop()?.replace(/^\./,"") ?? "";

export interface ExtractedDocument {
  text:string;
  format:string;
  warnings:string[];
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
