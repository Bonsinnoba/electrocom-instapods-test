import StoreInformationPage from '../components/StoreInformationPage';
import { useSettings } from '../hooks/useSettings';
export default function PrivacyPolicy() {
  const {siteSettings}=useSettings();
  return <StoreInformationPage slug="privacy-policy" title="Privacy Policy" description="How your information is handled when you shop with us.">{siteSettings.siteEmail && <p className="store-information-note">If you have any questions about this privacy policy, please contact us at <a href={`mailto:${siteSettings.siteEmail}`}>{siteSettings.siteEmail}</a>.</p>}</StoreInformationPage>;
}
