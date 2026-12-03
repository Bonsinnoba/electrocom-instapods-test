// Production-build browser checks with synthetic API responses only.
// Build storefront first, then: node tests/storefront_inbox_settings.mjs
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat,mkdir} from 'node:fs/promises';
import {resolve,extname,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),dist=resolve(root,'storefront/dist');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const pathname=decodeURIComponent(new URL(req.url,'http://local').pathname).replace(/^\/+/,'');let file=resolve(dist,pathname||'index.html');if(!file.startsWith(dist))throw Error('Invalid path');try{if(!(await stat(file)).isFile())file=resolve(dist,'index.html');}catch{file=resolve(dist,'index.html');}res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=process.env.STOREFRONT_ORIGIN || 'http://127.0.0.1:'+server.address().port;
const out=process.env.STOREFRONT_SCREENSHOTS; if(out)await mkdir(out,{recursive:true});
let browser;
try {
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const p=await browser.newPage({viewport:{width:1440,height:1000}});p.setDefaultTimeout(15000);
 const user={id:1,name:'Customer',email:'customer@example.invalid',role:'super'};
 const token=Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.offline';
 await p.addInitScript(({user,token})=>{localStorage.setItem('ehub_last_user_id','1');localStorage.setItem('ehub_v3_user_1',btoa(JSON.stringify(user)));localStorage.setItem('ehub_v3_token_shared',btoa(JSON.stringify(token)));},{user,token});
 let denyInbox=false,inboxRequests=0,settingsRequests=0,hours='Mon-Sat, 8:30AM - 6:00PM';const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.pathname.endsWith('.php')){
 const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-app-id,x-session-token,x-csrf-token','access-control-allow-methods':'GET,POST,OPTIONS'};
 if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});const name=url.pathname.split('/').pop();let response={success:true,data:[]};
 if(name==='brand_asset.php')return route.fulfill({body:await readFile(resolve(root,'api/assets/brand/electrocom-logo.png')),contentType:'image/png',headers});
 const settings={siteName:'ElectroCom',businessHours:hours,storeAddress:'Accra test collection',phone1:'0240000000',siteEmail:'support@example.invalid'};
 if(name==='get_homepage_boot.php')response.data={site_settings:settings,slides:[],partners:[]};
 if(name==='get_site_settings.php'){settingsRequests++;response.data=settings;}
 if(name==='check_user_status.php')response.data={user};
 if(name==='refresh.php')response.data={access_token:token,user};
 if(name==='get_notifications.php'){
   assert.equal(req.headers()['x-app-id'],'storefront');assert.equal(url.searchParams.has('admin'),false);inboxRequests++;if(denyInbox)return route.fulfill({status:403,json:{success:false,message:'Session context denied'},headers});if(inboxRequests===1)return route.abort('failed');
   response.data=[{id:31,title:'Store announcement',message:'New in-app announcement is ready.',type:'promo',is_read:0,created_at:'2026-12-02 21:19:40'}];
 }
 return route.fulfill({json:response,headers});
 }return url.origin===origin?route.continue():route.abort();});
 await p.goto(origin+'/notifications');await p.waitForFunction(()=>document.readyState==='complete');await p.waitForTimeout(800);assert.ok(inboxRequests>=1);
 await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.getByRole('main').getByText('New in-app announcement is ready.',{exact:true}).waitFor();assert.ok(inboxRequests>=2,'Inbox should recover after transient error without reload');denyInbox=true;await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.getByRole('main').getByText('New in-app announcement is ready.',{exact:true}).waitFor({state:'hidden'});denyInbox=false;await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.getByRole('main').getByText('New in-app announcement is ready.',{exact:true}).waitFor();
 await p.goto(origin+'/support');await p.getByText(hours,{exact:true}).first().waitFor();hours='Tue-Sun, 10AM - 4PM';await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.getByText(hours,{exact:true}).first().waitFor();assert.ok(settingsRequests>=1);
 assert.equal(await p.getByText('Voice support available Mon–Sat, 9 am – 6 pm',{exact:true}).count(),0);
 if(out)await p.screenshot({path:resolve(out,'store-hours.png'),fullPage:true});
 assert.deepEqual(errors,[]);console.log('PASS production storefront inbox recovers from failed fetch on focus; saved business hours reach footer/support and refresh when returning from admin. Synthetic APIs only.');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
