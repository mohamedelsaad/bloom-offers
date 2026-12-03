import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { useAuth } from './lib/auth';
import { MonthProvider } from './lib/month';
import { CalendarPage } from './pages/Calendar';
import { Compare } from './pages/Compare';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { Offers } from './pages/Offers';
import { Report } from './pages/Report';
import { Settings } from './pages/Settings';
import { SkuListDetail, SkuLists } from './pages/SkuLists';
import { Upload } from './pages/Upload';

export default function App() {
  const { session, loading } = useAuth();
  if (loading) return <Spinner label="Starting…" />;
  if (!session) return <Login />;
  return (
    <HashRouter>
      <MonthProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="offers" element={<Offers />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="upload" element={<Upload />} />
            <Route path="compare" element={<Compare />} />
            <Route path="skus" element={<SkuLists />} />
            <Route path="skus/:id" element={<SkuListDetail />} />
            <Route path="report" element={<Report />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </MonthProvider>
    </HashRouter>
  );
}
