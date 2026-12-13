import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

// Tier 1 Case A Defense: Trap Maps JavaScript API auth failure & console quota errors
window.gm_authFailure = () => {
  window.dispatchEvent(
    new CustomEvent('gmp-quota-exceeded', { detail: { reason: 'gm_authFailure' } })
  );
};

const originalConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const joined = args.map((a) => String(a)).join(' ');
  if (
    joined.includes('OverQuotaMapError') ||
    joined.includes('QuotaExceededError') ||
    joined.includes('RefererNotAllowedMapError') ||
    joined.includes('ApiNotActivatedMapError')
  ) {
    window.dispatchEvent(
      new CustomEvent('gmp-quota-exceeded', { detail: { reason: joined } })
    );
  }
  originalConsoleError(...args);
};

createRoot(document.getElementById('root')!).render(<App />);
