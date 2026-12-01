import { useEffect, useState } from 'react';
import { readRoute, routeHash } from '../services/workspaceNavigation';
export default function useWorkspaceNavigation(role, demoEnabled) {
  const current = () => readRoute(typeof window === 'undefined' ? '' : window.location.hash, role, demoEnabled);
  const [route, setRoute] = useState(current);
  useEffect(() => {
    const sync = () => {
      if (new URLSearchParams(window.location.hash.slice(1)).has('invite')) return;
      const next = current(); setRoute(next);
      if (window.location.hash !== routeHash(next)) window.history.replaceState(null, '', routeHash(next));
    };
    sync(); window.addEventListener('popstate', sync); window.addEventListener('hashchange', sync);
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener('hashchange', sync); };
  }, [role, demoEnabled]);
  const navigate = (tab, incidentId = null) => {
    const next = readRoute(routeHash({ tab, incidentId }), role, demoEnabled);
    if (window.location.hash !== routeHash(next)) window.history.pushState(null, '', routeHash(next));
    setRoute(next);
  };
  return [route, navigate];
}
