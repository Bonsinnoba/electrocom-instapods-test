import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { API_BASE_URL, fetchSuperSettings, formatImageUrl } from '../services/api';
import { useAuth } from './AuthContext';

const AdminSettingsContext = createContext();

export const useAdminSettings = () => useContext(AdminSettingsContext);

export const AdminSettingsProvider = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const refreshSettings = useCallback(async () => {
    if (!isAuthenticated) return;

    setLoading(true);
    try {
      const response = await fetchSuperSettings();
      if (response.success) {
        setSettings(response.data);
        setError(null);
      } else {
        setError(response.message || 'Failed to fetch settings');
      }
    } catch (err) {
      console.error('Error fetching admin settings:', err);
      setError('Network error fetching settings');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshSettings();
    } else {
      setSettings(null);
      setLoading(false);
    }
  }, [isAuthenticated, refreshSettings]);

  // Apply theme colors to CSS variables
  useEffect(() => {
    const root = document.documentElement;
    if (settings?.primaryColor) {
      root.style.setProperty('--primary-blue', settings.primaryColor);
      // Calculate RGB value for rgba usage
      const hex = settings.primaryColor.replace('#', '');
      const r = parseInt(hex.substr(0, 2), 16);
      const g = parseInt(hex.substr(2, 2), 16);
      const b = parseInt(hex.substr(4, 2), 16);
      root.style.setProperty('--primary-blue-rgb', `${r}, ${g}, ${b}`);
    }
    if (settings?.accentColor) {
      root.style.setProperty('--accent-blue', settings.accentColor);
      const hexA = settings.accentColor.replace('#', '');
      const ra = parseInt(hexA.substr(0, 2), 16);
      const ga = parseInt(hexA.substr(2, 2), 16);
      const ba = parseInt(hexA.substr(4, 2), 16);
      root.style.setProperty('--accent-blue-rgb', `${ra}, ${ga}, ${ba}`);
    }
    if (settings?.headerBg) {
      root.style.setProperty('--header-bg', settings.headerBg);
    }
    if (settings?.fontFamily) {
      root.style.setProperty('--font-family', settings.fontFamily);
    }
  }, [settings]);

  return (
    <AdminSettingsContext.Provider value={{ 
      settings, 
      loading, 
      error, 
      refreshSettings,
      siteName: settings?.siteName || 'ElectroCom',
      siteEmail: settings?.siteEmail || 'support@electrocom.gh',
      primaryColor: settings?.primaryColor || '#356b8f',
      fontFamily: settings?.fontFamily || 'Inter',
      logoUrl: settings?.siteLogoUrl
        ? formatImageUrl(settings.siteLogoUrl)
        : `${API_BASE_URL.replace(/\/api\/?$/, '')}/logo.png`
    }}>
      {children}
    </AdminSettingsContext.Provider>
  );
};
