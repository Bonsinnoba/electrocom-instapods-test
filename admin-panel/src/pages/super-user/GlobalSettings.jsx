import StaffAccessControl from '../../components/StaffAccessControl';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Save, ArrowUpRight, Check, RefreshCw, Lock, AlertCircle } from 'lucide-react';
import { fetchSuperSettings, saveSuperSettings } from '../../services/api';
import { useAdminSettings } from '../../context/AdminSettingsContext';
import { useNotifications } from '../../context/NotificationContext';

const defaults = {
  siteEmail:'', phone1:'', phone2:'', whatsapp:'', siteTagline:'', metaDescription:'',
  storeAddress:'', businessHours:'', socialInstagram:'', socialTwitter:'', socialFacebook:'', socialTikTok:'', socialYoutube:'',
  vatRate:0, allowRegistration:true, allowCardPayment:true, integrityDiscountThreshold:5000, integrityDiscountPct:10,
  allowDoorToDoorDelivery:false, doorToDoorThreshold:400, orderReceiptFooterNote:'Thank you for shopping with us', maintenanceMode:false,
};
function Field({ name, label, hint, values, setValue, type='text', ...props }) {
  return <div className="admin-setting-field"><label htmlFor={name}>{label}</label>
    {hint && <p id={name+'-hint'}>{hint}</p>}
    <input id={name} name={name} type={type} value={values[name] ?? ''} onChange={e=>setValue(name,e.target.value)} aria-describedby={hint?name+'-hint':undefined} {...props}/>
  </div>;
}
function Toggle({ name, label, hint, values, setValue }) {
  return <label className="admin-setting-toggle" htmlFor={name}><span><strong>{label}</strong><small>{hint}</small></span>
    <input id={name} name={name} type="checkbox" role="switch" checked={Boolean(values[name])} onChange={e=>setValue(name,e.target.checked)}/>
  </label>;
}
export default function GlobalSettings() {
  const { refreshSettings, siteName }=useAdminSettings();
  const { addToast }=useNotifications();
  const [values,setValues]=useState(defaults),[baseline,setBaseline]=useState(defaults);
  const [policy,setPolicy]=useState({}),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState('');
  const changed=Object.keys(defaults).filter(key=>String(values[key])!==String(baseline[key]));
  const setValue=(key,value)=>setValues(old=>({...old,[key]:value}));
  const load=async()=>{
    setLoading(true);setError('');
    try {const response=await fetchSuperSettings();if(!response.success)throw new Error(response.message||'Unable to load settings.');
      const next=Object.fromEntries(Object.keys(defaults).map(k=>[k,response.data[k]??defaults[k]]));setValues(next);setBaseline(next);setPolicy(response.data);
    } catch(e){setError(e.message);}finally{setLoading(false);}
  };
  useEffect(()=>{load();},[]);
  const save=async e=>{
    e.preventDefault();if(!changed.length||saving)return;setSaving(true);setError('');
    try {const response=await saveSuperSettings(Object.fromEntries(changed.map(k=>[k,values[k]])));
      if(!response.success)throw new Error(response.message||'Unable to save settings.');
      const next=Object.fromEntries(Object.keys(defaults).map(k=>[k,response.data[k]??defaults[k]]));setValues(next);setBaseline(next);setPolicy(response.data);
      await refreshSettings();addToast('Store settings saved.','success');
    }catch(e){setError(e.message);}finally{setSaving(false);}
  };
  const field=(name,label,props={})=><Field key={name} name={name} label={label} values={values} setValue={setValue} {...props}/>;
  const toggle=(name,label,hint)=><Toggle key={name} name={name} label={label} hint={hint} values={values} setValue={setValue}/>;
  return <div className="admin-settings-page">
    <header className="admin-page-heading"><div><span className="admin-eyebrow">Store administration</span><h1>Store settings</h1><p>The business details and policies that keep your store running.</p></div>
      <span className="admin-status-pill"><Lock size={13}/> Super administrator</span></header>
    {error&&<div role="alert" className="admin-inline-error"><AlertCircle size={17}/><span>{error}</span>{loading?null:<button type="button" onClick={load}>Reload</button>}</div>}
    {loading?<div className="loading-state"><RefreshCw size={18} className="animate-spin"/> Loading store settings…</div>:
    <form onSubmit={save} className="admin-settings-layout">
      <aside className="admin-settings-index"><span className="admin-eyebrow">On this page</span><a href="#contact">Store details</a><a href="#discovery">Search & social</a><a href="#checkout">Checkout & delivery</a><a href="#loyalty">Loyalty</a><a href="#availability">Availability</a><a href="#policy">Brand & security</a></aside>
      <div className="admin-settings-sections">
        <section id="contact" className="admin-settings-section"><header><h2>Store details</h2><p>Where customers can reach {siteName}.</p></header><div className="admin-fields-grid">
          {field('siteEmail','Support email',{type:'email'})}{field('phone1','Primary phone',{type:'tel'})}{field('phone2','Additional phone',{type:'tel'})}{field('whatsapp','WhatsApp number',{type:'tel'})}
          {field('storeAddress','Store address')}{field('businessHours','Business hours')}
        </div></section>
        <section id="discovery" className="admin-settings-section"><header><h2>Search & social</h2><p>Customer-facing descriptions and links.</p></header><div className="admin-fields-grid">
          {field('siteTagline','Store tagline',{maxLength:160})}{field('metaDescription','Search description',{maxLength:320})}
          {['Instagram','Twitter','Facebook','TikTok','Youtube'].map(name=>field('social'+name,name==='Twitter'?'X / Twitter':name,{type:'url',placeholder:'https://'}))}
        </div></section>
        <section id="checkout" className="admin-settings-section"><header><h2>Checkout & delivery</h2><p>Prices, fees and eligibility are calculated and enforced by the server.</p></header>
          {toggle('allowCardPayment','Accept card payments','Show card payment as a checkout option. A configured payment provider is required.')}
          {toggle('allowDoorToDoorDelivery','Offer door-to-door delivery','Enable delivery for eligible orders. Regional fees remain in delivery management.')}
          <div className="admin-fields-grid">{field('vatRate','VAT rate (%)',{type:'number',min:0,max:100,step:'0.01'})}{field('doorToDoorThreshold','Delivery minimum (GHS)',{type:'number',min:0,step:'0.01'})}{field('orderReceiptFooterNote','Receipt footer',{maxLength:500})}</div>
          <Link className="admin-text-link" to="/super/pickup-locations">Manage pickup locations & fees <ArrowUpRight size={14}/></Link>
        </section>
        <section id="loyalty" className="admin-settings-section"><header><h2>Loyalty</h2><p>The server checks the customer’s balance before applying a benefit.</p></header><div className="admin-fields-grid">{field('integrityDiscountThreshold','Points required',{type:'number',min:0,step:1,hint:'Set to 0 to disable loyalty discounts.'})}{field('integrityDiscountPct','Loyalty discount (%)',{type:'number',min:0,max:100,step:'0.01'})}</div></section>
        <section id="availability" className="admin-settings-section"><header><h2>Store availability</h2><p>Control new registrations and planned downtime.</p></header>
          {toggle('allowRegistration','Allow new accounts','Existing customers can still sign in when registration is closed.')}
          {toggle('maintenanceMode','Maintenance mode','Temporarily restrict the storefront while maintenance is underway.')}
        </section>
        <section id="policy" className="admin-settings-section"><header><h2>Brand & security</h2><p>Consistent across the store and managed through reviewed releases.</p></header>
          <div className="admin-policy-grid"><div><span>Brand</span><strong>{siteName}</strong></div><div><span>Password minimum</span><strong>{policy.passwordMinLength??8} characters</strong></div><div><span>Login attempt limit</span><strong>{policy.maxLoginAttempts??5} attempts</strong></div><div><span>Staff session limit</span><strong>{policy.sessionTimeout??420} minutes</strong></div></div>
          <p className="admin-setting-note">Brand assets, colours, fonts, security limits and analytics definitions are versioned with the application. Integration credentials and backups are managed by deployment operations.</p>
        </section>
        <section className="admin-settings-section admin-settings-links"><header><h2>Looking for homepage content?</h2><p>Slides and pages have their own editors.</p></header><Link to="/sliders">Homepage & promotions <ArrowUpRight size={16}/></Link><Link to="/cms">Content pages <ArrowUpRight size={16}/></Link></section>
        <div className="admin-settings-savebar"><span role="status" aria-live="polite">{changed.length?`${changed.length} unsaved ${changed.length===1?'change':'changes'}`:<><Check size={15}/> All changes saved</>}</span><div><button type="button" className="btn" disabled={!changed.length||saving} onClick={()=>{setValues(baseline);setError('');}}>Discard changes</button><button className="btn btn-primary" type="submit" disabled={!changed.length||saving}>{saving?<RefreshCw size={15} className="animate-spin"/>:<Save size={15}/>} {saving?'Saving…':'Save changes'}</button></div></div>
      </div>
    </form>}
    <StaffAccessControl/>
  </div>;
}
