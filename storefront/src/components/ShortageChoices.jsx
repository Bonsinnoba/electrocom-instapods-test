import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useUser } from '../hooks/useUser';
import { fetchShortageChoices, submitShortageChoice, formatImageUrl } from '../services/api';
const money=cents=>`GH₵ ${(Number(cents)/100).toFixed(2)}`;
export default function ShortageChoices({ onCount }) {
 const {user}=useUser();const owner=user?.id;const ownerRef=useRef(owner);ownerRef.current=owner;
 const [snapshot,setSnapshot]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[pending,setPending]=useState(null);
 const serial=useRef(0);const rows=snapshot?.owner===owner?snapshot.rows:[];
 const load=useCallback(async()=>{const run=++serial.current;if(!owner)return;try{const result=await fetchShortageChoices();if(run!==serial.current||ownerRef.current!==owner)return;if(!result.success)throw new Error(result.message);const list=Array.isArray(result.data)?result.data:[];setSnapshot({owner,rows:list});onCount(list.length);}catch{if(run===serial.current&&ownerRef.current===owner)setMessage('Unable to load order decisions. Refresh to try again.');}},[owner,onCount]);
 useEffect(()=>{load();const timer=setInterval(()=>{if(document.visibilityState==='visible')load();},30000);const focus=()=>load();window.addEventListener('focus',focus);return()=>{serial.current++;clearInterval(timer);window.removeEventListener('focus',focus);};},[load]);
 const act=useCallback(async(body,retry=false)=>{const request=retry?body:{...body,operation_key:crypto.randomUUID()};const who=owner;setBusy(true);setMessage('');try{const result=await submitShortageChoice(request);if(ownerRef.current!==who)return;setPending(null);setMessage(result.message);if(result.data?.authorization_url){window.location.assign(result.data.authorization_url);return;}await load();}catch(error){if(ownerRef.current!==who)return;setMessage(error.message);setPending(error.retryable?request:null);}finally{if(ownerRef.current===who)setBusy(false);}},[owner,load]);
 useEffect(()=>{if(!owner)return;const query=new URLSearchParams(window.location.search),reference=query.get('shortage_payment');if(reference){query.delete('shortage_payment');query.delete('reference');query.delete('trxref');window.history.replaceState({},'',window.location.pathname+(query.size?'?'+query:''));act({action:'verify',reference});}},[owner,act]);
 return <section className="notif-section" aria-label="Verified missing-item choices">
  {(rows.length>0||message)&&<h2>Resolve unavailable items</h2>}
  {message&&<div className="store-page-feedback" role="status">{message}</div>}
  {pending&&<button className="btn-secondary" disabled={busy} onClick={()=>act(pending,true)}>Retry the same decision</button>}
  {rows.map(item=><article className="notif-card glass" key={item.id} style={{padding:20,marginBottom:16}}>
   <h3>Order {item.order_number||'#'+item.order_id} · {item.product_name}</h3>
   <p>Inspection verified {item.quantity} unavailable. Value paid for that quantity: <strong>{money(item.credit_cents)}</strong>.</p>
   {item.state==='refund_requested'?<p>Your refund is awaiting processing. No payout is confirmed yet.</p>:item.state==='reserved'?<div>
    <p>Replacement reserved until {item.reserved_until} UTC. Top-up: <strong>{money(item.topup_cents)}</strong>.</p>
    <button className="btn-primary" disabled={busy||!!pending} onClick={()=>act({action:'pay',id:item.id})}>Continue to secure payment</button>{' '}
    <button className="btn-secondary" disabled={busy||!!pending} onClick={()=>act({action:'verify',reference:item.reference})}>Check payment status</button>
   </div>:<div className="shortage-variant-options" style={{display:'grid',gap:12,gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,220px),1fr))'}}>
    {item.options.map(option=><div key={option.variant_id} style={{border:'1px solid var(--border-light)',borderRadius:10,padding:12}}>
     {option.image_url&&<img src={formatImageUrl(option.image_url)} alt={option.sku} style={{width:80,height:80,objectFit:'contain'}}/>}
     <strong style={{display:'block'}}>{option.sku}</strong><p>{Object.entries(option.attributes||{}).map(([key,value])=>`${key}: ${value}`).join(' · ')}</p>
     <p>{item.quantity} replacement units · {money(option.replacement_cents)}</p>
     <button className="btn-primary" disabled={busy||!!pending||(option.topup_cents>0&&!item.topup_available)} onClick={()=>act({action:'replace',id:item.id,variant_id:option.variant_id,expected_topup_cents:option.topup_cents})}>{option.topup_cents?`Reserve · top up ${money(option.topup_cents)}`:'Replace · no extra payment'}</button>
     {option.topup_cents>0&&!item.topup_available&&<small>Top-up payments are unavailable until provider setup is complete.</small>}
    </div>)}
    {!item.options.length&&<p>No suitable replacement variant is currently available.</p>}
   </div>}
   {item.state!=='refund_requested'&&<button className="btn-secondary" style={{marginTop:12}} disabled={busy||!!pending} onClick={()=>act({action:'refund',id:item.id})}>Request refund for missing quantity</button>}
  </article>)}
 </section>;
}
