import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronRight, Search, Lightbulb } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import GuideScreenshot from '../components/help/GuideScreenshot';

const screenshots = {
  "access": "Workspace locked: enter your personal PIN to resume, or verify your password to reset it.",
  "catalog": "Catalog → Edit product → Inventory: check reserved stock before saving physical stock.",
  "orders": "Order action review: select the supported missing-item resolution and confirm its effect.",
  "picking": "Independent inspection: check each item, verify reported missing quantities and confirm the quality check.",
  "returns": "Return inspection: review received quantities and condition before recording the decision.",
  "pos": "POS payment review: verify the quote and payment details before completing the sale.",
  "broadcasts": "Broadcast review: check eligible accounts, opt-out reasons and inbox destinations before submitting.",
  "promotions": "Homepage & promotions: review the automatic product promotion settings before saving.",
  "customers": "Customer account details: inspect the account and latest order history.",
  "content": "Content publication review: review the draft and confirm its effect on the live page.",
  "inbox": "Staff notification inbox: filter, read or archive your own workspace notices.",
  "administration": "Pickup location review: check the collection details and confirm the reviewed change."
};

const managers = ['super', 'store_manager'];
const guides = [
  { id: 'access', title: 'Sign-in, PIN and sessions', steps: [
    'Shared workstation users can enable a five-minute inactivity lock in Preferences by confirming their password. Also use the operating-system screen lock. Staff access hours can prevent login and revoke existing sessions when work access is closed.' ,
    'Open the admin workspace from its own bookmarked address. The storefront and admin workspace have separate sign-ins and notification inboxes.',
    'Sign in with your staff email and password, then create your required six-digit PIN during setup or unlock with your existing PIN.',
    'After 30 minutes without activity, enter your PIN to continue. Background refreshes do not count as activity. The admin session ends after seven hours and requires your email and password again.',
    'Change your own PIN in Preferences. Lock the workspace when stepping away and sign out on shared devices. Never share your password, PIN or verification codes.',
    'If access fails, check that you are on the admin address. Use password recovery when needed, or contact your super administrator. A locked PIN screen does not grant access to staff tools.'
  ], links: [['/settings', 'Open preferences']] },
  { id: 'catalog', title: 'Catalog, variants and product reviews', roles: [...managers, 'marketing'], steps: [
    'Open Catalog, find the product and use its editor. Save changes and check the storefront product details before announcing an update.',
    'Configure each variant with the correct attributes, SKU, price and stock. Variants can have different prices; verify every option rather than assuming the base price applies.',
    'Keep color names consistent with variant attributes. Existing purchased variant identities are protected; use the supported retirement workflow instead of changing an old purchased option into another product.',
    'Discounted products show a red percentage badge and their current price. Check sale dates and selected variant prices when investigating a difference.',
    'Customer reviews can include up to three photos. Review photos appear with the review on the storefront. Stock and bulk actions remain restricted to authorized roles.'
  ], links: [['/catalog', 'Open catalog']] },
  { id: 'orders', title: 'Orders and customer timelines', roles: [...managers, 'picker', 'accountant'], steps: [
    'Use Orders & sales to inspect the order, payment state, selected variants and fulfilment method. Available actions depend on your role and the current order state.',
    'Follow the Picking & inspection workflow before packaging. Do not skip inspection by manually advancing the order.',
    'Customers reveal a private handover code in Orders or tracking after dispatch. Ask for it only after they receive the goods. Codes have limited attempts, expire, and can be used once; staff cannot view them.',
    'For collection, confirm the selected pickup location and use the required handover verification. For delivery, record the permitted dispatch and completion steps.',
    'Customers see the recorded fulfilment timeline in their order details. An in-app update does not prove that an email or SMS was delivered.',
    'When an item is unavailable, use the supported missing-item decision flow. Customer choices, refund decisions and inventory changes must be recorded through the order tools.'
  ], links: [['/sales', 'Open orders & sales']] },
  { id: 'picking', title: 'Picking, inspection and packaging', roles: [...managers, 'picker'], steps: [
    'Open Picking & inspection and keep your availability current. The backend assigns eligible work using availability, workload and reviewed quality information.',
    'Accept the assigned order. Tick each item after checking its product and variant. Leave Missing quantity at 0 when complete; enter only the number unavailable. Select Finish picking.',
    'A different worker selects Start inspection, checks each item and confirms Quality check complete, then selects Finish inspection. Use Report a problem only for missing quantities, wrong items or damage. Picker-reported shortages stay visible and need explicit verification; mistakes return for correction.',
    'Managers review failures and attribution before they affect quality records. Wrong items, missing items and missed assignments are different incidents; do not count the same incident twice.',
    'Use the available pause, resume and reassignment controls when work cannot continue. Do not claim another picker’s active task outside the supported workflow.',
    'After inspection, the order stays open for packaging. The assigned inspector confirms packaging, then a manager releases the order for pickup or delivery. Use the order handover link to enter the customer code only after the customer receives the goods. These actions update the customer timeline automatically.',
    'Only verified shortages create a customer request. Customers can search other products, choose a cheaper replacement with a balance refund, choose an equal-price item, pay a verified top-up or request a full missing-item refund. Replacement items require picking and inspection; refunds remain pending until payout is recorded.',
    'The system queues enabled order SMS/email channels, sends one reminder after two hours and flags unanswered requests after four hours. Review Customer shortage outreach for failures or follow-up needs. Never substitute without customer approval.',
  ], links: [['/picking', 'Open picking & inspection']] },
  { id: 'returns', title: 'Online returns and refunds', roles: managers, steps: [
    'Open Orders & sales and its returns workspace. Review the original order, requested items, quantities, reasons and any previous returns.',
    'Record the supported review and receipt decisions. Restocking and refund eligibility are controlled by the backend and the return state.',
    'Check the calculated approved amount and supported refund method. A queued or pending gateway request is not a completed refund.',
    'Refresh the recorded outcome before retrying an uncertain payment or refund. Keep online returns separate from POS receipt returns.'
  ], links: [['/sales', 'Open orders & returns']] },
  { id: 'pos', title: 'Point of sale and counter returns', roles: managers, steps: [
    'Open Point of sale and start or resume the required shift. Select exact variants and quantities; confirm the server-calculated quote before taking payment.',
    'Complete the sale with the supported payment method and retain the receipt. Recheck an uncertain result before submitting the same sale again.',
    'For a POS return, use the original receipt in the POS return workflow. The backend checks the allowed window, remaining returnable quantities and refund amount.',
    'Close the shift with the actual cash count and review any discrepancy. Do not use online returns to reverse a counter sale.'
  ], links: [['/pos', 'Open point of sale']] },
  { id: 'broadcasts', title: 'Broadcasts, opt-outs and delivery', roles: [...managers, 'marketing'], steps: [
    'Choose the message, channels, audience roles and customer verification filter, then select Preview audience. All verification levels does not override notification preferences.',
    'Review matched, eligible and skipped counts, channel exclusion reasons and the storefront/admin inbox breakdown. An account with in-app promotions disabled is excluded from promotional in-app broadcasts.',
    'Customers receive promotional notices in their storefront inbox. Staff-role recipients receive them in the admin workspace. A staff member browsing the storefront will not see their staff notice there.',
    'Confirm the review and submit the same preview once. In-app notices are saved during publication; they do not wait for a delivery worker. Reopening a published review does not resend it.',
    'Email and SMS require configured providers and use the delivery queue. Queued or sent status does not confirm delivery to a person. If the outcome is uncertain, refresh the review history before retrying.',
    'Previews expire after 15 minutes. Generate a fresh preview when the audience or preferences change, or when an older preview is no longer valid.'
  ], links: [['/broadcast', 'Open broadcasts']] },
  { id: 'promotions', title: 'Coupons and homepage content', roles: [...managers, 'marketing'], steps: [
    'Use your available marketing tools to review coupon dates, limits, product eligibility and redemption rules. The backend checks eligibility against the current cart.',
    'Homepage & promotions contains banners and campaign content for authorized managers. Preview the saved result on desktop and mobile before announcing a campaign.',
    'Coordinate the coupon, product discount and homepage copy. Do not describe a campaign as active before its saved dates and conditions allow it.'
  ] },
  { id: 'customers', title: 'Customer records and reports', roles: [...managers, 'accountant'], steps: [
    'Use Customers to inspect the account and related order history. Account changes require the appropriate role, supported action and reason.',
    'Use Reports for the available financial and operational views. Check the date range and payment or refund state before comparing totals.',
    'Saved cart estimates are not completed orders or recovered revenue. Inspect the actual sale and payment records before drawing a conclusion.'
  ], links: [['/customers', 'Open customers'], ['/reports', 'Open reports']] },
  { id: 'content', title: 'Content pages and store information', roles: managers, steps: [
    'Open Content pages, edit the draft and review it before publishing. A saved draft does not replace the published storefront page.',
    'If another editor has changed the page, reload and review the newer version instead of overwriting it. Use recorded revisions for the supported restore workflow.',
    'Store contact details and working hours are managed separately in Store settings by a super administrator. Check the storefront after saving; returning to the storefront refreshes its settings.'
  ], links: [['/cms', 'Open content pages']] },
  { id: 'inbox', title: 'Notifications and staff messages', steps: [
    'Open Notifications for your own staff alerts and announcements. The admin and storefront inboxes stay separate, even for the same account.',
    'Use Refresh inbox if a recent notice is not visible. Check filters and the archive; dismissed notices are retained there. A role change can change which staff notices you are allowed to read.',
    'Marking notices read does not remove them. Staff messages is a separate conversation workspace; system logs and delivery queues are separate operational tools.'
  ], links: [['/notifications', 'Open notifications'], ['/staff-chat', 'Open staff messages']] },
  { id: 'administration', title: 'Store settings, pickup locations and operations', roles: ['super'], steps: [
    'In Store settings → Staff access schedule, configure Africa/Accra weekly hours or close staff access immediately. Individual rules support inherited hours, custom hours, temporary blocks and overtime expiring within 24 hours. Confirm your password and record a reason. Super administrators retain recovery access; revoked sessions must sign in again.',
    'Use Staff & access for role and account access changes. Give each person their own account and only the permissions needed for their work.',
    'Use Pickup locations to maintain collection addresses, contact details, fees, deadlines and availability. Check the customer-facing location details after saving.',
    'Store settings controls business contacts, working hours and permitted operational policies. Store name, logo, colors and security deadlines are maintained through application releases.',
    'System overview and System logs help diagnose worker failures and operational issues. Keep credentials out of screenshots, messages and support requests.',
    'Encrypted recovery tooling is prepared and a local restore drill has passed. An off-site backup destination is still unconfigured; a local encrypted copy does not protect against losing the server. Contact deployment operations for provider credentials, off-site storage and recovery procedures.'
  ], links: [['/super/settings', 'Open store settings'], ['/super/pickup-locations', 'Open pickup locations'], ['/super/dashboard', 'Open system overview']] }
];

export default function HelpCenter() {
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const role = user?.role;
  const available = guides.filter(guide => !guide.roles || guide.roles.includes(role));
  const term = query.trim().toLowerCase();
  const visible = available.filter(guide => !term || [guide.title, ...guide.steps].join(' ').toLowerCase().includes(term));
  return <div className="help-page animate-fade-in">
    <header className="help-hero">
      <span className="admin-eyebrow">Help &amp; guidance</span>
      <h1>Help &amp; support</h1>
      <p>Current instructions for your daily store workflows. Updated 4 December 2026.</p>
      <div className="help-role-note"><Lightbulb size={16}/><span>Guidance for <strong>{(role || 'staff').replaceAll('_', ' ')}</strong>. Available actions depend on your role and the record’s current state.</span></div>
      <label className="admin-nav-search" style={{ margin: '20px 0 0' }}><Search size={16}/><input aria-label="Search help guides" placeholder="Search PIN, broadcasts, picking…" value={query} onChange={event => setQuery(event.target.value)}/></label>
    </header>
    <div className="help-layout">
      <nav className="help-toc card glass" aria-label="On this page"><strong>On this page</strong><ul>{visible.map(guide => <li key={guide.id}><a href={'#' + guide.id}>{guide.title}</a></li>)}</ul></nav>
      <div className="help-articles">{visible.map(guide => <section id={guide.id} key={guide.id} className="help-section card">
        <h2 className="help-section-title"><BookOpen size={20}/>{guide.title}</h2>
        <div className="help-section-body"><ol className="help-steps">{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
          {screenshots[guide.id] && <GuideScreenshot file={guide.id} caption={screenshots[guide.id]} />}
          {guide.id==='administration'&&<GuideScreenshot file="staff-access" caption="Staff access: weekly windows, immediate closure and expiring individual overtime."/>}
          {guide.links?.map(([to, label]) => <Link key={to} to={to} className="help-jump-link">{label}<ChevronRight size={14}/></Link>)}
        </div>
      </section>)}{!visible.length && <div className="card help-section"><h2>No matching guides</h2><p>Try a workflow name or clear your search.</p><button className="btn" onClick={() => setQuery('')}>Clear search</button></div>}</div>
    </div>
  </div>;
}
