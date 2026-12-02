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
 await p.goto(origin+'/admin/customers',{waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'View account',exact:true}).click();await p.getByRole('heading',{name:'Latest orders',exact:true}).waitFor();await shot('customer-history-light');await p.getByRole('dialog').getByRole('button',{name:'Close dialog',exact:true}).click();
 await p.getByRole('button',{name:'Review suspension',exact:true}).click();const save=p.getByRole('button',{name:'Confirm access change',exact:true});assert.equal(await save.isDisabled(),true);await p.getByLabel('Reason for access change',{exact:true}).fill('Customer requested account suspension');await p.getByLabel('Confirm target email',{exact:true}).fill('jordan@example.invalid');await save.click();await p.getByRole('alert').filter({hasText:'This account changed'}).waitFor();assert.equal(await p.getByLabel('Reason for access change',{exact:true}).inputValue(),'Customer requested account suspension');await shot('customer-conflict-review');await p.getByRole('button',{name:'Cancel',exact:true}).click();await p.getByRole('button',{name:'Refresh accounts',exact:true}).click();
 await p.getByRole('button',{name:'Review suspension',exact:true}).click();await p.getByLabel('Reason for access change',{exact:true}).fill('Customer requested account suspension');await p.getByLabel('Confirm target email',{exact:true}).fill('jordan@example.invalid');await save.click();await p.getByRole('status').filter({hasText:'Account access updated'}).waitFor();assert.equal(writes[1].expected_version,0);assert.equal(writes[1].status,'Suspended');assert.equal(writes[1].confirm_email,'jordan@example.invalid');await shot('customer-suspended');
 await p.goto(origin+'/admin/super/admins',{waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'Review role',exact:true}).last().click();await p.getByLabel('New role',{exact:true}).selectOption('store_manager');await p.getByLabel('Reason for access change',{exact:true}).fill('Approved store manager appointment');await p.getByLabel('Confirm target email',{exact:true}).fill('casey@example.invalid');await shot('staff-role-review');await p.getByRole('button',{name:'Confirm access change',exact:true}).click();await p.getByRole('status').filter({hasText:'Account access updated'}).waitFor();assert.equal(writes.at(-1).action,'set_role');assert.equal(writes.at(-1).role,'store_manager');
 await p.getByRole('button',{name:'Archived reports',exact:true}).click();await p.getByText('staff_2026-W48.csv',{exact:true}).waitFor();await shot('staff-report-archive');
 role='accountant';await p.goto(origin+'/admin/customers',{waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'View account',exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'Review reactivation',exact:true}).count(),0);
 await p.getByRole('button',{name:'Switch to dark mode',exact:true}).click();await p.waitForTimeout(400);await shot('customer-directory-dark');for(const width of [390,768]){await p.setViewportSize({width,height:900});await p.waitForTimeout(400);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Customer directory overflow '+width);await shot('customer-directory-'+width);}
 assert.deepEqual(errors,[]);console.log('PASS customer history, reviewed suspension, conflict draft retention, staff role review, archived reports, accountant read-only mode, dark and mobile layouts. Synthetic APIs only.');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
