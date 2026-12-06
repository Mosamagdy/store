'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useAuth, AuthModalView } from '@/providers/AuthProvider';
import { 
  X, 
  Mail, 
  Lock, 
  User, 
  Eye, 
  EyeOff, 
  ShieldCheck, 
  ShoppingBag, 
  KeyRound, 
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles
} from 'lucide-react';

export function AuthModal() {
  const { 
    isAuthModalOpen, 
    authModalView, 
    authModalTitle,
    authModalSubtitle,
    closeAuthModal, 
    login, 
    register, 
    claimAccount 
  } = useAuth();

  const [activeTab, setActiveTab] = useState<AuthModalView>('login');
  const [mounted, setMounted] = useState(false);

  // Form Fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [name, setName] = useState('');
  const [claimToken, setClaimToken] = useState('');

  // Password visibility
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Status & Validation
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    queueMicrotask(() => setMounted(true));
  }, []);

  // Sync internal tab with provider state
  useEffect(() => {
    queueMicrotask(() => {
      if (authModalView) {
        setActiveTab(authModalView);
      }
      setFieldErrors({});
      setServerError(null);
      setSuccessMessage(null);
    });
  }, [authModalView, isAuthModalOpen]);

  // Lock body scroll when modal is open
  useEffect(() => {
    if (isAuthModalOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isAuthModalOpen]);

  if (!mounted || !isAuthModalOpen) return null;

  // Validation Logic
  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    // Email validation
    if (!email.trim()) {
      errors.email = 'يرجى إدخال البريد الإلكتروني';
    } else if (!emailRegex.test(email.trim())) {
      errors.email = 'صيغة البريد الإلكتروني غير صحيحة (مثال: user@example.com)';
    }

    // Password validation
    if (!password) {
      errors.password = 'يرجى إدخال كلمة المرور';
    } else if (password.length < 8) {
      errors.password = 'كلمة المرور يجب أن لا تقل عن 8 خانات';
    } else if (password.length > 72) {
      errors.password = 'كلمة المرور طويلة جداً (الحد الأقصى 72 خانة)';
    }

    // Register-specific validation
    if (activeTab === 'register') {
      if (!name.trim()) {
        errors.name = 'يرجى إدخال اسمك الكريم';
      } else if (name.trim().length < 3) {
        errors.name = 'الاسم يجب أن يحتوي على 3 أحرف على الأقل';
      }

      if (!confirmPassword) {
        errors.confirmPassword = 'يرجى تأكيد كلمة المرور';
      } else if (confirmPassword !== password) {
        errors.confirmPassword = 'كلمتا المرور غير متطابقتين';
      }
    }

    // Claim account-specific validation
    if (activeTab === 'claim') {
      if (!claimToken.trim()) {
        errors.claimToken = 'يرجى إدخال رمز استرداد الطلب (Claim Token)';
      } else if (claimToken.trim().length < 16) {
        errors.claimToken = 'رمز الاسترداد يجب ألا يقل عن 16 خانة';
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setSuccessMessage(null);

    if (!validateForm()) return;

    setIsSubmitting(true);
    try {
      if (activeTab === 'login') {
        await login({ email: email.trim(), password });
        setSuccessMessage('تم تسجيل الدخول بنجاح! مرحباً بك في إكسير.');
      } else if (activeTab === 'register') {
        await register({ email: email.trim(), password, name: name.trim() });
        setSuccessMessage('تم إنشاء حسابك بنجاح! يتم الآن توجيهك.');
      } else if (activeTab === 'claim') {
        await claimAccount({
          claimToken: claimToken.trim(),
          email: email.trim(),
          password,
        });
        setSuccessMessage('تم ربط طلبك وإنشاء حسابك بنجاح!');
      }
    } catch (err: unknown) {
      const error = err as { message?: string };
      let msg = error?.message || 'حدث خطأ أثناء المعالجة، يرجى المحاولة مرة أخرى.';
      
      // Friendly Arabic translations of common backend messages
      if (msg.includes('An account with this email already exists')) {
        msg = 'هذا البريد الإلكتروني مسجل بالفعل، يرجى تسجيل الدخول.';
      } else if (msg.includes('Invalid email or password')) {
        msg = 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
      } else if (msg.includes('Account is disabled')) {
        msg = 'هذا الحساب معطل مؤقتاً، يرجى التواصل مع الدعم الفني.';
      } else if (msg.includes('Invalid or expired claim token')) {
        msg = 'رمز استرداد الطلب غير صالح أو منتهي الصلاحية.';
      } else if (msg.includes('Email does not match the order')) {
        msg = 'البريد الإلكتروني لا يتطابق مع البريد المسجل في الطلب.';
      }

      setServerError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div 
      className="fixed inset-0 z-1000 flex items-center justify-center p-3 sm:p-4 overflow-y-auto" 
      dir="rtl"
    >
      {/* Eye-comfortable dark backdrop with subtle blur */}
      <div 
        className="fixed inset-0 bg-[#0f281e]/60 backdrop-blur-xs transition-opacity duration-300 animate-in fade-in"
        onClick={closeAuthModal}
        aria-hidden="true"
      />

      {/* Modal Dialog Container */}
      <div 
        className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-[#ebe6dd] overflow-hidden my-auto transform transition-all duration-300 animate-in zoom-in-95"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Decorative Brand Bar */}
        <div className="h-1.5 w-full bg-linear-to-r from-[#13382c] via-[#c49d68] to-[#13382c]" />

        {/* Modal Header */}
        <div className="px-6 pt-6 pb-4 flex items-start justify-between border-b border-[#f4efe6]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#f4efe6] text-[11px] font-bold text-[#13382c]">
              <Sparkles className="w-3 h-3 text-[#c49d68]" />
              <span>معمل إكسير الصيدلاني</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-[#13382c]">
              {authModalTitle || (
                activeTab === 'login' 
                  ? 'تسجيل الدخول إلى حسابك' 
                  : activeTab === 'register' 
                  ? 'إنشاء حساب عميل جديد' 
                  : 'استرداد طلب سابق'
              )}
            </h2>
            <p className="text-xs text-[#596b60]">
              {authModalSubtitle || (
                activeTab === 'login'
                  ? 'ادخل بيانات حسابك للمتابعة وإتمام طلبك بكل سهولة'
                  : activeTab === 'register'
                  ? 'أنشئ حسابك للاستفادة من حفظ العناوين ومتابعة الشحنات'
                  : 'أدخل رمز الاسترداد المرسل لبريدك بعد الطلب لربطه بحسابك'
              )}
            </p>
          </div>

          <button
            onClick={closeAuthModal}
            className="p-2 rounded-full text-neutral-400 hover:text-neutral-700 hover:bg-[#f4efe6] transition cursor-pointer"
            aria-label="إغلاق النافذة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cart Preservation Banner */}
        <div className="bg-[#eef5f1] px-6 py-2.5 flex items-center gap-2 border-b border-[#d8e6de] text-xs text-[#13382c]">
          <ShoppingBag className="w-4 h-4 text-emerald-700 shrink-0" />
          <span className="font-semibold text-[11px] sm:text-xs">
            سلتك في أمان: سيتم حفظ جميع المنتجات المسجلة في سلتك ومزامنتها تلقائياً.
          </span>
        </div>

        {/* Animated Segmented Tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-3 gap-1 bg-[#f4efe6] p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setActiveTab('login');
                setFieldErrors({});
                setServerError(null);
              }}
              className={`py-2 text-xs font-bold rounded-xl transition-all ${
                activeTab === 'login'
                  ? 'bg-white text-[#13382c] shadow-xs'
                  : 'text-[#596b60] hover:text-[#13382c]'
              }`}
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('register');
                setFieldErrors({});
                setServerError(null);
              }}
              className={`py-2 text-xs font-bold rounded-xl transition-all ${
                activeTab === 'register'
                  ? 'bg-white text-[#13382c] shadow-xs'
                  : 'text-[#596b60] hover:text-[#13382c]'
              }`}
            >
              حساب جديد
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('claim');
                setFieldErrors({});
                setServerError(null);
              }}
              className={`py-2 text-xs font-bold rounded-xl transition-all ${
                activeTab === 'claim'
                  ? 'bg-white text-[#13382c] shadow-xs'
                  : 'text-[#596b60] hover:text-[#13382c]'
              }`}
            >
              استرداد طلب
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          
          {/* Server Error Alert */}
          {serverError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="font-semibold">{serverError}</span>
            </div>
          )}

          {/* Success Message Alert */}
          {successMessage && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="font-semibold">{successMessage}</span>
            </div>
          )}

          {/* Name Field (Register only) */}
          {activeTab === 'register' && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#13382c] flex items-center justify-between">
                <span>الاسم الكامل <span className="text-rose-500">*</span></span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="مثال: د. سارة أحمد"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={`w-full py-2.5 pr-10 pl-4 text-xs sm:text-sm bg-[#fbf9f5] border ${
                    fieldErrors.name ? 'border-rose-400 bg-rose-50/30' : 'border-[#e5ded3]'
                  } rounded-xl focus:outline-none focus:border-[#13382c] transition`}
                />
                <User className="w-4 h-4 text-[#596b60] absolute right-3.5 top-1/2 -translate-y-1/2" />
              </div>
              {fieldErrors.name && (
                <p className="text-[11px] font-bold text-rose-600 pr-1">{fieldErrors.name}</p>
              )}
            </div>
          )}

          {/* Claim Token Field (Claim only) */}
          {activeTab === 'claim' && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#13382c]">
                رمز استرداد الطلب (Token) <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="أدخل الرمز المكون من 16 حرفاً أو رقماً"
                  value={claimToken}
                  onChange={(e) => setClaimToken(e.target.value)}
                  className={`w-full py-2.5 pr-10 pl-4 text-xs sm:text-sm bg-[#fbf9f5] border ${
                    fieldErrors.claimToken ? 'border-rose-400 bg-rose-50/30' : 'border-[#e5ded3]'
                  } rounded-xl focus:outline-none focus:border-[#13382c] transition font-mono`}
                />
                <KeyRound className="w-4 h-4 text-[#596b60] absolute right-3.5 top-1/2 -translate-y-1/2" />
              </div>
              {fieldErrors.claimToken && (
                <p className="text-[11px] font-bold text-rose-600 pr-1">{fieldErrors.claimToken}</p>
              )}
            </div>
          )}

          {/* Email Field */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-[#13382c] flex items-center justify-between">
              <span>البريد الإلكتروني <span className="text-rose-500">*</span></span>
              {activeTab === 'claim' && (
                <span className="text-[10px] text-[#596b60]">نفس البريد المستخدم في الطلب</span>
              )}
            </label>
            <div className="relative">
              <input
                type="email"
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                dir="ltr"
                className={`w-full py-2.5 pr-10 pl-4 text-xs sm:text-sm bg-[#fbf9f5] border ${
                  fieldErrors.email ? 'border-rose-400 bg-rose-50/30' : 'border-[#e5ded3]'
                } rounded-xl focus:outline-none focus:border-[#13382c] transition text-right`}
              />
              <Mail className="w-4 h-4 text-[#596b60] absolute right-3.5 top-1/2 -translate-y-1/2" />
            </div>
            {fieldErrors.email && (
              <p className="text-[11px] font-bold text-rose-600 pr-1">{fieldErrors.email}</p>
            )}
          </div>

          {/* Password Field */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-[#13382c] flex items-center justify-between">
              <span>
                {activeTab === 'login' ? 'كلمة المرور' : 'أنشئ كلمة مرور قوية'} <span className="text-rose-500">*</span>
              </span>
              <span className="text-[10px] text-[#596b60]">8 خانات على الأقل</span>
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                dir="ltr"
                className={`w-full py-2.5 pr-10 pl-10 text-xs sm:text-sm bg-[#fbf9f5] border ${
                  fieldErrors.password ? 'border-rose-400 bg-rose-50/30' : 'border-[#e5ded3]'
                } rounded-xl focus:outline-none focus:border-[#13382c] transition text-right`}
              />
              <Lock className="w-4 h-4 text-[#596b60] absolute right-3.5 top-1/2 -translate-y-1/2" />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="p-1 text-[#596b60] hover:text-[#13382c] absolute left-3 top-1/2 -translate-y-1/2 transition"
                aria-label="إظهار / إخفاء كلمة المرور"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {fieldErrors.password && (
              <p className="text-[11px] font-bold text-rose-600 pr-1">{fieldErrors.password}</p>
            )}
          </div>

          {/* Confirm Password (Register only) */}
          {activeTab === 'register' && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#13382c]">
                تأكيد كلمة المرور <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  dir="ltr"
                  className={`w-full py-2.5 pr-10 pl-10 text-xs sm:text-sm bg-[#fbf9f5] border ${
                    fieldErrors.confirmPassword ? 'border-rose-400 bg-rose-50/30' : 'border-[#e5ded3]'
                  } rounded-xl focus:outline-none focus:border-[#13382c] transition text-right`}
                />
                <Lock className="w-4 h-4 text-[#596b60] absolute right-3.5 top-1/2 -translate-y-1/2" />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="p-1 text-[#596b60] hover:text-[#13382c] absolute left-3 top-1/2 -translate-y-1/2 transition"
                  aria-label="إظهار / إخفاء تأكيد كلمة المرور"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {fieldErrors.confirmPassword && (
                <p className="text-[11px] font-bold text-rose-600 pr-1">{fieldErrors.confirmPassword}</p>
              )}
            </div>
          )}

          {/* Submit Action Button */}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full mt-2 py-3.5 px-6 rounded-2xl bg-[#0f281e] hover:bg-[#194232] text-white font-black text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed group"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-[#c49d68]" />
                <span>جاري معالجة البيانات بأمان...</span>
              </>
            ) : (
              <>
                <span>
                  {activeTab === 'login'
                    ? 'تسجيل الدخول ومتابعة الطلب'
                    : activeTab === 'register'
                    ? 'إنشاء الحساب ومتابعة الطلب'
                    : 'استرداد الطلب وربطه بالحساب'}
                </span>
                <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition" />
              </>
            )}
          </button>

          {/* Trust and Security Footer */}
          <div className="pt-2 flex items-center justify-center gap-1.5 text-[11px] text-[#596b60]">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>بياناتك مشفرة ومحمية ببروتوكولات الأمان القياسية (SSL/TLS)</span>
          </div>

        </form>

        {/* Modal Bottom Toggle */}
        <div className="bg-[#fbf9f5] px-6 py-3.5 border-t border-[#ebe6dd] text-center text-xs text-[#596b60]">
          {activeTab === 'login' ? (
            <p>
              ليس لديك حساب بعد؟{' '}
              <button
                type="button"
                onClick={() => {
                  setActiveTab('register');
                  setFieldErrors({});
                  setServerError(null);
                }}
                className="font-bold text-[#13382c] underline hover:text-[#c49d68] transition"
              >
                إنشاء حساب جديد خلال دقيقة
              </button>
            </p>
          ) : (
            <p>
              لديك حساب بالفعل؟{' '}
              <button
                type="button"
                onClick={() => {
                  setActiveTab('login');
                  setFieldErrors({});
                  setServerError(null);
                }}
                className="font-bold text-[#13382c] underline hover:text-[#c49d68] transition"
              >
                تسجيل الدخول الآن
              </button>
            </p>
          )}
        </div>

      </div>
    </div>,
    document.body
  );
}
