import StoreInformationPage from '../components/StoreInformationPage';

export default function CookiePolicy() {
  const sections = [
    {
      title: 'Browser storage used by the storefront',
      content: '<p>ElectroCom uses browser storage to keep storefront features working. This includes information needed for your cart and preferences. When you sign in, the server uses a protected, HTTP-only cookie for the storefront session; short-lived, tab-specific information may also be held in session storage.</p>',
    },
    {
      title: 'Managing stored information',
      content: '<p>You can clear site data in your browser settings. This may sign you out and remove locally saved cart or preference information. Your account and order records are stored by the service and are not erased by clearing browser data.</p>',
    },
    {
      title: 'Analytics and advertising cookies',
      content: '<p>The storefront does not currently load third-party analytics or advertising cookies.</p>',
    },
    {
      title: 'Questions',
      content: '<p>For questions about account information, orders, or this notice, contact our team through the Support page.</p>',
    },
  ];
  return <StoreInformationPage title="Cookie & browser storage" description="What the storefront stores in your browser and how to clear it." staticSections={sections} />;
}
