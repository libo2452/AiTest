import { Hono } from "hono";
import { fileURLToPath } from "node:url";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { workflowRegistry, workflowSchema } from "../workflows/registry.js";
const directory=fileURLToPath(new URL("../workflows/definitions/",import.meta.url));
let loaded:Promise<void>|undefined;
export async function ensureWorkflowDefinitions(){loaded??=workflowRegistry.loadYamlDirectory(directory);await loaded;}
export const workflowRoutes=new Hono();
workflowRoutes.get("/workflows",async c=>{try{await ensureWorkflowDefinitions();return c.json({workflows:workflowRegistry.list()});}catch(error){return c.json({error:error instanceof Error?error.message:"Workflow loading failed"},500);}});
workflowRoutes.get("/workflows/:id",async c=>{try{await ensureWorkflowDefinitions();const workflow=workflowRegistry.get(c.req.param("id"));return c.json({workflow,yaml:workflowRegistry.toYaml(workflow.id)});}catch(error){return c.json({error:error instanceof Error?error.message:"Workflow not found"},404);}});
workflowRoutes.post("/workflows/validate",async c=>{const body=await c.req.json().catch(()=>null);let candidate=body?.workflow??body;if(typeof body?.yaml==="string"){try{candidate=parseYaml(body.yaml);}catch(error){return c.json({valid:false,issues:[{path:"yaml",message:error instanceof Error?error.message:"YAML parse failed"}]});}}const parsed=workflowSchema.safeParse(candidate);if(!parsed.success)return c.json({valid:false,issues:parsed.error.issues.map(issue=>({path:issue.path.join("."),message:issue.message}))});return c.json({valid:true,workflow:parsed.data});});
workflowRoutes.post("/workflows/yaml",async c=>{const body=await c.req.json().catch(()=>null);const parsed=workflowSchema.safeParse(body?.workflow??body);if(!parsed.success)return c.json({error:parsed.error.issues.map(issue=>issue.message).join("；")},400);return c.json({yaml:stringifyYaml(parsed.data)});});
workflowRoutes.post("/workflows",async c=>{try{await ensureWorkflowDefinitions();const body=await c.req.json();const workflow=workflowRegistry.save(body.workflow??body);return c.json({workflow},201);}catch(error){return c.json({error:error instanceof Error?error.message:"Workflow save failed"},400);}});
workflowRoutes.put("/workflows/:id",async c=>{try{await ensureWorkflowDefinitions();const body=await c.req.json();const input=body.workflow??body;if(input.id!==c.req.param("id"))return c.json({error:"Workflow ID cannot be changed"},400);return c.json({workflow:workflowRegistry.save(input)});}catch(error){return c.json({error:error instanceof Error?error.message:"Workflow save failed"},400);}});
workflowRoutes.delete("/workflows/:id",async c=>{try{await ensureWorkflowDefinitions();workflowRegistry.remove(c.req.param("id"));return c.json({ok:true});}catch(error){return c.json({error:error instanceof Error?error.message:"Workflow delete failed"},404);}});
workflowRoutes.get("/workflows/:id/yaml",async c=>{try{await ensureWorkflowDefinitions();return c.text(workflowRegistry.toYaml(c.req.param("id")),200,{"Content-Type":"text/yaml; charset=utf-8"});}catch(error){return c.json({error:error instanceof Error?error.message:"Workflow not found"},404);}});
