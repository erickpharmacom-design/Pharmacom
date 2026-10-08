import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import App from './app/App';
import { queryClient } from './lib/queryClient';
import './styles/global.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <App />
      <Toaster
        position="bottom-right"
        theme="dark"
        richColors
        closeButton
        duration={5000}
        visibleToasts={4}
        offset={{ right: 24, bottom: 24 }}
        mobileOffset={{ right: 16, bottom: 16, left: 16 }}
        toastOptions={{ closeButtonAriaLabel: 'Fechar aviso' }}
        className="pharmacom-toaster"
      />
    </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>
);
