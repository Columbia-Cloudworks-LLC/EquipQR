import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { fixture } from './fixture.mjs';

const ctx = await fixture();
const {owner} = ctx;
const config = execFileSync('node_modules/.bin/supabase',['status','--workdir','.audit/replay','-o','env'],{encoding:'utf8',stdio:['ignore','pipe','ignore']});
const key = name => config.match(new RegExp('^'+name+'="([^"]+)"','m'))[1];
const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
const token = encode({alg:'HS256',typ:'JWT'})+'.'+encode({aud:'authenticated',role:'authenticated',sub:owner,exp:Math.floor(Date.now()/1000)+600});
const jwt = token+'.'+createHmac('sha256',key('JWT_SECRET')).update(token).digest('base64url');
try {
  execFileSync('deno',['run','--config','supabase/functions/deno.json','--node-modules-dir=none',
    '--allow-env','--allow-read','--allow-sys','--allow-net=127.0.0.1:58621','--allow-import=esm.sh:443,jsr.io:443','dev/replay/edge.ts'],{
      stdio:'inherit', env:{PATH:process.env.PATH,HOME:process.env.HOME,SUPABASE_URL:'http://127.0.0.1:58621',
        SUPABASE_ANON_KEY:key('ANON_KEY'),SUPABASE_SERVICE_ROLE_KEY:key('SERVICE_ROLE_KEY'),
        LOCAL_FIXTURE:JSON.stringify({...ctx,token:jwt}),GITHUB_PAT:'test',VAPID_PUBLIC_KEY:'test',VAPID_PRIVATE_KEY:'test',
        QBO_USE_SANDBOX:'true'},
    });
} catch {process.exitCode=1;}
