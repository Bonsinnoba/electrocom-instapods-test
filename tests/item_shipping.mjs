// Production frontend, intercepted APIs, synthetic catalog. Never places an order.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat,mkdir} from 'node:fs/promises';
import {resolve,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),dist=resolve(root,'storefront/dist'),out=resolve(root,'../tmp/item-shipping-screenshots');await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{try{let file=resolve(dist,new URL(req.url,'http://local').pathname.slice(1));if(!file.startsWith(dist))throw Error();try{if(!(await stat(file)).isFile())file=resolve(dist,'index.html');}catch{file=resolve(dist,'index.html');}res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const user={id:1,name:'Sample buyer',email:'buyer@example.invalid',region:'GA',address:'Sample address',city:'Accra',zip:'GA-000-0000',role:'customer'};
const token=Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.offline';
const products=[{id:1,name:'Paid shipping sensor',price:100,shipping_fee_cents:250},{id:2,name:'Free shipping component',price:90,shipping_fee_cents:0}].map(p=>({...p,category:'Sensors',stock_quantity:10,status:'active',colors:[],variants:[],gallery:[],specs:{},included:[],image_url:'',rating:4}));
const items=[{...products[0],quantity:2},{...products[1],quantity:1}];
let failQuote=false,delayQuote=0;const quotes=[],errors=[];let browser;
try{
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const page=await browser.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(({token})=>{localStorage.setItem('ehub_last_user_id','1');localStorage.setItem('ehub_v3_token_shared',btoa(JSON.stringify(token)));},{token});
 await page.route('**/*',async r=>{const req=r.request(),url=new URL(req.url());if(req.resourceType()==='image')return r.fulfill({body:await readFile(resolve(root,'api/assets/brand/electrocom-logo.png')),contentType:'image/png'});if(!url.pathname.endsWith('.php'))return url.origin===origin?r.continue():r.abort();const name=url.pathname.split('/').pop();const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-app-id,x-session-token,x-csrf-token','access-control-allow-methods':'GET,POST,OPTIONS'};if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});let response={success:true,data:[]};
 const settings={siteName:'ElectroCom',siteEmail:'support@example.invalid',vatRate:0,allowDoorToDoorDelivery:true,doorToDoorThreshold:0};
 if(name==='get_homepage_boot.php')response.data={site_settings:settings,slides:[],partners:[]};if(name==='get_site_settings.php')response.data=settings;
 if(name==='get_products.php')response.data=products;
 if(name==='check_user_status.php')response.data={user};if(name==='refresh.php')response.data={access_token:token,user};
 if(name==='cart_sync.php')response={success:true,cart:items};if(name==='get_pickup_locations.php')response.data=[{id:1,name:'Sample pickup',address:'Accra',city:'Accra',fee:12.5}];
 if(name==='fetch_shipping.php'){const b=req.postDataJSON();quotes.push(b);const fail=failQuote;await new Promise(r=>setTimeout(r,delayQuote));const base=b.delivery_method==='pickup'?12.5:b.region==='GA'?15:35;response=fail?{success:false,message:'Synthetic quote unavailable'}:{success:true,fee:base+5,base_fee:base,item_fee:5,city:'Accra',is_discounted:false};}
 if(name==='orders.php'&&req.method()==='POST')throw Error('Browser test must not place an order');
 return r.fulfill({headers,json:response});});
 await page.goto(origin+'/shop');await page.getByText('Paid shipping sensor',{exact:true}).waitFor();await page.waitForTimeout(1000);const reject=page.getByRole('button',{name:'Reject All',exact:true});if(await reject.count())await reject.click();
 assert.match(await page.locator('.store-item-shipping').first().innerText(),/2\.50.*unit/);assert.ok(await page.getByText('Free item shipping',{exact:true}).count());
 for(const width of [1440,390]){await page.setViewportSize({width,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await page.screenshot({path:resolve(out,'shop-'+width+'.png'),fullPage:true});}
 await page.evaluate(items=>{history.pushState({usr:{selectedItems:items},key:'shipping-check'},'','/checkout');dispatchEvent(new PopStateEvent('popstate',{state:history.state}));},items);
 await page.getByText('Pickup-location base fee',{exact:true}).waitFor();let breakdown=page.locator('.checkout-shipping-breakdown');assert.match(await breakdown.innerText(),/12\.50/);assert.match(await breakdown.innerText(),/5\.00/);assert.equal(quotes.at(-1).items[0].quantity,2);
 await page.getByRole('radio',{name:'Door to Door Delivery',exact:false}).count().then(async count=>{if(count)await page.getByRole('radio',{name:'Door to Door Delivery',exact:false}).check();else await page.locator('input[value="door_to_door"]').check();});
 await page.getByText('Base zone fee',{exact:true}).waitFor();assert.match(await breakdown.innerText(),/15\.00/);
 for(const width of [1440,390]){await page.setViewportSize({width,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await page.screenshot({path:resolve(out,'checkout-'+width+'.png'),fullPage:true});}
 await page.getByRole('button',{name:'Continue to Payment',exact:true}).click();await page.getByRole('button',{name:'Review Order',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Complete Purchase',exact:true}).isEnabled(),true);
 await page.getByRole('button',{name:'Back',exact:true}).click();await page.getByRole('button',{name:'Back',exact:true}).click();
 failQuote=true;await page.locator('select[name="region"]').selectOption('AS');await page.getByText('Synthetic quote unavailable',{exact:true}).waitFor();await page.getByRole('button',{name:'Continue to Payment',exact:true}).click();await page.getByRole('button',{name:'Review Order',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Complete Purchase',exact:true}).isDisabled(),true);
 failQuote=false;delayQuote=500;await page.getByRole('button',{name:'Retry shipping quote',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Complete Purchase',exact:true}).isDisabled(),true);await page.getByRole('button',{name:'Complete Purchase',exact:true}).waitFor();await page.waitForTimeout(700);assert.equal(await page.getByRole('button',{name:'Complete Purchase',exact:true}).isEnabled(),true);assert.match(await breakdown.innerText(),/35\.00/);
 assert.deepEqual(errors,[]);console.log('PASS product fee/free badges, pickup and delivery breakdowns, quantities, responsive layouts, failed/pending quote blocks payment and successful retry. Synthetic APIs only.');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
