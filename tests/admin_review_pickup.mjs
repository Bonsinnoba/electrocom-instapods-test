// Production-build browser checks with synthetic API responses only.
// Build admin-panel first, then: node tests/admin_review_pickup.mjs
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
try {
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const p=await browser.newPage({viewport:{width:1440,height:1000}});p.setDefaultTimeout(15000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 let authenticated=false,conflict=true;const writes=[];
 const user={id:2,name:'Alex Morgan',email:'staff@example.invalid',role:'super'};
 const token=()=>Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.offline';
 const reviews=[{id:1,product_id:1,product_name:'Temperature sensor',user_name:'Customer',rating:4,comment:'Works well with the controller.',created_at:'2026-12-02',is_hidden:0,version:'initial',images:[{id:'abc',url:'review_image.php?id=abc'}]}];
 const locations=[{id:1,name:'Accra collection',address:'12 Test Street',city:'Accra',fee:'5.25',latitude:'5.6',longitude:'-0.2',pickup_deadline_days:7,is_active:1,admin_version:0,order_count:3,reservation_count:0}];
 await p.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.pathname.endsWith('.php')){
  const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-app-id,x-session-token,x-csrf-token','access-control-allow-methods':'GET,POST,OPTIONS'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});let response={success:true,data:[]},status=200;const name=url.pathname.split('/').pop();
  if(name==='review_image.php'){assert.ok(req.headers()['authorization'],'Private pictures require staff authentication');return route.fulfill({body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'),contentType:'image/png',headers});}
  if(name==='brand_asset.php')return route.fulfill({body:await readFile(resolve(root,'api/assets/brand/electrocom-logo.png')),contentType:'image/png',headers});
  if(name==='login.php'){authenticated=true;response.data={access_token:token(),user};}
  if(name==='refresh.php'){status=authenticated?200:401;response={success:authenticated,data:authenticated?{access_token:token(),user}:null};}
  if(name==='admin_pin.php')response.data={state:'unlocked',expires_at:Date.now()+25200000,lock_at:Date.now()+1800000,server_time:Date.now()};
  if(name==='super_settings.php')response.data={siteName:'ElectroCom',sessionTimeout:420};
  if(name==='batch.php')response.data={products:[],categories:[],settings:{},orders:[],customers:[],admins:[],notifications:[]};
  if(name==='admin_reviews.php'){
   if(req.method()==='POST'){const body=req.postDataJSON();assert.equal(body.reviewed,true);writes.push({name,...body});if(conflict){conflict=false;status=409;response={success:false,message:'This review changed. Reload before moderating.'};}else{reviews[0].is_hidden=body.action==='hide'?1:0;reviews[0].version+='-next';response.message='Moderation saved';}}
   else response.data={items:reviews,total:reviews.length,page:1};
  }
  if(name==='admin_pickup_locations.php'){
   if(req.method()==='POST'){const body=req.postDataJSON();assert.equal(body.reviewed,true);writes.push({name,...body});if(body.action==='create')locations.push({...body,id:2,admin_version:0});else Object.assign(locations.find(x=>x.id===body.id),body,{admin_version:body.expected_version+1});response.message='Pickup location saved.';}
   else response.data=locations;
  }
  return route.fulfill({status,json:response,headers});
 }return url.origin===origin?route.continue():route.abort();});
 const shot=async name=>{if(out)await p.screenshot({path:resolve(out,name+'.png'),fullPage:true});};
 await p.goto(origin+'/admin/login');await p.getByLabel('Email address',{exact:true}).fill(user.email);await p.getByLabel('Password',{exact:true}).fill('OfflineOnly!2026');await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.waitForURL(/admin\/?$/);
 await p.goto(origin+'/admin/marketing?tool=reviews');await p.getByRole('heading',{name:'Review moderation',exact:true}).waitFor();await p.getByRole('button',{name:'View 1 picture',exact:true}).click();await p.getByAltText('Review picture 1',{exact:true}).waitFor();await p.waitForFunction(()=>document.querySelector('.tool-dialog-body img')?.naturalWidth>0);await p.getByRole('dialog').getByRole('button',{name:/Close/}).click();await p.getByRole('button',{name:'Review hiding',exact:true}).click();assert.equal(await p.getByRole('button',{name:'Confirm moderation',exact:true}).isDisabled(),true);await p.getByLabel('Moderation reason',{exact:true}).fill('Contains unrelated private information');await p.getByRole('checkbox',{name:'I reviewed this feedback and its visibility change.',exact:true}).check();await p.getByRole('button',{name:'Confirm moderation',exact:true}).click();await p.getByRole('alert').filter({hasText:'This review changed'}).last().waitFor();assert.equal(reviews[0].is_hidden,0);await p.getByRole('button',{name:'Cancel',exact:true}).click();await p.getByRole('button',{name:'Refresh',exact:true}).click();await p.getByRole('button',{name:'Review hiding',exact:true}).click();await p.getByLabel('Moderation reason',{exact:true}).fill('Contains unrelated private information');await p.getByRole('checkbox').check();await shot('review-moderation');await p.getByRole('button',{name:'Confirm moderation',exact:true}).click();await p.getByRole('button',{name:'Review restoration',exact:true}).waitFor();assert.equal(reviews[0].is_hidden,1);
 await p.goto(origin+'/admin/super/pickup-locations');await p.getByRole('button',{name:'Edit location',exact:true}).click();assert.equal(await p.getByLabel('Location name',{exact:true}).isDisabled(),true);assert.equal(await p.getByLabel('Pickup fee (GHS)',{exact:true}).isDisabled(),false);await p.getByLabel('Pickup fee (GHS)',{exact:true}).fill('7.50');await p.getByRole('button',{name:'Review changes',exact:true}).click();assert.equal(await p.getByRole('button',{name:'Save reviewed location',exact:true}).isDisabled(),true);await p.getByLabel('Reason for location change',{exact:true}).fill('Reviewed updated collection service fee');await p.getByRole('checkbox').check();await shot('pickup-location-review');await p.getByRole('button',{name:'Save reviewed location',exact:true}).click();await p.getByRole('status').filter({hasText:'Pickup location saved.'}).waitFor();assert.equal(locations[0].fee,'7.50');assert.equal(writes.at(-1).expected_version,0);
 await p.getByRole('button',{name:'Add location',exact:true}).click();await p.getByLabel('Location name',{exact:true}).fill('Kumasi collection');await p.getByLabel('Street address',{exact:true}).fill('45 Test Road');await p.getByRole('button',{name:'Review changes',exact:true}).click();await p.getByLabel('Reason for location change',{exact:true}).fill('Open additional reviewed collection point');await p.getByRole('checkbox').check();await p.getByRole('button',{name:'Save reviewed location',exact:true}).click();await p.getByRole('cell',{name:'Kumasi collection45 Test Road',exact:true}).count();await p.getByText('Kumasi collection',{exact:true}).waitFor();assert.ok(writes.at(-1).creation_key.length>20);
 await p.getByRole('button',{name:'Switch to dark mode',exact:true}).click();for(const width of [1440,390,768]){await p.setViewportSize({width,height:900});await p.waitForTimeout(250);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Pickup overflow '+width);await shot('pickup-dark-'+width);}

 await p.setViewportSize({width:1440,height:600});
 const scrollbarState=selector=>p.locator(selector).evaluate(el=>({width:getComputedStyle(el).scrollbarWidth,color:getComputedStyle(el).scrollbarColor,scheme:getComputedStyle(el).colorScheme}));
 for(const selector of ['html','.sidebar-nav','.tool-table-scroll']){const style=await scrollbarState(selector);assert.equal(style.width,'thin');assert.equal(style.color,'rgb(82, 101, 122) rgb(20, 32, 45)');assert.equal(style.scheme,'dark');}
 await p.locator('.sidebar-nav').evaluate(el=>{el.scrollTop=100;});assert.ok(await p.locator('.sidebar-nav').evaluate(el=>el.scrollTop>0),'Sidebar remains scrollable');
 await p.getByRole('button',{name:'Add location',exact:true}).click();
 assert.equal((await scrollbarState('.tool-dialog-body')).color,'rgb(82, 101, 122) rgb(20, 32, 45)');
 await p.locator('.tool-dialog-body').evaluate(el=>{el.scrollTop=200;});assert.ok(await p.locator('.tool-dialog-body').evaluate(el=>el.scrollTop>0),'Short-window dialog remains scrollable');await shot('pickup-dialog-dark-scrollbar');
 await p.getByRole('button',{name:'Cancel',exact:true}).click();await p.getByRole('button',{name:'Switch to light mode',exact:true}).click();
 for(const selector of ['html','.sidebar-nav','.tool-table-scroll']){const style=await scrollbarState(selector);assert.equal(style.color,'rgb(154, 168, 183) rgb(237, 241, 245)');assert.equal(style.scheme,'light');}
 await p.getByRole('button',{name:'Add location',exact:true}).click();assert.equal((await scrollbarState('.tool-dialog-body')).color,'rgb(154, 168, 183) rgb(237, 241, 245)');await shot('pickup-dialog-light-scrollbar');await p.getByRole('button',{name:'Cancel',exact:true}).click();
 assert.deepEqual(errors,[]);console.log('PASS reviewed hide/restore controls, conflict preservation, pickup review gating, history protection, create request keys, dark and mobile layouts, themed viewport/sidebar/table/dialog scrollbars and short-window scrolling. Synthetic APIs only.');
} finally {if(browser)await browser.close();await new Promise(r=>server.close(r));}
