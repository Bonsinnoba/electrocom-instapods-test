// Production-build browser checks with synthetic API responses only.
// Build admin-panel first, then: node tests/admin_workspace.mjs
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
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const p=await browser.newPage({viewport:{width:1440,height:1000}});p.setDefaultTimeout(20000);p.setDefaultNavigationTimeout(60000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 let authenticated=false,role='super',conflict=true;const writes=[];
 const user=()=>({id:2,name:'Alex Morgan',email:'staff@example.invalid',role});
 const token=()=>Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.offline';
 const coupons=[{id:1,code:'SENSORS10',discount_type:'percent',discount_value:10,min_spend:50,max_uses:100,current_uses:5,valid_until:null,is_active:1,admin_version:3,products:[{product_id:1,product_name:'Precision sensor'}],categories:['Sensors']}];
 const rows=[{id:1,name:'Jordan Ellis',email:'jordan@example.invalid',phone:'0240000000',role:'customer',status:'Active',admin_version:0,orders_count:3,paid_order_value:125.50,address:'Accra',orders:[{id:10,order_number:'ORD-10',status:'delivered',total_amount:125.5,created_at:'2026-12-02 12:00:00'}],access_history:[]},{id:4,name:'Casey Staff',email:'casey@example.invalid',role:'marketing',status:'Active',admin_version:0,orders_count:0,paid_order_value:0}];
 await p.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url());if(u.pathname.endsWith('.php')){
   const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-app-id,x-session-token,x-csrf-token','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS'};
   if(q.method()==='OPTIONS')return r.fulfill({status:204,headers});
   let response={success:true,data:[]},status=200;const name=u.pathname.split('/').pop();
   if(name==='brand_asset.php')return r.fulfill({body:await readFile(resolve(root,'api/assets/brand/electrocom-logo.png')),contentType:'image/png',headers});
   if(name==='admin_pin.php')response.data={state:'unlocked',expires_at:Date.now()+25200000,lock_at:Date.now()+1800000,server_time:Date.now()};
   if(name==='login.php'){authenticated=true;response.data={access_token:token(),user:user()};}
   if(name==='refresh.php'){status=authenticated?200:401;response={success:authenticated,data:authenticated?{access_token:token(),user:user()}:null};}
   if(name==='check_user_status.php')response.data={user:user()};
   if(name==='auth_check.php'){response=authenticated?{success:true,user:user(),access_token:token()}:{success:false};}
   if(name==='super_settings.php')response.data={siteName:'ElectroCom',sessionTimeout:120};
   if(name==='batch.php')response.data={products:[],categories:[],settings:{},orders:[],customers:[],admins:[],notifications:[]};
   if(name==='admin_catalog.php')response.data=[{id:1,name:'Precision sensor',status:'active',price:100},{id:2,name:'Module B',status:'active',price:40}];
   if(name==='admin_categories.php')response.data=[{id:1,name:'Sensors'},{id:2,name:'Modules'}];
   if(name==='coupons.php'){
    if(q.method()==='POST'){const b=q.postDataJSON();writes.push(b);if(conflict){status=409;response={success:false,message:'This coupon changed. Close the editor and refresh before saving.'};conflict=false;}else{coupons[0]={...coupons[0],...b,products:b.product_ids.map(id=>({product_id:id})),categories:b.categories,admin_version:4};}}
    else response.data=coupons;
   }
   if(name==='admin_customers.php'){
    if(q.method()==='POST'){const b=q.postDataJSON();writes.push(b);if(conflict){status=409;response={success:false,message:'This account changed. Close this review and refresh before trying again.'};conflict=false;}else{const row=rows.find(x=>x.id===b.id);row[b.action==='set_role'?'role':'status']=b[b.action==='set_role'?'role':'status'];row.admin_version++;response.data=row;}}
    else response.data=u.searchParams.has('id')?rows.find(x=>String(x.id)===u.searchParams.get('id')):u.searchParams.get('scope')==='all'?rows:rows.filter(x=>x.role==='customer');
   }
   if(name==='admin_reports_list.php')response.data=[{filename:'staff_2026-W48.csv',created_at:'2026-12-02',size:2400}];
   return r.fulfill({status,json:response,headers});
  }return u.origin===origin?r.continue():r.abort();
 });
 const shot=async name=>{if(out)await p.screenshot({path:resolve(out,name+'.png'),fullPage:true});};
 await p.goto(origin+'/admin/login',{waitUntil:'domcontentloaded'});
 await p.getByLabel('Email address',{exact:true}).fill('staff@example.invalid');await p.getByLabel('Password',{exact:true}).fill('OfflineOnly!2026');await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(/admin\/?$/);
 await p.goto(origin+'/admin/marketing?tool=coupons',{waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'Review coupon',exact:true}).click();assert.equal(await p.getByLabel('Eligible products',{exact:true}).inputValue(),'selected');assert.equal(await p.getByRole('checkbox',{name:'Precision sensor',exact:true}).isChecked(),true);assert.equal(await p.getByRole('checkbox',{name:'Sensors',exact:true}).isChecked(),true);assert.equal(await p.getByLabel('Coupon code',{exact:true}).isDisabled(),true);await p.getByLabel('Discount percentage',{exact:true}).fill('15');await p.getByLabel('Reason for coupon change',{exact:true}).fill('Approved sensor promotion update');const save=p.getByRole('button',{name:'Save reviewed coupon',exact:true});assert.equal(await save.isDisabled(),true);await p.getByRole('checkbox',{name:'I reviewed the discount, eligibility, redemption limit and active status.',exact:true}).check();await save.click();await p.getByRole('alert').filter({hasText:'This coupon changed'}).waitFor();assert.equal(await p.getByLabel('Discount percentage',{exact:true}).inputValue(),'15');await shot('coupon-conflict-review');await p.getByRole('button',{name:'Cancel',exact:true}).click();await p.getByRole('button',{name:'Refresh coupons',exact:true}).click();await p.getByRole('button',{name:'Review coupon',exact:true}).click();await p.getByLabel('Coupon status',{exact:true}).selectOption('0');await p.getByLabel('Reason for coupon change',{exact:true}).fill('Promotion period has concluded');await p.getByRole('checkbox',{name:'I reviewed the discount, eligibility, redemption limit and active status.',exact:true}).check();await shot('coupon-disable-review');await save.click();await p.getByRole('status').filter({hasText:'Coupon saved'}).waitFor();assert.deepEqual(writes.at(-1).product_ids,[1]);assert.deepEqual(writes.at(-1).categories,['Sensors']);assert.equal(writes.at(-1).expected_version,3);assert.equal(writes.at(-1).is_active,0);
 await p.getByRole('button',{name:'Create coupon',exact:true}).click();assert.equal(await p.getByLabel('Coupon status',{exact:true}).inputValue(),'0');await p.getByLabel('Eligible products',{exact:true}).selectOption('selected');await p.getByLabel('Coupon code',{exact:true}).fill('MODULES20');await p.getByLabel('Discount percentage',{exact:true}).fill('20');await p.getByRole('checkbox',{name:'Module B',exact:true}).check();await p.getByLabel('Reason for coupon change',{exact:true}).fill('New module campaign under review');await shot('coupon-new-draft');await p.getByRole('button',{name:'Cancel',exact:true}).click();await p.getByRole('button',{name:'Switch to dark mode',exact:true}).click();await p.waitForTimeout(400);await shot('coupon-controls-dark');for(const width of [390,768]){await p.setViewportSize({width,height:900});await p.waitForTimeout(400);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Coupon overflow '+width);await shot('coupon-controls-'+width);}
 assert.deepEqual(errors,[]);console.log('PASS coupon targeting survives edit/disable, stale conflicts retain draft, redemption code is locked, reviewed save gating, new coupons start disabled, dark and mobile layouts. Synthetic APIs only.');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
