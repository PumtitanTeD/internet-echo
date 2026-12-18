import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { CyberBackground } from './components/CyberBackground';
import { RequireAdmin } from './components/RequireAdmin';
import { Toasts } from './components/Toasts';
import { AdminAuditPage } from './pages/admin/AdminAuditPage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminSeasonsPage } from './pages/admin/AdminSeasonsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { ArchivePage } from './pages/ArchivePage';
import { EchoPage } from './pages/EchoPage';
import { HistoryPage } from './pages/HistoryPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { RegisterPage } from './pages/RegisterPage';
import { SeasonDetailPage } from './pages/SeasonDetailPage';
import { SettingsPage } from './pages/SettingsPage';
import { AuthProvider } from './state/AuthContext';
import { EchoProvider } from './state/EchoContext';
import { PrefsProvider } from './state/PrefsContext';
import { ToastProvider } from './state/ToastContext';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <PrefsProvider>
      <ToastProvider>
        <AuthProvider>
          <EchoProvider>
            <CyberBackground />
            <ScrollToTop />
            <Routes>
              <Route element={<AppLayout />}>
                <Route index element={<EchoPage />} />
                <Route path="history" element={<HistoryPage />} />
                <Route path="archive" element={<ArchivePage />} />
                <Route path="archive/:id" element={<SeasonDetailPage />} />
                <Route path="login" element={<LoginPage />} />
                <Route path="register" element={<RegisterPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route
                  path="admin"
                  element={
                    <RequireAdmin>
                      <AdminLayout />
                    </RequireAdmin>
                  }
                >
                  <Route index element={<AdminOverviewPage />} />
                  <Route path="users" element={<AdminUsersPage />} />
                  <Route path="reports" element={<AdminReportsPage />} />
                  <Route path="seasons" element={<AdminSeasonsPage />} />
                  <Route path="audit" element={<AdminAuditPage />} />
                  <Route path="settings" element={<AdminSettingsPage />} />
                </Route>
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
            <Toasts />
          </EchoProvider>
        </AuthProvider>
      </ToastProvider>
    </PrefsProvider>
  );
}
