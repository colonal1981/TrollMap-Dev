/**
 * Cloud Sync — auto-push on save, auto-pull on load.
 *
 * Architecture:
 *   - Push: per-item POST with `lastModified` timestamp
 *   - Pull: delta-by-timestamp against a server-provided list
 *   - Conflict resolution: last-write-wins (newer `lastModified` wins)
 *   - Deletes: tombstones — server stores `{...meta, deleted: true}`
 *     and client removes the local record when it sees one
 *   - Offline: failed pushes go into a `pending_sync` IndexedDB queue;
 *     drained on the next successful online sync
 *
 * Worker endpoints expected:
 *   POST /sync/item/{type}/{id}    { ...data, lastModified }
 *   GET  /sync/list-updates        { items: [{ key, lastModified, deleted? }] }
 *   GET  /sync/item/{type}/{id}    { ...data }   (for fetching a single item)
 *   POST /sync/batch-pull          (future) { keys: [...] } -> { items: {...} }
 *
 * Drop this file at `js/modules/cloud-sync.js` and add `import
 * './modules/cloud-sync.js';` to `js/main.js`. The push + pull fire
 * automatically — no other wiring needed.
 */

import { state, CF_WORKER_URL } from '../core/state.js';
import { get as dbGet, put as dbPut, getAll as dbGetAll, isReady as dbIsReady, tryPut, tryDel } from '../utils/db.js';
import { SYNC_TOKEN } from '../utils/worker-auth.js';
import { mergeJournals, isCatch } from '../utils/journal-merge.js';
import { sinceParam, nextHighWater, SINCE_MARGIN_MS } from '../utils/sync-since.js';

// The token lives in utils/worker-auth.js. It was spelled out here AND, differently, in
// plan-builder.js -- `trollmap-sync-9a8b7c6d5e`, which the worker rejected on every call.
// One spelling, one file.

// Map item type → IndexedDB store name. Don't pluralize by string
// manipulation — `'catch' + 's' = 'catchs'` is wrong.
// D1 refuses a value over 1 MB with SQLITE_TOOBIG. Held a little under it so the row's own
// columns and the JSON envelope have somewhere to live.
const MAX_SYNC_BYTES = 900 * 1024;

const STORE_BY_TYPE = {
  plan: 'plans',
  spread: 'spreads',
  catch: 'journal',
  // chart: 'charts',  // charts live in R2 — excluded from D1 sync
  layer: 'layers',
  // A report Ryan pasted (pasted-reports.js). Kept in `settings` under its own key, so it needed
  // no new store and no version bump; never in the backfill list below, which walks whole stores.
  report: 'settings',
  // His labelled Garmin marks (garmin-marks.js, item 40): one record each in `settings`, the same
  // way as a pasted report, so no new store and no version bump.
  mark: 'settings',
  // What is on the boat (on-the-boat-ui.js, 11/30): the trays and the rods, one record in `settings`, so what he sets
  // on the PC the night before is what the phone's plan reads.
  boat: 'settings',
  // Where he turns his sweeps on a water from a landing (turn-spots.js, 12/1): one record a spot in `settings`.
  turn: 'settings',
  // What a trip's sonar showed (12/18): sent by the PC (Scripts/trip_reader.py), never by a page, one record a trip in
  // `settings`, read by the "Your sonar" card and the plan on that water (trip-summary.js).
  trip: 'settings',
  // What the satellites last saw of a lake's water (12/29): sent by the PC's evening run (Scripts/satellite_water.py), never
  // by a page, one record a lake in `settings` keyed satellite_<slug>, read by the plan and the conditions card
  // (satellite-water.js).
  satellite: 'settings',
};

// ONLY WHAT CHANGED (12/19): see js/utils/sync-since.js for why every load used to pull every record.
export { sinceParam, nextHighWater, SINCE_MARGIN_MS };

const statusEl = () => document.getElementById('syncStatus');

/**
 * Update the on-screen sync status pill. Auto-clears after 4s.
 * @param {string} msg
 * @param {boolean} [isError]
 */
function setStatus(msg, isError = false) {
  const el = statusEl();
  if (!el) return;
  el.textContent = msg;
  el.style.color = isError ? 'var(--bad)' : 'var(--accent2)';
  setTimeout(() => {
    if (el.textContent === msg) el.textContent = '';
  }, 4000);
}

/**
 * Drain the pending-sync queue. Called after a successful online sync.
 * Each entry is { type, id, payload, attempts }.
 */
const MAX_SYNC_ATTEMPTS = 10;

async function drainPendingQueue() {
  if (!dbIsReady()) return;
  let queue = [];
  try {
    const rec = await dbGet('settings', 'pending_sync');
    queue = rec?.queue || [];
  } catch (err) {
    // An unreadable queue is treated as an empty one, which is the only thing that keeps sync
    // moving -- but it also means anything already queued is about to be forgotten. Say so.
    console.warn('[cloud-sync] could not read the pending queue, treating it as empty:', err);
  }
  if (!queue.length) return;

  console.log(`☁️ Draining ${queue.length} queued sync items…`);
  const remaining = [];
  for (const item of queue) {
    // A ROW THAT CANNOT FIT WILL NOT FIT LATER EITHER, so it is dropped rather than retried.
    //
    // The catch journal sat in this queue at 10,819.5 KB and was replayed on EVERY page load,
    // taking a 500 from D1 each time -- `string or blob too big: SQLITE_TOOBIG`. reportSyncFailure
    // reads a 500 as "the server failing", which is right in general and wrong for this: the
    // server is working perfectly and refusing something it can never accept. Retrying it forever
    // is how one oversize record becomes a permanent error and hides every real failure behind it.
    // Nothing is lost -- the journal is intact in IndexedDB; it just stops pretending it will send.
    if (!item.deleted) {
      const size = JSON.stringify(item.payload || {}).length;
      if (size > MAX_SYNC_BYTES) {
        console.error(`[cloud-sync] dropping queued ${item.type}/${item.id}: `
          + `${Math.round(size / 1024)} KB exceeds the ${Math.round(MAX_SYNC_BYTES / 1024)} KB `
          + `row cap. It is still on this device; it will never reach the cloud in this shape.`);
        continue;
      }
    }
    try {
      // A queued DELETE is a tombstone, not a push -- sending it as a POST would RESURRECT
      // the record it is supposed to bury.
      const r = item.deleted
        ? await fetch(`${CF_WORKER_URL}/sync/item/${item.type}/${encodeURIComponent(item.id)}`, {
            method: 'DELETE',
            headers: { 'X-Sync-Token': SYNC_TOKEN },
          })
        : await fetch(`${CF_WORKER_URL}/sync/item/${item.type}/${encodeURIComponent(item.id)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Sync-Token': SYNC_TOKEN },
            body: JSON.stringify({ ...item.payload, lastModified: new Date().toISOString() }),
          });
      if (!r.ok) {
        await reportSyncFailure(r, item.type, item.id, 'drain');
        keepOrGiveUp(item, remaining);
      }
    } catch (err) {
      console.warn(`[cloud-sync] ${item.type}/${item.id} could not be sent:`, err && err.message);
      keepOrGiveUp(item, remaining);
    }
  }
  // If this write is lost the queue reverts to its pre-drain contents on the next load and
  // every item already pushed is pushed again.
  await tryPut('settings', { key: 'pending_sync', queue: remaining }, 'pending sync queue');
  if (remaining.length === 0) setStatus('☁️ Queued items synced');
}

/**
 * WHY THE PUSH FAILED, IN THE WORDS OF THE THING THAT REFUSED IT.
 *
 * Every failure path here used to collapse to "queued (offline?)" with the response discarded.
 * The Worker's /sync block catches its own errors and returns `sync error: <message>` — the
 * reason has been travelling back on every one of these and being dropped at the door.
 */
async function reportSyncFailure(res, type, id, phase) {
  let why = '';
  try { why = (await res.text()).slice(0, 300); } catch (_) { /* body already consumed or empty */ }
  console.warn(`[cloud-sync] ${phase} ${type}/${id} refused: HTTP ${res.status} ${why}`);
  // 5xx is the server failing, 4xx is us sending something it will never accept. Retrying the
  // second forever is what turns one bad record into a permanent console error.
  setStatus(res.status >= 500 ? `☁️ Cloud refused ${type} (HTTP ${res.status})`
                              : `☁️ ${type} rejected (HTTP ${res.status}) — not retrying blindly`, true);
}

/**
 * Keep retrying, or give up out loud.
 *
 * THE CAP WAS SILENT. `if (item.attempts < 10) remaining.push(item)` dropped the item on the
 * tenth failure with nothing logged anywhere — a catch journal that never reached the cloud and
 * no line saying it had been abandoned. Ten quiet retries then silent data loss is worse than
 * one loud failure.
 */
function keepOrGiveUp(item, remaining) {
  item.attempts = (item.attempts || 0) + 1;
  if (item.attempts < MAX_SYNC_ATTEMPTS) { remaining.push(item); return; }
  console.error(`[cloud-sync] GIVING UP on ${item.type}/${item.id} after `
              + `${item.attempts} attempts — this item is being DROPPED and will not reach the `
              + 'cloud. It is still in local IndexedDB.');
  setStatus(`☁️ Gave up syncing ${item.type}/${item.id} — see console`, true);
}

/**
 * Queue a push -- or a tombstone -- for later (called when the live request fails).
 *
 * `deleted` rides along on the queue entry so drainPendingQueue() knows to replay this as a
 * DELETE. Without it a queued delete would be replayed as a POST and put the record back.
 */
async function queueForLater(type, id, payload, deleted = false) {
  if (!dbIsReady()) return;
  let queue = [];
  try {
    const rec = await dbGet('settings', 'pending_sync');
    queue = rec?.queue || [];
  } catch (err) {
    // An unreadable queue is treated as an empty one, which is the only thing that keeps sync
    // moving -- but it also means anything already queued is about to be forgotten. Say so.
    console.warn('[cloud-sync] could not read the pending queue, treating it as empty:', err);
  }
  // Dedupe: if same key already queued, replace it.
  queue = queue.filter((q) => !(q.type === type && q.id === id));
  queue.push({ type, id, payload, attempts: 0, deleted });
  // queueForLater() is the fallback for a failed live push. If the fallback itself fails
  // silently, the item is gone from both paths at once.
  await tryPut('settings', { key: 'pending_sync', queue }, 'pending sync queue');
}

/**
 * Push one item to the cloud. Fire-and-forget — never blocks the UI.
 * On failure, queues for retry on next successful sync.
 *
 * @param {string} type    - 'plan', 'spread', 'catch', 'chart', 'layer'
 * @param {string|number} id - unique id for the item
 * @param {object} data    - full payload to save
 */
export function pushItemOnSave(type, id, data) {
  if (!type || id == null) return;

  // Charts live in R2 via the capture pipeline — never sync to D1
  // Also skip any chart-related sync that the worker does not implement
  if (type === 'chart' || type === 'charts') return;

  const payload = { ...data, lastModified: new Date().toISOString() };

  // A ROW THAT CANNOT FIT IS NOT AN OFFLINE ROW, and queueing it retries the same

  // refusal on every page load forever. D1 caps a value at 1 MB; this is measured

  // before the round trip so the reason names the payload and its size instead of

  // arriving as SQLITE_TOOBIG from three layers down. The catch journal spent months

  // failing at 10,819.5 KB with the answer sitting unread in a 500.

  const body = JSON.stringify(payload);

  if (body.length > MAX_SYNC_BYTES) {

    const kb = Math.round(body.length / 1024);

    console.error(`[cloud-sync] ${type}/${id} is ${kb} KB and the cloud caps a row at `

      + `${Math.round(MAX_SYNC_BYTES / 1024)} KB. NOT queued -- a row that cannot fit `

      + `will not fit later either. Nothing was lost locally.`);

    setStatus(`☁️ Too big to sync (${kb} KB)`, true);

    return;

  }

  fetch(`${CF_WORKER_URL}/sync/item/${type}/${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Sync-Token': SYNC_TOKEN },
    body: body,
  })
    .then((r) => {
      if (r.ok) {
        setStatus('☁️ Saved to cloud');
        drainPendingQueue().catch((_) => {});
      } else {
        // A SERVER THAT ANSWERED IS NOT AN OFFLINE SERVER, and it already said what went wrong.
        // This branch used to print "Save queued (offline?)" for a 500 and throw the body away,
        // so `/sync/item/catch/catches` has been failing on every load with the reason sitting
        // unread in the response. The Worker returns `{ error: "sync error: ..." }`; read it.
        reportSyncFailure(r, type, id, 'push');
        queueForLater(type, id, data);
      }
    })
    .catch((err) => {
      // Suppress noisy errors for chart sync (worker does not have /sync routes yet)
      if (type !== 'chart' && type !== 'charts') {
        console.warn(`Cloud push for ${type}/${id} failed:`, err);
        setStatus('☁️ Save queued (offline?)', true);
      }
      queueForLater(type, id, data);
    });
}

/**
 * Pull updates from the cloud. Compares each server item's
 * `lastModified` against our local timestamp; fetches any newer
 * items; merges into IndexedDB; dispatches a `trollmap:data-synced`
 * event so tabs can refresh without a page reload.
 */
export async function pullUpdatesOnLoad() {
  console.log('🔄 Checking cloud for updates…');
  setStatus('Checking cloud…');

  try {
    // 0 means "fetch everything" on first run.
    const localRec = await dbGet('settings', 'lastSyncTimestamp');
    const localLastSync = localRec?.value || 0;

    // 1. Ask server for the list of updates since our timestamp -- as the text the rows carry (see sinceParam()).
    const since = sinceParam(localLastSync);
    const listUrl = since
      ? `${CF_WORKER_URL}/sync/list-updates?since=${encodeURIComponent(since)}`
      : `${CF_WORKER_URL}/sync/list-updates`;
    const res = await fetch(listUrl, {
      headers: { 'X-Sync-Token': SYNC_TOKEN },
      cache: 'no-store',
    });
    if (!res.ok) {
      console.warn('Cloud list-updates returned', res.status);
      setStatus('Cloud unavailable', true);
      return;
    }
    const { items: serverItems = [] } = await res.json();
    if (!serverItems.length) {
      console.log('👍 Local data is up to date.');
      setStatus('Up to date');
      // Still drain queue in case we had pending writes
      await drainPendingQueue();
      return;
    }

    console.log(`⬇️ ${serverItems.length} update(s) from cloud.`);
    setStatus(`Pulling ${serverItems.length} update(s)…`);

    // In ms, as stored. An item this pull could not take (a failed fetch, a type this page does not know) holds the
    // mark back to just before it, so the next load asks again. See nextHighWater().
    let latestTimestamp = typeof localLastSync === 'number' ? localLastSync : (Date.parse(localLastSync) || 0);
    let oldestMissed = Infinity;
    let merged = [];

    // 2. Fetch each newer item (in the future, the server should
    //    expose /sync/batch-pull so this is one round-trip).
    for (const meta of serverItems) {
      try {
        const itemRes = await fetch(`${CF_WORKER_URL}/sync/item/${meta.key}`, {
          headers: { 'X-Sync-Token': SYNC_TOKEN },
        });
        if (!itemRes.ok) { oldestMissed = Math.min(oldestMissed, Date.parse(meta.lastModified) || 0); continue; }
        const data = await itemRes.json();

        const [type, ...idParts] = meta.key.split('/');
        const id = idParts.join('/'); // re-join in case id contains slashes
        const store = STORE_BY_TYPE[type];
        if (!store) {
          console.warn(`Unknown sync type: ${type}`);
          oldestMissed = Math.min(oldestMissed, Date.parse(meta.lastModified) || 0);
          continue;
        }

        // Tombstone: server says this item was deleted.
        if (data?.deleted === true) {
          await tryDel(store, id, `tombstone for ${type} "${id}"`);
          merged.push({ type, id, deleted: true });
        } else {
          // Strip sync metadata before saving to local store
          const { lastModified, deleted, ...local } = data;
          const record = { ...local, key: id, lastModified, _syncedAt: Date.now() };
          // For plans/spreads the id IS the name; for charts it's the name;
          // for journal "catches" the id is row.id. Pick what fits the store.
          if (store === 'journal') {
            // THE JOURNAL IS ONE RECORD, and this used to push it into itself. catch-journal.js
            // sends the whole journal as `catch/catches`; this looked for a catch keyed 'catches',
            // found none, and appended the record as one more catch -- 504 blank rows in Ryan's
            // journal by 2026-10-03. Then it added only what this device lacked and overwrote
            // nothing, so a fish renamed on one device stayed renamed only there (2026-10-09). Now
            // the copy changed later wins, a fish deleted elsewhere goes, and a fish neither side
            // changed stays as it is here. Any other journal record (the review queue) is not a catch
            // and is left alone. See journal-merge.js.
            if (id === 'catches' || isCatch(local)) {
              const cur = await dbGet('journal', 'catches');
              const m = mergeJournals(cur, local);
              await dbPut('journal', { name: 'catches', data: m.catches, removed: m.removed });
              if (state.CATCHES) state.CATCHES = m.catches;
              if (m.added || m.replaced || m.gone) {
                console.log(`[cloud-sync] journal from the cloud: ${m.added} fish added, ${m.replaced} changed `
                  + `elsewhere taken, ${m.gone} deleted elsewhere removed.`);
              }
            } else {
              console.log(`[cloud-sync] journal record "${id}" pulled and not merged: it is not a catch.`);
            }
          } else if (store === 'charts') {
            // charts is one record '__all__' with array
            const cur = await dbGet('charts', '__all__');
            const arr = cur?.charts || [];
            const idx = arr.findIndex((c) => c.name === id);
            const arr2 = [...arr];
            if (idx >= 0) arr2[idx] = { ...arr2[idx], ...local };
            else arr2.push(local);
            await dbPut('charts', { name: '__all__', charts: arr2, savedAt: new Date().toISOString() });
          } else {
            // plans, spreads, layers — keyed by id/name
            // For plans: check if a record with same name already exists locally
            // to avoid duplicates when the cloud key differs from local auto-increment id
            if (store === 'plans' && local.meta?.name) {
              const existing = await dbGetAll('plans').catch(() => []);
              const match = existing.find(p => (p.meta?.name || p.name) === local.meta.name);
              if (match) {
                // Update existing record in place rather than creating a new one
                await dbPut(store, { ...match, ...local, _syncedAt: Date.now() });
              } else {
                await dbPut(store, record);
              }
            } else {
              await dbPut(store, record);
            }
          }
          merged.push({ type, id, deleted: false });
        }

        const ms = Date.parse(meta.lastModified);
        if (Number.isFinite(ms) && ms > latestTimestamp) latestTimestamp = ms;
      } catch (err) {
        console.warn(`Failed to pull ${meta.key}:`, err);
        oldestMissed = Math.min(oldestMissed, Date.parse(meta.lastModified) || 0);
      }
    }

    // 3. Update our high-water mark.
    await dbPut('settings', {
      key: 'lastSyncTimestamp',
      value: nextHighWater(latestTimestamp, oldestMissed),
    });

    // 4. Drain any pending offline writes from earlier.
    await drainPendingQueue();

    // 5. Notify the rest of the app so panels can refresh.
    window.dispatchEvent(new CustomEvent('trollmap:data-synced', {
      detail: { merged },
    }));

    setStatus(`✅ Synced ${merged.length} item(s)`);
  } catch (err) {
    console.warn('Cloud pull failed:', err);
    setStatus('Pull failed', true);
  }
}

/**
 * Backfill — push every existing local record up to the cloud.
 * Useful for first-time setup when you have lots of local data
 * that needs to migrate to D1.
 */
export async function pushAllLocalToCloud() {
  if (!dbIsReady()) return;
  const stores = ['plans', 'spreads', 'journal', 'layers']; // charts live in R2, not D1
  let count = 0;
  for (const store of stores) {
    try {
      const all = await dbGetAll(store);
      for (const rec of all) {
        const id = rec.key ?? rec.name ?? rec.id ?? 'unknown';
        const type = Object.entries(STORE_BY_TYPE).find(([, v]) => v === store)?.[0];
        if (!type) continue;
        pushItemOnSave(type, String(id), rec);
        count++;
      }
    } catch (err) {
      console.warn(`Backfill ${store} failed:`, err);
    }
  }
  console.log(`☁️ Queued ${count} items for cloud upload.`);
}

/**
 * Tombstone one item in the cloud, so a delete on this device propagates to the others.
 *
 * WHY THIS EXISTS. The module docstring has always promised tombstones, but there was no
 * function to send one -- so plan-builder.js hand-rolled its own DELETE, and it sent
 * `X-Sync-Token: trollmap-sync-9a8b7c6d5e`, a literal that appears nowhere else in the app.
 * The worker's isAuthorized() is a strict `got === want` against SYNC_TOKEN, so that request
 * came back 401 every time, and the call site swallowed it with `.catch(() => {})`.
 *
 * The failure was invisible and self-repairing in the worst way: the plan vanished from the
 * library, the server never learned it was deleted, and pullUpdatesOnLoad() restored it on
 * the next page load. Deleting a plan looked like it worked until you reloaded.
 *
 * Ryan confirmed 2026-08-02 that `trollmap2026` is the correct token. It lives in exactly one
 * place in this file and nothing outside this module should ever spell it out again.
 *
 * @param {string} type      - 'plan', 'spread', 'catch', 'layer'
 * @param {string|number} id - the SAME id the item was pushed under
 */
export function deleteItemOnDelete(type, id) {
  if (!type || id == null || id === '') return;
  if (type === 'chart' || type === 'charts') return;   // charts live in R2, never in D1

  fetch(`${CF_WORKER_URL}/sync/item/${type}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'X-Sync-Token': SYNC_TOKEN },
  })
    .then((r) => {
      if (r.ok) {
        setStatus('☁️ Delete synced');
        drainPendingQueue().catch((_) => {});
      } else {
        console.warn(`Cloud tombstone for ${type}/${id} returned ${r.status}`);
        setStatus('☁️ Delete queued (offline?)', true);
        queueForLater(type, id, null, true);
      }
    })
    .catch((err) => {
      console.warn(`Cloud tombstone for ${type}/${id} failed:`, err);
      setStatus('☁️ Delete queued (offline?)', true);
      queueForLater(type, id, null, true);
    });
}

// Convenience for old monolithic code paths that call window.pushItemOnSave
window.pushItemOnSave = pushItemOnSave;
window.deleteItemOnDelete = deleteItemOnDelete;
