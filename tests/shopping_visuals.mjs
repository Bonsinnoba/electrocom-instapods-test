// Real browser regressions with synthetic providers and fully intercepted APIs.
// npm --prefix tests install; npm --prefix tests run test:browser
import assert from 'node:assert/strict';
import { writeFile, unlink, access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const noop = '() => {}';
const storefront = `
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter, Routes, Route} from 'react-router-dom';
import {CartContext} from './src/hooks/useCart';
import {UserContext} from './src/hooks/useUser';
import {SettingsContext} from './src/hooks/useSettings';
import {NotificationContext} from './src/hooks/useNotifications';
import {WishlistContext} from './src/hooks/useWishlist';
import {ComparisonContext} from './src/hooks/useComparison';
import {ConfirmContext} from './src/hooks/useConfirm';
import Checkout from './src/pages/Checkout';
import Cart from './src/pages/Cart';
import ProductCard from './src/components/ProductCard';
import Shop from './src/pages/Shop';
import Profile from './src/pages/Profile';
import {readStoredJson} from './src/utils/browserStorage';
import './src/style.css';
import './src/storefront.css';
import './src/shopping-pages.css';
document.body.classList.add('storefront-refresh');
const products=Array.from({length:18},(_,i)=>({id:i+1,name:'Audit Product '+(i+1),price:100+i,discount_percent:20,sale_ends_at:i===1?'2020-01-01':'2099-01-01',stock_quantity:10,rating:4,category:'Optics',created_at:'2026-11-01'}));
function Harness(){
 const [user,setUser]=useState({id:1,name:'Alice',email:'alice@example.invalid',phone:'0240000000',address:'Audit address',region:'Greater Accra'});
 const [search,setSearch]=useState('');
 window.auditSearch=setSearch; window.auditUser=setUser; window.readStoredJson=readStoredJson;
 const mode=new URLSearchParams(location.search).get('case')||'checkout';
 return <MemoryRouter initialEntries={['/'+mode]}>
 <SettingsContext.Provider value={{siteSettings:{vatRate:0},formatPrice:n=>'GHS '+Number(n).toFixed(2)}}>
 <NotificationContext.Provider value={{addToast:${noop}}}>
 <UserContext.Provider value={{user,updateUser:data=>setUser(old=>({...old,...data})),resetUser:()=>setUser(old=>({...old,name:'Guest User',address:''})),openAuthModal:${noop}}}>
 <CartContext.Provider value={{cartItems:products.map(p=>({...p,quantity:1})),appliedCoupon:{code:'AUDIT10',discountAmount:10},updateQuantity:()=>{},removeFromCart:()=>{},removeCheckedOutItems:${noop},applyCoupon:${noop},removeCoupon:${noop},addToCart:${noop}}}>
 <WishlistContext.Provider value={{wishlistItems:[],toggleWishlist:${noop},isInWishlist:()=>false}}>
 <ComparisonContext.Provider value={{addToCompare:${noop},removeFromCompare:${noop},isInCompare:()=>false,compareList:[]}}>
 <ConfirmContext.Provider value={{confirm:async()=>true}}>
 <div style={{maxWidth:1120,margin:"80px auto"}}><Routes><Route path="/checkout" element={<Checkout/>}/><Route path="/shop" element={<Shop products={products} searchQuery={search} loading={false} onProductClick={${noop}}/>}/><Route path="/profile" element={<Profile/>}/><Route path="/cart" element={<Cart/>}/></Routes><div style={{height:1200}}>Footer space</div></div>
 </ConfirmContext.Provider></ComparisonContext.Provider></WishlistContext.Provider></CartContext.Provider></UserContext.Provider></NotificationContext.Provider></SettingsContext.Provider></MemoryRouter>;
}
createRoot(document.getElementById('root')).render(<Harness/>);`;

const admin = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import CMSManager from './src/pages/CMSManager';
import {ConfirmProvider} from './src/context/ConfirmContext';
import {sanitizeEditorHtml} from './src/utils/sanitizeEditorHtml';
import './src/index.css';
window.sanitizeEditorHtml=sanitizeEditorHtml;
createRoot(document.getElementById('root')).render(<ConfirmProvider><CMSManager/></ConfirmProvider>);`;

async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function startApp(name, source) {
  const dir = resolve(root, name);
  const base = name === 'admin-panel' ? '/admin' : '';
  const files = ['audit-harness.html', 'audit-harness.jsx'].map(file => resolve(dir, file));
  for (const file of files) {
    try { await access(file); throw new Error('Refusing to replace existing harness: '+file); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  // Vite prepends its configured base during HTML transformation.
  await writeFile(files[0], '<html><body><div id="root"></div><script type="module" src="/audit-harness.jsx"></script></body></html>');
  await writeFile(files[1], source);
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [resolve(dir, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: dir, env: {...process.env, VITE_API_BASE_URL: origin+'/api', VITE_PAYSTACK_PUBLIC_KEY: 'offline-test'}, stdio: 'pipe',
  });
  let logs=''; child.stdout.on('data', d=>{logs+=d;process.stdout.write(d)}); child.stderr.on('data', d=>{logs+=d;process.stderr.write(d)});
  const stop=async()=>{child.kill(); await Promise.all(files.map(file=>unlink(file)));};
  for (let i=0;i<200;i++) {
    try { const response=await fetch(origin+base+'/audit-harness.html',{signal:AbortSignal.timeout(1500)}); if(response.ok){await response.text();return {origin, base, stop};} } catch {}
    if(child.exitCode!==null){await stop();throw new Error(logs);}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  await stop(); throw new Error('Vite startup timeout: '+logs);
}


let app,browser;
try {
 app=await startApp('storefront',storefront);
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const p=await browser.newPage({viewport:{width:1440,height:900}});
 p.setDefaultTimeout(60000);p.setDefaultNavigationTimeout(120000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>{const u=new URL(r.request().url());if(u.pathname.endsWith('.php'))return r.fulfill({json:{success:true,data:[]}});return u.origin===app.origin?r.continue():r.abort();});
 for(const mode of ['cart','checkout']) {
  await p.goto(app.origin+'/audit-harness.html?case='+mode,{waitUntil:'domcontentloaded'});
  const panel=p.locator(mode==='cart'?'.cart-summary-section':'.summary-section');await panel.waitFor();
  for(const dark of [false,true]) {
   await p.evaluate(d=>document.body.classList.toggle('dark-mode',d),dark);
   await p.evaluate(()=>scrollTo(0,0));await p.waitForTimeout(150);
   const initial=await panel.boundingBox();assert.ok(initial.y>16);
   await p.evaluate(y=>scrollTo(0,y),initial.y+120);await p.waitForTimeout(150);
   assert.ok(Math.abs((await panel.boundingBox()).y-16)<2,mode+' sticks at 16px');
   await panel.evaluate(e=>e.scrollTop=e.scrollHeight);
   assert.ok(await panel.evaluate(e=>e.scrollHeight-e.scrollTop<=e.clientHeight+2),'tall summaries remain scrollable');
   await p.setViewportSize({width:390,height:844});await p.evaluate(()=>scrollTo(0,0));
   assert.equal(await panel.evaluate(e=>getComputedStyle(e).position),'static');
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,mode+' mobile overflow');
   await p.setViewportSize({width:1440,height:900});
  }
 }
 await p.goto(app.origin+'/audit-harness.html?case=shop',{waitUntil:'domcontentloaded'});await p.locator('.store-discount-badge').first().waitFor();
 const cards=p.locator('.store-product-card');assert.equal(await cards.nth(1).locator('.store-discount-badge').count(),0,'expired discount has no badge');
 for(const dark of [false,true]) {
  await p.evaluate(d=>document.body.classList.toggle('dark-mode',d),dark);
  const badge=p.locator('.store-discount-badge').first();assert.match(await badge.innerText(),/20%/);
  assert.deepEqual(await badge.evaluate(e=>{const s=getComputedStyle(e);return [s.color,s.backgroundColor]}),['rgb(255, 255, 255)','rgb(198, 40, 40)']);
 }
 assert.deepEqual(errors,[]);console.log('PASS cart and checkout sticky panels, tall-panel scrolling, mobile flow, and red discount badges in both themes with expired-sale exclusion.');
} finally {if(browser)await browser.close();if(app)await app.stop();}
