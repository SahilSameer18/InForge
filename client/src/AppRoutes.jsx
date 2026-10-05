import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import useDocumentTitle from "./hooks/useDocumentTitle.js";
import PublicLayout from "./routes/PublicLayout.jsx";
import ProtectedRoute from "./routes/ProtectedRoute.jsx";
import AppLayout from "./AppLayout.jsx";
import LandingPage from "./pages/LandingPage.jsx";
import HowItWorksPage from "./pages/HowItWorksPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import TermsPage from "./pages/TermsPage.jsx";
import PrivacyPage from "./pages/PrivacyPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import InboxPage from "./pages/InboxPage.jsx";
import TriagePage from "./pages/TriagePage.jsx";
import CleanCenterPage from "./pages/CleanCenterPage.jsx";
import HistoryPage from "./pages/HistoryPage.jsx";
import SafetyPage from "./pages/SafetyPage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";
import RepliesPage from "./pages/RepliesPage.jsx";

const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage.jsx"));

function AnalyticsRouteFallback() {
  return (
    <div className="max-w-6xl mx-auto space-y-6 sm:space-y-8 animate-pulse p-4" aria-busy="true">
      <div className="h-8 bg-[var(--border-subtle)] rounded-lg w-64" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="h-32 bg-[var(--border-subtle)]/40 rounded-2xl" />
        <div className="h-32 bg-[var(--border-subtle)]/40 rounded-2xl" />
        <div className="h-32 bg-[var(--border-subtle)]/40 rounded-2xl" />
        <div className="h-32 bg-[var(--border-subtle)]/40 rounded-2xl" />
      </div>
      <div className="h-80 bg-[var(--border-subtle)]/30 rounded-2xl" />
    </div>
  );
}

export default function AppRoutes() {
  useDocumentTitle();
  return (
    <Routes>
      {/* Public Marketing Zone */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/how-it-works" element={<HowItWorksPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      {/* Standalone Authentication Screen (50/50 Split Page) */}
      <Route path="/login" element={<LoginPage />} />

      {/* Authenticated Application Zone */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/inbox" element={<InboxPage />} />
          <Route path="/triage" element={<TriagePage />} />
          <Route path="/clean" element={<CleanCenterPage />} />
          <Route path="/clean-center" element={<CleanCenterPage />} />
          <Route path="/replies" element={<RepliesPage />} />
          <Route
            path="/analytics"
            element={
              <Suspense fallback={<AnalyticsRouteFallback />}>
                <AnalyticsPage />
              </Suspense>
            }
          />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/safety" element={<SafetyPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Route>
    </Routes>
  );
}


