import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { EmergencyProvider, useEmergency } from './context/EmergencyContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';

// Prototype 1 Pages & Views
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { CustomerDashboard } from './pages/CustomerDashboard';
import { EmergencyRequestPage } from './pages/EmergencyRequestPage';
import { AvailableAmbulancesPage } from './pages/AvailableAmbulancesPage';
import { HospitalSelectionPage } from './pages/HospitalSelectionPage';
import { ActiveEmergencyPage } from './pages/ActiveEmergencyPage';
import { AmbulanceOperatorDashboard } from './pages/AmbulanceOperatorDashboard';
import V2VDashboardPage from './pages/V2VDashboardPage';
import V2IDashboardPage from './pages/V2IDashboardPage';

function getRoleHomePath(role, authActor) {
  if (role === 'DRIVER' || role === 'AMBULANCE') return '/driver';
  if (role === 'V2V_DEVICE') return '/v2v';
  if (role === 'V2I_DEVICE') return `/v2i/${authActor?.deviceId || 'V2I-DEV-01'}`;
  return '/requester';
}

// Protected Route Wrapper ensuring unauthenticated visitors go to /login first
function ProtectedRoute({ children, allowedRoles }) {
  const { isAuthenticated, currentUserRole, authActor } = useEmergency();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(currentUserRole)) {
    return <Navigate to={getRoleHomePath(currentUserRole, authActor)} replace />;
  }

  return children;
}

// Root Route Redirector
function RootRoute() {
  const { isAuthenticated, currentUserRole, authActor } = useEmergency();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={getRoleHomePath(currentUserRole, authActor)} replace />;
}

export function App() {
  return (
    <EmergencyProvider>
      <Router>
        <div className="flex flex-col min-h-screen bg-slate-950 text-slate-100 font-sans selection:bg-red-500 selection:text-white">
          <Navbar />
          <main className="flex-grow">
            <Routes>
              {/* Entry Point */}
              <Route path="/" element={<RootRoute />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/landing" element={<LandingPage />} />

              {/* Device 1: Requester Smartphone (Guest OTP Verified) */}
              <Route path="/requester" element={
                <ProtectedRoute allowedRoles={['REQUESTER', 'CUSTOMER']}>
                  <CustomerDashboard />
                </ProtectedRoute>
              } />
              <Route path="/customer" element={
                <ProtectedRoute allowedRoles={['REQUESTER', 'CUSTOMER']}>
                  <CustomerDashboard />
                </ProtectedRoute>
              } />
              <Route path="/customer/request" element={
                <ProtectedRoute allowedRoles={['REQUESTER', 'CUSTOMER']}>
                  <EmergencyRequestPage />
                </ProtectedRoute>
              } />
              <Route path="/customer/ambulances" element={
                <ProtectedRoute allowedRoles={['REQUESTER', 'CUSTOMER']}>
                  <AvailableAmbulancesPage />
                </ProtectedRoute>
              } />
              <Route path="/customer/hospitals" element={
                <ProtectedRoute allowedRoles={['REQUESTER', 'CUSTOMER']}>
                  <HospitalSelectionPage />
                </ProtectedRoute>
              } />
              <Route path="/customer/emergency" element={
                <ProtectedRoute allowedRoles={['REQUESTER', 'CUSTOMER']}>
                  <ActiveEmergencyPage />
                </ProtectedRoute>
              } />

              {/* Device 2: Ambulance Driver Smartphone */}
              <Route path="/driver" element={
                <ProtectedRoute allowedRoles={['DRIVER', 'AMBULANCE']}>
                  <AmbulanceOperatorDashboard />
                </ProtectedRoute>
              } />
              <Route path="/ambulance" element={
                <ProtectedRoute allowedRoles={['DRIVER', 'AMBULANCE']}>
                  <AmbulanceOperatorDashboard />
                </ProtectedRoute>
              } />

              {/* Device 3: V2V Simulated Maruti Suzuki Connected Vehicle */}
              <Route path="/v2v" element={
                <ProtectedRoute allowedRoles={['V2V_DEVICE']}>
                  <V2VDashboardPage />
                </ProtectedRoute>
              } />

              {/* Device 4: V2I Mapped Intersection Display */}
              <Route path="/v2i" element={
                <ProtectedRoute allowedRoles={['V2I_DEVICE']}>
                  <V2IDashboardPage />
                </ProtectedRoute>
              } />
              <Route path="/v2i/:deviceId" element={
                <ProtectedRoute allowedRoles={['V2I_DEVICE']}>
                  <V2IDashboardPage />
                </ProtectedRoute>
              } />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
          <Footer />
        </div>
      </Router>
    </EmergencyProvider>
  );
}

export default App;
