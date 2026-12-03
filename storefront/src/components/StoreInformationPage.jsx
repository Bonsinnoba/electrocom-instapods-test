import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronDown, Info, Loader2, MapPin, MessageCircle, Package, Truck } from 'lucide-react';
import DOMPurify from 'dompurify';
import { parseCMSContent } from '../utils/cmsUtils';
import { StorePageHeader } from './StorePage';
import TransitionLink from './TransitionLink';
import '../information-pages.css';

const links = [
  { to: '/support', label: 'Contact support', icon: MessageCircle },
  { to: '/locations', label: 'Find a pickup location', icon: MapPin },
  { to: '/track', label: 'Track an order', icon: Package },
  { to: '/shipping-info', label: 'Delivery information', icon: Truck },
];

export default function StoreInformationPage({ slug, title, description, accordion = false, staticSections, children }) {
  const [fetchedContent, setContent] = useState({ sections: [], loading: true, error: false });
  const content = staticSections ? {sections: staticSections, loading: false, error: false} : fetchedContent;
  useEffect(() => {
    if (staticSections) return undefined;
    const controller = new AbortController();
    const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api').replace(/\/$/, '');
    fetch(`${base}/cms.php?slug=${encodeURIComponent(slug)}`, {
      headers: { 'X-App-ID': 'storefront' }, signal: controller.signal,
    }).then(async response => {
      if (response.status === 404) {
        setContent({ sections: [], loading: false, error: false });
        return;
      }
      if (!response.ok) throw new Error('Unable to load page content');
      const result = await response.json();
      const published = result.success && Number(result.data?.is_published) === 1;
      setContent({ sections: published ? parseCMSContent(DOMPurify.sanitize(result.data.content)) : [], loading: false, error: false });
    }).catch(error => {
      if (error.name !== 'AbortError') setContent({ sections: [], loading: false, error: true });
    });
    return () => controller.abort();
  }, [slug, staticSections]);

  return <div className="store-information-page">
    <StorePageHeader eyebrow="Good to know" title={title} description={description} />
    <div className="store-information-layout">
      <div className="store-information-content" aria-busy={content.loading}>
        {content.loading ? <div className="store-information-empty" role="status"><Loader2 size={20} className="animate-spin" />Loading information…</div>
          : content.sections.length ? content.sections.map((section, index) => {
            const heading = section.originalTitle || section.title;
            const body = <div className="store-information-body" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(section.content) }} />;
            return accordion ? <details className="store-information-answer" key={index}><summary><span>{heading}</span><ChevronDown size={17} /></summary>{body}</details>
              : <section className="store-information-section" id={`section-${index}`} key={index}><h2>{heading}</h2>{body}</section>;
          }) : <div className="store-information-empty"><Info size={22} /><h2>{content.error ? 'Information is unavailable right now' : 'More information is on its way'}</h2><p>{content.error ? 'Please try again later, or contact our team for help.' : 'This page is being updated. Our team can help with any questions in the meantime.'}</p><TransitionLink to="/support" className="store-page-secondary">Contact support<ArrowUpRight size={14} /></TransitionLink></div>}
        {children}
      </div>
      <aside className="store-information-aside" aria-label="Helpful links">
        <div className="store-information-help"><span className="store-page-eyebrow">Here to help</span><h2>A little guidance?</h2><p>Find your nearest pickup point, follow an order, or get in touch with our team.</p><nav>{links.filter(link => link.to !== `/${slug}`).map(({ to, label, icon: Icon }) => <TransitionLink key={to} to={to}><Icon size={16} /><span>{label}</span><ArrowUpRight size={14} /></TransitionLink>)}</nav></div>
        {!accordion && content.sections.length > 1 && <nav className="store-information-index" aria-label="On this page"><h2>On this page</h2>{content.sections.map((section, index) => <a key={index} href={`#section-${index}`}>{section.title}</a>)}</nav>}
      </aside>
    </div>
  </div>;
}
