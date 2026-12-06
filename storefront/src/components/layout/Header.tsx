'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useCart } from '@/providers/CartProvider';
import { HeaderUserMenu } from './HeaderUserMenu';
import { 
  ShoppingBag, 
  Search, 
  Menu, 
  X, 
  PhoneCall, 
  ArrowLeft
} from 'lucide-react';

export function Header() {
  const { openDrawer, totalItemsCount } = useCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [mounted, setMounted] = useState(false);
  const router = useRouter();

  useEffect(() => {
    queueMicrotask(() => {
      setMounted(true);
    });
  }, []);

  // Lock body scroll when mobile drawer is open
  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      router.push(`/products?search=${encodeURIComponent(searchQuery.trim())}`);
      setMobileMenuOpen(false);
    }
  };

  const navLinks = [
    { name: 'الرئيسية', href: '/' },
    { name: 'منتجاتنا', href: '/products' },
    { name: 'مجموعاتنا', href: '/#collection' },
    { name: 'عن إكسير', href: '/#about' },
    { name: 'تجارب العملاء', href: '/#reviews' },
    { name: 'المدونة', href: '/blog' },
  ];

  return (
    <header className="sticky top-0 z-40 w-full bg-white border-b border-[#ebe6dd] shadow-xs">
      
      {/* Top Notification Bar - Responsive Single Line on Mobile */}
      <div className="bg-[#0f281e] text-[#fbf9f5] py-2 px-3 sm:px-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5 sm:gap-2 mx-auto md:mx-0 text-center">
            <span className="inline-block w-2 h-2 rounded-full bg-[#c49d68] animate-pulse shrink-0" />
            <span className="font-medium text-[10px] sm:text-xs truncate">
              شحن سريع لباب منزلك مع معاينة كاملة قبل الدفع
            </span>
          </div>

          <div className="hidden md:flex items-center gap-4 text-[11px] text-[#fbf9f5]/80 shrink-0">
            <a 
              href="https://wa.me/201000000000" 
              target="_blank" 
              rel="noopener noreferrer" 
              className="hover:text-white flex items-center gap-1 transition"
            >
              <PhoneCall className="w-3 h-3 text-[#c49d68]" />
              استشارة صيدلانية مجانية
            </a>
            <span>•</span>
            <span>دفع عند الاستلام مع المعاينة</span>
          </div>
        </div>
      </div>

      {/* Main Navbar */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 sm:h-20 gap-2 sm:gap-4">
          
          {/* Right Side in RTL: Mobile Hamburger + Brand Logo */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Hamburger Button (Mobile & Tablet) */}
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl text-[#0f281e] hover:bg-[#f4efe6] transition"
              aria-label="القائمة الرئيسية"
            >
              <Menu className="w-6 h-6" />
            </button>

            {/* Logo */}
            <Link href="/" prefetch={true} className="flex items-center gap-2 group">
              <Image 
                src="/png.webp" 
                alt="إكسير" 
                width={40}
                height={40}
                className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl shadow-xs group-hover:scale-105 transition object-cover"
                // Demote vs hero LCP — logo must not steal fetchPriority=high bandwidth.
                fetchPriority="low"
              />
              <div className="flex flex-col">
                <span className="text-xl sm:text-2xl font-black tracking-tight text-[#0f281e] leading-none">
                  إكسير
                </span>
                <span className="text-[9px] sm:text-[10px] font-bold text-[#c49d68] tracking-wider mt-0.5">
                  صيدلانيات الطبيعة
                </span>
              </div>
            </Link>
          </div>

          {/* Center: Desktop Navigation Links (Hidden on Mobile & Tablet) */}
          <nav className="hidden lg:flex items-center gap-4 xl:gap-6 text-xs font-bold text-[#1a241f]">
            {navLinks.map((link) => (
              <Link
                key={link.name}
                href={link.href}
                prefetch={true}
                className="py-1.5 px-3 rounded-full transition-all text-[#4a5850] hover:text-[#0f281e] hover:bg-[#f4efe6]"
              >
                {link.name}
              </Link>
            ))}
          </nav>

          {/* Left Side in RTL: Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            
            {/* Customer Profile / Authentication Menu Dropdown */}
            <HeaderUserMenu />

            {/* "اطلب الآن" CTA button: Hidden on small mobile to prevent overflow, shown on tablet (md:) and desktop */}
            <Link
              href="/products"
              prefetch={true}
              className="hidden md:inline-flex items-center justify-center px-4 py-2 text-xs font-bold text-white bg-[#0f281e] hover:bg-[#1a3d2f] rounded-full shadow-xs transition"
            >
              اطلب الآن
            </Link>

            {/* Cart Button: Responsive design that never breaks */}
            <button
              onClick={openDrawer}
              className="relative flex items-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-3.5 sm:py-2 rounded-full bg-[#f4efe6] text-[#0f281e] hover:bg-[#e8e2d5] transition group border border-[#ebe6dd] cursor-pointer"
              aria-label="سلة المشتريات"
            >
              <div className="relative">
                <ShoppingBag className="w-4 h-4 text-[#0f281e] group-hover:scale-110 transition" />
                {totalItemsCount > 0 && (
                  <span className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-[#0f281e] text-white font-black text-[10px] flex items-center justify-center">
                    {totalItemsCount}
                  </span>
                )}
              </div>
              <span className="text-xs font-bold">
                <span className="hidden sm:inline">السلة </span>
                <span>({totalItemsCount})</span>
              </span>
            </button>
          </div>

        </div>
      </div>

      {/* 
        Mobile Drawer Menu rendered via React Portal directly into document.body!
        This completely isolates it from <header> and guarantees it covers the FULL viewport
        without ever getting trapped behind or underneath sections!
      */}
      {mounted && mobileMenuOpen && createPortal(
        <div className="lg:hidden fixed inset-0 z-999 overflow-hidden" dir="rtl">
          {/* Dark Backdrop */}
          <div 
            className="fixed inset-0 bg-black/60 transition-opacity animate-in fade-in duration-200"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />

          {/* Drawer Slide Panel on the Right */}
          <div 
            className="fixed inset-y-0 right-0 w-[85%] max-w-sm h-full bg-white shadow-2xl z-1000 p-5 flex flex-col justify-between overflow-y-auto transform transition-transform duration-300 ease-out"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              {/* Drawer Header */}
              <div className="flex items-center justify-between pb-4 border-b border-[#ebe6dd]">
                <div className="flex items-center gap-2">
                  <Image 
                    src="/png.webp" 
                    alt="إكسير" 
                    width={36}
                    height={36}
                    className="w-9 h-9 rounded-xl shadow-xs object-cover" 
                  />
                  <div>
                    <span className="font-black text-[#0f281e] text-lg leading-none block">
                      إكسير
                    </span>
                    <span className="text-[10px] text-[#c49d68] font-bold">
                      صيدلانيات الطبيعة
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100 transition cursor-pointer"
                  aria-label="إغلاق القائمة"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Mobile Search */}
              <form onSubmit={handleSearch} className="mt-4 relative">
                <input
                  type="text"
                  placeholder="ابحث عن تركيبة صيدلانية..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full py-2.5 pr-9 pl-3 text-xs bg-[#FAF8F5] border border-[#ebe6dd] rounded-xl focus:outline-none focus:border-[#0f281e]"
                />
                <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400" />
              </form>

              {/* Mobile Customer Authentication / Profile Card */}
              <div className="mt-3.5">
                <HeaderUserMenu isMobile onItemClick={() => setMobileMenuOpen(false)} />
              </div>

              {/* Navigation Links List */}
              <ul className="mt-5 space-y-1.5">
                {navLinks.map((link) => (
                  <li key={link.name}>
                    <Link
                      href={link.href}
                      prefetch={true}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center justify-between p-3 rounded-xl text-xs sm:text-sm font-bold text-[#0f281e] hover:bg-[#FAF8F5] transition"
                    >
                      <span>{link.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {/* Bottom Actions inside Drawer */}
            <div className="pt-6 border-t border-[#ebe6dd] space-y-3">
              <Link
                href="/products"
                prefetch={true}
                onClick={() => setMobileMenuOpen(false)}
                className="w-full py-3 px-4 rounded-xl bg-[#0f281e] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs"
              >
                <span>اطلب المجموعة الآن</span>
                <ArrowLeft className="w-4 h-4" />
              </Link>

              <a
                href="https://wa.me/201000000000?text=مرحباً،%20أريد%20استشارة%20صيدلانية%20مجانية"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center justify-center gap-2 transition"
              >
                <PhoneCall className="w-4 h-4" />
                <span>استشارة صيدلانية عبر واتساب</span>
              </a>

              <p className="text-center text-[10px] text-neutral-500">
                توصيل 24 - 48 ساعة • دفع عند الاستلام مع المعاينة
              </p>
            </div>
          </div>
        </div>,
        document.body
      )}

    </header>
  );
}
