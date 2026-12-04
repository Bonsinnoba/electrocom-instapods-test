import assert from 'node:assert/strict';
import {writeFile,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer} from '../storefront/node_modules/vite/dist/node/index.js';
import {chromium} from 'playwright';
const root=resolve('storefront'),html=resolve(root,'.family-test.html'),jsx=resolve(root,'.family-test.jsx');let server,browser;
try {
 await writeFile(html,'<div id="root"></div><script type="module" src="/.family-test.jsx"></script>');
 await writeFile(jsx,`import React,{useEffect}from'react';import{createRoot}from'react-dom/client';import{UserProvider}from'/src/context/UserContext.jsx';import{useUser}from'/src/hooks/useUser.js';function Test(){const{user,login}=useUser();useEffect(()=>{window.familyLogin=(ttl)=>{const token=btoa('{}')+'.'+btoa(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600}))+'.test';login({id:1,name:'Test'},token,{server_time:Date.now(),expires_at:Date.now()+ttl,idle_expires_at:Date.now()+14400000});};},[login]);return <><span id="identity">{user?.id||'guest'}</span><button id="action">Action</button></>;}createRoot(document.getElementById('root')).render(<UserProvider><Test/></UserProvider>);`);
 server=await createServer({root,configFile:false,server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const p=await browser.newPage();let activity=0,logout=0;
 await p.route('**/*.php',async route=>{const request=route.request(),path=new URL(request.url()).pathname;const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'x-app-id,x-session-token,authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});let data={};if(path.endsWith('/check_user_status.php'))data={user:{id:1,name:'Test'}};if(path.endsWith('/session_activity.php')){activity++;assert.equal(request.headers()['x-app-id'],'storefront');assert.ok(request.headers()['x-session-token']);}if(path.endsWith('/logout.php'))logout++;return route.fulfill({json:{success:true,data},headers});});
 await p.clock.install({time:new Date()});await p.goto(origin+'/.family-test.html');await p.waitForFunction(()=>window.familyLogin);await p.evaluate(()=>window.familyLogin(604800000));await p.locator('#identity').filter({hasText:'1'}).waitFor();await p.waitForTimeout(100);
 await p.clock.fastForward('03:00');assert.equal(activity,0,'Timers must not report activity');
 await p.locator('#action').dispatchEvent('pointerdown');assert.equal(activity,0,'Script-generated input must not report activity');
 await p.locator('#action').click();await p.waitForTimeout(100);assert.equal(activity,1);
 await p.clock.fastForward('00:30');await p.locator('#action').click();assert.equal(activity,1,'Input must be throttled');
 await p.clock.fastForward('01:00');await p.locator('#action').click();await p.waitForTimeout(100);assert.equal(activity,2);
 await p.evaluate(()=>Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'}));await p.clock.fastForward('01:00');await p.locator('#action').click();assert.equal(activity,2,'Hidden pages must not report input');await p.evaluate(()=>delete document.visibilityState);
 await p.evaluate(()=>window.familyLogin(90000));await p.clock.fastForward('01:31');await p.locator('#identity').filter({hasText:'guest'}).waitFor();assert.equal(logout,1,'Absolute deadline must end the session');
 console.log('PASS no background/untrusted/hidden activity, trusted input throttling, and server-provided absolute deadline. Synthetic APIs only.');
}finally{if(browser)await browser.close();if(server)await server.close();await unlink(html).catch(()=>{});await unlink(jsx).catch(()=>{});}
