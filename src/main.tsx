import { CustomerDisplay } from './components/CustomerDisplay';
import './services/installPrompt';
import './utils/uuidFallback';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './workspace.css';
import './management.css';
import './dashboard.css';
import './register.css';
import './floor.css';
import './inventory.css';
import './tablet.css';
import './mobile.css';
import './dropdowns.css';
import './service.css';
import './register-responsive.css';
import './station-responsive.css';
import './sidebar.css';
import './app-layout.css';
import { observeViewport } from './utils/viewport';
import { registerPosServiceWorker } from './services/offline/swRegistration';

void registerPosServiceWorker();

const releaseViewport = observeViewport();
if (import.meta.hot) import.meta.hot.dispose(releaseViewport);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {location.pathname === '/pay-display' ? <CustomerDisplay /> : <App />}
  </React.StrictMode>,
);
