import React, { useState } from 'react';
import { loginUser, fetchAnalytics, fetchProducts } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useAdminSettings } from '../context/AdminSettingsContext';
import { Lock, Mail, Loader, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function Login() {
  const { login } = useAuth();
  const { siteName, siteEmail } = useAdminSettings();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
        const result = await loginUser({ email, password });
        if (result.success) {
            const user = result.data.user;
            const allowedRoles = ['store_manager', 'super', 'accountant', 'marketing', 'picker'];
            
            if (!allowedRoles.includes(user.role)) {
                setError('Access denied: Unauthorized role.');
            } else {
                // Use the login function from context to update state reactively
                // Access token is stored in memory, refresh token in HttpOnly cookie
                login(result.data.access_token, user, result.data.admin_session);

                fetchAnalytics().catch(() => {});
                fetchProducts().catch(() => {});
                
                navigate('/');
            }
        } else {
            setError(result.message || 'Invalid email or password');
        }
    } catch (err) {
        console.error('Detailed login error:', err);
        setError('Unable to connect. Please try again.');
    } finally {
        setLoading(false);
    }
  };

  return <div className="admin-login">
    <section className="admin-login-story"><a href="/" className="admin-login-brand">{siteName}</a><div><span className="admin-eyebrow" style={{color:'#91b1c7'}}>THE STORE WORKSPACE</span><h1>A clearer view.<br/>A better working day.</h1><p>Manage your catalog, keep orders moving, and stay connected with your team.</p></div><small>ElectroCom · Store administration</small></section>
    <div className="admin-login-form-wrap"><div className="admin-login-form"><span className="admin-eyebrow">Welcome back</span><h2>Sign in to your workspace</h2><p>Use your staff account to continue.</p>
      {error&&<div className="admin-inline-error" role="alert"><AlertCircle size={16}/>{error}</div>}
      <form onSubmit={handleSubmit}><div className="form-group"><label htmlFor="admin-email" className="login-label">Email address</label><div className="login-field-wrapper"><Mail className="login-field-icon"/><input id="admin-email" autoComplete="username" type="email" value={email} onChange={e=>setEmail(e.target.value)} className="login-input" placeholder={siteEmail||'you@example.com'} required autoFocus/></div></div>
      <div className="form-group"><label htmlFor="admin-password" className="login-label">Password</label><div className="login-field-wrapper"><Lock className="login-field-icon"/><input id="admin-password" autoComplete="current-password" type={showPassword?'text':'password'} value={password} onChange={e=>setPassword(e.target.value)} className="login-input" placeholder="Enter your password" required/><button type="button" className="login-toggle" aria-label={showPassword?'Hide password':'Show password'} aria-pressed={showPassword} onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff size={16}/>:<Eye size={16}/>}</button></div></div>
      <button type="submit" className="btn btn-primary login-submit" disabled={loading}>{loading?<><Loader size={16} className="animate-spin"/> Signing in…</>:'Sign in'}</button></form>
      <p className="admin-login-note">Staff access only. If you need help with your account, contact your store administrator.</p>
    </div></div>
  </div>;
}
