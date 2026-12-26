// Run with dev/replay/run-edge.mjs. Outbound requests fail closed.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
const { org, owner, team, job, token } = JSON.parse(Deno.env.get("LOCAL_FIXTURE")!);
const base = "http://127.0.0.1:58621";
if (Deno.env.get("SUPABASE_URL") !== base) throw Error("Requires disposable local database");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const api = createClient(base, serviceKey, {auth:{persistSession:false,autoRefreshToken:false}});
const id = () => crypto.randomUUID();
const requests = (f) => Promise.all(Array.from({length:10},(_,i) => f(i)));
let failed = 0;
const print = console.log.bind(console);
console.log = () => {};
async function test(label, fn) {
  try { await fn(); print("PASS", label); }
  catch(e) { failed++; print("FAIL", label, "-", e.message); }
}
function assert(actual, expected, label) {
  if(actual !== expected) throw Error(`${label}: expected ${expected}, received ${actual}`);
}
async function query(q) {
  const { data, error } = await q;
  if (error) throw Error(error.message);
  return data;
}
let handler;
Object.defineProperty(Deno,"serve",{configurable:true,value:(fn)=>{handler=fn;}});
const request = (body,key=token) => new Request(base,{method:'POST',headers:{
  "Content-Type":"application/json",Authorization:"Bearer "+key},body:JSON.stringify(body)});
const localFetch=globalThis.fetch.bind(globalThis);
let github=0, qbo=0, pushes=0, interrupt=false;
const invoice={Id:"78",DocNumber:"INV",SyncToken:"2",Line:[],TotalAmt:100,Balance:0};
globalThis.fetch=async(input,init)=>{
  const u=new URL(input instanceof Request?input.url:String(input));
  if(u.origin===base) {
    if (u.pathname==='/auth/v1/user') return Response.json({id:owner,email:owner+"@example.test",app_metadata:{},user_metadata:{}});
    if (interrupt && /\/(equipment|apply_import_chunk)$/.test(u.pathname) && init?.method==='POST')
      return Response.json({message:"interrupted before commit"},{status:503});
    return localFetch(input,init);
  }
  if(u.hostname==="api.github.com" && init?.method==="POST"){
    const number=++github;
    await new Promise(r=>setTimeout(r,100));
    return Response.json({number,html_url:"https://example.test/"+number},{status:201});
  }
  if(u.hostname.endsWith(".intuit.com") && init?.method==="POST") {
    qbo++;
    await new Promise(r=>setTimeout(r,150));
    return Response.json({Invoice:invoice});
  }
  throw Error("Unexpected external request to "+u.hostname);
};
const { __syncTestables: sync } = await import("../../supabase/functions/quickbooks-sync-invoice-status/index.ts");
const { syncInvoiceToQuickBooks } = await import("../../supabase/functions/quickbooks-export-invoice/qbo-invoice-sync.ts");
const { disconnectOrganizationsForRiscPayload } = await import("../../supabase/functions/google-risc-receiver/risc-helpers.ts");
const { __testables: ticket } = await import("../../supabase/functions/create-ticket/index.ts");
const { handlePushNotification } = await import("../../supabase/functions/send-push-notification/index.ts");
await import("../../supabase/functions/import-equipment-csv/index.ts");
const importCsv=handler;
const realmId="991";
await test("ID-011 concurrent invoice export",async()=>{
  const data={req:request({}),organizationId:org,workOrderId:job,realmId,userId:owner,accessToken:"fake",
    customerMapping:{quickbooks_customer_id:"1"},taxState:{isTaxExempt:false},
    artifacts:{invoiceLines:[],customFields:[],customerMemo:"test",privateNote:"test"},
    confirmation:{source_fingerprint:"test",invoice_date:"2026-12-01",due_date:"2026-12-31",existing_invoice_id:null,service_dates:{}},
    savedDetails:{},services:[]};
  const results=await requests(()=>syncInvoiceToQuickBooks(api,()=>{},data).catch(e=>e));
  if(results.every(r=>r instanceof Error)) throw results[0];
  assert(qbo,1,"provider creates");
  assert((await query(api.from("quickbooks_export_logs").select("id").eq("work_order_id",job))).length,1,"export logs");
});
await test("ID-010 late QuickBooks invoice",async()=>{
  await query(api.from("work_orders").update({quickbooks_invoice_id:"78",quickbooks_realm_id:realmId}).eq("id",job));
  const apply=(revision,balance)=>sync.updateMirroredWorkOrders(api,{organizationId:org,realmId,
    invoice:{...invoice,SyncToken:String(revision),Balance:balance}});
  await apply(15,0);
  await requests(()=>apply(9,100));
  const row=await query(api.from("work_orders").select("invoice_status,invoice_balance_cents").eq("id",job).single());
  assert(row.invoice_balance_cents,0,"paid balance (cents)");
  assert(row.invoice_status,"paid","status");
});
await test("A-09 late worker acknowledgement",async()=>{
  const event={id:id(),organization_id:org,realm_id:realmId,entity_name:"Invoice",entity_id:"78",operation:"Update",
    event_time:new Date().toISOString(),status:"processing",attempts:2,raw_event:{}};
  await query(api.from("quickbooks_invoice_status_events").insert(event));
  await sync.markEvent(api,event,"processed");
  await requests(()=>sync.markEvent(api,{...event,attempts:1},"error","late"));
  assert((await query(api.from("quickbooks_invoice_status_events").select("status").eq("id",event.id).single())).status,
    "processed","status");
});
await test("ID-018 stale Google revocation",async()=>{
  const domain=org+".test";
  await query(api.from("google_workspace_credentials").insert({organization_id:org,domain,
    refresh_token:"fake",access_token_expires_at:new Date().toISOString()}));
  const payload={iss:"https://accounts.google.com",jti:id(),iat:Math.floor(Date.now()/1000)-3600,
    events:{"https://schemas.openid.net/secevent/oauth/event-type/tokens-revoked":{subject:{email:"a@"+domain}}}};
  const count=async()=> (await query(api.from("google_workspace_credentials").select("id").eq("organization_id",org))).length;
  await requests(()=>disconnectOrganizationsForRiscPayload(api,payload));
  assert(await count(),1,"new credentials retained");
  const fresh={...payload,jti:id(),iat:Math.ceil(Date.now()/1000)+2};
  const applied=await requests(()=>disconnectOrganizationsForRiscPayload(api,fresh));
  assert(applied.flatMap(r=>r.disconnectedOrganizationIds).length,1,"disconnects");
  assert(await count(),0,"revoked credentials");
});
await test("ID-021 duplicate ticket",async()=>{
  const body={requestId:id(),title:"Test report",description:"Opening the report failed.",metadata:{}};
  const responses=await requests(()=>ticket.handle(request(body),{}));
  if(!responses.some(r=>r.ok)) throw Error(await responses[0].text());
  assert(github,0,"no direct GitHub POSTs");
  assert((await query(api.from("ticket_deliveries").select("ticket_id").eq("user_id",owner))).length,1,"queued deliveries");
  assert((await query(api.from("tickets").select("id").eq("user_id",owner))).length,1,"tickets");
});
await test("ID-022 push redelivery",async()=>{
  webpush.setVapidDetails=()=>{};
  webpush.sendNotification=async()=>{pushes++;return {statusCode:201}};
  await query(api.from("push_subscriptions").insert({user_id:owner,endpoint:"https://example.test/"+id(),p256dh:"stub",auth:"stub"}));
  await query(api.from("notification_preferences").update({push_notifications:true}).eq("user_id",owner));
  const body={user_id:owner,title:"Test",body:"One",data:{notification_id:id()}};
  const send=()=>handlePushNotification(request(body,serviceKey));
  const responses=await requests(send);
  if(!responses.some(r=>r.ok)) throw Error(await responses[0].text());
  await send();
  assert(pushes,1,"subscription deliveries");
});
await test("ID-027 interrupted CSV chunk",async()=>{
  const serial=id();
  const body={organizationId:org,teamId:team,dryRun:false,importId:id(),chunkIndex:0,
    rows:[{serial,manufacturer:"Test",model:"M"}],
    mappings:["serial","manufacturer","model"].map(header=>({header,mappedTo:header}))};
  const send=()=>importCsv(request(body));
  interrupt=true;
  const first=await send();
  interrupt=false;
  const result=await first.json();
  if(first.status!==503 && !result.failed && first.status!==500) throw Error(JSON.stringify(result));
  const retries=await requests(send);
  const rows=await query(api.from("equipment").select("id").eq("organization_id",org).eq("serial_number",serial));
  assert(rows.length,1,"equipment after retry");
  assert(retries.filter(r=>r.ok).length,10,"completed retries");
  const limit=await query(api.from("equipment_import_limits").select("next_chunk,row_count").eq("import_id",body.importId).single());
  assert(limit.row_count,1,"quota charged");
  assert(limit.next_chunk,1,"cursor");
});
print(failed+" failed");
Deno.exit(failed?1:0);
