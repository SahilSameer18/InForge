import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";

function ShellSkeletonLoader() {
  return (
    <div
      className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex"
      aria-busy="true"
      aria-live="polite"
    >
      {/* Sidebar Skeleton (desktop) */}
      <div className="hidden md:flex flex-col w-64 border-r border-[var(--border-subtle)] p-4 space-y-6">
        <div className="h-8 w-32 skeleton-pulse rounded" />
        <div className="space-y-3 pt-4">
          <div className="h-10 w-full skeleton-pulse rounded" />
          <div className="h-10 w-full skeleton-pulse rounded" />
          <div className="h-10 w-full skeleton-pulse rounded" />
          <div className="h-10 w-full skeleton-pulse rounded" />
        </div>
      </div>

      {/* Main Skeleton */}
      <div className="flex-1 flex flex-col">
        <div className="h-16 border-b border-[var(--border-subtle)] px-6 flex items-center justify-between">
          <div className="h-6 w-40 skeleton-pulse rounded" />
          <div className="flex items-center space-x-3">
            <div className="h-8 w-8 skeleton-pulse rounded-full" />
            <div className="h-8 w-24 skeleton-pulse rounded" />
          </div>
        </div>
        <div className="flex-1 p-6 space-y-4">
          <div className="h-12 w-full skeleton-pulse rounded" />
          <div className="h-20 w-full skeleton-pulse rounded" />
          <div className="h-20 w-full skeleton-pulse rounded" />
          <div className="h-20 w-full skeleton-pulse rounded" />
        </div>
      </div>
    </div>
  );
}

export default function ProtectedRoute() {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <ShellSkeletonLoader />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
}
