import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "./components/layout/Sidebar.jsx";
import Header from "./components/layout/Header.jsx";
import MobileNav from "./components/layout/MobileNav.jsx";
import ReconnectBanner from "./components/feedback/ReconnectBanner.jsx";
import { NAV_ITEMS } from "./utils/constants.js";

function getPageTitle(pathname) {
  const matched = NAV_ITEMS.find((item) => pathname.startsWith(item.path));
  return matched ? matched.label : "Clean Center";
}

export default function AppLayout() {
  const location = useLocation();
  const pageTitle = getPageTitle(location.pathname);

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)] antialiased selection:bg-[var(--accent-primary-subtle)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop Collapsible Navigation */}
      <Sidebar />

      {/* Main App Workspace */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top App Bar */}
        <Header pageTitle={pageTitle} asHeading={location.pathname.startsWith("/inbox")} />

        {/* Global Disconnected Account Alert */}
        <ReconnectBanner />

        {/* Container Query-Aware Main Viewport */}
        <main
          id="main-content"
          tabIndex={-1}
          className="@container flex-1 overflow-y-auto p-4 md:p-6 pb-20 md:pb-6 focus:outline-none"
        >
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation with Safe Area */}
      <MobileNav />
    </div>
  );
}
