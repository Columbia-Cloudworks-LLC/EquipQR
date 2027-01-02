// Real REST + RPC calls against local Supabase. Stub only UI context and auth.
// No keys from the shell or linked project are accepted.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { asUser, db, fixture, id, ten, settled, check, expect, end } from './fixture.mjs';

const ctx = await fixture();
const {org, owner, equipment, job, part} = ctx;
const config = execFileSync('node_modules/.bin/supabase',['status','--workdir','.audit/replay','-o','env'],{encoding:'utf8',stdio:['ignore','pipe','ignore']});
const key = name => config.match(new RegExp('^'+name+'="([^"]+)"','m'))[1];
const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
const token = encode({alg:'HS256',typ:'JWT'})+'.'+encode({aud:'authenticated',role:'authenticated',sub:owner,exp:Math.floor(Date.now()/1000)+600});
const jwt = token+'.'+createHmac('sha256',key('JWT_SECRET')).update(token).digest('base64url');
const api = createClient('http://127.0.0.1:58621', key('ANON_KEY'), {
  accessToken: async () => jwt,
  global: { fetch: async (...args) => {
    const result = await fetch(...args);
    // Widen the interval between a successful cost read and the next write.
    if (String(args[0]).includes('/work_order_costs?') && args[1]?.method === 'GET') {
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    return result;
  }},
});
globalThis.replay = {ctx,api, dirtyRows:new Map()};
const stubs = {
  '@/integrations/supabase/client':'export const supabase=globalThis.replay.api;',
  '@/lib/authClaims':'export const requireAuthUserIdFromClaims=async()=>globalThis.replay.ctx.owner;',
  '@/utils/logger':'export const logger={error(){},debug(){},warn(){},info(){}};',
  '@/contexts/OrganizationContext':'export const useOrganization=()=>({currentOrganization:{id:globalThis.replay.ctx.org}});',
  '@/hooks/usePermissions':'export const usePermissions=()=>({canManageInventory:()=>true});',
  '@/hooks/useBulkEditRowState':'export const useBulkEditRowState=()=>({dirtyRows:globalThis.replay.dirtyRows});',
  '@/hooks/useBulkEditCommitResult':'export const bulkEditMutationOnError=()=>{}, useBulkEditCommitResult=(_,opts)=>opts;',
  '@/contexts/OfflineQueueContext':'export const useOfflineQueueOptional=()=>null;',
  '@/features/offline-queue/hooks/useQueuedLookups':'export const useQueuedItems=()=>[];',
  '@/features/work-orders/services/workOrderCostProfileHelpers':'export const fetchCreatorName=async()=>"test", fetchCreatorNameMap=async()=>new Map();',
  '@tanstack/react-query':'export const useMutation=o=>o,useQueryClient=()=>({}),useQuery=()=>{};',
  'sonner':'export const toast={};',
};
await build({
  stdin:{ contents:`
    export * from '@/features/work-orders/hooks/useWorkOrderCosts';
    export * from '@/features/inventory/hooks/useBulkEditInventory';
    export {createInventoryItem} from '@/features/inventory/services/inventoryService';
    export {WorkOrderService} from '@/features/work-orders/services/workOrderService';
  `,resolveDir:process.cwd()},
  outfile:'.audit/client.cjs', bundle:true, platform:'node', format:'cjs', packages:'external',
  tsconfig:'tsconfig.app.json',define:{'import.meta.env':'{}'},alias:{'@':process.cwd()+'/src'},
  plugins:[{name:'ui',setup(b){
    b.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'stub'}:undefined);
    b.onLoad({filter:/.*/,namespace:'stub'},({path})=>({contents:stubs[path]}));
  }}],
});
const app = (await import('../../.audit/client.cjs')).default;
const stock = () => db(`select quantity_on_hand from inventory_items where id='${part}'`);
const charge = async () => {
  const cost = id();
  await asUser(owner,`select record_work_order_charge('${org}','${cost}','${job}','Part',2,100,'${part}')`);
  const revision = await db(`select updated_at from work_order_costs where id='${cost}'`);
  return {costId:cost,organizationId:org,expectedUpdatedAt:revision};
};
function didWrite(results) {
  if (!results.some(r=>r.status==='fulfilled')) throw Error(results[0].reason.message);
}
await check('ID-003 delete one part charge',async()=>{
  const before=Number(await stock());
  const cost=await charge();
  const del=app.useDeleteWorkOrderCostWithInventoryRestore().mutationFn;
  didWrite(await settled(()=>del(cost)));
  expect(await stock(),before,'restored stock');
  expect(await db(`select count(*) from work_order_costs where id='${cost.costId}'`),0,'cost rows');
});
await check('ID-004 edit one part charge',async()=>{
  const before=Number(await stock());
  const cost=await charge();
  const edit=app.useUpdateWorkOrderCostWithInventory().mutationFn;
  const change = quantity=>edit({...cost,updateData:{quantity}});
  didWrite(await settled(()=>change(3)));
  expect(await stock(),before-3,'stock after changing 2 to 3');
  await settled(()=>change(1));
  expect(await stock(),before-3,'stock after stale edit');
});
await check('ID-006 bulk absolute quantity edit',async()=>{
  const row = (await api.from('inventory_items').select('*').eq('id',part).single()).data;
  const target=row.quantity_on_hand+2;
  globalThis.replay.dirtyRows.set(part,{quantity_on_hand:target});
  const save=app.useBulkEditInventory([row]).mutationFn;
  await ten(()=>save());
  expect(await stock(),target,'stock');
});
await check('ID-007 custom cost line',async()=>{
  const add=app.useCreateWorkOrderCost().mutationFn;
  const data={work_order_id:job,description:'Travel',quantity:1,unit_price_cents:123};
  didWrite(await settled(()=>add(data)));
  expect(await db(`select count(*) from work_order_costs where work_order_id='${job}' and description='Travel'`),1,'cost lines');
});
await check('ID-008 item plus opening balance',async()=>{
  const item=id();
  const create=()=>app.createInventoryItem(org,{name:'Opening',quantity_on_hand:4,low_stock_threshold:1,compatibleEquipmentIds:[equipment]},owner,item);
  didWrite(await settled(create));
  expect(await db(`select count(*) from inventory_transactions where inventory_item_id='${item}' and transaction_type='initial' and change_amount=4`),1,'opening movements');
  expect(await db(`select count(*) from equipment_part_compatibility where inventory_item_id='${item}'`),1,'equipment links');
});
await check('ID-028 lost work order response',async()=>{
  const service=new app.WorkOrderService(org);
  const data={id:id(),title:'Queued repair',description:'Retry',equipment_id:equipment,created_by:owner};
  const results=await ten(()=>service.create(data));
  const count=await db(`select count(*) from work_orders where organization_id='${org}' and title='Queued repair'`);
  if (count==='0') throw Error(results[0].error);
  expect(count,1,'work orders');
  expect(results.filter(r=>r.data?.id===data.id).length,10,'same id returned');
});
end();
