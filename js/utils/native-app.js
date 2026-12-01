/**
 * native-app.js -- what the page tells TrollMap's Android app once it has loaded (2026-11-30).
 *
 * Personal use only, not for distribution or resale; not for navigation.
 *
 * The app watches the weather for him in the background ("weather is the biggest... lake wind advisories, strong
 * storms, wind advisory, things like that"), off the same two Worker routes the rest of the app uses: the trip watches
 * the planner arms (`/alerts/watches`) and the hazards at a place (`/hazards`). It needs the Worker's address and the
 * token the page already sends on every sync, and they come from here so they live in one place. In Chrome there is
 * no app and this does nothing.
 */
import { CF_WORKER_URL } from '../core/state.js';
import { SYNC_TOKEN } from './worker-auth.js';

export function tellNativeApp(w = typeof window !== 'undefined' ? window : null) {
  const N = w && w.TrollMapNative;
  if (!N || typeof N.setWatchConfig !== 'function') return false;
  try { N.setWatchConfig(JSON.stringify({ worker: CF_WORKER_URL, token: SYNC_TOKEN })); return true; } catch { return false; }
}
