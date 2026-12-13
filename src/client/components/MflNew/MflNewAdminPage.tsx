import { Link } from "react-router-dom";
import MflNewAdminPanel from "./MflNewAdminPanel";
import { useAuth } from "../../contexts/AuthContext";

const MflNewAdminPage = () => {
  const { user } = useAuth();
  return (
    <div>
      <p className="text-letterboxd-text-secondary mb-4">
        <Link to="/mfl-new" className="underline hover:no-underline">
          Back to standings
        </Link>
      </p>
      <h1 className="type-h1 text-letterboxd-text-primary mb-4">MFL admin</h1>
      {user?.role === "admin" ? (
        <MflNewAdminPanel />
      ) : (
        <p className="text-letterboxd-text-secondary">Admins only.</p>
      )}
    </div>
  );
};

export default MflNewAdminPage;
