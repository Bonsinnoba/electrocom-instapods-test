import StoreInformationPage from '../components/StoreInformationPage';
import { useSettings } from '../hooks/useSettings';

export default function AboutUs() {
  const { siteSettings } = useSettings();
  return <StoreInformationPage slug="about-us" title={`About ${siteSettings.siteName || 'ElectroCom'}`} description="Components, tools, and support for your next project." />;
}
