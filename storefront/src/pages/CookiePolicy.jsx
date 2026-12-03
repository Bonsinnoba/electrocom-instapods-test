import { useMemo } from 'react';
import StoreInformationPage from '../components/StoreInformationPage';
import { useSettings } from '../hooks/useSettings';
export default function CookiePolicy() {
  const {siteSettings}=useSettings();
  const siteName=siteSettings.siteName || 'This store';
  const sections=useMemo(()=>[
    {title:'1. What Are Cookies',content:'<p>Cookies are small pieces of text sent to your web browser by a website you visit. A cookie file is stored in your web browser and allows the Service or a third-party to recognize you and make your next visit easier and the Service more useful to you.</p>'},
    {title:`2. How ${siteName} Uses Cookies`,content:"<p>When you use and access the Service, we may place a number of cookies files in your web browser. We use cookies for the following purposes:</p><ul><li><strong>Essential Cookies:</strong> We use essential cookies to authenticate users and prevent fraudulent use of user accounts.</li><li><strong>Preferences Cookies:</strong> We use preference cookies to remember information that changes the way the service behaves or looks, such as a user's language preference.</li></ul>"},
    {title:'3. Third-party Cookies',content:'<p>In addition to our own cookies, we may also use various third-parties cookies to report usage statistics of the Service and so on.</p>'},
    {title:'4. What are your choices regarding cookies',content:"<p>If you'd like to delete cookies or instruct your web browser to delete or refuse cookies, please visit the help pages of your web browser.</p>"},
  ],[siteName]);
  return <StoreInformationPage title="Cookie Policy" description="Last updated: February 14, 2026" staticSections={sections}><p className="store-information-note">{siteName} uses cookies to ensure you get the best experience on our website.</p></StoreInformationPage>;
}
