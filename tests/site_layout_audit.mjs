// Route-wide layout/scrollbar audit using synthetic API replies. No business writes.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dist=process.env.AUDIT_DIST ? resolve(process.env.AUDIT_DIST) : resolve(root,'storefront/dist');
const adminDist=process.env.AUDIT_DIST ? resolve(dist,'admin') : resolve(root,'admin-panel/dist');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{let path=decodeURIComponent(new URL(req.url,'http://local').pathname),base=path.startsWith('/admin')?adminDist:dist;path=path.startsWith('/admin')?path.replace(/^\/admin\/?/,''):path.replace(/^\//,'');let file=resolve(base,path||'index.html');if(!file.startsWith(base))throw Error('Path');try{if(!(await stat(file)).isFile())file=resolve(base,'index.html');}catch{file=resolve(base,'index.html');}res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=process.env.AUDIT_ORIGIN || 'http://127.0.0.1:'+server.address().port;
const out=process.env.AUDIT_OUTPUT || resolve(root,'../.audit-runtime/site-layout');await mkdir(out,{recursive:true});
const storeRoutes=['/','/shop','/cart','/favorites','/orders','/notifications','/support','/settings','/profile','/checkout','/order-success?ref=QA-REFERENCE','/transactions','/about','/locations','/reset-password?token=synthetic&email=buyer@example.invalid','/privacy-policy','/terms-of-service','/cookie-policy','/shipping-info','/returns','/faq','/track','/p/layout-audit','/p/not-published'];
const adminRoutes=['/admin/','/admin/catalog','/admin/categories','/admin/sales','/admin/marketing','/admin/sliders','/admin/broadcast','/admin/pos','/admin/customers','/admin/picking','/admin/reports','/admin/notifications','/admin/help','/admin/cms','/admin/settings','/admin/super/dashboard','/admin/super/admins','/admin/super/logs','/admin/super/settings','/admin/super/pickup-locations','/admin/staff-chat'];
const product={id:1,name:'Sensor module',category:'Sensors',price:45,stock_quantity:12,physical_stock:12,available_stock:12,reserved_stock:0,version:1,status:'active',description:'A sensor for your next project.',colors:[],variants:[],image_url:'',gallery:[],specs:{},included:[],rating:4};
const settings={siteName:'ElectroCom',siteEmail:'support@example.invalid',phone1:'0240000000',businessHours:'Mon-Fri, 9am-5pm',maintenanceMode:false,defaultItemsPerPage:12,sessionTimeout:420};
const analytics={total_revenue:0,total_orders:0,total_customers:0,pending_orders:0,revenue_online:0,revenue_pos:0,low_stock_count:0,revenue_chart:[],recent_activity:[],strategic_insights:{ship_efficiency:0}};
const report={start:'2026-12-01',end:'2026-12-03',as_of:'2026-12-03T12:00:00Z',summary:{gross_total:0,processed_refunds:0,order_totals_less_refunds:0,order_count:0,refund_count:0,pos_total:0},series:[],items:[],total:0,page:1,page_size:50};
const results=[],failures=[];let browser;
try{
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 for(const area of process.env.AUDIT_AREA?[process.env.AUDIT_AREA]:['store','admin']){
  const p=await browser.newPage({viewport:{width:1440,height:1000}});p.setDefaultTimeout(12000);await p.emulateMedia({reducedMotion:'reduce'});
  let errors=[],authenticated=false;const user={id:area==='admin'?2:1,name:'Layout audit',email:'buyer@example.invalid',role:area==='admin'?'super':'customer',is_active:1};
  const token=Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,session_app:area==='admin'?'admin':'storefront'})).toString('base64url')+'.synthetic';
  await p.addInitScript(({user,token,area})=>{if(area==='store'){localStorage.setItem('ehub_last_user_id','1');localStorage.setItem('ehub_v3_user_1',btoa(JSON.stringify(user)));localStorage.setItem('ehub_v3_token_shared',btoa(JSON.stringify(token)));}},{user,token,area});
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(!u.pathname.endsWith('.php'))return u.origin===origin?route.continue():route.abort();
   const name=u.pathname.split('/').pop(),headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-app-id,x-session-token,x-csrf-token','access-control-allow-methods':'GET,POST,OPTIONS'};if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(name==='brand_asset.php')return route.fulfill({body:await readFile(resolve(root,'api/assets/brand/electrocom-logo.png')),contentType:'image/png',headers});
   let response={success:true,data:[]};
   if(name==='login.php'){authenticated=true;response.data={access_token:token,user};}
   if(name==='refresh.php')response=area==='store'||authenticated?{success:true,data:{access_token:token,user}}:{success:false};
   if(name==='check_user_status.php')response.data={user};
   if(name==='admin_pin.php')response.data={state:'unlocked',expires_at:Date.now()+25200000,lock_at:Date.now()+1800000,server_time:Date.now()};
   if(['super_settings.php','get_site_settings.php'].includes(name))response.data=settings;
   if(name==='get_homepage_boot.php')response.data={site_settings:settings,slides:[],partners:[],products:[product],flash_sale_banner_settings:{is_enabled:0}};
   if(name==='cart_sync.php')response={success:true,cart:[]};
   if(['get_products.php','admin_catalog.php'].includes(name))response.data=[product];
   if(['get_categories.php','admin_categories.php'].includes(name))response.data=[{id:1,name:'Sensors',slug:'sensors',is_active:1,display_order:1}];
   if(name==='admin_analytics.php')response.data=analytics;
   if(name==='super_dashboard.php')response.data={definition:'Operational snapshot',as_of:'2026-12-03',runtime:{database_connected:true,filesystem_free_gib:10,php_request_memory_mib:2,php_version:'8.4'},orders:[],accounts:[],catalog:[],queue:[],channels:{email:false,sms:false}};
   if(name==='batch.php')response.data={products:[product],categories:[],settings,orders:[],customers:[],admins:[],notifications:[]};
   if(name==='get_notifications.php')response={success:true,data:[],meta:{total:0,unread_count:0,page:1,page_size:50}};
   if(['admin_slider.php','admin_partners.php'].includes(name))response.data={version:0,items:[]};
   if(name==='admin_broadcast.php')response.data={roles:['customer','super'],channels:{in_app:true,email:false,sms:false},history:[]};
   if(name==='admin_delivery_analytics.php')response.data={by_channel:{},in_app_broadcast_rows:0,campaign_count:0};
   if(name==='pos_shift.php')response.data={shift:null,summary:null};
   if(name==='admin_picking.php')response.data={orders:[],counts:[],incidents:[],pickers:[],shift:null,quality:null,server_time:Date.now(),rules:'Idle pickers first.'};
   if(name==='admin_financial_reports.php')response.data=report;
   if(name==='super_logs.php')response.data={rows:[],meta:{total:0,page:1,page_size:50},levels:[],sources:[]};
   if(name==='super_backup.php')response.data={backups:[]};
   if(name==='admin_chat.php')response.data=u.searchParams.get('action')==='history'?{items:[],meta:{total:0}}:[];
   if(name==='cms.php' && u.searchParams.has('slug'))response.data={id:1,title:'Store information',slug:u.searchParams.get('slug'),is_published:u.searchParams.get('slug')==='not-published'?0:1,updated_at:'2026-12-01',content:'<h2>Information for your order</h2><p>Published policy content remains available.</p><h2>Details</h2><p>'+('Useful details and guidance. '.repeat(25))+'</p><table style="min-width:1100px"><tr><th>Details</th><td>Wide published table</td></tr></table>'};
   return route.fulfill({json:response,headers});
  });
  if(area==='admin'){await p.goto(origin+'/admin/login');await p.getByLabel('Email address',{exact:true}).fill(user.email);await p.getByLabel('Password',{exact:true}).fill('SyntheticOnly!');await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.getByRole('heading',{name:'Store overview',exact:true}).waitFor();}
  await p.goto(origin+(area==='admin'?'/admin/':'/'));
  for(const theme of ['light','dark'])for(const width of [1440,768,390])for(const path of (area==='store'?storeRoutes:adminRoutes).filter(path=>!process.env.AUDIT_ROUTE || path===process.env.AUDIT_ROUTE)){
   await p.setViewportSize({width,height:900});await p.evaluate(({theme})=>{localStorage.setItem('theme',theme);localStorage.setItem('darkMode',String(theme==='dark'));},{theme});errors=[];
   await p.goto(origin+path,{waitUntil:'domcontentloaded'});await p.waitForTimeout(300);await p.locator('h1:visible,h2:visible,h3:visible').first().waitFor({timeout:3000}).catch(()=>{});
   const state=await p.evaluate(()=>{
    const html=getComputedStyle(document.documentElement);return {overflow:document.documentElement.scrollWidth>innerWidth+1,scheme:html.colorScheme,bar:html.scrollbarWidth,color:html.scrollbarColor,title:document.querySelector('h1')?.innerText,scrollers:[...document.querySelectorAll('*')].filter(e=>e.clientHeight>40&&e.scrollHeight>e.clientHeight+2&&/auto|scroll/.test(getComputedStyle(e).overflowY)).map(e=>({tag:e.tagName,classes:e.className,scheme:getComputedStyle(e).colorScheme,bar:getComputedStyle(e).scrollbarWidth,color:getComputedStyle(e).scrollbarColor})).slice(0,15)};
   });
   const problem=[];if(state.scrollers.some(s=>s.scheme!==theme))problem.push('Nested scroller has wrong native color scheme');if(state.overflow)problem.push('Viewport horizontal overflow');if(state.scheme!==theme)problem.push('Wrong native color scheme: '+state.scheme);if(state.bar!=='thin')problem.push('Viewport scrollbar is not thin');if(errors.length)problem.push(...errors);
   if(area==='store'&&path==='/shop'&&width===390){const filter=await p.locator('.shop-mobile-filter-button').boundingBox(),sort=await p.locator('.shop-sort-control').boundingBox();if(Math.abs(filter.height-sort.height)>1)problem.push('Sort/filter heights differ');}
   results.push({area,path,theme,width,...state,problems:problem});
   await writeFile(resolve(out,'report.json'),JSON.stringify({checks:results.length,failures,results},null,2));
   if(problem.length)console.log(JSON.stringify({area,path,theme,width,problem}));
   if(results.length%24===0)console.log('Checked '+results.length+' layouts');
   if(problem.length){failures.push({area,path,theme,width,problem});await p.screenshot({path:resolve(out,`${area}-${path.replace(/[^a-z0-9]/gi,'_')}-${theme}-${width}-issue.png`)});}
   else if(theme==='dark'&&width===390&&['/shop','/cookie-policy','/privacy-policy','/p/layout-audit','/admin/help'].includes(path))await p.screenshot({path:resolve(out,`${area}-${path.replace(/[^a-z0-9]/gi,'_')}-${theme}-${width}.png`)});
  }
  await p.close();
 }
 await writeFile(resolve(out,'report.json'),JSON.stringify({checks:results.length,failures,results},null,2));console.log(JSON.stringify({checks:results.length,failures},null,2));assert.equal(failures.length,0,'Layout audit found issues; see report.json');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
