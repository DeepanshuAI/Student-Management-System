import { NavLink } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  Users,
  GraduationCap,
  CalendarCheck,
  FileSpreadsheet,
  IndianRupee,
  CreditCard,
  X,
  Sparkles,
  BookOpen,
  UserCheck,
  Award,
  Receipt,
  BarChart3,
  Bell,
  Settings,
  FileCheck2,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useEffect, useState } from 'react';

const ROLE_MENUS = {
  admin: [
    { path: '/', label: 'Dashboard', icon: LayoutDashboard, color: 'text-violet-500' },
    { path: '/students', label: 'Students', icon: Users, color: 'text-blue-500' },
    { path: '/teachers', label: 'Teachers', icon: UserCheck, color: 'text-indigo-500' },
    { path: '/classes', label: 'Classes', icon: BookOpen, color: 'text-cyan-500' },
    { path: '/attendance', label: 'Attendance', icon: CalendarCheck, color: 'text-emerald-500' },
    { path: '/examinations', label: 'Examinations', icon: Award, color: 'text-amber-500' },
    { path: '/results', label: 'Results', icon: FileSpreadsheet, color: 'text-orange-500' },
    { path: '/admin/fees', label: 'Fee Management', icon: IndianRupee, color: 'text-emerald-500' },
    { path: '/admin/fees/payments', label: 'Payment Records', icon: CreditCard, color: 'text-blue-500' },
    { path: '/admin/fees/reports', label: 'Financial Reports', icon: BarChart3, color: 'text-purple-500' },
    { path: '/notifications', label: 'Notifications', icon: Bell, color: 'text-rose-500' },
    { path: '/settings', label: 'Settings', icon: Settings, color: 'text-slate-500' },
  ],
  teacher: [
    { path: '/', label: 'Dashboard', icon: LayoutDashboard, color: 'text-violet-500' },
    { path: '/classes', label: 'My Classes', icon: BookOpen, color: 'text-cyan-500' },
    { path: '/students', label: 'Students', icon: Users, color: 'text-blue-500' },
    { path: '/attendance', label: 'Attendance', icon: CalendarCheck, color: 'text-emerald-500' },
    { path: '/examinations', label: 'Examinations', icon: Award, color: 'text-amber-500' },
    { path: '/results', label: 'Results', icon: FileSpreadsheet, color: 'text-orange-500' },
    { path: '/notifications', label: 'Notifications', icon: Bell, color: 'text-rose-500' },
  ],
  parent: [
    { path: '/portal', label: 'Dashboard', icon: LayoutDashboard, color: 'text-emerald-500' },
    { path: '/portal/children', label: 'My Children', icon: Users, color: 'text-blue-500' },
    { path: '/portal/attendance', label: 'Attendance', icon: CalendarCheck, color: 'text-teal-500' },
    { path: '/portal/results', label: 'Academic Results', icon: FileSpreadsheet, color: 'text-amber-500' },
    { path: '/fees', label: 'Fees & Payments', icon: IndianRupee, color: 'text-emerald-600' },
    { path: '/fees/history', label: 'Payment History', icon: CreditCard, color: 'text-indigo-500' },
    { path: '/fees/receipts', label: 'Receipts', icon: Receipt, color: 'text-violet-500' },
    { path: '/notifications', label: 'Notifications', icon: Bell, color: 'text-rose-500' },
  ],
  student: [
    { path: '/portal', label: 'Dashboard', icon: LayoutDashboard, color: 'text-emerald-500' },
    { path: '/portal/profile', label: 'My Profile', icon: User, color: 'text-blue-500' },
    { path: '/portal/attendance', label: 'Attendance', icon: CalendarCheck, color: 'text-teal-500' },
    { path: '/portal/results', label: 'Results', icon: FileCheck2, color: 'text-amber-500' },
    { path: '/fees', label: 'Fees & Payments', icon: IndianRupee, color: 'text-emerald-600' },
    { path: '/fees/history', label: 'Payment History', icon: CreditCard, color: 'text-indigo-500' },
    { path: '/fees/receipts', label: 'Receipts', icon: Receipt, color: 'text-violet-500' },
    { path: '/notifications', label: 'Notifications', icon: Bell, color: 'text-rose-500' },
  ],
};

const Sidebar = ({ isOpen, onClose }) => {
  const [isLargeScreen, setIsLargeScreen] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const handler = (e) => setIsLargeScreen(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const { user } = useAuth();
  const roleKey = user?.role && ROLE_MENUS[user.role] ? user.role : 'admin';
  const filteredItems = ROLE_MENUS[roleKey];

  return (
    <>
      <AnimatePresence>
        {isOpen && !isLargeScreen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm"
            onClick={onClose}
          />
        )}
      </AnimatePresence>

      {isLargeScreen ? (
        <aside className="flex w-64 shrink-0 flex-col border-r bg-background/70 backdrop-blur-xl border-border/60 transition-colors duration-300">
          <SidebarContent filteredItems={filteredItems} onClose={onClose} user={user} />
        </aside>
      ) : (
        <AnimatePresence>
          {isOpen && (
            <motion.aside
              key="mobile-sidebar"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              className="fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r bg-background/80 backdrop-blur-2xl border-border/60 transition-colors duration-300"
            >
              <SidebarContent filteredItems={filteredItems} onClose={onClose} user={user} />
            </motion.aside>
          )}
        </AnimatePresence>
      )}
    </>
  );
};

const SidebarContent = ({ filteredItems, onClose, user }) => {
  const isFamilyPortal = ['parent', 'student'].includes(user?.role);

  return (
    <>
      {/* Preserved Application Identity */}
      <div className="flex h-16 items-center justify-between px-5 border-b border-border/50">
        <div className="flex items-center gap-3">
          <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-violet shadow-glow-sm">
            <GraduationCap size={18} className="text-white" />
            <div className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[hsl(var(--sidebar-bg))]" />
          </div>
          <div>
            <span className="font-display font-bold text-lg leading-none gradient-text block">StuManSys</span>
            <span className="text-[10px] text-muted-foreground font-medium">
              {isFamilyPortal ? 'Parent & Student Portal' : 'Admin & Teacher Portal'}
            </span>
          </div>
        </div>

        <button
          className="rounded-lg p-1.5 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors lg:hidden"
          onClick={onClose}
          aria-label="Close sidebar"
        >
          <X size={16} />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-0.5">
        <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60">
          {isFamilyPortal ? 'Family Portal' : 'Administration'}
        </p>

        {filteredItems.map(({ path, label, icon: Icon, color }) => (
          <NavLink
            key={path}
            to={path}
            end={path === '/' || path === '/portal' || path === '/admin/fees' || path === '/fees'}
            onClick={() => {
              if (window.innerWidth < 1024) onClose();
            }}
          >
            {({ isActive }) => (
              <div
                className={`group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {isActive && (
                  <div
                    className="absolute left-0 w-0.5 h-6 bg-primary rounded-r-full"
                    style={{ marginLeft: '-0.75rem' }}
                  />
                )}
                <div
                  className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                    isActive ? 'bg-primary/15' : 'bg-muted/60 group-hover:bg-muted'
                  }`}
                >
                  <Icon size={15} className={isActive ? 'text-primary' : color} />
                </div>
                <span className="flex-1 truncate">{label}</span>
              </div>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Footer user card */}
      <div className="p-3 border-t border-border/50">
        <div className="flex items-center gap-3 p-3 rounded-xl bg-muted/40 border border-border/50">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-violet text-white font-bold text-sm">
            {user?.name?.charAt(0)?.toUpperCase() || 'U'}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">{user?.name}</p>
            <p className="text-xs text-muted-foreground capitalize flex items-center gap-1">
              <Sparkles size={9} className="text-violet-400" />
              {user?.role} {user?.isDemo ? '· Demo' : ''}
            </p>
          </div>
        </div>
      </div>
    </>
  );
};

export default Sidebar;
