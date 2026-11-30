import { NavLink, Outlet } from 'react-router-dom';
import { useState } from 'react';
import {
  LayoutDashboard,
  FolderOpen,
  Upload,
  Database,
  Box,
  Activity,
  Cog,
  Wrench,
  GitCompare,
  Sparkles,
  BarChart3,
  FlaskConical,
  Download,
  Settings,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
} from 'lucide-react';
import { useHealth } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';

const NAV_GROUPS = [
  {
    title: 'Workspace',
    items: [
      { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/projects', icon: FolderOpen, label: 'Projects' },
      { to: '/import', icon: Upload, label: 'Import & Run' },
    ],
  },
  {
    title: 'Comparison',
    items: [
      { to: '/changes', icon: Sparkles, label: '2D Change Comparison' },
      { to: '/explorer', icon: Database, label: 'Data Explorer' },
      { to: '/studio3d', icon: Box, label: '3D Studio' },
      { to: '/compare', icon: GitCompare, label: 'Compare 2D' },
    ],
  },
  {
    title: 'Diagnostics',
    items: [
      { to: '/quality', icon: Activity, label: 'Quality Analyzer' },
      { to: '/processing', icon: Cog, label: 'Processing Studio' },
      { to: '/repairs', icon: Wrench, label: 'Repair Inspector' },
      { to: '/features', icon: BarChart3, label: 'Feature Explorer' },
    ],
  },
  {
    title: 'Evaluation',
    items: [
      { to: '/benchmark', icon: FlaskConical, label: 'Benchmark Lab' },
      { to: '/exports', icon: Download, label: 'Export Center' },
      { to: '/settings', icon: Settings, label: 'Settings' },
    ],
  },
];

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const health = useHealth();
  const { isDark, toggleDark, activeDataset, activeRun } = useWorkspace();

  const apiHealthy = health.data?.status === 'healthy';

  const navContent = (collapsed: boolean, onNavigate?: () => void) => (
    <>
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
        {NAV_GROUPS.map(group => (
          <div key={group.title}>
            {!collapsed && (
              <div className="px-2.5 mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {group.title}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map(({ to, icon: Icon, label }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  onClick={onNavigate}
                  title={collapsed ? label : undefined}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] transition-colors ${
                      isActive
                        ? 'bg-primary-50 dark:bg-primary-950/60 text-primary-700 dark:text-primary-300 font-semibold border border-primary-200/70 dark:border-primary-900/60'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                    }`
                  }
                >
                  <Icon size={16} className="flex-shrink-0" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-200 dark:border-slate-800 p-2.5 space-y-2">
        {!collapsed && (
          <div className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className={`w-2 h-2 rounded-full ${apiHealthy ? 'bg-emerald-500' : 'bg-red-500'}`} />
              {apiHealthy ? 'API Connected' : 'API Offline'}
            </span>
            <span className="mono-num text-slate-400">v{health.data?.version ?? '0.1.0'}</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={toggleDark}
            className="btn-ghost px-2 py-1.5 text-xs flex-1 justify-start"
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
            {!collapsed && <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>}
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 dark:bg-[#0b0f17]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex flex-col flex-shrink-0 bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800 transition-all duration-150 ${
          sidebarOpen ? 'w-60' : 'w-[60px]'
        }`}
      >
        <div className="flex items-center justify-between px-3 h-13 py-3 border-b border-slate-200 dark:border-slate-800">
          {sidebarOpen && (
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-primary-600 text-white flex items-center justify-center font-bold text-xs tracking-tight flex-shrink-0">
                LF
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-sm tracking-tight text-slate-900 dark:text-slate-50 truncate">
                  LandmarkFlow
                </div>
                <div className="text-[10px] text-slate-400 truncate">ALRR Quality Studio</div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarOpen(o => !o)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
        </div>
        {navContent(!sidebarOpen)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800 flex flex-col z-10">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <span className="font-semibold text-sm text-slate-900 dark:text-slate-50">LandmarkFlow</span>
              <button type="button" onClick={() => setMobileOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X size={18} />
              </button>
            </div>
            {navContent(false, () => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Compact Top Context Strip */}
        <header className="h-12 flex-shrink-0 bg-white dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="md:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu size={18} />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              {activeDataset ? (
                <>
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[200px] sm:max-w-xs">
                    {activeDataset.name}
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="mono-num">{activeDataset.num_frames} frames</span>
                  {activeRun && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">·</span>
                      <span className="mono-num hidden sm:inline text-primary-600 dark:text-primary-400">
                        Run {activeRun.id.slice(0, 8)}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <span>No dataset selected</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
              <span className={`w-1.5 h-1.5 rounded-full ${apiHealthy ? 'bg-emerald-500' : 'bg-red-500'}`} />
              {apiHealthy ? 'Engine Ready' : 'Disconnected'}
            </span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          <div className="max-w-[1440px] mx-auto px-4 py-5 sm:px-6 lg:px-7">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
