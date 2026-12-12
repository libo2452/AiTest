import test from "node:test";
import assert from "node:assert/strict";
import { IntentRouter } from "./router.js";
import type { IntentResult } from "./types.js";
const base:IntentResult={intent:"prod_incident",confidence:.9,source:{channel:"web",type:"chat"},context:{environment:"production"},entities:{},missingFields:[],suggestedAgent:"production-incident",requiredCapabilities:[]};
test("selected Agent context requirements can request human confirmation",()=>{const decision=new IntentRouter().route(base,{id:"production-incident",name:"Production",intents:[],mode:"read_only",channel:{type:"model"},requiredContext:["traceId"],skillIds:[],allowedCapabilities:[],systemPrompt:"",environmentPolicy:""});assert.equal(decision.mode,"human_confirmation");assert.match(decision.reason,/traceId/);});
test("Agent routing does not assign a Workflow from an intent",()=>{const decision=new IntentRouter().route({...base,context:{environment:"production",traceId:"abcdef0123456789"}},{id:"production-incident",name:"Production",intents:[],mode:"read_only",channel:{type:"model"},requiredContext:["traceId"],skillIds:[],allowedCapabilities:[],systemPrompt:"",environmentPolicy:""});assert.equal(decision.agentId,"production-incident");assert.equal(decision.mode,"read_only");assert.equal("workflowId" in decision,false);});
test("intent classification does not choose an Agent profile",()=>{const decision=new IntentRouter().route(base);assert.equal(decision.agentId,"production-incident");assert.equal(decision.mode,"read_only");});
