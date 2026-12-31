import React from 'react';
import { createRoot } from 'react-dom/client';
import { AppRegistry } from 'react-native';
import App from '../App';
import ErrorBoundary from './components/ErrorBoundary';
import { reportFatalError } from './components/FatalErrorScreen';
import { hydrateFileUrls } from './shims/react-native-fs.js';

if (typeof ErrorUtils !== 'undefined' && ErrorUtils?.setGlobalHandler) {
  ErrorUtils.setGlobalHandler((error) => { reportFatalError(error); });
}

window.addEventListener('error', (e) => reportFatalError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => reportFatalError(e.reason || e));

const root = createRoot(document.getElementById('root'));
const render = () => root.render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
hydrateFileUrls().finally(render);

// keep RN-style registration harmless
try { AppRegistry.registerComponent('Reel', () => App); } catch {}
