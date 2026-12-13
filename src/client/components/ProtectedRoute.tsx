import React, { useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import NotFound from "./NotFound";
import Spinner from "./Spinner";

interface ProtectedRouteProps {
  children: React.ReactNode;
  /** Non-admins get "Page not found"; the page never mounts. The server's authorizeAdmin is the real gate. */
  adminOnly?: boolean;
}

const ProtectedRoute = ({ children, adminOnly = false }: ProtectedRouteProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { token, user, loading } = useAuth();

  useEffect(() => {
    if (!token) {
      // Stash the target so login can bounce the user back here.
      localStorage.setItem("redirectAfterLogin", location.pathname);
      // replace: true avoids a history entry that would cause back-button loops.
      navigate("/login", { replace: true });
    }
  }, [token, navigate, location.pathname]);

  if (!token) return null;
  if (adminOnly) {
    if (loading) return <Spinner />;
    if (user?.role !== "admin") return <NotFound />;
  }
  return <>{children}</>;
};

export default ProtectedRoute;
