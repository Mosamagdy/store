'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useAuth, AccountTab } from '@/providers/AuthProvider';
import { userService } from '@/lib/api';
import { SavedAddress, UserSummary, CreateAddressInput } from '@/types';
import { formatPrice } from '@/lib/utils';
import { 
  X, 
  User, 
  MapPin, 
  KeyRound, 
  Package, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Plus, 
  Trash2, 
  Building2, 
  Sparkles,
  Eye,
  EyeOff,
  LogOut,
  Edit2
} from 'lucide-react';

const EGYPT_GOVERNORATES = [
  'القاهرة',
  'الجيزة',
  'الإسكندرية',
  'القليوبية',
  'الدقهلية',
  'الشرقية',
  'الغربية',
  'المنوفية',
  'البحيرة',
  'كفر الشيخ',
  'دمياط',
  'بورسعيد',
  'الإسماعيلية',
  'السويس',
  'الفيوم',
  'بني سويف',
  'المنيا',
  'أسيوط',
  'سوهاج',
  'قنا',
  'الأقصر',
  'أسوان',
  'البحر الأحمر',
  'مطروح',
];

export function AccountModal() {
  const { 
    user, 
    isAccountModalOpen, 
    accountActiveTab, 
    closeAccountModal, 
    updateProfile, 
    changePassword, 
    logout 
  } = useAuth();

  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<AccountTab>('profile');

  // Profile Form State
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Password Form State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Addresses State
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [loadingAddresses, setLoadingAddresses] = useState(false);
  const [addressFormOpen, setAddressFormOpen] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addressSaving, setAddressSaving] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);

  const [addressForm, setAddressForm] = useState<CreateAddressInput>({
    label: 'المنزل',
    receiverName: '',
    phone: '',
    governorate: 'القاهرة',
    city: '',
    street: '',
    building: '',
    isDefault: false,
  });

  // Summary State
  const [summary, setSummary] = useState<UserSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  useEffect(() => {
    queueMicrotask(() => setMounted(true));
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      if (accountActiveTab) {
        setActiveTab(accountActiveTab);
      }
    });
  }, [accountActiveTab]);

  // Sync profile fields from user
  useEffect(() => {
    if (user) {
      queueMicrotask(() => {
        setProfileName(user.name || '');
        setProfilePhone(user.phone || '');
      });
    }
  }, [user]);

  // Lock scroll
  useEffect(() => {
    if (isAccountModalOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isAccountModalOpen]);

  // Fetch addresses when on addresses tab
  const fetchAddresses = useCallback(async () => {
    setLoadingAddresses(true);
    try {
      const data = await userService.getAddresses();
      setAddresses(data);
    } catch {
      // Ignored
    } finally {
      setLoadingAddresses(false);
    }
  }, []);

  // Fetch summary when on summary tab
  const fetchSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const data = await userService.getSummary();
      setSummary(data);
    } catch {
      // Ignored
    } finally {
      setLoadingSummary(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      if (isAccountModalOpen && activeTab === 'addresses') {
        void fetchAddresses();
      } else if (isAccountModalOpen && activeTab === 'summary') {
        void fetchSummary();
      }
    });
  }, [isAccountModalOpen, activeTab, fetchAddresses, fetchSummary]);

  if (!mounted || !isAccountModalOpen || !user) return null;

  // Handle Profile Update
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    if (profilePhone && !/^(010|011|012|015)[0-9]{8}$/.test(profilePhone.trim().replace(/^\+2/, ''))) {
      setProfileError('يرجى إدخال رقم هاتف مصري صحيح (مثال: 01012345678)');
      return;
    }

    setProfileSaving(true);
    try {
      await updateProfile({
        name: profileName.trim(),
        phone: profilePhone.trim() || undefined,
      });
      setProfileSuccess('تم حفظ بياناتك بنجاح!');
    } catch (err: unknown) {
      const error = err as { message?: string };
      setProfileError(error?.message || 'تعذر تحديث البيانات، يرجى المحاولة لاحقاً');
    } finally {
      setProfileSaving(false);
    }
  };

  // Handle Password Change
  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('يرجى إدخال كلمة المرور الحالية');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('كلمتا المرور غير متطابقتين');
      return;
    }

    setPasswordSaving(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setPasswordSuccess('تم تغيير كلمة المرور بنجاح! تم تأمين حسابك.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err: unknown) {
      const error = err as { message?: string };
      let msg = error?.message || 'تعذر تغيير كلمة المرور';
      if (msg.includes('Current password is incorrect')) {
        msg = 'كلمة المرور الحالية غير صحيحة';
      }
      setPasswordError(msg);
    } finally {
      setPasswordSaving(false);
    }
  };

  // Handle Create or Update Address
  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddressError(null);

    if (!addressForm.receiverName.trim()) {
      setAddressError('يرجى إدخال اسم المستلم');
      return;
    }
    if (!addressForm.phone.trim()) {
      setAddressError('يرجى إدخال رقم الهاتف للتوصيل');
      return;
    }
    if (!addressForm.street.trim()) {
      setAddressError('يرجى إدخال اسم الشارع وتفاصيل العنوان');
      return;
    }

    setAddressSaving(true);
    try {
      if (editingAddressId) {
        await userService.updateAddress(editingAddressId, addressForm);
      } else {
        await userService.createAddress(addressForm);
      }
      setAddressFormOpen(false);
      setEditingAddressId(null);
      setAddressForm({
        label: 'المنزل',
        receiverName: user.name || '',
        phone: user.phone || '',
        governorate: 'القاهرة',
        city: '',
        street: '',
        building: '',
        isDefault: false,
      });
      fetchAddresses();
    } catch (err: unknown) {
      const error = err as { message?: string };
      setAddressError(error?.message || 'تعذر حفظ العنوان، يرجى المحاولة لاحقاً');
    } finally {
      setAddressSaving(false);
    }
  };

  // Handle Delete Address
  const handleDeleteAddress = async (id: string) => {
    if (!confirm('هل أنت متأكد من حذف هذا العنوان؟')) return;
    try {
      await userService.deleteAddress(id);
      fetchAddresses();
    } catch {
      alert('تعذر حذف العنوان');
    }
  };

  // Handle Set Default Address
  const handleSetDefaultAddress = async (id: string) => {
    try {
      await userService.setDefaultAddress(id);
      fetchAddresses();
    } catch {
      alert('تعذر تعيين العنوان كافتراضي');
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
        onClick={closeAccountModal}
        aria-hidden="true"
      />

      {/* Modal Dialog Container */}
      <div 
        className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-[#ebe6dd] overflow-hidden my-auto transform transition-all duration-300 animate-in zoom-in-95 max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Decorative Brand Bar */}
        <div className="h-1.5 w-full bg-linear-to-r from-[#13382c] via-[#c49d68] to-[#13382c] shrink-0" />

        {/* Modal Header */}
        <div className="px-6 pt-5 pb-4 flex items-center justify-between border-b border-[#f4efe6] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#0f281e] text-[#c49d68] flex items-center justify-center font-black text-base shadow-xs">
              {(user.name && user.name[0]) || user.email[0].toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-[#13382c]">
                  {user.name || 'عميل إكسير المعتمد'}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-[#f4efe6] text-[10px] font-bold text-[#13382c] border border-[#e5ded3]">
                  حساب معتمد
                </span>
              </div>
              <p className="text-xs text-[#596b60] font-mono">{user.email}</p>
            </div>
          </div>

          <button
            onClick={closeAccountModal}
            className="p-2 rounded-full text-neutral-400 hover:text-neutral-700 hover:bg-[#f4efe6] transition cursor-pointer"
            aria-label="إغلاق النافذة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation Menu */}
        <div className="px-6 pt-3 pb-2 border-b border-[#f4efe6] shrink-0 bg-[#fbf9f5]">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              onClick={() => setActiveTab('profile')}
              className={`flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'profile'
                  ? 'bg-[#13382c] text-white shadow-xs'
                  : 'text-[#596b60] hover:bg-white hover:text-[#13382c]'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>البيانات الشخصية</span>
            </button>

            <button
              onClick={() => setActiveTab('addresses')}
              className={`flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'addresses'
                  ? 'bg-[#13382c] text-white shadow-xs'
                  : 'text-[#596b60] hover:bg-white hover:text-[#13382c]'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>العناوين المحفوظة</span>
            </button>

            <button
              onClick={() => setActiveTab('password')}
              className={`flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'password'
                  ? 'bg-[#13382c] text-white shadow-xs'
                  : 'text-[#596b60] hover:bg-white hover:text-[#13382c]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>تغيير كلمة المرور</span>
            </button>

            <button
              onClick={() => setActiveTab('summary')}
              className={`flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                activeTab === 'summary'
                  ? 'bg-[#13382c] text-white shadow-xs'
                  : 'text-[#596b60] hover:bg-white hover:text-[#13382c]'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              <span>ملخص الطلبات</span>
            </button>
          </div>
        </div>

        {/* Tab Content Body (Scrollable) */}
        <div className="flex-1 overflow-y-auto p-6">
          
          {/* TAB 1: PROFILE */}
          {activeTab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-5 max-w-lg mx-auto">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#13382c]">تعديل بيانات الحساب</h3>
                <p className="text-xs text-[#596b60]">
                  تُستخدم هذه البيانات لتسهيل عملية الشحن وتواصل مندوب التوصيل معكِ.
                </p>
              </div>

              {profileError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{profileError}</span>
                </div>
              )}

              {profileSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{profileSuccess}</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#13382c]">البريد الإلكتروني (غير قابل للتعديل)</label>
                <input
                  type="email"
                  disabled
                  value={user.email}
                  className="w-full py-2.5 px-3.5 text-xs sm:text-sm bg-[#f4efe6]/60 border border-[#e5ded3] rounded-xl text-[#596b60] cursor-not-allowed font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#13382c]">الاسم بالكامل</label>
                <input
                  type="text"
                  placeholder="مثال: سارة أحمد محمود"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full py-2.5 px-3.5 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#13382c]">رقم الهاتف المحمول (الواتساب)</label>
                <input
                  type="tel"
                  placeholder="010XXXXXXXX"
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  className="w-full py-2.5 px-3.5 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c]"
                />
                <p className="text-[10px] text-[#596b60]">يرجى كتابة رقم مصري يبدأ بـ 010 أو 011 أو 012 أو 015</p>
              </div>

              <button
                type="submit"
                disabled={profileSaving}
                className="w-full py-3 px-6 rounded-xl bg-[#0f281e] hover:bg-[#194232] text-white font-bold text-xs sm:text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-xs"
              >
                {profileSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#c49d68]" />
                    <span>جاري حفظ التعديلات...</span>
                  </>
                ) : (
                  <span>حفظ البيانات الشخصية</span>
                )}
              </button>
            </form>
          )}

          {/* TAB 2: ADDRESSES */}
          {activeTab === 'addresses' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-[#f4efe6] pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#13382c]">عناويني المحفوظة</h3>
                  <p className="text-xs text-[#596b60]">إدارة عناوين الشحن لتسريع وتسهيل إتمام الطلبات القادمة</p>
                </div>
                {!addressFormOpen && (
                  <button
                    onClick={() => {
                      setEditingAddressId(null);
                      setAddressForm({
                        label: 'المنزل',
                        receiverName: user.name || '',
                        phone: user.phone || '',
                        governorate: 'القاهرة',
                        city: '',
                        street: '',
                        building: '',
                        isDefault: addresses.length === 0,
                      });
                      setAddressFormOpen(true);
                    }}
                    className="py-2 px-3 rounded-xl bg-[#13382c] hover:bg-[#1c4e3e] text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة عنوان جديد</span>
                  </button>
                )}
              </div>

              {/* Address Form (Modal / Inline Drawer) */}
              {addressFormOpen ? (
                <form onSubmit={handleSaveAddress} className="p-4 rounded-2xl bg-[#fbf9f5] border border-[#e5ded3] space-y-3.5">
                  <div className="flex items-center justify-between border-b border-[#e5ded3] pb-2">
                    <span className="text-xs font-extrabold text-[#13382c]">
                      {editingAddressId ? 'تعديل العنوان' : 'إضافة عنوان شحن جديد'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAddressFormOpen(false)}
                      className="text-xs font-bold text-neutral-500 hover:text-neutral-800"
                    >
                      إلغاء
                    </button>
                  </div>

                  {addressError && (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                      {addressError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-[#13382c]">تسمية العنوان (المنزل، العمل، إلخ)</label>
                      <input
                        type="text"
                        placeholder="المنزل"
                        value={addressForm.label || ''}
                        onChange={(e) => setAddressForm({ ...addressForm, label: e.target.value })}
                        className="w-full py-2 px-3 text-xs bg-white border border-[#e5ded3] rounded-lg focus:outline-none focus:border-[#13382c]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-[#13382c]">اسم المستلم <span className="text-rose-500">*</span></label>
                      <input
                        type="text"
                        required
                        placeholder="الاسم الكامل"
                        value={addressForm.receiverName}
                        onChange={(e) => setAddressForm({ ...addressForm, receiverName: e.target.value })}
                        className="w-full py-2 px-3 text-xs bg-white border border-[#e5ded3] rounded-lg focus:outline-none focus:border-[#13382c]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-[#13382c]">رقم الهاتف <span className="text-rose-500">*</span></label>
                      <input
                        type="tel"
                        required
                        placeholder="010XXXXXXXX"
                        value={addressForm.phone}
                        onChange={(e) => setAddressForm({ ...addressForm, phone: e.target.value })}
                        className="w-full py-2 px-3 text-xs bg-white border border-[#e5ded3] rounded-lg focus:outline-none focus:border-[#13382c]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-[#13382c]">المحافظة <span className="text-rose-500">*</span></label>
                      <select
                        value={addressForm.governorate}
                        onChange={(e) => setAddressForm({ ...addressForm, governorate: e.target.value })}
                        className="w-full py-2 px-3 text-xs bg-white border border-[#e5ded3] rounded-lg focus:outline-none focus:border-[#13382c]"
                      >
                        {EGYPT_GOVERNORATES.map((gov) => (
                          <option key={gov} value={gov}>{gov}</option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-[11px] font-bold text-[#13382c]">المدينة / المنطقة</label>
                      <input
                        type="text"
                        placeholder="مثال: المعادي / التجمع الخامس / الدقي"
                        value={addressForm.city || ''}
                        onChange={(e) => setAddressForm({ ...addressForm, city: e.target.value })}
                        className="w-full py-2 px-3 text-xs bg-white border border-[#e5ded3] rounded-lg focus:outline-none focus:border-[#13382c]"
                      />
                    </div>

                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-[11px] font-bold text-[#13382c]">اسم الشارع ورقم العمارة <span className="text-rose-500">*</span></label>
                      <input
                        type="text"
                        required
                        placeholder="شارع 9، عمارة 12، الدور الرابع، شقة 8"
                        value={addressForm.street}
                        onChange={(e) => setAddressForm({ ...addressForm, street: e.target.value })}
                        className="w-full py-2 px-3 text-xs bg-white border border-[#e5ded3] rounded-lg focus:outline-none focus:border-[#13382c]"
                      />
                    </div>
                  </div>

                  <div className="pt-2 flex items-center justify-between">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#13382c]">
                      <input
                        type="checkbox"
                        checked={addressForm.isDefault}
                        onChange={(e) => setAddressForm({ ...addressForm, isDefault: e.target.checked })}
                        className="rounded accent-[#13382c]"
                      />
                      <span>تعيين هذا العنوان كعنوان رئيسي للشحن</span>
                    </label>

                    <button
                      type="submit"
                      disabled={addressSaving}
                      className="py-2 px-5 rounded-lg bg-[#0f281e] hover:bg-[#1a3d2f] text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {addressSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                      <span>حفظ العنوان</span>
                    </button>
                  </div>
                </form>
              ) : null}

              {/* Addresses List */}
              {loadingAddresses ? (
                <div className="py-10 text-center text-[#596b60] text-xs flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري تحميل العناوين المحفوظة...</span>
                </div>
              ) : addresses.length === 0 ? (
                <div className="py-10 text-center space-y-2 border border-dashed border-[#e5ded3] rounded-2xl bg-[#fbf9f5]">
                  <MapPin className="w-8 h-8 text-[#c49d68] mx-auto" />
                  <p className="text-xs font-bold text-[#13382c]">لا توجد عناوين محفوظة بعد</p>
                  <p className="text-[11px] text-[#596b60]">أضيفي عنوانك الآن ليتم تعبئته تلقائياً عند الدفع.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {addresses.map((addr) => (
                    <div
                      key={addr.id}
                      className={`p-4 rounded-2xl border transition relative flex flex-col justify-between ${
                        addr.isDefault 
                          ? 'border-[#13382c] bg-[#eef5f1]/40 shadow-xs' 
                          : 'border-[#e5ded3] bg-white hover:border-[#c49d68]'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#13382c]">
                            <Building2 className="w-3.5 h-3.5 text-[#c49d68]" />
                            {addr.label || 'عنوان التوصيل'}
                          </span>
                          {addr.isDefault && (
                            <span className="px-2 py-0.5 rounded-full bg-[#13382c] text-white text-[10px] font-bold">
                              العنوان الافتراضي
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-[#13382c] font-semibold space-y-0.5">
                          <p>{addr.receiverName} • {addr.phone}</p>
                          <p className="text-[#596b60] text-[11px]">
                            {addr.governorate} {addr.city ? `, ${addr.city}` : ''} - {addr.street}
                          </p>
                        </div>
                      </div>

                      <div className="pt-3 mt-3 border-t border-[#f4efe6] flex items-center justify-between text-[11px]">
                        {!addr.isDefault ? (
                          <button
                            onClick={() => handleSetDefaultAddress(addr.id)}
                            className="font-bold text-[#13382c] hover:underline"
                          >
                            تعيين كافتراضي
                          </button>
                        ) : <span />}

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => {
                              setEditingAddressId(addr.id);
                              setAddressForm({
                                label: addr.label || '',
                                receiverName: addr.receiverName,
                                phone: addr.phone,
                                governorate: addr.governorate,
                                city: addr.city || '',
                                street: addr.street,
                                building: addr.building || '',
                                isDefault: addr.isDefault,
                              });
                              setAddressFormOpen(true);
                            }}
                            className="p-1 text-[#596b60] hover:text-[#13382c] transition"
                            title="تعديل العنوان"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteAddress(addr.id)}
                            className="p-1 text-rose-500 hover:text-rose-700 transition"
                            title="حذف العنوان"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: PASSWORD */}
          {activeTab === 'password' && (
            <form onSubmit={handleSavePassword} className="space-y-4 max-w-md mx-auto">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#13382c]">تغيير كلمة المرور</h3>
                <p className="text-xs text-[#596b60]">
                  لأمان حسابك، عند تغيير كلمة المرور سيتم إبطال الجلسات الأخرى فوراً.
                </p>
              </div>

              {passwordError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{passwordError}</span>
                </div>
              )}

              {passwordSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{passwordSuccess}</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#13382c]">كلمة المرور الحالية <span className="text-rose-500">*</span></label>
                <div className="relative">
                  <input
                    type={showCurrentPassword ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    dir="ltr"
                    className="w-full py-2.5 px-3 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c] text-right"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                    className="p-1 text-[#596b60] hover:text-[#13382c] absolute left-3 top-1/2 -translate-y-1/2"
                  >
                    {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#13382c]">كلمة المرور الجديدة <span className="text-rose-500">*</span></label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    dir="ltr"
                    className="w-full py-2.5 px-3 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c] text-right"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="p-1 text-[#596b60] hover:text-[#13382c] absolute left-3 top-1/2 -translate-y-1/2"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[10px] text-[#596b60]">يجب أن تكون 8 خانات على الأقل</p>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#13382c]">تأكيد كلمة المرور الجديدة <span className="text-rose-500">*</span></label>
                <input
                  type="password"
                  required
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  dir="ltr"
                  className="w-full py-2.5 px-3 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c] text-right"
                />
              </div>

              <button
                type="submit"
                disabled={passwordSaving}
                className="w-full py-3 px-6 rounded-xl bg-[#0f281e] hover:bg-[#194232] text-white font-bold text-xs sm:text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-xs"
              >
                {passwordSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#c49d68]" />
                    <span>جاري التحديث والتأمين...</span>
                  </>
                ) : (
                  <span>تأكيد وتحديث كلمة المرور</span>
                )}
              </button>
            </form>
          )}

          {/* TAB 4: SUMMARY */}
          {activeTab === 'summary' && (
            <div className="space-y-6">
              <div className="space-y-1 border-b border-[#f4efe6] pb-3">
                <h3 className="text-sm font-bold text-[#13382c]">ملخص حسابك في إكسير</h3>
                <p className="text-xs text-[#596b60]">إحصائيات فورية لطلباتك ونشاطك منذ انضمامك إلينا</p>
              </div>

              {loadingSummary ? (
                <div className="py-12 text-center text-[#596b60] text-xs flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري حساب ملخص الطلبات...</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                  <div className="p-4 rounded-2xl bg-[#fbf9f5] border border-[#e5ded3] text-center space-y-1">
                    <span className="text-2xl font-black text-[#13382c]">
                      {summary?.totalOrders ?? 0}
                    </span>
                    <p className="text-xs font-bold text-[#596b60]">إجمالي الطلبات</p>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#eef5f1] border border-[#d8e6de] text-center space-y-1">
                    <span className="text-2xl font-black text-emerald-800">
                      {summary?.activeOrders ?? 0}
                    </span>
                    <p className="text-xs font-bold text-[#13382c]">طلبات قيد التوصيل</p>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#faf5ed] border border-[#eedfc9] text-center space-y-1">
                    <span className="text-xl font-black text-[#b08852]">
                      {formatPrice((summary?.deliveredSpendCents ?? 0) / 100)}
                    </span>
                    <p className="text-xs font-bold text-[#13382c]">مشتريات مكتملة</p>
                  </div>

                  <div className="p-4 rounded-2xl bg-[#fbf9f5] border border-[#e5ded3] text-center space-y-1">
                    <span className="text-2xl font-black text-[#13382c]">
                      {summary?.wishlistCount ?? 0}
                    </span>
                    <p className="text-xs font-bold text-[#596b60]">قائمة الرغبات</p>
                  </div>
                </div>
              )}

              <div className="p-4 rounded-2xl bg-[#f4efe6] border border-[#ebe6dd] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="w-5 h-5 text-[#c49d68]" />
                  <div>
                    <h4 className="text-xs font-bold text-[#13382c]">عضوية العميل المميز</h4>
                    <p className="text-[11px] text-[#596b60]">تحصلين تلقائياً على استشارة صيدلانية دورية مجانية</p>
                  </div>
                </div>
                <a
                  href="https://wa.me/201000000000"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2 px-3.5 rounded-xl bg-white border border-[#e5ded3] text-xs font-bold text-[#13382c] hover:bg-[#13382c] hover:text-white transition"
                >
                  تواصل مع الصيدلي
                </a>
              </div>
            </div>
          )}

        </div>

        {/* Modal Footer with Logout Button */}
        <div className="px-6 py-3.5 bg-[#fbf9f5] border-t border-[#ebe6dd] flex items-center justify-between shrink-0">
          <span className="text-[11px] text-[#596b60]">
            جلسة مشفرة ومحفوظة لمدة 7 أيام على هذا الجهاز
          </span>

          <button
            onClick={logout}
            className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-rose-600 hover:bg-rose-50 hover:text-rose-700 text-xs font-bold transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>

      </div>
    </div>,
    document.body
  );
}
