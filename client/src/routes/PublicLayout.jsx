import { Outlet } from "react-router-dom";
import Navbar from "../components/layout/Navbar.jsx";
import Footer from "../components/layout/Footer.jsx";

/**
 * Public Layout Shell.
 * Wraps all unauthenticated and marketing pages (Landing, How It Works, Login)
 * with the public header and footer.
 */
export function PublicLayout() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] transition-colors selection:bg-[var(--accent-primary-subtle)] selection:text-[var(--accent-primary)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <Navbar />
      <main id="main-content" tabIndex={-1} className="flex-1 w-full focus:outline-none">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

export default PublicLayout;
