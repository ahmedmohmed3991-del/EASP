import React, { createContext, useContext, useEffect, useState } from 'react';
import ar from '../locales/ar.json';
import upgrades from '../locales/expert-upgrades.ar.json';
import documentSharing from '../locales/document-sharing.ar.json';
const arabic = { ...ar, ...upgrades, ...documentSharing };
const LocaleContext = createContext({ locale: 'en', t: value => value, setLocale: () => {} });
export function LocaleProvider({ children }) {
  const [locale, setLocale] = useState(() => typeof localStorage !== 'undefined' && localStorage.getItem('easp_language') === 'ar' ? 'ar' : 'en');
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('easp_language', locale);
  }, [locale]);
  const t = value => locale === 'ar' ? arabic[value] || value : value;
  return <LocaleContext.Provider value={{ locale, setLocale, t }}>{children}</LocaleContext.Provider>;
}
export const useLocale = () => useContext(LocaleContext);
export function LanguageSwitch() {
  const { locale, setLocale } = useLocale();
  return <button type="button" className="btn-secondary language-switch" aria-label={locale === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'} onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}>{locale === 'ar' ? 'English' : 'العربية'}</button>;
}
