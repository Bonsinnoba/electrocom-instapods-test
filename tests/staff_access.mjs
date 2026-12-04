// Production-build browser checks with synthetic API responses only.
// Build admin-panel first, then: node tests/admin_homepage_media.mjs
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat,mkdir} from 'node:fs/promises';
import {resolve,extname,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),dist=resolve(root,'admin-panel/dist');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const pathname=decodeURIComponent(new URL(req.url,'http://local').pathname).replace(/^\/admin\/?/,'');let file=resolve(dist,pathname||'index.html');if(!file.startsWith(dist))throw Error('Invalid path');try{if(!(await stat(file)).isFile())file=resolve(dist,'index.html');}catch{file=resolve(dist,'index.html');}res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const out=process.env.ADMIN_SCREENSHOTS; if(out)await mkdir(out,{recursive:true});


let browser;
try{
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const p=await browser.newPage({viewport:{width:1440,height:1000}});p.setDefaultTimeout(15000);const errors=[];p.on('pageerror',e=>errors.push(e.message));let authenticated=false,role='super',shift=null,loseAccept=true;const writes=[],ops=new Set();const user=()=>({id:role==='picker'?6:2,name:role==='picker'?'Taylor Picker':'Sam Supervisor',email:'staff@example.invalid',role});
 let denyStaff=false;const policy={id:1,enabled:0,closed:0,weekly:[],version:0};const access={policy,staff:[{id:6,name:'Taylor Picker',role:'picker'}],overrides:[],timezone:'Africa/Accra'};const accessWrites=[];
 const token=()=>Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.offline';
 const order={order_id:11,stage:'offered',picker_id:6,picker_name:'Taylor Picker',inspector_id:null,version:1,delivery_method:'pickup',ack_deadline:new Date(Date.now()+120000).toISOString().slice(0,19),items:[{id:11,product_id:1,name:'Precision sensor',product_code:'SNS-01',quantity:2,aisle:'A',rack:'2',bin:'4'}],assignment_history:[{id:1,kind:'initial',outcome:'offered',assigned_at:'2026-12-03 10:00:00',reason:'Idle picker with balanced workload.'}]};
 await p.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(req.resourceType()==='image')return route.fulfill({body:await readFile(resolve(root,'api/assets/brand/electrocom-logo.png')),contentType:'image/png'});if(!url.pathname.endsWith('.php'))return route.continue();const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-app-id,x-session-token,x-csrf-token','access-control-allow-methods':'GET,POST,OPTIONS'};if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});let response={success:true,data:[]};const name=url.pathname.split('/').pop();
 if(name==='brand_asset.php')return route.fulfill({body:await readFile(resolve(root,'api/assets/brand/electrocom-logo.png')),contentType:'image/png',headers});if(name==='login.php'){authenticated=true;response.data={access_token:token(),user:user()};}if(name==='refresh.php'){if(!authenticated)return route.fulfill({status:401,json:{success:false},headers});response.data={access_token:token(),user:user()};}if(name==='admin_pin.php')response.data={state:'unlocked',expires_at:Date.now()+25200000,lock_at:Date.now()+1800000,server_time:Date.now()};if(name==='super_settings.php')response.data={siteName:'ElectroCom'};if(name==='batch.php')response.data={products:[],categories:[],settings:{},orders:[],customers:[],admins:[],notifications:[]};
 if(name==='admin_staff_access.php'){
  if(req.method()==='POST'){const b=req.postDataJSON();accessWrites.push(b);assert.equal(b.password,'OfflineOnly!2026');assert.ok(b.reason.length>=8);assert.equal(b.expected_version,policy.version);if(b.action==='policy')Object.assign(policy,{enabled:Number(b.enabled),closed:Number(b.closed),weekly:b.weekly});else access.overrides=[{user_id:b.user_id,allowed_until:b.allowed_until,blocked_until:b.blocked_until,weekly:b.weekly,reason:b.reason}];policy.version++;response.message='Staff access updated.';}response.data=access;
 }
 if(name==='admin_picking.php'&&denyStaff)return route.fulfill({status:403,json:{success:false,message:'Staff access closed.',data:{code:'STAFF_ACCESS_CLOSED'}},headers});
 if(name==='admin_picking.php'){
  if(req.method()==='POST'){const b=req.postDataJSON();writes.push(b);if(!ops.has(b.operation_key)){
   if(b.action==='availability')shift={id:1,available:1};
   else if(b.action==='accept')order.stage='picking';
   else if(b.action==='submit'){assert.equal(b.lines[0].missing,'0');assert.equal(b.lines[0].checked,true);order.stage='inspection';}
   else if(b.action==='claim_inspection'){order.inspector_id=2;order.inspector_name='Sam Supervisor';}
   else if(b.action==='inspect'){assert.equal(b.reviewed,true);assert.ok(b.reason.length>=8);order.stage='packaging';}
   else if(b.action==='pack'){assert.equal(b.reviewed,true);order.stage='ready';}
   else if(b.action==='dispatch'){assert.equal(b.reviewed,true);order.stage='dispatched';}
   order.version++;ops.add(b.operation_key);
  }if(b.action==='accept'&&loseAccept){loseAccept=false;return route.abort('failed');}response.message='Picking workflow updated.';response.data={order_id:11};
  }else response.data={orders:order.stage==='dispatched'?[]:[order],shift:role==='picker'?shift:null,quality:{sample:0,orders_with_confirmed_errors:0},incidents:[],pickers:[{id:6,name:'Taylor Picker',available:1}],counts:[{stage:order.stage,count:1}],as_of:new Date().toISOString(),server_time:Date.now(),total:1,rules:'Idle pickers first. Quality advantage capped at 15%.'};
 }
 return route.fulfill({json:response,headers});});
 const shot=async name=>{if(out)await p.screenshot({path:resolve(out,name+'.png'),fullPage:true});};
 await p.goto(origin+'/admin/login');await p.getByLabel('Email address',{exact:true}).fill('staff@example.invalid');await p.getByLabel('Password',{exact:true}).fill('OfflineOnly!2026');await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(url=>!url.pathname.endsWith('/login'));await p.goto(origin+'/admin/super/settings');
 await p.getByRole('heading',{name:'Staff access schedule',exact:true}).waitFor();
 await p.getByRole('checkbox',{name:'Enforce weekly staff access hours',exact:true}).check();await p.getByRole('checkbox',{name:'Monday',exact:true}).check();await p.getByLabel('Monday opening time',{exact:true}).fill('08:30');await p.getByLabel('Monday closing time',{exact:true}).fill('18:00');
 await p.getByRole('checkbox',{name:'Close staff access now (approved overtime exceptions remain valid)',exact:true}).check();await p.getByLabel('Reason',{exact:true}).fill('Approved closing hours for sample shop');await p.getByLabel('Confirm current password',{exact:true}).fill('OfflineOnly!2026');await p.getByRole('button',{name:'Save shop-wide access',exact:true}).click();await p.getByText('Staff access updated.',{exact:true}).waitFor();assert.deepEqual(accessWrites[0].weekly,[{day:1,start:'08:30',end:'18:00'}]);
 await p.getByLabel('Staff access account',{exact:true}).selectOption('6');await p.getByLabel('Individual access rule',{exact:true}).selectOption('allow');await p.getByLabel('Expiry (Africa/Accra)',{exact:true}).fill(new Date(Date.now()+3600000).toISOString().slice(0,16));await p.getByLabel('Confirm current password',{exact:true}).fill('OfflineOnly!2026');await p.getByRole('button',{name:'Save employee access',exact:true}).click();await p.waitForFunction(()=>document.querySelector('input[autocomplete="current-password"]')?.value==='');assert.equal(accessWrites.at(-1).user_id,6);assert.ok(accessWrites.at(-1).allowed_until);
 for(const width of [1440,390,768]){await p.setViewportSize({width,height:1000});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await shot('staff-access-'+width);if(width===1440&&out)await p.locator('section').filter({has:p.getByRole('heading',{name:'Staff access schedule',exact:true})}).last().screenshot({path:resolve(out,'staff-access-help.png')});}
 role='picker';denyStaff=true;await p.goto(origin+'/admin/picking');await p.getByRole('button',{name:'Sign in',exact:true}).waitFor();assert.equal(await p.getByRole('heading',{name:'Your picking workspace',exact:true}).count(),0);assert.deepEqual(errors,[]);console.log('PASS super-admin weekly access, immediate closure, scoped overtime, optimistic versions, password confirmation, responsive layouts and immediate concealment on backend closure. Synthetic APIs only.');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
