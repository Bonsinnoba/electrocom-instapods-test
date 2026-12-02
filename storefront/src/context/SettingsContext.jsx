import { SettingsContext } from '../hooks/useSettings';
import React, { useState, useEffect, useRef } from 'react';
import { updateProfile, formatImageUrl, fetchHomepageBoot } from '../services/api';
import { useUser } from '../hooks/useUser';





export const SettingsProvider = ({ children }) => {
  const { user, updateUser } = useUser();
  const hasFetchedSiteSettings = useRef(false);
  const [siteSettings, setSiteSettings] = useState({
    // Identity (overridden by get_site_settings.php)
    siteName:     'ElectroCom',
    siteEmail:    'support@electrocom.gh',
    siteTagline:  'Shop quality electronics online',
    metaDescription: 'Shop quality products online with secure checkout and support.',
    phone1:       '0536683393',
    phone2:       '0506408074',
    whatsapp:     '+233536683393',
    maintenanceMode: false,
    // Assets
    siteLogoUrl:  '',
    faviconUrl:   '',
    // Location
    storeAddress: 'Accra, Ghana',
    businessHours:'Mon–Fri, 8:30am–6pm',
    // Social
    socialInstagram: 'https://www.instagram.com/',
    socialTwitter:   '',
    socialFacebook:  'https://web.facebook.com/profile.php?id=100089794533062',
    socialTikTok:    'https://www.tiktok.com/en/',
    socialYoutube:   'https://www.youtube.com/incrediblemotors.o',
    // Branding
    primaryColor:      '#356b8f',
    accentColor:       '#b87830',
    headerBg:          '#14293d',
    fontFamily:        'Inter',
    heroBannerTagline: '',
    heroBannerSubtext: '',
    heroCTAText:       'Explore Now',
    heroCTAUrl:        '/products',
    // Storefront behaviour
    defaultItemsPerPage:      12,
    homepageSectionTitle:     'Product catalog',
    homepageFeaturedCategory: '',
    vatRate:                  0,
    allowDoorToDoorDelivery:  false,
  });

  const [settings, setSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('ehub_settings_v2');
      return saved ? JSON.parse(saved) : {
        email_notif: true,
        push_notif: true,
        sms_tracking: true,
        currency: 'GHS',
        language: 'English (UK)',
        currencySymbol: '₵',
        currencyRate: 1
      };
    } catch (e) {
      if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
        console.warn('Storage quota exceeded when loading settings');
      }
      return {
        email_notif: true,
        push_notif: true,
        sms_tracking: true,
        currency: 'GHS',
        language: 'English (UK)',
        currencySymbol: '₵',
        currencyRate: 1
      };
    }
  });

  // Fetch site settings from backend
  const [homepageBoot, setHomepageBoot] = useState({
    slides: [],
    partners: [],
    flashSaleBannerSettings: null
  });

  const loadHomepageBoot = async () => {
    const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const data = await fetchHomepageBoot();

        if (data.csrf_token) {
          sessionStorage.setItem('csrf_token', data.csrf_token);
        }

        if (data.site_settings) {
          const cleanedData = {};
          Object.keys(data.site_settings).forEach(key => {
            const val = data.site_settings[key];
            if (val !== null && val !== undefined) {
              cleanedData[key] = val;
            }
          });

          if (cleanedData.siteLogoUrl) cleanedData.siteLogoUrl = formatImageUrl(cleanedData.siteLogoUrl);
          if (cleanedData.faviconUrl) cleanedData.faviconUrl = formatImageUrl(cleanedData.faviconUrl);
          setSiteSettings(prev => ({ ...prev, ...cleanedData }));
        }

        const parsedSlides = Array.isArray(data.slides)
          ? data.slides.map(slide => ({ ...slide, image_url: formatImageUrl(slide.image_url) }))
          : [];

        setHomepageBoot({
          slides: parsedSlides,
          partners: Array.isArray(data.partners)
            ? data.partners.map(partner => ({ ...partner, logo_url: formatImageUrl(partner.logo_url) }))
            : [],
          flashSaleBannerSettings: data.flash_sale_banner_settings || null
        });

        // If slides came back empty, reset guard after 3 seconds so subsequent page interactions can retry
        if (parsedSlides.length === 0) {
          setTimeout(() => {
            hasFetchedSiteSettings.current = false;
          }, 3000);
        }
        return;
      } catch (error) {
        console.error(`Failed loading homepage boot payload (attempt ${attempt}/${maxAttempts}):`, error);
        if (attempt < maxAttempts) {
          await sleep(attempt * 700);
        }
      }
    }

    // All attempts failed - allow retrying on next component mount/page visit
    hasFetchedSiteSettings.current = false;

    try {
      const base = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';
      const response = await fetch(`${base}/get_site_settings.php`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      let result;
      try { result = JSON.parse(text); } catch { throw new Error('Invalid JSON from settings endpoint'); }
      if (result.success && result.data) {
        const data = result.data;
        const cleanedData = {};
        Object.keys(data).forEach(key => {
          const val = data[key];
          if (val !== null && val !== undefined) {
            cleanedData[key] = val;
          }
        });
        if (cleanedData.siteLogoUrl) cleanedData.siteLogoUrl = formatImageUrl(cleanedData.siteLogoUrl);
        if (cleanedData.faviconUrl) cleanedData.faviconUrl = formatImageUrl(cleanedData.faviconUrl);
        setSiteSettings(prev => ({ ...prev, ...cleanedData }));
      }
    } catch (error) {
      console.error('Error loading site settings fallback:', error);
    }
  };

  const refetchHomepageBoot = () => {
    hasFetchedSiteSettings.current = false;
    return loadHomepageBoot();
  };

  useEffect(() => {
    if (!hasFetchedSiteSettings.current) {
      hasFetchedSiteSettings.current = true;
      loadHomepageBoot();
    }
  }, []);

  // Refresh public business details when returning from another tab (e.g. admin).
  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const base = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';
        const response = await fetch(`${base}/get_site_settings.php`, {cache:'no-store', signal:controller.signal});
        if (!response.ok) return;
        const result = await response.json();
        if (!result.success || !result.data || controller.signal.aborted) return;
        const next = Object.fromEntries(Object.entries(result.data).filter(([, value]) => value !== null && value !== undefined));
        if (next.siteLogoUrl) next.siteLogoUrl = formatImageUrl(next.siteLogoUrl);
        if (next.faviconUrl) next.faviconUrl = formatImageUrl(next.faviconUrl);
        setSiteSettings(previous => ({...previous, ...next}));
      } catch { /* Keep currently displayed settings while offline. */ }
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  // Helper to calculate hover colors from base colors
  const calculateHoverColors = (primary, accent, header) => {
    const darken = (hex, percent) => {
      const num = parseInt(hex.replace('#', ''), 16);
      const amt = Math.round(2.55 * percent);
      const R = Math.max((num >> 16) - amt, 0);
      const G = Math.max((num >> 8 & 0x00FF) - amt, 0);
      const B = Math.max((num & 0x0000FF) - amt, 0);
      return '#' + (0x1000000 + R * 0x10000 + G * 0x100 + B).toString(16).slice(1);
    };
    const lighten = (hex, percent) => {
      const num = parseInt(hex.replace('#', ''), 16);
      const amt = Math.round(2.55 * percent);
      const R = Math.min((num >> 16) + amt, 255);
      const G = Math.min((num >> 8 & 0x00FF) + amt, 255);
      const B = Math.min((num & 0x0000FF) + amt, 255);
      return '#' + (0x1000000 + R * 0x10000 + G * 0x100 + B).toString(16).slice(1);
    };
    return {
      buttonPrimaryHover: darken(primary, 15),
      buttonSecondaryHover: '#475569',
      buttonAccentHover: darken(accent, 15),
      linkHover: lighten(primary, 20),
      cardHover: header,
    };
  };

  // Apply theme colors to CSS variables
  useEffect(() => {
    const root = document.documentElement;
    const contrastColor = color => {
      const hex = String(color || '').replace('#', '');
      if (!/^[0-9a-f]{6}$/i.test(hex)) return '#ffffff';
      const channels = [0, 2, 4].map(offset => {
        const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
      return luminance > 0.179 ? '#14293d' : '#ffffff';
    };
    root.style.setProperty('--brand-on-primary', contrastColor(siteSettings.primaryColor));
    root.style.setProperty('--brand-on-header', contrastColor(siteSettings.headerBg));
    const hoverColors = calculateHoverColors(
      siteSettings.primaryColor || '#3B82F6',
      siteSettings.accentColor || '#f59e0b',
      siteSettings.headerBg || '#0f172a'
    );
    if (siteSettings.primaryColor) {
      root.style.setProperty('--primary-blue', siteSettings.primaryColor);
      // Calculate RGB value for rgba usage
      const hex = siteSettings.primaryColor.replace('#', '');
      const r = parseInt(hex.substr(0, 2), 16);
      const g = parseInt(hex.substr(2, 2), 16);
      const b = parseInt(hex.substr(4, 2), 16);
      root.style.setProperty('--primary-blue-rgb', `${r}, ${g}, ${b}`);
    }
    if (siteSettings.accentColor) {
      root.style.setProperty('--accent-blue', siteSettings.accentColor);
    }
    if (siteSettings.headerBg) {
      root.style.setProperty('--header-bg', siteSettings.headerBg);
    }
    root.style.setProperty('--button-primary-hover', hoverColors.buttonPrimaryHover);
    root.style.setProperty('--button-secondary-hover', hoverColors.buttonSecondaryHover);
    root.style.setProperty('--button-accent-hover', hoverColors.buttonAccentHover);
    root.style.setProperty('--link-hover', hoverColors.linkHover);
    root.style.setProperty('--card-hover', hoverColors.cardHover);
    if (siteSettings.fontFamily) {
      root.style.setProperty('--font-family', siteSettings.fontFamily);
    }
  }, [siteSettings]);

  // Sync with user object on load/change
  useEffect(() => {
    if (user) {
      setSettings(prev => ({
        ...prev,
        email_notif: user.email_notif ?? prev.email_notif,
        push_notif: user.push_notif ?? prev.push_notif,
        sms_tracking: user.sms_tracking ?? prev.sms_tracking
      }));
    }
  }, [user]);

  useEffect(() => {
    try {
      localStorage.setItem('ehub_settings_v2', JSON.stringify(settings));
    } catch (e) {
      if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
        console.warn('Storage quota exceeded when saving settings');
      }
    }
  }, [settings]);

  const updateSetting = async (key, value) => {
    const prevValue = settings[key];
    setSettings(prev => ({ ...prev, [key]: value }));

    // Persist to backend if a user is logged in and it's a preference field
    const persistentKeys = ['email_notif', 'push_notif', 'sms_tracking'];
    if (user && persistentKeys.includes(key)) {
      try {
        const result = await updateProfile({ [key]: value });
        if (result.success) {
          updateUser({ ...user, [key]: value });
        } else {
          // Revert on failure
          setSettings(prev => ({ ...prev, [key]: prevValue }));
        }
      } catch {
        setSettings(prev => ({ ...prev, [key]: prevValue }));
      }
    }
  };

  const formatPrice = (price) => {
    const amount = Number(price) || 0;
    return `₵${amount.toFixed(2)}`;
  };

  return (
    <SettingsContext.Provider value={{ siteSettings, settings, updateSetting, homepageBoot, refetchHomepageBoot, formatImageUrl, formatPrice }}>
      {children}
    </SettingsContext.Provider>
  );
};
