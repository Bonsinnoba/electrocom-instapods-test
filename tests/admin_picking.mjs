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
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const p=await browser.newPage({viewport:{width:1440,height:1000}});p.setDefaultTimeout(15000);const errors=[];p.on('pageerror',e=>errors.push(e.message));let authenticated=false,role='picker',shift=null,loseAccept=true;const writes=[],ops=new Set();const user=()=>({id:role==='picker'?6:2,name:role==='picker'?'Taylor Picker':'Sam Supervisor',email:'staff@example.invalid',role});
 const token=()=>Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.offline';
 const order={order_id:11,stage:'offered',picker_id:6,picker_name:'Taylor Picker',inspector_id:null,version:1,delivery_method:'pickup',ack_deadline:new Date(Date.now()+120000).toISOString().slice(0,19),items:[{id:11,product_id:1,name:'Precision sensor',product_code:'SNS-01',quantity:2,aisle:'A',rack:'2',bin:'4'}],assignment_history:[{id:1,kind:'initial',outcome:'offered',assigned_at:'2026-12-03 10:00:00',reason:'Idle picker with balanced workload.'}]};
 await p.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(req.resourceType()==='image')return route.fulfill({body:await readFile(resolve(root,'api/assets/brand/electrocom-logo.png')),contentType:'image/png'});if(!url.pathname.endsWith('.php'))return route.continue();const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-app-id,x-session-token,x-csrf-token','access-control-allow-methods':'GET,POST,OPTIONS'};if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});let response={success:true,data:[]};const name=url.pathname.split('/').pop();
 if(name==='brand_asset.php')return route.fulfill({body:await readFile(resolve(root,'api/assets/brand/electrocom-logo.png')),contentType:'image/png',headers});if(name==='login.php'){authenticated=true;response.data={access_token:token(),user:user()};}if(name==='refresh.php'){if(!authenticated)return route.fulfill({status:401,json:{success:false},headers});response.data={access_token:token(),user:user()};}if(name==='admin_pin.php')response.data={state:'unlocked',expires_at:Date.now()+25200000,lock_at:Date.now()+1800000,server_time:Date.now()};if(name==='super_settings.php')response.data={siteName:'ElectroCom'};if(name==='batch.php')response.data={products:[],categories:[],settings:{},orders:[],customers:[],admins:[],notifications:[]};
 if(name==='admin_orders.php')response.data=[{id:'ORD-11',amount:42,status:'shipped',delivery_method:'pickup',date:'2026-12-04 10:00:00',customer:'Test Customer',email:'customer@example.invalid',items:[],open_missing_items_count:0,fulfilment_timeline:{message:'Your order is ready for collection.',steps:['Order confirmed','Preparing your order','Quality check','Carefully packaging','Packed and ready','Ready for pickup','Collected'].map((label,i)=>({key:String(i),label,state:i===5?'current':i<5?'complete':'upcoming',date:i<6?'2026-12-04 10:00:00':null}))}}];
 if(name==='admin_picking.php'){
  if(req.method()==='POST'){const b=req.postDataJSON();writes.push(b);if(!ops.has(b.operation_key)){
   if(b.action==='availability')shift={id:1,available:1};
   else if(b.action==='accept')order.stage='picking';
   else if(b.action==='submit'){assert.equal(b.lines[0].missing,'0');assert.equal(b.lines[0].checked,true);order.stage='inspection';}
   else if(b.action==='claim_inspection'){order.inspector_id=2;order.inspector_name='Sam Supervisor';}
   else if(b.action==='inspect'){assert.equal(b.reviewed,true);assert.equal(typeof b.reason,'string');order.stage='packaging';}
   else if(b.action==='pack'){assert.equal(b.reviewed,true);order.stage='ready';}
   else if(b.action==='dispatch'){assert.equal(b.reviewed,true);order.stage='dispatched';}
   order.version++;ops.add(b.operation_key);
  }if(b.action==='accept'&&loseAccept){loseAccept=false;return route.abort('failed');}response.message='Picking workflow updated.';response.data={order_id:11};
  }else response.data={orders:order.stage==='dispatched'?[]:[order],shift:role==='picker'?shift:null,quality:{sample:0,orders_with_confirmed_errors:0},incidents:[],pickers:[{id:6,name:'Taylor Picker',available:1}],counts:[{stage:order.stage,count:1}],as_of:new Date().toISOString(),server_time:Date.now(),total:1,rules:'Idle pickers first. Quality advantage capped at 15%.'};
 }
 return route.fulfill({json:response,headers});});
 const shot=async name=>{if(out)await p.screenshot({path:resolve(out,name+'.png'),fullPage:true});};
 await p.goto(origin+'/admin/login');await p.getByLabel('Email address',{exact:true}).fill('staff@example.invalid');await p.getByLabel('Password',{exact:true}).fill('OfflineOnly!2026');await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.getByRole('heading',{name:'Your picking workspace',exact:true}).waitFor();await p.getByRole('button',{name:'Start shift & become available',exact:true}).click();await p.getByRole('button',{name:'Open order #11',exact:true}).click();await p.getByRole('button',{name:'Accept assigned work',exact:true}).click();await p.getByRole('dialog').getByRole('button',{name:'Retry original action',exact:true}).click();await p.getByRole('dialog').waitFor({state:'hidden'});assert.deepEqual(writes.filter(b=>b.action==='accept')[0],writes.filter(b=>b.action==='accept')[1]);
 await p.getByRole('button',{name:'Open order #11',exact:true}).click();await p.getByLabel('Missing quantity for line 11',{exact:true}).fill('0');await p.getByRole('checkbox',{name:'Item checked: Precision sensor',exact:true}).check();await p.getByRole('button',{name:'Finish picking',exact:true}).click();assert.equal(order.stage,'inspection');await p.getByRole('button',{name:'Open order #11',exact:true}).click();assert.equal(await p.getByRole('button',{name:'Start inspection',exact:true}).count(),0);await p.getByRole('button',{name:'Close order',exact:true}).click();
 role='super';await p.goto(origin+'/admin/picking');await p.getByRole('heading',{name:'Picking & inspection',exact:true}).waitFor();await p.getByRole('button',{name:'Open order #11',exact:true}).click();await p.getByRole('button',{name:'Start inspection',exact:true}).click();
 await p.getByRole('heading',{name:'Check the order before packaging',exact:true}).waitFor();
 assert.equal(await p.getByLabel('Missing quantity for line 11',{exact:true}).count(),0);
 assert.equal(await p.getByRole('button',{name:'Finish inspection',exact:true}).isDisabled(),true);
 await p.getByRole('button',{name:'Report a problem',exact:true}).click();
 await p.getByRole('checkbox',{name:'Wrong product or variant',exact:true}).check();
 await p.getByRole('checkbox',{name:'Wrong product or variant',exact:true}).uncheck();
 await p.getByRole('button',{name:'Hide problem details',exact:true}).click();
 await p.getByRole('checkbox',{name:'Item checked: Precision sensor',exact:true}).check();
 assert.equal(await p.getByRole('button',{name:'Finish inspection',exact:true}).isDisabled(),true);
 await p.getByRole('checkbox',{name:'Quality check complete: correct items, quantities and condition, with any problems recorded.',exact:true}).check();
 for(const width of [1440,390,768]){await p.setViewportSize({width,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await shot('inspection-'+width);}
 await p.getByRole('button',{name:'Finish inspection',exact:true}).click();assert.equal(order.stage,'packaging');await p.getByRole('heading',{name:'Next: package the inspected items',exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'Release for customer pickup',exact:true}).count(),0);await p.getByRole('checkbox',{name:'I have securely packaged all inspected items.',exact:true}).check();await p.getByRole('button',{name:'Confirm securely packaged',exact:true}).click();assert.equal(order.stage,'ready');await p.getByRole('heading',{name:'Next: release for customer collection',exact:true}).waitFor();await p.getByRole('button',{name:'Close order',exact:true}).click();
 await p.getByRole('button',{name:'Switch to dark mode',exact:true}).click();for(const width of [1440,390,768]){await p.setViewportSize({width,height:900});await p.getByRole('button',{name:'Open order #11',exact:true}).click();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await shot('picking-ready-dark-'+width);await p.getByRole('button',{name:'Close order',exact:true}).click();}await p.getByRole('button',{name:'Open order #11',exact:true}).click();await p.getByRole('checkbox',{name:'I checked this order is packed and ready for release.',exact:true}).check();await p.getByRole('button',{name:'Release for customer pickup',exact:true}).click();assert.equal(order.stage,'dispatched');
 await p.getByRole('link',{name:'Open order #11 for handover',exact:true}).click();
 await p.getByRole('heading',{name:'ORD-11',exact:true}).waitFor();
 await p.getByRole('button',{name:'Enter customer handover code',exact:true}).click();
 await p.getByRole('heading',{name:'Verify customer handover',exact:true}).waitFor();
 assert.equal(await p.getByRole('dialog').locator('.tool-step').count(),7);
 assert.equal(await p.getByLabel('Customer pickup code',{exact:true}).isVisible(),true);assert.equal(await p.getByLabel('Customer pickup code',{exact:true}).evaluate(el=>el===document.activeElement),true);
 await shot('customer-timeline-handover');
 order.stage='inspection';order.items[0].reported_missing=1;order.version++;
 await p.goto(origin+'/admin/picking');await p.getByRole('button',{name:'Open order #11',exact:true}).click();
 assert.equal(await p.getByLabel('Missing quantity for line 11',{exact:true}).inputValue(),'1');
 assert.equal(await p.getByRole('checkbox',{name:'I verified this reported shortage is genuine',exact:true}).isChecked(),false);
 await p.getByRole('checkbox',{name:'I verified this reported shortage is genuine',exact:true}).check();
 await p.getByRole('checkbox',{name:'Item checked: Precision sensor',exact:true}).check();
 await p.getByRole('checkbox',{name:'Quality check complete: correct items, quantities and condition, with any problems recorded.',exact:true}).check();
 await shot('inspection-reported-shortage');await p.getByRole('button',{name:'Finish inspection',exact:true}).click();
 assert.equal(writes.at(-1).lines[0].missing,'1');assert.equal(writes.at(-1).lines[0].confirmed_missing,true);
 assert.deepEqual(errors,[]);console.log('PASS picker shift, immutable accept retry, quantity checks, independent inspection, packaging/dispatch gates and responsive dark layouts. Synthetic APIs only.');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
