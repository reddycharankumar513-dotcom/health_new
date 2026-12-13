import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AlertTriangle, X } from 'lucide-react';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { LandingPage } from './pages/LandingPage';
import { WorkspaceLayout } from './components/layouts/WorkspaceLayout';
import { GlobalSosModal } from './features/emergency/GlobalSosTrigger';
import { EmergencyContactTrackPage } from './features/emergency/EmergencyContactTrackPage';
import { PublicEmergencyPage } from './pages/PublicEmergencyPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

function LandingOrAutostart() {
  const [params] = useSearchParams();
  if (params.get('autostart') === '1') {
    return <Navigate to="/app" replace />;
  }
  return <LandingPage />;
}

export default function App() {
  const [quotaBannerVisible, setQuotaBannerVisible] = useState(false);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  useEffect(() => {
    const handleQuota = () => setQuotaBannerVisible(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        {quotaBannerVisible && (
          <div
            role="alert"
            className="sticky top-0 z-[60] bg-amber-100 border-b border-amber-300 text-amber-950 px-4 py-2.5 flex items-center justify-between gap-3 text-xs font-medium"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Google Maps quota reached for this preview key — live SOS dispatch and GPS coordinate tracking remain fully operational.{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noreferrer"
                  className="underline font-bold"
                >
                  View Quota Guidance
                </a>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setQuotaBannerVisible(false)}
              aria-label="Dismiss Google Maps quota notice"
              className="p-1 rounded hover:bg-amber-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingOrAutostart />} />
            <Route path="/app" element={<WorkspaceLayout />} />
            <Route path="/emergency" element={<PublicEmergencyPage />} />
            <Route path="/track/:token" element={<EmergencyContactTrackPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <GlobalSosModal />
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
