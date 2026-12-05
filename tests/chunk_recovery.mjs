import assert from 'node:assert/strict';
import {installChunkRecovery} from '../storefront/src/utils/chunkRecovery.js';
function fixture({offline=false,blocked=false}={}) {
  const state=new Map();let listener,reloads=0,prevented=0;
  const target={navigator:{onLine:!offline},sessionStorage:{getItem:k=>state.get(k),setItem:(k,v)=>{if(blocked)throw Error('Storage blocked');state.set(k,v);}},location:{reload:()=>reloads++},addEventListener:(name,fn)=>{assert.equal(name,'vite:preloadError');listener=fn;}};
  installChunkRecovery(target);
  return {fire:()=>listener({preventDefault:()=>prevented++}),counts:()=>[reloads,prevented],state};
}
const tab=fixture();tab.fire();tab.fire();assert.deepEqual(tab.counts(),[1,1]);tab.state.set('ehub_chunk_recovery_at',String(Date.now()-301000));tab.fire();assert.deepEqual(tab.counts(),[2,2]);
for(const options of [{offline:true},{blocked:true}]){const tab=fixture(options);tab.fire();assert.deepEqual(tab.counts(),[0,0]);}
console.log('PASS one guarded reload, no retry loop, offline and blocked-storage fallback.');
