'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { 
  User, 
  ChevronDown, 
  MapPin, 
  KeyRound, 
  Package, 
  LogOut, 
  Sparkles,
  UserCheck
} from 'lucide-react';

interface HeaderUserMenuProps {
  isMobile?: boolean;
  onItemClick?: () => void;
}

export function HeaderUserMenu({ isMobile = false, onItemClick }: HeaderUserMenuProps) {
  const { 
    user, 
    isAuthenticated, 
    isLoading, 
    openAuthModal, 
    openAccountModal, 
    logout 
  } = useAuth();

  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  if (isLoading) {
    return (
      <div className="w-8 h-8 rounded-full bg-[#f4efe6] animate-pulse shrink-0" />
    );
  }

  // Not logged in: Show "تسجيل الدخول" button
  if (!isAuthenticated || !user) {
    if (isMobile) {
      return (
        <button
          type="button"
          onClick={() => {
            openAuthModal('login');
            onItemClick?.();
          }}
          className="w-full py-3 px-4 rounded-xl bg-[#0f281e] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs cursor-pointer hover:bg-[#1a3d2f] transition"
        >
          <User className="w-4 h-4 text-[#c49d68]" />
          <span>تسجيل الدخول / إنشاء حساب</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => openAuthModal('login')}
        className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-white hover:bg-[#f4efe6] text-[#0f281e] border border-[#ebe6dd] transition group cursor-pointer shadow-2xs"
        aria-label="تسجيل الدخول"
      >
        <User className="w-4 h-4 text-[#c49d68] group-hover:scale-110 transition" />
        <span className="text-xs font-bold">تسجيل الدخول</span>
      </button>
    );
  }

  // Logged in user: Initial letter or icon
  const displayName = user.name || 'حسابي';
  const initial = user.name ? user.name.trim()[0] : (user.email ? user.email[0].toUpperCase() : 'ع');

  // Mobile layout inside Drawer
  if (isMobile) {
    return (
      <div className="space-y-3 p-4 rounded-2xl bg-[#fbf9f5] border border-[#ebe6dd]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#0f281e] text-[#c49d68] flex items-center justify-center font-black text-sm shrink-0">
            {initial}
          </div>
          <div className="overflow-hidden">
            <span className="text-xs font-black text-[#13382c] block truncate">
              {displayName}
            </span>
            <span className="text-[11px] text-[#596b60] font-mono block truncate">
              {user.email}
            </span>
          </div>
        </div>

        <div className="pt-2 border-t border-[#e5ded3] grid grid-cols-2 gap-2 text-xs font-bold text-[#13382c]">
          <button
            type="button"
            onClick={() => {
              openAccountModal('profile');
              onItemClick?.();
            }}
            className="p-2 rounded-xl bg-white border border-[#e5ded3] hover:border-[#13382c] flex items-center gap-1.5 transition text-right"
          >
            <User className="w-3.5 h-3.5 text-[#c49d68]" />
            <span>بياناتي</span>
          </button>

          <button
            type="button"
            onClick={() => {
              openAccountModal('addresses');
              onItemClick?.();
            }}
            className="p-2 rounded-xl bg-white border border-[#e5ded3] hover:border-[#13382c] flex items-center gap-1.5 transition text-right"
          >
            <MapPin className="w-3.5 h-3.5 text-[#c49d68]" />
            <span>العناوين</span>
          </button>

          <button
            type="button"
            onClick={() => {
              openAccountModal('password');
              onItemClick?.();
            }}
            className="p-2 rounded-xl bg-white border border-[#e5ded3] hover:border-[#13382c] flex items-center gap-1.5 transition text-right"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#c49d68]" />
            <span>كلمة المرور</span>
          </button>

          <button
            type="button"
            onClick={() => {
              openAccountModal('summary');
              onItemClick?.();
            }}
            className="p-2 rounded-xl bg-white border border-[#e5ded3] hover:border-[#13382c] flex items-center gap-1.5 transition text-right"
          >
            <Package className="w-3.5 h-3.5 text-[#c49d68]" />
            <span>الطلبات</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            logout();
            onItemClick?.();
          }}
          className="w-full mt-1 py-2 px-3 rounded-xl text-rose-600 hover:bg-rose-50 text-xs font-bold flex items-center justify-center gap-1.5 transition"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>تسجيل الخروج</span>
        </button>
      </div>
    );
  }

  // Desktop Navbar Select / Dropdown
  return (
    <div className="relative" ref={menuRef} dir="rtl">
      {/* Dropdown Select Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 py-1.5 pr-2 pl-3 rounded-full bg-[#f4efe6] hover:bg-[#eae3d4] border border-[#ebe6dd] transition group cursor-pointer shadow-2xs select-none"
        aria-expanded={isOpen}
        aria-haspopup="true"
      >
        {/* Avatar circle */}
        <div className="w-7 h-7 rounded-full bg-[#0f281e] text-[#c49d68] flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
          {initial}
        </div>

        {/* Display name */}
        <span className="text-xs font-black text-[#0f281e] max-w-[110px] truncate">
          {displayName}
        </span>

        {/* Chevron Icon with smooth rotation */}
        <ChevronDown 
          className={`w-3.5 h-3.5 text-[#596b60] transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-[#0f281e]' : ''
          }`} 
        />
      </button>

      {/* Floating Animated Dropdown Menu */}
      {isOpen && (
        <div 
          className="absolute left-0 mt-2 w-64 bg-white rounded-2xl shadow-xl border border-[#ebe6dd] overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-150 transform origin-top-left"
        >
          {/* Menu Header Card */}
          <div className="p-3.5 bg-[#fbf9f5] border-b border-[#f4efe6]">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-[#0f281e] text-[#c49d68] flex items-center justify-center font-black text-sm shrink-0">
                {initial}
              </div>
              <div className="overflow-hidden">
                <span className="text-xs font-black text-[#13382c] block truncate">
                  {displayName}
                </span>
                <span className="text-[10px] text-[#596b60] font-mono block truncate">
                  {user.email}
                </span>
              </div>
            </div>

            <div className="mt-2.5 pt-2 border-t border-[#ebe6dd] flex items-center gap-1.5 text-[10px] text-emerald-800 font-bold">
              <Sparkles className="w-3 h-3 text-[#c49d68]" />
              <span>عميل معتمد • جلسة 7 أيام نشطة</span>
            </div>
          </div>

          {/* Menu Actions */}
          <div className="p-1.5 space-y-0.5 text-xs font-bold text-[#13382c]">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                openAccountModal('profile');
              }}
              className="w-full flex items-center gap-2.5 py-2 px-3 rounded-xl hover:bg-[#f4efe6] transition text-right cursor-pointer"
            >
              <UserCheck className="w-4 h-4 text-[#c49d68]" />
              <span>تعديل البيانات الشخصية</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                openAccountModal('addresses');
              }}
              className="w-full flex items-center gap-2.5 py-2 px-3 rounded-xl hover:bg-[#f4efe6] transition text-right cursor-pointer"
            >
              <MapPin className="w-4 h-4 text-[#c49d68]" />
              <span>عناويني المحفوظة</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                openAccountModal('password');
              }}
              className="w-full flex items-center gap-2.5 py-2 px-3 rounded-xl hover:bg-[#f4efe6] transition text-right cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-[#c49d68]" />
              <span>تغيير كلمة المرور</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                openAccountModal('summary');
              }}
              className="w-full flex items-center gap-2.5 py-2 px-3 rounded-xl hover:bg-[#f4efe6] transition text-right cursor-pointer"
            >
              <Package className="w-4 h-4 text-[#c49d68]" />
              <span>ملخص الطلبات والمشتريات</span>
            </button>
          </div>

          {/* Logout Action */}
          <div className="p-1.5 border-t border-[#f4efe6] bg-[#faf8f5]">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                logout();
              }}
              className="w-full flex items-center gap-2.5 py-2 px-3 rounded-xl text-rose-600 hover:bg-rose-50 transition text-right cursor-pointer font-bold text-xs"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
