import { Link } from 'react-router-dom';
import { IconArrowRight, IconTerminal } from '../components/icons';

export function NotFoundPage() {
  return (
    <section className="not-found">
      <p className="not-found__code">404</p>
      <p className="hud-label">ROUTE NOT FOUND // SIGNAL LOST</p>
      <h1 className="not-found__title">DEAD CHANNEL</h1>
      <p className="not-found__copy">
        The requested path has no transmission. Return to the echo or inspect the archive.
      </p>
      <div className="not-found__actions">
        <Link className="btn btn--primary" to="/">
          <IconTerminal /> RETURN TO ECHO
        </Link>
        <Link className="btn btn--ghost" to="/archive">
          ARCHIVE <IconArrowRight />
        </Link>
      </div>
    </section>
  );
}
