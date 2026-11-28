import { NavLink, Outlet } from 'react-router-dom';
import { useState, useEffect } from 'react';
import {
  LayoutDashboard, FolderOpen, Upload, Database, Box,
  Activity, Cog, Wrench, GitCompare, BarChart3,
  FlaskConical, Download, Settings, Sun, Moon, Menu, X,
} from 'lucide-react';

const NAV = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/projects', icon: FolderOpen, label: 'Projects' },
  { to: '/import', icon: Upload, label: 'Import' },
  { to: '/explorer', icon: Database, label: 'Data Explorer' },
  { to: '/studio3d', icon: Box, label: '3D Studio' },
  { to: '/quality', icon: Activity, label: 'Quality' },
  { to: '/processing', icon: Cog, label: 'Processing' },
  { to: '/repairs', icon: Wrench, label: 'Repairs' },
  { to: '/compare', icon: GitCompare, label: 'Compare' },
  { to: '/features', icon: BarChart3, label: 'Features' },
  { to: '/benchmark', icon: FlaskConical, label: 'Benchmark' },
  { to: '/exports', icon: Download, label: 'Exports' },
  { to: '/settings', icon: Settings, label: 'Settings' },
];

export default function Layout() {
  const [dark, setDark] = useState(() => {
    const stored = localStorage.getItem('lf-dark');
    return stored ? stored === 'true' : true;
  });
  const [sidebarOpen, setSidebarOpen] = useState(true);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('lf-dark', String(dark));
  }, [dark]);

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Sidebar */}
      <aside
        className={`${sidebarOpen ? 'w-56' : 'w-16'} flex-shrink-0 bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 flex flex-col transition-all duration-200`}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-4 h-14 border-b border-gray-200 dark:border-gray-700">
          <button onClick={() => setSidebarOpen(o => !o)} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700">
            {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          {sidebarOpen && <span className="font-bold text-primary-600 text-sm tracking-wide">LandmarkFlow</span>}
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-2 space-y-0.5 px-2">
          {NAV.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400 font-medium'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700/50'
                }`
              }
            >
              <Icon size={18} />
              {sidebarOpen && <span>{label}</span>}
            </NavLink>
          ))}
        </nav>

        {/* Footer */}
        <div className="border-t border-gray-200 dark:border-gray-700 p-3 flex items-center justify-between">
          <button onClick={() => setDark(d => !d)} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          {sidebarOpen && <span className="text-xs text-gray-400">v0.1.0</span>}
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 overflow-y-auto bg-gray-50 dark:bg-gray-900">
        <div className="max-w-7xl mx-auto p-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
