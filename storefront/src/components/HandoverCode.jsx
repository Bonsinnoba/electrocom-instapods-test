import React,{useEffect,useRef,useState} from 'react';
import {useUser} from '../hooks/useUser';
import {revealHandoverCode} from '../services/api';
export default function HandoverCode({orderId,status}){
 const {user}=useUser(),owner=user?.id;const latest=useRef(owner);latest.current=owner;
 const [result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const hide=()=>setResult(null);window.addEventListener('blur',hide);document.addEventListener('visibilitychange',hide);return()=>{window.removeEventListener('blur',hide);document.removeEventListener('visibilitychange',hide);};},[]);
 if(!owner||status!=='shipped')return null;
 const code=result?.owner===owner&&String(result.order)===String(orderId)?result.code:null;
 const reveal=async()=>{const who=owner;setBusy(true);setError('');try{const r=await revealHandoverCode(orderId);if(latest.current===who)setResult({owner:who,order:orderId,code:r.data.code});}catch(e){if(latest.current===who)setError(e.message);}finally{if(latest.current===who)setBusy(false);}};
 return <section className="glass" aria-label="Customer handover code" style={{padding:16,margin:'16px 0',border:'1px solid var(--border-light)',borderRadius:12}}><h3 style={{fontSize:18,fontWeight:700,marginBottom:8}}>Receive order #{orderId} securely</h3><p><strong>Share this code only after receiving your order.</strong> Keep it private until the goods are in your possession.</p>{error&&<p role="alert">{error}</p>}{code?<><output aria-label="Your handover code" style={{display:'block',fontSize:28,letterSpacing:6,fontWeight:700,padding:'12px 0'}}>{code}</output><button className="btn-secondary" onClick={()=>setResult(null)}>Hide handover code</button></>:<button className="btn-secondary" disabled={busy} onClick={reveal}>{busy?'Revealing…':'Reveal my handover code'}</button>}<small style={{display:'block',marginTop:8}}>The code confirms handover once. It is hidden when you leave this window.</small></section>;
}
