import { BrowserRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { useTheme } from "./hooks/useTheme.js";
import { ThemeProvider } from "./context/ThemeContext.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";
import { SyncProvider } from "./context/SyncContext.jsx";
import ScrollToTop from "./components/layout/ScrollToTop.jsx";
import AppRoutes from "./AppRoutes.jsx";

function ThemedToaster() {
  const { isDark } = useTheme();
  return <Toaster theme={isDark ? "dark" : "light"} position="top-right" />;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SyncProvider>
          <BrowserRouter>
            <ScrollToTop />
            <AppRoutes />
            <ThemedToaster />
          </BrowserRouter>
        </SyncProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
