import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './index.css';
import { useAuth } from './store/auth';
import { api } from './lib/api';
import type { Me } from './lib/types';
import { Layout } from './components/Layout';
import { PageLoader, Toasts } from './components/ui';
import { LoginPage, RegisterPage } from './pages/Auth';
import { DashboardPage } from './pages/Dashboard';
import { LeadsPage } from './pages/Leads';
import { LeadDetailPage } from './pages/LeadDetail';
import { PipelinePage } from './pages/Pipeline';
import { CampaignsPage } from './pages/Campaigns';
import { CampaignDetailPage } from './pages/CampaignDetail';
import { IcpPage } from './pages/Icp';
import { TeamPage } from './pages/Team';

function Protected() {
  const { token, me, setMe, logout } = useAuth();
  useEffect(() => {
    if (token && !me) api.get<Me>('/auth/me').then(setMe).catch(logout);
  }, [token, me, setMe, logout]);
  if (!token) return <Navigate to="/login" replace />;
  if (!me) return <PageLoader />;
  return <Layout />;
}

function App() {
  const token = useAuth((s) => s.token);
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={token ? <Navigate to="/" replace /> : <LoginPage />} />
        <Route path="/register" element={token ? <Navigate to="/" replace /> : <RegisterPage />} />
        <Route element={<Protected />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/leads" element={<LeadsPage />} />
          <Route path="/leads/:id" element={<LeadDetailPage />} />
          <Route path="/pipeline" element={<PipelinePage />} />
          <Route path="/campaigns" element={<CampaignsPage />} />
          <Route path="/campaigns/:id" element={<CampaignDetailPage />} />
          <Route path="/icp" element={<IcpPage />} />
          <Route path="/team" element={<TeamPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toasts />
    </BrowserRouter>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
