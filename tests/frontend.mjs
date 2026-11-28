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
import Shop from './src/pages/Shop';
import Profile from './src/pages/Profile';
import {readStoredJson} from './src/utils/browserStorage';
import './src/style.css';
const products=Array.from({length:18},(_,i)=>({id:i+1,name:'Audit Product '+(i+1),price:100+i,stock_quantity:10,rating:4,category:'Optics',created_at:'2026-11-01'}));
function Harness(){
 const [user,setUser]=useState({id:1,name:'Alice',email:'alice@example.invalid',phone:'0240000000',address:'Audit address',region:'Greater Accra'});
 const [search,setSearch]=useState('');
 window.auditSearch=setSearch; window.auditUser=setUser; window.readStoredJson=readStoredJson;
 const mode=new URLSearchParams(location.search).get('case')||'checkout';
 return <MemoryRouter initialEntries={['/'+mode]}>
 <SettingsContext.Provider value={{siteSettings:{vatRate:0},formatPrice:n=>'GHS '+Number(n).toFixed(2)}}>
 <NotificationContext.Provider value={{addToast:${noop}}}>
 <UserContext.Provider value={{user,updateUser:data=>setUser(old=>({...old,...data})),resetUser:()=>setUser(old=>({...old,name:'Guest User',address:''})),openAuthModal:${noop}}}>
 <CartContext.Provider value={{cartItems:[{...products[0],quantity:1}],appliedCoupon:{code:'AUDIT10',discountAmount:10},removeCheckedOutItems:${noop},applyCoupon:${noop},removeCoupon:${noop},addToCart:${noop}}}>
 <WishlistContext.Provider value={{toggleWishlist:${noop},isInWishlist:()=>false}}>
 <ComparisonContext.Provider value={{addToCompare:${noop},removeFromCompare:${noop},isInCompare:()=>false,compareList:[]}}>
 <ConfirmContext.Provider value={{confirm:async()=>true}}>
 <Routes><Route path="/checkout" element={<Checkout/>}/><Route path="/shop" element={<Shop products={products} searchQuery={search} loading={false} onProductClick={${noop}}/>}/><Route path="/profile" element={<Profile/>}/><Route path="/cart" element={<p>Audit cart route</p>}/></Routes>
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
  let logs=''; child.stdout.on('data', d=>logs+=d); child.stderr.on('data', d=>logs+=d);
  const stop=async()=>{child.kill(); await Promise.all(files.map(file=>unlink(file)));};
  for (let i=0;i<200;i++) {
    try { const response=await fetch(origin+base+'/audit-harness.html'); if(response.ok){await response.text();return {origin, base, stop};} } catch {}
    if(child.exitCode!==null){await stop();throw new Error(logs);}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  await stop(); throw new Error('Vite startup timeout: '+logs);
}

let browser;
const apps=[];
try {
  const executable=process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  browser=await chromium.launch({executablePath:executable,headless:true});
  const front=await startApp('storefront',storefront); apps.push(front);
  const staff=await startApp('admin-panel',admin); apps.push(staff);
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  const errors=[];
  let savedCMS=null;
  await context.route('**/*',async route=>{
    const request=route.request(), url=new URL(request.url());
    if(url.pathname.endsWith('.php')) {
      let response={success:true,data:[]};
      if(url.pathname.endsWith('get_pickup_locations.php')) response.data=[{id:1,name:'Audit pickup',address:'Audit address',city:'Accra',fee:5}];
      if(url.pathname.endsWith('get_categories.php')) response.data=[{id:1,name:'Optics',is_active:1}];
      if(url.pathname.endsWith('update_profile.php')) response={success:true};
      if(url.pathname.endsWith('cms.php')&&request.method()==='POST') {savedCMS=request.postDataJSON();response={success:true};}
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(response)});
    }
    if([front.origin,staff.origin].includes(url.origin)) return route.continue();
    // Images, gateways, analytics and third-party APIs cannot leave this test.
    return route.abort();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(60000);
  page.setDefaultNavigationTimeout(120000);
  page.on('pageerror',error=>errors.push(error.message));
  if(process.env.AUDIT_BROWSER_DEBUG) {
    page.on('request',request=>console.log('REQUEST',new URL(request.url()).pathname));
    page.on('response',response=>console.log('RESPONSE',response.status(),new URL(response.url()).pathname));
  }
  page.on('console',message=>{if(message.type()==='error')console.error('Browser:',message.text());});
  await page.goto(front.origin+'/audit-harness.html?case=checkout',{waitUntil:'domcontentloaded',timeout:120000});
  await page.getByText('Promo Code (AUDIT10)',{exact:true}).waitFor();
  assert.match(await page.locator('.summary-section').innerText(), /GHS 10\.00/);
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('PASS coupon summary renders without an undefined discount');
  await page.getByRole('link',{name:'Back to cart',exact:true}).click();
  await page.getByText('Audit cart route',{exact:true}).waitFor();
  console.log('PASS upgraded router navigates between routes');

  await page.goto(front.origin+'/audit-harness.html?case=shop');
  await page.getByText('Showing 12 of 18',{exact:true}).waitFor();
  await page.getByRole('button',{name:'View more',exact:true}).click();
  assert.equal(await page.locator('.shop-product-item').count(),18);
  await page.evaluate(()=>window.auditSearch('zzzzzzzzzzzzzzzzzz'));
  await page.waitForFunction(()=>document.querySelectorAll('.shop-product-item').length===0);
  await page.evaluate(()=>window.auditSearch(''));
  await page.getByText('Showing 12 of 18',{exact:true}).waitFor();
  console.log('PASS shop pagination resets when search changes');

  await page.goto(front.origin+'/audit-harness.html?case=profile');
  const name=page.locator('input[name="name"]');
  await name.waitFor(); await name.fill('Alice edited');
  await page.evaluate(()=>window.auditUser({id:1,name:'Alice',email:'alice@example.invalid',address:'Updated externally'}));
  assert.equal(await name.inputValue(),'Alice edited');
  await page.evaluate(()=>window.auditUser({id:2,name:'Bob',email:'bob@example.invalid'}));
  await page.waitForFunction(()=>document.querySelector('input[name="name"]').value==='Bob');
  console.log('PASS profile preserves edits and isolates account switches');
  assert.deepEqual(await page.evaluate(()=>{localStorage.setItem('broken','{');return window.readStoredJson('broken',[]);}),[]);
  console.log('PASS malformed stored preferences use safe defaults');

  await page.goto(staff.origin+staff.base+'/audit-harness.html');
  await page.getByRole('button',{name:'Add Page',exact:true}).click();
  await page.getByPlaceholder('e.g. About Us').fill('Audit page');
  await page.getByPlaceholder('about-us').fill('audit-page');
  await page.locator('.ql-editor').fill('Audited editor content');
  await page.getByRole('button',{name:'Save & Publish'}).click();
  await page.waitForFunction(()=>!document.querySelector('.ql-editor'));
  // Quill 2 preserves editor spacing with non-breaking-space entities.
  assert.match(savedCMS.content.replace(/&nbsp;/g,' '),/Audited editor content/);
  console.log('PASS CMS editor accepts and saves rich text');
  const sanitized=await page.evaluate(()=>window.sanitizeEditorHtml('<p>Safe</p><img src="x" onerror="alert(1)"><script>alert(2)</script><iframe src="https://evil.invalid"></iframe>'));
  assert.ok(sanitized.includes('Safe'));
  assert.doesNotMatch(sanitized,/onerror|<script|evil\.invalid/);
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('PASS CMS HTML boundary removes executable markup and untrusted frames');
  await context.close();
} finally {
  if(browser)await browser.close();
  await Promise.all(apps.map(app=>app.stop()));
}
