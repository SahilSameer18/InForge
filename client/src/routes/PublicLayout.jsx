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
      <Navbar />
      <main className="flex-1 w-full">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

export default PublicLayout;
