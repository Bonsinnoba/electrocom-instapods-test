import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, Sun, Moon, Bell, ArrowUpRight } from 'lucide-react';
const sections={picking:'Picking & inspection',reports:'Reports',catalog:'Catalog',categories:'Categories',sales:'Orders & sales',marketing:'Marketing',sliders:'Homepage & promotions',broadcast:'Broadcasts',pos:'Point of sale',customers:'Customers',notifications:'Notifications',help:'Help & guides',cms:'Content pages',settings:'Preferences','staff-chat':'Staff messages',dashboard:'System overview',admins:'Staff & access',logs:'System logs','pickup-locations':'Pickup locations'};
export default function AdminHeader({ navOpen, onToggleNav }) {
  const {pathname}=useLocation();
  const leaf=pathname.split('/').filter(Boolean).at(-1);
  const name=pathname==='/super/settings'?'Store settings':sections[leaf]||'Overview';
  const [dark,setDark]=React.useState(()=>document.body.classList.contains('dark-mode'));
  React.useEffect(()=>{const sync=()=>setDark(localStorage.getItem('darkMode')==='true');window.addEventListener('themeChange',sync);window.addEventListener('storage',sync);return()=>{window.removeEventListener('themeChange',sync);window.removeEventListener('storage',sync);};},[]);
  const toggle=()=>{const next=!dark;setDark(next);localStorage.setItem('darkMode',JSON.stringify(next));window.dispatchEvent(new Event('themeChange'));};
  return <header className="admin-topbar"><div className="admin-breadcrumb"><button type="button" className="admin-menu-button" aria-label="Open navigation" aria-expanded={navOpen} aria-controls="admin-navigation" onClick={onToggleNav}><Menu size={20}/></button><span>Workspace</span><span className="admin-breadcrumb-divider">/</span><strong>{name}</strong></div><div className="admin-topbar-actions"><a href={import.meta.env.VITE_STOREFRONT_URL || '/'} target="_blank" rel="noopener noreferrer" className="admin-topbar-store">View store <ArrowUpRight size={14}/></a><button type="button" aria-label={dark?'Switch to light mode':'Switch to dark mode'} onClick={toggle}>{dark?<Sun size={18}/>:<Moon size={18}/>}</button><Link to="/notifications" aria-label="Notifications"><Bell size={18}/></Link></div></header>;
}
