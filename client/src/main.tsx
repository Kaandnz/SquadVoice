import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SpeakingOverlay } from './components/SpeakingOverlay';
import { isOverlayPage } from './lib/overlay';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>{isOverlayPage() ? <SpeakingOverlay /> : <App />}</ErrorBoundary>
  </StrictMode>,
);
