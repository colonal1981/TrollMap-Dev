#!/usr/bin/env python3
"""arch_count.py -- his fish counted the way he counts them, by the arch (12/26-27).

Personal use only, not for distribution or resale; not for navigation.

Ryan, shown what the reader took for fish: "almost everything in that image is a fish... looks like a large school of fish",
of a school the reader's marks split badly; "the one by the ramp today i count probably 4 fish in that picture... 0072 maybe
7-8 or more"; and "the arch shape is what i use to count them". So:

  - In each ping, every bright peak down the water is one thing lit. Two arches touching are two peaks with a dip between
    (PROM), where the reader's marks saw one thick piece and called it bait or one stack.
  - The peaks are followed from ping to ping into tracks (TOL_FT, GAP_PINGS).
  - A fish is a track that comes up to a crest and goes back down (RISE_FT, after SMOOTH): one fish for each crest.
  - Not a fish: a track shorter than a whole arch (MIN_TRACK: a speck of bait), one whose box is mostly lit (FILL_MAX: a
    cloud or a column of bait), one standing on the bottom (JOINED: bait lying on a hump, grass), or two crests that are
    the same one (SAME_PINGS, SAME_FT).

It reads the reader's own scale (sonar_depths.py: the two-minute stretches, SCREEN_T's water and bottom percentiles), its
top (ZTOP) and its 2 ft over the bottom (BOTTOM_GAP_FT). EVERY NUMBER HERE IS MINE, tuned 12/26-27 on the pictures he
judged (scratch `_scratch\\sonar_1226\\cal.py`, `cal2.py`, `grid.py`; `HIS_STRIPER_RULE_ON_MOULTRIE_2026-12-26.md`):

  by the ramp 12/26 4:19 PM: 4 (his "about 4"); 0072: 7 (his "7-8 or more"); the 11/8 school at 2:26: 39 ("almost
  everything is fish"); the faint arches beside the bait on the hump 12/26 12:11: 7, none on the bait; his "this is bait i
  think" cloud 12/21 3:21 PM: 4 of 42 candidates; the bubble column 12/26 3:22 PM: 0.

It counts every fish, not stripers: what kind of fish an arch is, the sonar cannot say.
"""
import numpy as np

import sonar_depths as S

T_FISH = 0.18        # lit enough to follow: under the reader's SCREEN_T, for the faint arches he circled (12/27)
PROM = 0.10          # a peak: the dip to its neighbour at least this far below the lower of the two
TOL_FT = 0.5         # a peak carries a track on if within this of its last depth
GAP_PINGS = 1        # a track lives through this many pings with no peak
SMOOTH = 3           # pings a track is smoothed over before its crests are looked for
RISE_FT = 0.25       # a crest: the track this much deeper on each side of it (one side at a track's end)
MIN_TRACK = 12       # a whole arch, in pings
FILL_MAX = 0.8       # a track's box this full is a cloud or a column
JOINED = 0.5         # standing on the bottom: half or more of the water under it, down to the bottom line, lit
SAME_PINGS, SAME_FT = 3, 0.4
PAD_S = 6.0          # each two-minute stretch is read with this much either side, so an arch on its edge is whole


def peaks(col, lo, hi, T):
    """The peaks in one ping between cells lo and hi: [(cell, height, the end of its lit piece)]."""
    v = col[lo:hi]
    if v.size < 3:
        return []
    vs = np.convolve(v, np.ones(3) / 3, mode='same')
    c = np.nonzero((vs[1:-1] >= vs[:-2]) & (vs[1:-1] > vs[2:]) & (vs[1:-1] >= T))[0] + 1
    if not c.size:
        return []
    took = []
    for k in c[np.argsort(-vs[c])]:
        if all(vs[min(k, j):max(k, j) + 1].min() <= min(vs[k], vs[j]) - PROM for j in took):
            took.append(int(k))
    out = []
    for k in sorted(took):
        e = k
        while e < v.size and v[e] >= T:
            e += 1
        out.append((lo + k, float(vs[k]), lo + e))
    return out


def tracks(Sc, Z, D, T=T_FISH):
    """The peaks followed through the pings: [{'p': pings, 'c': cells, 'z': ft, 'h': heights, 'joined': share}]."""
    dz = float(Z[1] - Z[0])
    tol = TOL_FT / dz
    lo = int(np.searchsorted(Z, S.ZTOP))
    Dn = np.nan_to_num(D)
    bz = np.searchsorted(Z, Dn)
    floor = np.searchsorted(Z, Dn - S.BOTTOM_GAP_FT)
    joined = lambda i, e: float(np.mean(Sc[i, e:bz[i]] >= T)) if bz[i] > e else 1.0
    done, live = [], []
    for i in range(Sc.shape[0]):
        pk = peaks(Sc[i], lo, int(floor[i]), T) if np.isfinite(D[i]) and D[i] > 2 else []
        cand = sorted((abs(c - tr['c'][-1]), ti, k) for ti, tr in enumerate(live)
                      for k, (c, h, e) in enumerate(pk) if abs(c - tr['c'][-1]) <= tol)
        tk, used = {}, set()
        for _, ti, k in cand:
            if ti not in tk and k not in used:
                tk[ti] = k
                used.add(k)
        keep = []
        for ti, tr in enumerate(live):
            if ti in tk:
                c, h, e = pk[tk[ti]]
                tr['p'].append(i); tr['c'].append(c); tr['h'].append(h); tr['j'].append(joined(i, e))
                keep.append(tr)
            elif i - tr['p'][-1] <= GAP_PINGS:
                keep.append(tr)
            else:
                done.append(tr)
        for k, (c, h, e) in enumerate(pk):
            if k not in used:
                keep.append({'p': [i], 'c': [c], 'h': [h], 'j': [joined(i, e)]})
        live = keep
    done += live
    for tr in done:
        tr['joined'] = float(np.median(tr['j']))
        tr['z'] = [float(Z[c]) for c in tr['c']]
    return done


def crests(tr, rise_ft=RISE_FT):
    """[(ping, depth ft)]: where a track comes up to a crest and goes back down."""
    z = np.array(tr['z'])
    n = len(z)
    if n < 3:
        return []
    h = SMOOTH // 2
    sm = np.convolve(np.r_[[z[0]] * h, z, [z[-1]] * h], np.ones(2 * h + 1) / (2 * h + 1), mode='valid')
    out, i = [], 0
    while i < n:
        if (i == 0 or sm[i] <= sm[i - 1]) and (i == n - 1 or sm[i] <= sm[i + 1]):
            l = i
            while l > 0 and sm[l - 1] >= sm[l]:
                l -= 1
            r = i
            while r < n - 1 and sm[r + 1] >= sm[r]:
                r += 1
            lr, rr = sm[l] - sm[i], sm[r] - sm[i]
            if (lr >= rise_ft and rr >= rise_ft) or (l == 0 and rr >= rise_ft) or (r == n - 1 and lr >= rise_ft):
                out.append((tr['p'][i], float(z[i])))
                i = r
        i += 1
    return out


def fish(Sc, Z, D):
    """The fish in a picture on the screen's scale: [(ping, depth ft)], one for each crest."""
    out = []
    for tr in tracks(Sc, Z, D):
        if len(tr['p']) < MIN_TRACK or tr['joined'] >= JOINED:
            continue
        p0, p1 = tr['p'][0], tr['p'][-1]
        c0, c1 = max(min(tr['c']) - 3, 0), max(tr['c']) + 4
        if float(np.mean(Sc[p0:p1 + 1, c0:c1] >= T_FISH)) >= FILL_MAX:
            continue
        for p, z in crests(tr):
            if any(abs(p - q) <= SAME_PINGS and abs(z - y) <= SAME_FT for q, y in out):
                continue
            out.append((p, z))
    return out


def scale(E, D, Z, m):
    """The screen's scale for pings `m` (sonar_depths.screen_marks()'s own): (lo, hi), or None where it cannot be read."""
    dep = D[m]
    good = np.isfinite(dep) & (dep > 2)
    if good.sum() < 50:
        return None
    Sv = np.power(10.0, E[m].astype(np.float32))
    Zc, Dd = Z[None, :], dep[:, None]
    fin = np.isfinite(Sv)
    wat = Sv[fin & good[:, None] & (Zc > 1.5) & (Zc < Dd - 0.7)]
    bot = Sv[fin & good[:, None] & (Zc > Dd - 0.3) & (Zc < Dd + 1.0)]
    if wat.size < 500 or bot.size < 100:
        return None
    return float(np.percentile(wat, 95)), float(np.percentile(bot, 99))


def in_recording(Z, E, D, tsec):
    """Every fish in a recording: [(ping, depth ft)], read two minutes at a time on the reader's scale."""
    tsec = np.asarray(tsec, float)
    win = np.floor((tsec - tsec[0]) / S.WIN_S).astype(int)
    out = []
    for k in np.unique(win):
        m = np.nonzero(win == k)[0]
        sc = scale(E, D, Z, m)
        if sc is None:
            continue
        lo, hi = sc
        a = int(np.searchsorted(tsec, tsec[m[0]] - PAD_S))
        b = int(np.searchsorted(tsec, tsec[m[-1]] + PAD_S, side='right'))
        Sc = np.clip((np.nan_to_num(np.power(10.0, E[a:b].astype(np.float32))) - lo) / max(hi - lo, 1.0), 0, 1)
        for p, z in fish(Sc, Z, D[a:b]):
            if m[0] <= a + p <= m[-1]:
                out.append((a + p, z))
    return out
