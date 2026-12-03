import{McpServer}from"@modelcontextprotocol/sdk/server/mcp.js";import{StdioServerTransport}from"@modelcontextprotocol/sdk/server/stdio.js";import{z}from"zod";
type Log={id:string;timestamp:string;level:"INFO"|"WARN"|"ERROR";service:string;traceId:string;message:string;exception?:string};
const logs:Log[]=[
{id:"log-001",timestamp:"2026-12-03T09:12:01.120Z",level:"ERROR",service:"order-service",traceId:"7f3a9c2d1e4b5a6f",message:"Failed to create order",exception:"java.lang.NullPointerException: Cannot invoke OrderItem.getSku() because item is null"},
{id:"log-002",timestamp:"2026-12-03T09:12:01.098Z",level:"WARN",service:"order-service",traceId:"7f3a9c2d1e4b5a6f",message:"Order validation received an empty item"},
{id:"log-003",timestamp:"2026-12-03T09:11:58.010Z",level:"INFO",service:"inventory-service",traceId:"a12bc34de56f7890",message:"Inventory health check succeeded"}
];
const server=new McpServer({name:"aether-demo-logs",version:"1.0.0"});
server.tool("search_logs","Search the demo application logs by free-text query, service, trace ID or level.",{query:z.string().min(1),limit:z.number().int().min(1).max(100).optional()},async({query,limit})=>{const q=query.toLowerCase();const matches=logs.filter(log=>[log.id,log.level,log.service,log.traceId,log.message,log.exception??""].join(" ").toLowerCase().includes(q)).slice(0,limit??20);return{content:[{type:"text",text:JSON.stringify({count:matches.length,logs:matches},null,2)}],structuredContent:{count:matches.length,logs:matches}};});
server.tool("get_log_record","Retrieve one log record by its ID.",{id:z.string().min(1)},async({id})=>{const log=logs.find(item=>item.id===id);if(!log)return{content:[{type:"text",text:"Log record not found: "+id}],isError:true};return{content:[{type:"text",text:JSON.stringify(log,null,2)}],structuredContent:log};});
await server.connect(new StdioServerTransport());
