import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { FileText, Loader2 } from 'lucide-react';
import DOMPurify from 'dompurify';
import { StorePageHeader, StoreEmptyState } from '../components/StorePage';
import TransitionLink from '../components/TransitionLink';
import '../information-pages.css';
export default function CMSPage() {
  const {slug}=useParams();
  const [state,setState]=useState({slug:null,page:null,loading:true});
  const current=state.slug===slug ? state : {page:null,loading:true};
  useEffect(()=>{
    const controller=new AbortController();
    const base=import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';
    fetch(`${base}/cms.php?slug=${encodeURIComponent(slug)}`,{signal:controller.signal,headers:{'X-App-ID':'storefront'}}).then(async response=>{
      const result=await response.json();
      if(!controller.signal.aborted)setState({slug,page:response.ok && result.success && Number(result.data?.is_published)===1 ? result.data : null,loading:false});
    }).catch(error=>{if(error.name!=='AbortError')setState({slug,page:null,loading:false});});
    return ()=>controller.abort();
  },[slug]);
  if(current.loading)return <div className="store-information-empty" role="status"><Loader2 size={20} className="animate-spin"/>Loading information…</div>;
  if(!current.page)return <StoreEmptyState icon={<FileText size={24}/>} title="Page not found" description="This page is unavailable or has not been published yet." action="Return to the store" to="/"/>;
  const page=current.page;
  const date=page.updated_at ? new Date(page.updated_at) : null;
  const updated=date && !Number.isNaN(date.getTime()) ? `Last updated: ${date.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'})}` : undefined;
  const content=DOMPurify.sanitize(page.content || '',{USE_PROFILES:{html:true},ADD_TAGS:['iframe'],ADD_ATTR:['allow','allowfullscreen','frameborder','scrolling']});
  return <div className="store-information-page store-cms-page"><StorePageHeader eyebrow="Store information" title={page.title} description={updated}/><div className="store-information-layout"><article className="store-information-content store-information-body">{content ? <div dangerouslySetInnerHTML={{__html:content}}/> : <p>More information is on its way.</p>}</article><aside className="store-information-aside" aria-label="Helpful links"><div className="store-information-help"><h2>Here to help</h2><p>Have a question about this information?</p><nav><TransitionLink to="/support">Contact support</TransitionLink><TransitionLink to="/shop">Continue shopping</TransitionLink></nav></div></aside></div></div>;
}
