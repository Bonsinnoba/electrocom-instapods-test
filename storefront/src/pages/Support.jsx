import React, { useState, useRef, useEffect } from 'react';
import {
  HelpCircle, MessageCircle, Phone, Mail, ChevronDown,
  Heart, Search,
  ArrowRight, CheckCircle, Send, User, FileText
} from 'lucide-react';
import { useSettings } from '../hooks/useSettings';
import { StorePageHeader } from '../components/StorePage';

export default function Support({ searchQuery = '' }) {
  const [openIndex, setOpenIndex] = useState(null);
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const [formState, setFormState] = useState({ name: '', email: '', subject: '', message: '' });
  const [formSent, setFormSent] = useState(false);
  const [activeCategory, setActiveCategory] = useState('all');
  const { siteSettings } = useSettings();

  const categories = [
    { id: 'all', label: 'All Topics' },
    { id: 'orders', label: 'Orders & Shipping' },
    { id: 'products', label: 'Products' },
    { id: 'returns', label: 'Returns & Refunds' },
    { id: 'account', label: 'Account' },
  ];

  const faqs = [
    { image: 'order-timeline', caption: 'Order tracking shows recorded milestones and the current fulfilment step.', cat: 'orders', q: 'Where can I follow my order?', a: 'Open Orders and select the order to see its recorded timeline, payment state and fulfilment details. Picking, inspection, packaging and pickup or dispatch updates appear as the team records them. Check your in-app notifications for order actions that need a response.' },
    { image: 'handover-code', caption: 'Private handover code: reveal it only when receiving your dispatched order.', cat: 'orders', q: 'When should I share my handover code?', a: 'After dispatch, open Orders or your tracking view and select Reveal my handover code. Share it with the delivery or collection agent only after receiving the goods. Keep the code private until then. It confirms handover once, and the screen hides it when you leave the window.' },
    { cat: 'orders', q: 'How does pickup work?', a: 'Choose an available pickup location at checkout and check its address, fee and collection instructions. Wait until the order is marked ready for pickup. Follow the handover verification and any ID or collection requirements shown for your order and location.' },
    { cat: 'orders', q: 'What happens if an item is unavailable?', a: 'Check your order and notifications for a missing-item request. Review the choices offered for that order and submit your decision before its displayed deadline. Contact support if you need help understanding an option.' },
    { cat: 'orders', q: 'Can I cancel an order?', a: 'Open Orders and use Cancel Order when it is available. The permitted action depends on the current order and payment state. If it is no longer available, contact our team with the order number.' },
    { cat: 'orders', q: 'How do discounts and promo codes work?', a: 'Discounted products show a red percentage badge and their current price. Enter an eligible promo code in the cart or checkout and apply it. Review the updated order total; dates, minimum spend, product restrictions and usage limits can affect eligibility.' },
    { cat: 'products', q: 'Why does the price change when I select a variant?', a: 'Variants can have different prices and stock levels. Choose the exact options, including color where available, and check the displayed price and availability before adding the item to your cart. Your cart and checkout are checked against the current catalog.' },
    { cat: 'products', q: 'How can I compare products?', a: 'Use Compare on product cards, then open the comparison bar to inspect the selected products side by side. Product details contain the available specifications, included items and documentation.' },
    { cat: 'products', q: 'Can I add photos to a product review?', a: 'Open the product details and its customer reviews section. Where review submission is available, enter your rating and comment and attach up to three pictures. Published review pictures appear with the review on the storefront.' },
    { cat: 'products', q: 'Can you help with documentation or a bulk order?', a: 'Contact our team with the product name or part number, required quantities and any documentation you need. We will confirm the available information, stock and pricing. A quote or response time is confirmed by the team.' },
    { cat: 'returns', q: 'How do I request a return?', a: 'Open the order in Orders and use the available return action. Select the relevant items and quantities and explain the issue. Eligibility follows the published return policy and the order state; the team reviews the request before confirming the next steps.' },
    { image: 'shortage-choices', caption: 'Verified shortages: choose another available product, receive a balance refund for a cheaper choice, or request a refund for missing units.', cat: 'orders', q: 'What if an item is unavailable?', a: 'After an independent inspector confirms missing stock, open Notifications to search for another available product or variant, or request a refund for the missing quantity. Cheaper replacements include a refund of the remaining balance. Equal-value replacements need no extra payment. A higher-price variant requires a verified top-up and is reserved for 20 minutes. Replacements are picked and inspected again. A refund request is not a completed payout. Enable order SMS/email updates in Settings and keep your contact details current so we can reach you about order decisions.' },
    { cat: 'returns', q: 'When is a refund complete?', a: 'Check the recorded return or refund outcome in your order. A submitted request or pending payment-provider job is not confirmation that funds have reached you. Contact support with your order number if the outcome is unclear.' },
    { image: 'notification-preferences', caption: 'Account Settings contains the In-app promotions preference.', cat: 'account', q: 'Why am I not seeing a promotional notice?', a: 'Check In-app promotions in your account Settings. Selecting all accounts for a promotion still respects notification preferences. Customer notices appear in the storefront; staff notices appear only in the admin workspace, even when you use the same account in both places. Refresh the inbox or return to the tab to check for new notices.' },
    { cat: 'account', q: 'Will every update arrive by email or SMS?', a: 'Check Orders and your in-app inbox for recorded updates. Email and SMS availability depends on provider setup, your saved contact details and applicable preferences. Do not rely on an email or SMS alone for the current order state.' },
    { cat: 'account', q: 'Where do I change my details and notification preferences?', a: 'Use Profile for your account details and saved addresses. Use Settings for email, SMS and in-app promotion preferences. Staff PIN and workspace session controls are managed in the separate admin workspace.' },
    { cat: 'account', q: 'Why do I need to sign in again?', a: 'Storefront sessions end after seven days, or after four hours without activity. A background page refresh does not keep a session active. Sign in again to continue; use password recovery if you cannot access your account.' },
  ];

  useEffect(() => { setLocalSearch(searchQuery); }, [searchQuery]);
  const effectiveSearch = localSearch;

  const filteredFaqs = faqs.filter(f => {
    const matchCat = activeCategory === 'all' || f.cat === activeCategory;
    const matchSearch = !effectiveSearch ||
      f.q.toLowerCase().includes(effectiveSearch.toLowerCase()) ||
      f.a.toLowerCase().includes(effectiveSearch.toLowerCase());
    return matchCat && matchSearch;
  });

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (!siteSettings.siteEmail) return;
    const body = `${formState.message}\n\nFrom: ${formState.name}\nReply to: ${formState.email}`;
    window.location.href = `mailto:${siteSettings.siteEmail || ''}?subject=${encodeURIComponent(formState.subject)}&body=${encodeURIComponent(body)}`;
    setFormSent(true);
  };

  return (
    <div className="support-page store-account-page store-support-page">

      {/* ── Hero Banner ── */}
      <StorePageHeader title="How can we help?" eyebrow="Support" description="Find an answer, check your order, or get in touch with our team." />
      <div className="store-support-search">
        <div className="support-hero-content">

          {/* Inline search */}
          <div className="support-search-wrap">
            <Search size={18} className="support-search-icon" />
            <input
              id="support-search"
              type="text"
              className="support-search-input input-ui"
              placeholder="Search FAQs…"
              aria-label="Search support questions"
              value={localSearch}
              onChange={e => { setLocalSearch(e.target.value); setOpenIndex(null); }}
            />
            {localSearch && (
              <button
                className="support-search-clear"
                onClick={() => setLocalSearch('')}
                aria-label="Clear search"
              >×</button>
            )}
          </div>
        </div>
      </div>

      {/* ── FAQ Section ── */}
      <section className="support-section">
        <div className="support-section-header">
          <div className="support-section-icon-wrap" style={{ background: 'var(--info-bg)', color: 'var(--primary-blue)' }}>
            <HelpCircle size={22} />
          </div>
          <div>
            <h2 className="support-section-title">Frequently Asked Questions</h2>
            <p className="support-section-sub">Quick answers to common questions</p>
          </div>
        </div>

        {/* Category pills */}
        <div className="support-category-pills">
          {categories.map(c => (
            <button
              key={c.id}
              className={`support-pill ${activeCategory === c.id ? 'active' : ''}`}
              onClick={() => { setActiveCategory(c.id); setOpenIndex(null); }}
            >
              {c.label}
            </button>
          ))}
        </div>

        {/* FAQ list */}
        <div className="support-faq-list">
          {filteredFaqs.length > 0 ? filteredFaqs.map((item, i) => (
            <FAQItem
              key={`${item.cat}-${i}`}
              item={item}
              index={i}
              isOpen={openIndex === i}
              onToggle={() => setOpenIndex(openIndex === i ? null : i)}
            />
          )) : (
            <div className="support-empty">
              <HelpCircle size={40} />
              <p>No results for <strong>"{effectiveSearch}"</strong></p>
              <button className="support-pill active" onClick={() => { setLocalSearch(''); setActiveCategory('all'); }}>
                Clear filters
              </button>
            </div>
          )}
        </div>
      </section>

      {/* ── Contact Channels + Message Form ── */}
      <section className="support-section">
        <div className="support-section-header">
          <div className="support-section-icon-wrap" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}>
            <MessageCircle size={22} />
          </div>
          <div>
            <h2 className="support-section-title">Get in Touch</h2>
            <p className="support-section-sub">Choose the channel that works best for you</p>
          </div>
        </div>

        <div className="support-contact-grid">

          {/* ── Contact cards column ── */}
          <div className="support-contact-cards">
            {/* Phone */}
            <ContactCard
              iconBg="var(--info-bg)"
              iconColor="var(--primary-blue)"
              icon={<Phone size={24} />}
              title="Call Us"
              desc={siteSettings.businessHours || "Contact us for current opening hours"}
            >
              {siteSettings.phone1 ? <a href={`tel:${siteSettings.phone1}`} className="support-cta-link" id="support-call-1">
                <Phone size={15} /> {siteSettings.phone1}
              </a> : <p>Phone contact details are being updated.</p>}
              {siteSettings.phone2 && (
                <a href={`tel:${siteSettings.phone2}`} className="support-cta-link secondary" id="support-call-2">
                  <Phone size={15} /> {siteSettings.phone2}
                </a>
              )}
            </ContactCard>

            {/* WhatsApp */}
            <ContactCard
              iconBg="var(--success-bg)"
              iconColor="var(--success)"
              icon={<MessageCircle size={24} />}
              title="WhatsApp"
              desc="Send your question and relevant product or order details"
            >
              {siteSettings.whatsapp ? <a
                href={`https://wa.me/${String(siteSettings.whatsapp).replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="support-cta-link whatsapp"
                id="support-whatsapp"
              >
                <MessageCircle size={15} /> Chat on WhatsApp <ArrowRight size={14} />
              </a> : <p>WhatsApp contact details are being updated.</p>}
            </ContactCard>

            {/* Email */}
            <ContactCard
              iconBg="var(--danger-bg)"
              iconColor="var(--danger)"
              icon={<Mail size={24} />}
              title="Email"
              desc="For detailed queries, bulk orders, or documentation requests"
            >
              {siteSettings.siteEmail ? <a href={`mailto:${siteSettings.siteEmail}`} className="support-cta-link" id="support-email">
                <Mail size={15} /> {siteSettings.siteEmail}
              </a> : <p>Email contact details are being updated.</p>}
            </ContactCard>
          </div>

          {/* ── Message form ── */}
          <div className="support-form-wrap glass">
            <div className="support-form-header">
              <div className="support-section-icon-wrap" style={{ background: 'var(--info-bg)', color: 'var(--primary-blue)', width: 40, height: 40 }}>
                <Send size={18} />
              </div>
              <div>
                <h3 className="support-form-title">Write to our team</h3>
                <p className="support-form-sub">Include your order number or product details. This opens a draft in your email app; it does not send a support ticket.</p>
              </div>
            </div>

            {formSent ? (
              <div className="support-form-success">
                <div className="support-form-success-icon">
                  <CheckCircle size={36} />
                </div>
                <strong>Your email draft is ready</strong>
                <p>Your email app should open. Send the message there to contact our team.</p>
                <button type="button" className="btn-secondary" onClick={() => setFormSent(false)}>Back to your message</button>
              </div>
            ) : (
              <form className="support-form" onSubmit={handleFormSubmit} id="support-contact-form">
                <div className="support-form-row">
                  <div className="support-form-field">
                    <label htmlFor="sf-name"><User size={13} /> Your Name</label>
                    <input
                      id="sf-name"
                      type="text"
                      placeholder="John Adeyemi"
                      required
                      value={formState.name}
                      onChange={e => setFormState(p => ({ ...p, name: e.target.value }))}
                    />
                  </div>
                  <div className="support-form-field">
                    <label htmlFor="sf-email"><Mail size={13} /> Email Address</label>
                    <input
                      id="sf-email"
                      type="email"
                      placeholder="john@example.com"
                      required
                      value={formState.email}
                      onChange={e => setFormState(p => ({ ...p, email: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="support-form-field">
                  <label htmlFor="sf-subject"><FileText size={13} /> Subject</label>
                  <input
                    id="sf-subject"
                    type="text"
                    placeholder="Order #1234 — missing item"
                    required
                    value={formState.subject}
                    onChange={e => setFormState(p => ({ ...p, subject: e.target.value }))}
                  />
                </div>
                <div className="support-form-field">
                  <label htmlFor="sf-message"><MessageCircle size={13} /> Message</label>
                  <textarea
                    id="sf-message"
                    rows={5}
                    placeholder="Describe your issue in detail…"
                    required
                    value={formState.message}
                    onChange={e => setFormState(p => ({ ...p, message: e.target.value }))}
                  />
                </div>
                <button type="submit" className="support-form-submit" id="support-form-submit-btn" disabled={!siteSettings.siteEmail}>
                  <Send size={16} /> Open email draft
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* ── Footer love note ── */}
      <div className="support-footer-note">
        <Heart size={18} fill="var(--primary-blue)" color="var(--primary-blue)" />
        <p>
          <strong>We're here for you.</strong> {siteSettings.siteName} is community-driven and always ready to help our makers, engineers, and educators succeed.
        </p>
      </div>
    </div>
  );
}

/* ── FAQ Item Component ── */
function FAQItem({ item, index, isOpen, onToggle }) {
  const bodyRef = useRef(null);

  useEffect(() => {
    const resize = () => {
      if (bodyRef.current) bodyRef.current.style.maxHeight = isOpen ? `${bodyRef.current.scrollHeight}px` : '0px';
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [isOpen]);

  return (
    <div
      className={`support-faq-item ${isOpen ? 'open' : ''}`}
      onClick={onToggle}
      role="button"
      tabIndex={0}
      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && onToggle()}
      id={`faq-item-${index}`}
      aria-expanded={isOpen}
    >
      <div className="support-faq-question">
        <span>{item.q}</span>
        <div className={`support-faq-chevron ${isOpen ? 'open' : ''}`}>
          <ChevronDown size={18} />
        </div>
      </div>
      <div
        className="support-faq-body"
        ref={bodyRef}
        aria-hidden={!isOpen}
      >
        <p className="support-faq-answer">{item.a}</p>
        {item.image && <figure style={{ margin: '16px 0', minWidth: 0 }}>
          <a href={`/help/current/${item.image}.jpg`} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} aria-label={`Open full-size screenshot: ${item.caption}`}>
            <img src={`/help/current/${item.image}.jpg`} alt={item.caption} width="1440" height="1000" loading="lazy" decoding="async" style={{ display: 'block', width: '100%', height: 'auto', border: '1px solid var(--border-light)', borderRadius: 8 }} onLoad={() => { if (isOpen && bodyRef.current) bodyRef.current.style.maxHeight = `${bodyRef.current.scrollHeight}px`; }} />
          </a>
          <figcaption style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--text-muted)', paddingTop: 8 }}>{item.caption} Current interface with sample data. Select the image to view it full size.</figcaption>
        </figure>}
      </div>
    </div>
  );
}

/* ── Contact Card Component ── */
function ContactCard({ icon, iconBg, iconColor, title, desc, badge, badgeColor, children }) {
  return (
    <div className="support-contact-card glass">
      <div className="support-contact-card-top">
        <div className="support-contact-icon" style={{ background: iconBg, color: iconColor }}>
          {icon}
        </div>
        <div style={{ flex: 1 }}>
          <div className="support-contact-title-row">
            <span className="support-contact-title">{title}</span>
            {badge && (
              <span className={`support-contact-badge ${badgeColor}`}>{badge}</span>
            )}
          </div>
          <p className="support-contact-desc">{desc}</p>
        </div>
      </div>
      <div className="support-contact-actions">
        {children}
      </div>
    </div>
  );
}
