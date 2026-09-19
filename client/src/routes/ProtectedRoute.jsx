import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";
import { SkeletonShell } from "../components/ui/Skeleton.jsx";

export default function ProtectedRoute() {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="skeleton-pulse w-full min-h-screen">
        <SkeletonShell
          message="Verifying cryptographic session..."
          subMessage="Authenticating against encrypted token vault"
        />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
}


