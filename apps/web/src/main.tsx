import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';
import App from './App';
import { I18nProvider } from './i18n';
import { applyTheme, initialTheme } from './theme';

// Language/theme picked in the Windows setup: applied once (per setup run), later changes in the app win.
const setup = (window as unknown as { sipDesktop?: { setupPrefs?: { id: string; lang?: string; theme?: 'system' | 'dark' | 'light' } | null } }).sipDesktop?.setupPrefs;
if (setup && localStorage.getItem('sip.setupPrefsId') !== setup.id) {
  if (setup.lang) localStorage.setItem('sip.lang', setup.lang);
  if (setup.theme === 'system') localStorage.removeItem('sip.theme');
  else if (setup.theme) localStorage.setItem('sip.theme', setup.theme);
  localStorage.setItem('sip.setupPrefsId', setup.id);
}

// Apply the theme before the first paint so there is no flash of the wrong palette.
applyTheme(initialTheme());

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>,
);
