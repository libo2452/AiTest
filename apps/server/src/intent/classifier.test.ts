import test from "node:test";
import assert from "node:assert/strict";
import { normalizeMessage } from "./normalizer.js";
import { IntentClassifier } from "./classifier.js";
import { IntentRouter } from "./router.js";
test("classifies production trace incidents and routes read-only", () => {
 const message = normalizeMessage({ text: "生产环境服务异常 traceId=abcdef0123456789", metadata: { environment: "production", service: "order" } });
 const intent = new IntentClassifier().classify(message);
 assert.equal(intent.intent, "prod_incident");
 assert.equal(intent.context.traceId, "abcdef0123456789");
 assert.equal(new IntentRouter().route(intent).mode, "read_only");
});
test("asks for trace id for production incidents without one", () => {
 const message = normalizeMessage({ text: "生产环境接口报错，需要定位" });
 const intent = new IntentClassifier().classify(message);
 assert.equal(intent.intent, "prod_incident");
 assert.deepEqual(intent.missingFields, ["traceId"]);
 assert.equal(new IntentRouter().route(intent).mode, "human_confirmation");
});
test("classifies test incidents for automatic diagnostics", () => {
 const message = normalizeMessage({ text: "测试环境接口500异常，帮忙排查" });
 const intent = new IntentClassifier().classify(message);
 assert.equal(intent.intent, "test_incident");
 assert.equal(new IntentRouter().route(intent).mode, "automatic");
});

test("supports custom intent rules with AND matching",()=>{
 const classifier=new IntentClassifier([{intent:"order_timeout",confidence:.9,patterns:[/订单|order/i,/超时|timeout/i],capabilities:["log.search"]}]);
 const both=classifier.classify(normalizeMessage({text:"订单服务 timeout"}));
 assert.equal(both.intent,"order_timeout");
 const one=classifier.classify(normalizeMessage({text:"订单查询"}));
 assert.equal(one.intent,"general_chat");
});
