import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { AuthProvider } from '@/src/contexts/AuthContext';
import './index.css';

registerSW({
  immediate: true,
  onNeedReload() {
    // Evita recarregar a página abruptamente quando o usuário retorna ao app/PWA;
    // a nova versão passa a valer na próxima abertura limpa.
  },
});

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AuthProvider>
      <App />
    </AuthProvider>
  </ErrorBoundary>
);
