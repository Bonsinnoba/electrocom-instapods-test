// Exercise production session helpers in a real browser with synthetic responses.
import assert from 'node:assert/strict';
import {writeFile,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer} from '../storefront/node_modules/vite/dist/node/index.js';
import {chromium} from 'playwright';
const root=resolve('storefront'),file=resolve(root,'.session-security-test.html');
let server,browser;
try {
 await writeFile(file,`<script type="module">import{refreshSession}from'/src/services/api.js';import{changeSessionIntent}from'/src/utils/sessionIntent.js';import{secureStorage}from'/src/utils/secureStorage.js';window.sessionTest={refreshSession,changeSessionIntent,secureStorage};</script>`);
 server=await createServer({root,configFile:false,server:{host:'127.0.0.1',port:0},logLevel:'error'});await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const context=await browser.newContext();let requests=0,release;
 const untilRequests=async count=>{const start=Date.now();while(requests<count){if(Date.now()-start>5000)throw Error('Refresh request timed out');await new Promise(r=>setTimeout(r,10));}};
 await context.route('**/refresh.php',async route=>{if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'x-app-id','access-control-allow-methods':'POST,OPTIONS'}});requests++;await new Promise(r=>{release=r;});await route.fulfill({json:{success:true,data:{access_token:'renewed-'+requests}},headers:{'access-control-allow-origin':origin,'access-control-allow-credentials':'true'}});});
 const pending=async page=>Promise.race([page.evaluate(()=>window.pending),new Promise((_,reject)=>setTimeout(()=>reject(Error('Pending renewal timed out')),8000))]);
 const p=await context.newPage();await p.goto(origin+'/.session-security-test.html');await p.waitForFunction(()=>window.sessionTest);
 await p.evaluate(()=>{sessionTest.changeSessionIntent(false);window.pending=Promise.all([sessionTest.refreshSession(),sessionTest.refreshSession()]);});
 await untilRequests(1);
 assert.equal(requests,1);release();assert.deepEqual(await pending(p),['renewed-1','renewed-1']);
 const second=await context.newPage();await second.goto(origin+'/.session-security-test.html');await second.waitForFunction(()=>window.sessionTest);
 await p.evaluate(()=>{sessionTest.secureStorage.removeItem('token','shared');window.pending=sessionTest.refreshSession();});
 await p.waitForFunction(()=>true);await untilRequests(2);
 await second.evaluate(()=>{window.pending=sessionTest.refreshSession();});release();
 assert.equal(await pending(p),'renewed-2');assert.equal(await pending(second),'renewed-2');assert.equal(requests,2);
 await p.evaluate(()=>{sessionTest.secureStorage.removeItem('token','shared');window.pending=sessionTest.refreshSession();});await untilRequests(3);
 await p.evaluate(()=>{sessionTest.changeSessionIntent(true);});release();assert.equal(await pending(p),null);
 assert.equal(await p.evaluate(()=>sessionTest.secureStorage.getItem('token','shared')),null);
 assert.equal(await second.evaluate(()=>sessionTest.refreshSession()),null);assert.equal(requests,3);
 await p.reload();await p.waitForFunction(()=>window.sessionTest);assert.equal(await p.evaluate(()=>sessionTest.refreshSession()),null);
 await p.evaluate(()=>{sessionTest.changeSessionIntent(false);window.pending=sessionTest.refreshSession();});await untilRequests(4);
 await p.evaluate(()=>{sessionTest.changeSessionIntent(false);sessionTest.secureStorage.setItem('token','new-account-session','shared');});release();assert.equal(await pending(p),null);
 assert.equal(await p.evaluate(()=>sessionTest.secureStorage.getItem('token','shared')),'new-account-session');
 console.log('PASS same-tab single-flight, cross-tab renewal lock, stale response after signout, cross-tab signout reload signout and account-switch response ordering. Synthetic API only.');
} finally {if(browser)await browser.close();if(server)await server.close();await unlink(file).catch(()=>{});}
