import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { getLang, isSouthAfrica } from '@/lib/market';
import { installErrorReporter } from '@/lib/errorReporter';

// Tell the browser (and screen readers) the language.
if (!isSouthAfrica()) document.documentElement.lang = getLang();

// Vanilla CSS — copied byte-for-byte from the original BudgetWise project.
// These files define every class used by the ported components, so the
// React app is visually identical to the vanilla app by construction.
import './styles-auth.css';
import './styles-dashboard.css';
import './styles-pilot.css';
import '@/styles-junior.css';
import '@/styles-foundation.css';

installErrorReporter();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
