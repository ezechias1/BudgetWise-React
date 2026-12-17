import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { JUNIOR_PAUSED_NOTE } from '@/lib/features';

/**
 * Shown at every /junior address while JUNIOR_ENABLED is false. Nothing about
 * kids' accounts is deleted; turning the switch back on restores the pages.
 */
export default function JuniorPausedPage() {
  const { user, signOut } = useAuth();
  return (
    <main className="pilot-paused">
      <div className="chart-card pilot-panel">
        <h1>BudgetWise Junior is taking a short break</h1>
        <p className="pilot-lead">{JUNIOR_PAUSED_NOTE}</p>
        <div className="pilot-actions">
          {user ? (
            <button type="button" className="btn-primary" onClick={() => void signOut()}>
              Sign out
            </button>
          ) : (
            <Link to="/" className="btn-primary">
              Go to BudgetWise
            </Link>
          )}
        </div>
      </div>
    </main>
  );
}
