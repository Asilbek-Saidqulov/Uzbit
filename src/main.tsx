import {createRoot} from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { Analytics } from '@vercel/analytics/react';
import { AuthProvider } from './auth/AuthProvider.tsx';
import { ProfileProvider } from './lib/ProfileProvider.tsx';
import { ProgressProvider } from './lib/ProgressProvider.tsx';
import './index.css';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/newsreader/opsz-italic.css';
import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/martian-mono';
import '@fontsource-variable/jetbrains-mono';
import { StrictMode } from 'react';

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <AuthProvider>
      <ProfileProvider>
        <ProgressProvider>
          <App />
          <Analytics />
        </ProgressProvider>
      </ProfileProvider>
    </AuthProvider>
  </BrowserRouter>
);
