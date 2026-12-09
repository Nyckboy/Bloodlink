import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import fr from './locales/fr';
import ar from './locales/ar';

const saved = localStorage.getItem('lang');
const lng = saved === 'ar' || saved === 'fr' ? saved : 'fr';

function applyDirection(lang: string) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

void i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, ar: { translation: ar } },
  lng,
  fallbackLng: 'fr',
  interpolation: { escapeValue: false }
});
applyDirection(lng);

i18n.on('languageChanged', (lang) => {
  localStorage.setItem('lang', lang);
  applyDirection(lang);
});

export default i18n;
