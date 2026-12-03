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
 let authenticated=false,role='super',saved=null;
 const user=()=>({id:2,name:'Alex Morgan',email:'staff@example.invalid',role,is_active:1});
 const token=()=>Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.offline';
 const settings={siteName:'ElectroCom',primaryColor:'#356b8f',accentColor:'#b87830',fontFamily:'Inter',siteLogoUrl:'brand_asset.php?v=1',siteEmail:'support@example.invalid',phone1:'0240000000',businessHours:'Mon–Fri, 9am–5pm',siteTagline:'Parts for your next project',vatRate:0,allowRegistration:true,allowCardPayment:true,allowDoorToDoorDelivery:false,doorToDoorThreshold:400,integrityDiscountThreshold:5000,integrityDiscountPct:10,maintenanceMode:false,passwordMinLength:8,maxLoginAttempts:5,sessionTimeout:120};
 const analytics={total_revenue:28450,total_orders:142,total_customers:87,pending_orders:4,revenue_online:18300,revenue_pos:10150,low_stock_count:2,revenue_chart:[{date:'2026-12-01',online_revenue:300,pos_revenue:250},{date:'2026-12-02',online_revenue:410,pos_revenue:180}],recent_activity:[{id:1042,customer_name:'Jordan Ellis',order_type:'online',status:'processing',total_amount:145}],strategic_insights:{ship_efficiency:4}};
 const products=[{id:1,name:'Precision sensor module',description:'Compact sensor for prototyping',category:'Sensors',price:45,stock_quantity:12,status:'active',image_url:'',rating:4}];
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
   if(name==='super_settings.php'){if(q.method()==='POST'){saved=q.postDataJSON();Object.assign(settings,saved);}response.data=settings;}
   if(name==='admin_analytics.php')response.data=analytics;
   if(name==='get_products.php'||name==='admin_catalog.php')response.data=products;
   if(name==='admin_categories.php')response.data=[{id:1,name:'Sensors',slug:'sensors',is_active:1}];
   if(name==='batch.php')response.data={products,categories:[{id:1,name:'Sensors'}],settings,orders:[],customers:[],admins:[],notifications:[]};
   if(['admin_slider.php','admin_partners.php'].includes(name))response.data={version:0,items:[]};
   if(name==='admin_picking.php')response.data={orders:[],counts:[],incidents:[],pickers:[],shift:null,quality:null,server_time:Date.now(),as_of:new Date().toISOString(),rules:'Idle pickers first.'};
   if(name==='flash_sale_banner_settings.php')response.data={is_enabled:1,promotion_items_limit:5,flash_sale_enabled:1,new_arrivals_enabled:1,popular_enabled:1};
   return r.fulfill({status,json:response,headers});
  }
  return u.origin===origin?r.continue():r.abort();
 });
 const shot=async name=>{if(out)await p.screenshot({path:resolve(out,name+'.png'),fullPage:true});};
 await p.goto(origin+'/admin/login',{waitUntil:'domcontentloaded'});await p.getByRole('heading',{name:'Sign in to your workspace'}).waitFor();await shot('admin-login-light');
 await p.getByLabel('Email address',{exact:true}).fill('staff@example.invalid');await p.getByLabel('Password',{exact:true}).fill('OfflineOnly!2026');await p.getByRole('button',{name:'Show password'}).click();assert.equal(await p.getByLabel('Password',{exact:true}).getAttribute('type'),'text');await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.getByRole('heading',{name:'Store overview',exact:true}).waitFor();await shot('admin-overview-light');
 assert.equal(await p.locator('.sidebar-nav-link.active').count(),1);assert.equal(await p.getByText('+15.4%',{exact:true}).count(),0);
 await p.getByRole('button',{name:'Switch to dark mode'}).click();await p.waitForTimeout(150);assert.equal(await p.evaluate(()=>document.body.classList.contains('dark-mode')),true);await shot('admin-overview-dark');
 await p.locator('.sidebar-nav').getByRole('link',{name:'Store settings',exact:true}).click();await p.getByRole('heading',{name:'Store settings',exact:true}).waitFor();await p.locator('#siteEmail').waitFor();assert.equal(await p.locator('input[name=primaryColor],input[name=siteName],input[name=twoFactorAdmin],input[name=backupFrequency]').count(),0);await shot('admin-settings-dark');
 await p.locator('#siteEmail').fill('new-support@example.invalid');await p.getByRole('button',{name:'Save changes',exact:true}).click();await p.getByText('All changes saved',{exact:true}).waitFor();await p.waitForFunction(()=>document.querySelector('input#siteEmail')?.value==='new-support@example.invalid');assert.deepEqual(saved,{siteEmail:'new-support@example.invalid'});
 await p.getByRole('button',{name:'Switch to light mode'}).click();await shot('admin-settings-light');
 await p.locator('.sidebar-nav').getByRole('link',{name:'Catalog',exact:true}).click();await p.getByRole('button',{name:'Add Product',exact:true}).waitFor();await shot('admin-catalog-light');
 await p.locator('.sidebar-nav').getByRole('link',{name:'Homepage & promotions',exact:true}).click();await p.getByRole('button',{name:'Automatic promotions',exact:true}).click();await p.getByRole('heading',{name:'Automatic product promotions',exact:true}).waitFor();assert.equal(await p.getByLabel('Maximum promotional products',{exact:true}).count(),1);assert.equal(await p.getByText('Low Stock Alert',{exact:true}).count(),0);await shot('admin-promotions-light');
 for(const width of [1024,768,390]){await p.setViewportSize({width,height:844});await p.goto(origin+'/admin/super/settings',{waitUntil:'domcontentloaded'});await p.locator('#siteEmail').waitFor();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'settings horizontal overflow '+width);if(width<=900){const menu=p.getByRole('button',{name:'Open navigation',exact:true});await menu.click();assert.equal(await p.locator('#admin-navigation').evaluate(e=>getComputedStyle(e).visibility),'visible');assert.equal(await p.locator('.admin-workspace').evaluate(e=>e.inert),true);await p.keyboard.press('Escape');assert.equal(await p.locator('.admin-workspace').evaluate(e=>e.inert),false);}if(width===390)await shot('admin-settings-mobile');}
 // Role visibility is presentation only; backend authorization is tested separately.
 role='picker';await p.setViewportSize({width:1440,height:1000});await p.goto(origin+'/admin/',{waitUntil:'domcontentloaded'});await p.locator('.sidebar-nav-link').first().waitFor();await p.waitForTimeout(150);assert.equal(await p.locator('.sidebar-nav').getByRole('link',{name:'Store settings',exact:true}).count(),0);assert.equal(await p.locator('.sidebar-nav').getByRole('link',{name:'Catalog',exact:true}).count(),0);
 assert.deepEqual(errors,[]);console.log('PASS admin login, overview, themes, role navigation, settings patch payload, simplified promotions, catalog, mobile flow and keyboard drawer. Synthetic APIs only.');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
