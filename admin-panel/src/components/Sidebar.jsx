import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Package, ShoppingCart, Users, Settings, LogOut, MapPin, ShieldCheck, FileText, Globe, Zap, Bell, MessageSquare, Megaphone, BookOpen, Images, Send, Search, X, ArrowUpRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAdminSettings } from '../context/AdminSettingsContext';
import { useConfirm } from '../context/ConfirmContext';

export default function Sidebar({ open=false, onClose=()=>{} }) {
  const { user, logout }=useAuth(), { siteName, logoUrl }=useAdminSettings(), { confirm }=useConfirm();
  const [query,setQuery]=useState('');
  const role=user?.role||'store_manager', manager=['super','store_manager'].includes(role), picker=role==='picker', accountant=role==='accountant', marketing=role==='marketing';
  const groups=[
    {label:'Workspace',items:[
      ['Overview','/',LayoutDashboard,true],['Catalog','/catalog',Package,!accountant&&!picker],
      [picker?'Fulfilment':'Orders & sales','/sales',ShoppingCart,!marketing],['Point of sale','/pos',Zap,manager],['Customers','/customers',Users,!marketing&&!picker],['Picking & inspection','/picking',Package,manager||picker],['Reports','/reports',FileText,manager||accountant],['Quotes & invoices','/sales?tool=corporate',FileText,manager||accountant],
    ]},
    {label:'Content & growth',items:[
      ['Marketing','/marketing',Megaphone,marketing],['Homepage & promotions','/sliders',Images,manager],['Broadcasts','/broadcast',Send,manager],['Content pages','/cms',FileText,manager],
    ]},
    {label:'Team',items:[['Staff messages','/staff-chat',MessageSquare,true],['Notifications','/notifications',Bell,true],['Help & guides','/help',BookOpen,true],['Preferences','/settings',Settings,!marketing]]},
    {label:'Administration',items:[['System overview','/super/dashboard',ShieldCheck,role==='super'],['Staff & access','/super/admins',Users,role==='super'],['Pickup locations','/super/pickup-locations',MapPin,role==='super'],['System logs','/super/logs',FileText,role==='super'],['Store settings','/super/settings',Globe,role==='super']]},
  ].map(g=>({...g,items:g.items.filter(i=>i[3]&&i[0].toLowerCase().includes(query.toLowerCase()))})).filter(g=>g.items.length);
  return <>
    {open&&<button className="admin-nav-scrim" aria-label="Close navigation" onClick={onClose}/>}
    <aside id="admin-navigation" className={'admin-sidebar'+(open?' is-open':'')} aria-label="Admin navigation">
      <div className="sidebar-logo"><img src={logoUrl} alt=""/><div><strong>{siteName}</strong><span>Store workspace</span></div><button type="button" className="admin-nav-close" aria-label="Close navigation" onClick={onClose}><X size={19}/></button></div>
      <label className="admin-nav-search"><Search size={15}/><input aria-label="Find a section" placeholder="Find a section…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <nav className="sidebar-nav">{groups.map(g=><div className="sidebar-group" key={g.label}><div className="sidebar-section-label">{g.label}</div>{g.items.map(([label,path,Icon])=><NavLink end={path==='/'} key={path} to={path} onClick={onClose} className={({isActive})=>'sidebar-nav-link'+(isActive?' active':'')}><Icon size={17}/><span>{label}</span></NavLink>)}</div>)}{!groups.length&&<p className="admin-nav-empty">No matching sections.</p>}</nav>
      <div className="sidebar-footer"><a className="admin-store-link" href={import.meta.env.VITE_STOREFRONT_URL || '/'} target="_blank" rel="noopener noreferrer">View storefront <ArrowUpRight size={15}/></a><div className="sidebar-profile-card"><div className="sidebar-profile-avatar">{(user?.name||'AD').slice(0,2).toUpperCase()}</div><div className="sidebar-profile-details"><span className="sidebar-profile-name">{user?.name||'Administrator'}</span><span className="sidebar-profile-role">{role.replaceAll('_',' ')}</span></div><button type="button" className="sidebar-profile-logout" aria-label="Sign out" onClick={async()=>{if(await confirm('Sign out of your admin session?',{title:'Sign out',confirmText:'Sign out'}))logout();}}><LogOut size={17}/></button></div></div>
    </aside>
  </>;
}
