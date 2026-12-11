import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useEmergency } from '../context/EmergencyContext';
import { getApiBaseUrl } from '../utils/apiBase';
import {
  ShieldAlert,
  Truck,
  Car,
  RadioTower,
  User,
  Phone,
  Lock,
  ArrowRight,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  Info
} from 'lucide-react';

const API_BASE = getApiBaseUrl();

function formatAuthError(err, fallback) {
  if (err instanceof TypeError || /failed to fetch/i.test(err?.message || '')) {
    return 'Cannot reach the CorridorX backend server. Ensure the Node.js backend is deployed/running and VITE_BACKEND_URL is set correctly.';
  }
  return err?.message || fallback;
}

async function parseJsonSafely(res) {
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return res.json();
  }
  const text = await res.text().catch(() => '');
  throw new Error(
    `Backend API unreachable (HTTP ${res.status}). Deploy the Node.js backend (e.g. Render/Railway) and set VITE_BACKEND_URL in Vercel to the backend URL (got: ${text.slice(0, 40) || 'non-JSON response'}).`
  );
}

const DEMO_DRIVERS = [
  { unit: 'AMB-102', label: 'AMB-102 • Rajesh Shinde', identifier: '+91 98220 14892' },
  { unit: 'AMB-205', label: 'AMB-205 • Amit Deshmukh', identifier: '+91 98901 55432' },
  { unit: 'AMB-309', label: 'AMB-309 • Suresh Patil', identifier: '+91 97654 32109' }
];

export const LoginPage = () => {
  const navigate = useNavigate();
  const {
    loginWithGuestSession,
    loginWithDriverCredentials,
    loginWithDeviceCredentials
  } = useEmergency();

  const [roleTab, setRoleTab] = useState('REQUESTER');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Device 1: Guest Requester Simulated OTP state
  const [guestName, setGuestName] = useState('Sanket Kulkarni');
  const [contactNumber, setContactNumber] = useState('+91 98220 45120');
  const [otpSessionId, setOtpSessionId] = useState('');
  const [demoOtpBanner, setDemoOtpBanner] = useState(null);
  const [otpInput, setOtpInput] = useState('');

  // Device 2: Driver auth state
  const [driverIdentifier, setDriverIdentifier] = useState('+91 98220 14892');
  const [driverPassword, setDriverPassword] = useState('corridorx123');

  // Device 3 & 4: Device catalog + auth state
  const [catalog, setCatalog] = useState({ intersections: [], simulatedVehicles: [] });
  const [v2vDeviceId, setV2vDeviceId] = useState('V2V-DEV-01');
  const [v2vPasscode, setV2vPasscode] = useState('corridorx-v2v');
  const [v2iDeviceId, setV2iDeviceId] = useState('V2I-DEV-01');
  const [v2iPasscode, setV2iPasscode] = useState('corridorx-v2i');

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/api/devices/catalog`)
      .then((r) => r.json())
      .then((data) => {
        if (active && data.success) {
          setCatalog({
            intersections: data.intersections || [],
            simulatedVehicles: data.simulatedVehicles || []
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const switchTab = (nextTab) => {
    setRoleTab(nextTab);
    setErrorMsg('');
  };

  // Step 1A: Request Simulated Guest OTP
  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!contactNumber.trim()) {
      setErrorMsg('Please enter a valid contact number.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/guest/request-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactNumber })
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || 'Unable to generate demo OTP.');

      setOtpSessionId(data.sessionId);
      setDemoOtpBanner({
        demoOtp: data.demoOtp,
        disclaimer: data.disclaimer,
        expiresInSeconds: data.expiresInSeconds
      });
      if (data.demoOtp) {
        setOtpInput(data.demoOtp);
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err, 'Unable to generate demo OTP.'));
    } finally {
      setSubmitting(false);
    }
  };

  // Step 1B: Verify Simulated Guest OTP
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!otpSessionId || !otpInput.trim()) {
      setErrorMsg('Please request and enter the simulated demo OTP.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/guest/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: otpSessionId, otp: otpInput.trim(), name: guestName })
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || 'OTP verification failed.');

      loginWithGuestSession({ token: data.token, actor: data.actor, name: guestName });
      navigate('/requester');
    } catch (err) {
      setErrorMsg(formatAuthError(err, 'OTP verification failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  // Step 2: Driver Login
  const handleDriverLogin = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/driver/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: driverIdentifier.trim(), password: driverPassword })
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || 'Driver authentication failed.');

      loginWithDriverCredentials({ token: data.token, actor: data.actor });
      navigate('/driver');
    } catch (err) {
      setErrorMsg(formatAuthError(err, 'Driver authentication failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  // Step 3 & 4: V2V / V2I Device Auth
  const handleDeviceLogin = async (e, role) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    const deviceId = role === 'V2V_DEVICE' ? v2vDeviceId : v2iDeviceId;
    const devicePasscode = role === 'V2V_DEVICE' ? v2vPasscode : v2iPasscode;
    try {
      const res = await fetch(`${API_BASE}/api/auth/device/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role, deviceId, devicePasscode })
      });
      const data = await parseJsonSafely(res);
      if (!res.ok) throw new Error(data.message || 'Device authentication failed.');

      loginWithDeviceCredentials({ token: data.token, actor: data.actor });
      navigate(role === 'V2V_DEVICE' ? '/v2v' : `/v2i/${deviceId}`);
    } catch (err) {
      setErrorMsg(formatAuthError(err, 'Device authentication failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center items-center p-4 relative overflow-hidden">
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-red-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-xl bg-slate-900/95 backdrop-blur-xl border border-slate-800 rounded-3xl p-5 sm:p-8 shadow-2xl relative z-10">
        {/* Branding Header */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="bg-white rounded-2xl px-4 py-2.5 shadow-xl shadow-black/30 ring-1 ring-white/20 mb-3">
            <img
              src="/corridorx-logo.png"
              alt="CorridorX — Dynamic Emergency Green Corridor Network"
              className="h-24 w-auto object-contain mx-auto"
            />
          </div>
          <h1 className="text-xl font-black tracking-tight text-white">
            PORTAL GATEWAY
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Prototype 1 • Pune Four-Device Emergency Mobility Architecture
          </p>
        </div>

        {/* 4-Device Role Switcher */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-950 p-1.5 rounded-2xl border border-slate-800 mb-6">
          <button
            type="button"
            onClick={() => switchTab('REQUESTER')}
            className={`py-2.5 px-2 rounded-xl text-[11px] font-bold flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-all ${
              roleTab === 'REQUESTER' ? 'bg-red-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Requester</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('DRIVER')}
            className={`py-2.5 px-2 rounded-xl text-[11px] font-bold flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-all ${
              roleTab === 'DRIVER' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span>Driver</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('V2V_DEVICE')}
            className={`py-2.5 px-2 rounded-xl text-[11px] font-bold flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-all ${
              roleTab === 'V2V_DEVICE' ? 'bg-sky-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Car className="w-3.5 h-3.5" />
            <span>V2V Vehicle</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('V2I_DEVICE')}
            className={`py-2.5 px-2 rounded-xl text-[11px] font-bold flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-all ${
              roleTab === 'V2I_DEVICE' ? 'bg-amber-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'
            }`}
          >
            <RadioTower className="w-3.5 h-3.5" />
            <span>V2I Node</span>
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* TAB 1: Guest Requester with Simulated Demo OTP */}
        {roleTab === 'REQUESTER' && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2">
              <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                <strong>Simulated Demo OTP (Prototype 1 Dev/Demo):</strong> No SMS or WhatsApp message is dispatched. Verification runs locally against a hashed backend demo OTP.
              </span>
            </div>

            <form onSubmit={otpSessionId ? handleVerifyOtp : handleRequestOtp} className="space-y-3.5">
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Requester / Caller Name</label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Enter name"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:border-red-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Contact Number</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                  <input
                    type="tel"
                    value={contactNumber}
                    onChange={(e) => {
                      setContactNumber(e.target.value);
                      setOtpSessionId('');
                      setDemoOtpBanner(null);
                    }}
                    placeholder="+91 98220 45120"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:border-red-500 focus:outline-none"
                  />
                </div>
              </div>

              {demoOtpBanner && (
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      Simulated Demo OTP Issued
                    </span>
                    <span className="font-mono text-base font-black text-white bg-slate-900 px-2.5 py-0.5 rounded-lg border border-emerald-500/40" data-testid="demo-otp-value">
                      {demoOtpBanner.demoOtp}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300">{demoOtpBanner.disclaimer}</p>
                </div>
              )}

              {otpSessionId && (
                <div>
                  <label className="text-[11px] font-semibold text-slate-400 block mb-1">Enter 6-Digit Demo OTP</label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                    <input
                      type="text"
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      placeholder="6-digit OTP"
                      maxLength={6}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-emerald-600/50 text-sm font-mono tracking-widest text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white font-bold text-sm shadow-lg shadow-red-600/20 flex items-center justify-center gap-2 transition-all"
              >
                <span>
                  {submitting
                    ? 'Processing...'
                    : otpSessionId
                      ? 'Verify Demo OTP & Enter Requester App'
                      : 'Request Simulated Demo OTP'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* TAB 2: Ambulance Driver */}
        {roleTab === 'DRIVER' && (
          <form onSubmit={handleDriverLogin} className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-slate-400 block">Quick-Select Registered Driver Profile</span>
              <div className="flex flex-wrap gap-1.5">
                {DEMO_DRIVERS.map((d) => (
                  <button
                    key={d.unit}
                    type="button"
                    onClick={() => {
                      setDriverIdentifier(d.identifier);
                      setDriverPassword('corridorx123');
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-all ${
                      driverIdentifier === d.identifier
                        ? 'bg-blue-600/25 border-blue-500 text-blue-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Driver Phone or Email</label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <input
                  type="text"
                  value={driverIdentifier}
                  onChange={(e) => setDriverIdentifier(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Driver Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <input
                  type="password"
                  value={driverPassword}
                  onChange={(e) => setDriverPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold text-sm shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2 transition-all"
            >
              <span>{submitting ? 'Authenticating...' : 'Authenticate Driver Cockpit'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* TAB 3: V2V Simulated Connected Vehicle */}
        {roleTab === 'V2V_DEVICE' && (
          <form onSubmit={(e) => handleDeviceLogin(e, 'V2V_DEVICE')} className="space-y-4">
            <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-[11px] text-sky-200 flex items-start gap-2">
              <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <span>
                Software-simulated Maruti Suzuki connected vehicle dashboard. No physical C-V2X or DSRC hardware claimed.
              </span>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Simulated Vehicle Device</label>
              <select
                value={v2vDeviceId}
                onChange={(e) => setV2vDeviceId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:border-sky-500 focus:outline-none"
              >
                {(catalog.simulatedVehicles.length > 0
                  ? catalog.simulatedVehicles
                  : [{ device_id: 'V2V-DEV-01', make_model: 'Maruti Suzuki Brezza (Simulated)' }]
                ).map((v) => (
                  <option key={v.device_id} value={v.device_id}>
                    {v.device_id} — {v.make_model}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Device Passcode</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <input
                  type="password"
                  value={v2vPasscode}
                  onChange={(e) => setV2vPasscode(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-bold text-sm shadow-lg shadow-sky-600/20 flex items-center justify-center gap-2 transition-all"
            >
              <span>{submitting ? 'Connecting...' : 'Open V2V Vehicle Dashboard'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* TAB 4: V2I Mapped Intersection Display */}
        {roleTab === 'V2I_DEVICE' && (
          <form onSubmit={(e) => handleDeviceLogin(e, 'V2I_DEVICE')} className="space-y-4">
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2">
              <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Advisory Pune intersection monitor (200m approach threshold). Zero manual triggers or physical traffic signal control.
              </span>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Mapped Pune Intersection Device</label>
              <select
                value={v2iDeviceId}
                onChange={(e) => setV2iDeviceId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:border-amber-500 focus:outline-none"
              >
                {(catalog.intersections.length > 0
                  ? catalog.intersections
                  : [
                      { device_id: 'V2I-DEV-01', name: 'Paud Road / MIT College Junction' },
                      { device_id: 'V2I-DEV-02', name: 'Nal Stop Junction (Karve Road)' },
                      { device_id: 'V2I-DEV-03', name: 'Garware College / Deccan Junction' },
                      { device_id: 'V2I-DEV-04', name: 'Goodluck Chowk (FC Road)' }
                    ]
                ).map((i) => (
                  <option key={i.device_id} value={i.device_id}>
                    {i.device_id} — {i.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Device Passcode</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <input
                  type="password"
                  value={v2iPasscode}
                  onChange={(e) => setV2iPasscode(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white font-bold text-sm shadow-lg shadow-amber-600/20 flex items-center justify-center gap-2 transition-all"
            >
              <span>{submitting ? 'Connecting...' : 'Open V2I Intersection Monitor'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
export default LoginPage;
