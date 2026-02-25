import React from 'react';
import { HashRouter, Routes, Route, useLocation } from 'react-router-dom';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Register from './pages/Register';
import ResetPassword from './pages/ResetPassword';
import UpdatePassword from './pages/auth/UpdatePassword';
import Dashboard from './pages/Dashboard';
import Reader from './pages/Reader';
import { QuotaModalProvider } from './contexts/QuotaModalContext';
import { GlobalQuotaModal } from './components/GlobalQuotaModal';

const ScrollToTop = () => {
  const { pathname } = useLocation();

  React.useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return null;
};

const App: React.FC = () => {
  return (
    <HashRouter>
      <ScrollToTop />
      <QuotaModalProvider>
        <GlobalQuotaModal />
        <div className="font-display text-ink bg-background-light min-h-screen selection:bg-primary/20">
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/auth/update-password" element={<UpdatePassword />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/reader" element={<Reader />} />
            <Route path="/reader/:paperId" element={<Reader />} />
          </Routes>
        </div>
      </QuotaModalProvider>
    </HashRouter>
  );
};

export default App;