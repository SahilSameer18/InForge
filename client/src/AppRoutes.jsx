import { Routes, Route, Navigate } from "react-router-dom";
import ProtectedRoute from "./routes/ProtectedRoute.jsx";
import AppLayout from "./AppLayout.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import InboxPage from "./pages/InboxPage.jsx";
import TriagePage from "./pages/TriagePage.jsx";
import HistoryPage from "./pages/HistoryPage.jsx";
import SafetyPage from "./pages/SafetyPage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";

export default function AppRoutes() {
  return (
    <Routes>
      {/* Public Route */}
      <Route path="/login" element={<LoginPage />} />

      {/* Root redirect */}
      <Route path="/" element={<Navigate to="/inbox" replace />} />

      {/* Authenticated Dashboard Shell */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/inbox" element={<InboxPage />} />
          <Route path="/triage" element={<TriagePage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/safety" element={<SafetyPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Route>

      {/* Catch-all Fallback */}
      <Route path="*" element={<Navigate to="/inbox" replace />} />
    </Routes>
  );
}
