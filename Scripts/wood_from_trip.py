#!/usr/bin/env python3
"""wood_from_trip.py -- what stood up off the bottom under the boat on a trip, picked on the PC, pictured for a read.

Personal use only, not for distribution or resale; not for navigation.

Ryan, 12/18: "we need to automate the sonar review for fish, and structure", and of the uses listed, "i think all of
those sound very useful". This is next step 4, wood, from TrollMap's own recordings (they carry the 2D CHIRP and the
ClearVu the card does, ping for ping). It is the 11/1-11/3 method, unchanged, run by itself on each trip:

  1. FIND, on the 2D CHIRP under the boat (_scratch/cv_api_kit/det/stage_h.py): each ping's highest strong echo joined
     to the bottom (0.75 of the bottom's own return, gaps under 0.5 ft), 0.8 ft or more up.
  2. KEEP ONLY WHAT IS CLEAR (clear_chirp.py): a run of 3 or more such pings, 12 m or less along the boat's way (a
     tree, not a stretch of thick bottom), with the bottom flat round it (under 1 ft of change 3 s either side: not the
     shallow side of a drop), at 1 mph or more. A fish just over the bottom passes all of this too; that is what the read
     is for. The same thing seen on two passes (within 5 m, mine) is one candidate with two looks.
  3. PICTURE each: 20 s of CHIRP beside 20 s of ClearVu, his screen's colours (cvlook.py), feet down on the axis.
  4. THE READ. Claude reads each picture through the Worker's /claude/look, the fish photos' route, on his API credit
     (11/1: 29 of 34 right on wood or not, tops within 1 ft on 18 of 20). Finding and picturing send nothing; --read
     sends (his "sure", 12/19: the credit is free and resets each month), pictures with ClearVu only. Read wood goes
     into registry\\wood\\ and the plan only then.

THE CARD'S RECORDINGS TOO (12/19): a trip with no TrollMap recordings is read off its .RSD files, the 17 trips from 9/26
to 12/5. The CHIRP is found in two passes, a file at a time; the ClearVu is the card's fourth channel when he had it on
the screen (10/31 on), and the September and October trips before it are pictured with the CHIRP alone.

WRITES <trip>\\wood\\candidates.json, <trip>\\wood\\img\\wNN.jpg, prompt.txt (and the kit's ask_claude.py) beside
them; --read writes answers.json.

    python scripts\\wood_from_trip.py F:\\TrollMapPipeline\\18Dec26_Trip
    python scripts\\wood_from_trip.py F:\\TrollMapPipeline\\30Nov26_Trip --read --dry
    python scripts\\wood_from_trip.py F:\\TrollMapPipeline\\30Nov26_Trip --read [--first]
"""
import glob, json, os, re, shutil, sys
from collections import Counter, defaultdict

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sonar_depths as S
import trip_reader as T

STAND_FT, GAP_FT, LEVEL = 0.8, 0.5, 0.75       # stage_h.py's
RUN_MAX_M, FLAT_FT, FLAT_S, MIN_PINGS = 12.0, 1.0, 3.0, 3   # clear_chirp.py's
MIN_MPH = 1.0                                   # stage1.py's P['min_mph']
SAME_M = 5.0                                    # mine: one thing seen on two passes
HALF_S = 10.0                                   # the pictures' 20 s (cv_api_test)
# PICTURES ONLY NEAR A BITE OR A SNAG (12/21). The Moultrie day drew a picture of every one of hundreds of things that
# stood up over 30-50 ft, about 10 s each, and held its card back for most of an hour; nothing used them. Asked: pictures
# only near snags and bites, or none: his "snags and bites works for me". The find still counts them all.
NEAR_M = 100.0                                  # mine: the lures trail 30-40 m and a snag is marked late
KIT = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__)))), '_scratch', 'cv_api_kit')


def standing(Z, E, D):
    """Per ping: how far the echo joined to the bottom stands up (ft), 0 where nothing does."""
    dz = float(Z[1] - Z[0])
    out = np.zeros(len(D))
    lin = np.power(10.0, E.astype(np.float32))
    for i, h in enumerate(D):
        if not np.isfinite(h) or h < 2.0:
            continue
        kb = int(h / dz)
        if kb + 3 > lin.shape[1]:
            continue
        bb = lin[i, max(kb - 2, 0):kb + 3]
        bb = bb[np.isfinite(bb)]
        if not bb.size:
            continue
        strong = lin[i] > LEVEL * np.median(bb)
        k, top, gap = kb - 3, None, 0
        while k > int(1.5 / dz):
            if strong[k]:
                top, gap = k, 0
            else:
                gap += 1
                if gap > int(GAP_FT / dz):
                    break
            k -= 1
        if top is not None:
            out[i] = max(0.0, h - Z[top])
    return out


def find(t, lat, lon, D, stand, mph):
    """The clear runs: [(t mid, lat, lon, bottom ft, height ft, run m)]."""
    x, y = S.metres(lat, lon, float(np.nanmedian(lat)))
    on = (stand >= STAND_FT) & (mph >= MIN_MPH)
    idx = np.nonzero(on)[0]
    if not idx.size:
        return []
    runs = np.split(idx, np.nonzero(np.diff(t[idx]) > 1.0)[0] + 1)
    out = []
    for r in runs:
        if len(r) < MIN_PINGS:
            continue
        k0, k1 = r[0], r[-1]
        length = float(np.sum(np.hypot(np.diff(x[k0:k1 + 1]), np.diff(y[k0:k1 + 1]))))
        before = (t > t[k0] - FLAT_S) & (t < t[k0])
        after = (t > t[k1]) & (t < t[k1] + FLAT_S)
        Db, Da = D[before], D[after]
        # THE BOTTOM ON BOTH SIDES, not one. 12/19, Second Mill: a run right after 3 s with no bottom at all (a plume
        # with the bottom gone under it, as when the boat turns or backs) passed on the far side alone. Both sides must
        # show the bottom on 8 pings in 10 (mine).
        if (length > RUN_MAX_M or not Db.size or not Da.size or np.isfinite(Db).mean() < 0.8
                or np.isfinite(Da).mean() < 0.8):
            continue
        Dw = np.r_[Db[np.isfinite(Db)], Da[np.isfinite(Da)]]
        if np.ptp(Dw) >= FLAT_FT:
            continue
        mid = r[len(r) // 2]
        out.append((float(t[mid]), float(lat[mid]), float(lon[mid]), float(np.median(D[r])),
                    float(np.percentile(stand[r], 90)), length))
    return out


def merge(found):
    """One thing seen on more than one pass is one candidate, with its looks counted; the tallest look kept."""
    out = []
    for f in sorted(found, key=lambda f: -f[4]):
        for c in out:
            x, y = S.metres(np.array([c['lat'], f[1]]), np.array([c['lon'], f[2]]), c['lat'])
            if np.hypot(x[1] - x[0], y[1] - y[0]) < SAME_M and abs(f[0] - c['looks'][-1]) > 30:
                c['looks'].append(f[0])
                break
        else:
            out.append({'t': f[0], 'lat': round(f[1], 6), 'lon': round(f[2], 6), 'bottom_ft': round(f[3], 1),
                        'height_ft': round(f[4], 1), 'top_ft': round(f[3] - f[4], 1), 'run_m': round(f[5], 1),
                        'looks': [f[0]]})
    out.sort(key=lambda c: c['t'])
    for i, c in enumerate(out):
        c['no'] = i + 1
        c['looks'] = len(c['looks'])
    return out


def strip(t, Z, E, D, tc):
    """20 s round tc on the screen's scale (cvlook.scale): rows = feet, one column per ping. None if not covered."""
    m = (t >= tc - HALF_S) & (t <= tc + HALF_S)
    if m.sum() < 20:
        return None
    zmax = float(np.nanmax(D[m])) + 3.0
    rows = Z <= zmax
    lin = np.nan_to_num(np.power(10.0, E[m][:, rows].astype(np.float32)))
    Zr = Z[rows][:, None]
    Dd = D[m][None, :]
    St = lin.T
    wat = St[(Zr > 1.5) & (Zr < Dd - 0.7)]
    bot = St[(Zr > Dd - 0.3) & (Zr < Dd + 1.0)]
    lo = np.percentile(wat, 95) if wat.size > 50 else np.percentile(St, 60)
    hi = np.percentile(bot, 99) if bot.size > 50 else np.percentile(St, 99.5)
    img = np.clip((St - lo) / max(hi - lo, 1), 0, 1)
    # ON A TIME AXIS, NOT A PING AXIS: a Wi-Fi recording can miss columns, and drawn ping by ping a gap moves everything
    # after it (12/19: the first pictures put a thing found at 0 s at -5 s). Each eighth of a second takes the nearest
    # ping within a quarter second, else stays blank.
    dt = t[m] - tc
    grid = np.arange(-HALF_S, HALF_S, 0.125)
    k = np.clip(np.searchsorted(dt, grid), 1, len(dt) - 1)
    k = np.where(np.abs(dt[k - 1] - grid) < np.abs(dt[k] - grid), k - 1, k)
    out = img[:, k]
    out[:, np.abs(dt[k] - grid) > 0.25] = 0
    return out, grid, Z[rows]


def picture(path, chirp, cv, title):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.colors import LinearSegmentedColormap
    # His screen's palettes (cvlook.py, read off his 10/31 screen photo).
    cv_map = LinearSegmentedColormap.from_list('garmin_cv', [
        (0.00, '#04070d'), (0.12, '#0a2550'), (0.35, '#1a6fcc'), (0.55, '#4fa9ec'),
        (0.68, '#cfc3a4'), (0.82, '#e6a24c'), (1.00, '#f27a18')])
    ch_map = LinearSegmentedColormap.from_list('garmin_chirp', [
        (0.00, '#f3f6f8'), (0.10, '#b9d0f0'), (0.28, '#2f4fd6'), (0.45, '#7a2cb5'),
        (0.60, '#d8263c'), (0.75, '#f0901c'), (0.88, '#f5df1e'), (1.00, '#f7ea24')])
    fig, axs = plt.subplots(1, 2 if cv else 1, figsize=(10 if cv else 5.5, 4.2), squeeze=False)
    for ax, s, cmap, name in ((axs[0, 0], chirp, ch_map, '2D CHIRP'),) + (((axs[0, 1], cv, cv_map, 'ClearVu'),) if cv else ()):
        img, dt, zz = s
        ax.imshow(img, aspect='auto', cmap=cmap, vmin=0, vmax=1, extent=[dt[0], dt[-1], zz[-1], zz[0]])
        ax.set_xlabel('seconds'); ax.set_ylabel('feet down'); ax.set_title(name, fontsize=9)
    fig.suptitle(title, fontsize=9)
    fig.tight_layout()
    fig.savefig(path, dpi=90, pil_kwargs={'quality': 85})
    plt.close(fig)


def boat_mph(t, log, lat):
    """The boat's speed at each ping, mph, off the track (5-fix running mean)."""
    lx, ly = S.metres(log[:, 1], log[:, 2], float(np.nanmedian(lat)))
    cum = np.r_[0, np.cumsum(np.hypot(np.diff(lx), np.diff(ly)))]
    mph = np.r_[np.nan, np.diff(cum) / np.maximum(np.diff(log[:, 0]), 1e-6)] * 2.23694
    return np.interp(t, log[:, 0], np.convolve(np.nan_to_num(mph), np.ones(5) / 5, mode='same'))


def _varint(b, i):
    v = s = 0
    while True:
        c = b[i]
        i += 1
        v |= (c & 0x7f) << s
        s += 7
        if c < 0x80:
            return v, i


def _fields(b, i):
    n, i = _varint(b, i)
    f = {}
    for _ in range(n):
        key, i = _varint(b, i)
        fn, ln = key >> 3, key & 7
        if ln == 7:
            ln, i = _varint(b, i)
        f[fn] = (i, ln)
        i += ln
    return f, i


def _zz(v):
    return (v >> 1) ^ -(v & 1)


def rsd_clearvu(path, off_ms, windows):
    """THE CARD'S CLEARVU (12/19), read by its fields as rsd_cv.py read it for the 10/31 test (Oppmann's RSD layout):
    beam 4 in each record's body, kept by the card only while ClearVu is on his screen (10/31 on; 9/26-10/26 have the
    CHIRP and the side beams alone). Its record time is the CHIRP's clock (31 Oct: 98/213/320 ms on the CHIRP, 103/217/324
    on ClearVu), so the CHIRP's offset `off_ms` places it. Its 2,048 samples start where its fields end: decode()'s fixed
    offset is the CHIRP's and is 23 bytes short here (the first pictures' ClearVu was noise, 12/19). Only pings inside
    `windows` [(t0, t1)] are read. -> (t, Z, E, D) on a 0.1 ft axis, or None."""
    import mmap, struct
    MAGIC = 0xB7E9DA86
    meta = []                                     # (time ms, samples offset, samples, first ft, span ft, depth ft)
    with open(path, 'rb') as fh:
        b = mmap.mmap(fh.fileno(), 0, access=mmap.ACCESS_READ)
        try:
            i, end = 0x5000, len(b)
            while i < end - 64:
                try:
                    hdr, j = _fields(b, i)
                    if struct.unpack_from('<I', b, hdr[0][0])[0] != MAGIC:
                        break
                    j += 4
                    size = struct.unpack_from('<H', b, hdr[4][0])[0]
                    tms = struct.unpack_from('<I', b, hdr[5][0])[0]
                    if size:
                        body, k = _fields(b, j)
                        if 12 in body and _varint(b, body[12][0])[0] == 4 and 7 in body and 4 in body and 1 in body:
                            n = struct.unpack_from('<I', b, body[7][0])[0]
                            span = _zz(_varint(b, body[4][0])[0]) / 1000.0 * 3.28084
                            first = _zz(_varint(b, body[3][0])[0]) / 1000.0 * 3.28084 if 3 in body else 0.0
                            dep = _zz(_varint(b, body[1][0])[0]) / 1000.0 * 3.28084
                            if 0 < n <= 8192 and k + 2 * n <= end and span > first:
                                meta.append((tms, k, n, first, span, dep))
                except (IndexError, KeyError, struct.error):
                    break
                i = j + size + 12
            if len(meta) < 200:
                return None
            a = np.array([m[0] for m in meta], dtype=float)
            clk, _ = S.fix_clock(a)
            t = (clk + off_ms) / 1000.0
            keep = np.zeros(len(t), bool)
            for t0, t1 in windows:
                keep |= (t >= t0) & (t <= t1)
            idx = np.nonzero(keep & np.isfinite(t))[0]
            if len(idx) < 20:
                return None
            zmax = max(meta[x][4] for x in idx)
            Z = np.arange(0.05, zmax, 0.1)
            E = np.zeros((len(idx), len(Z)), np.float32)
            D = np.empty(len(idx))
            for r, x in enumerate(idx):
                tms, k, n, first, span, dep = meta[x]
                s = np.frombuffer(b, dtype='<u2', count=n, offset=k).astype(np.float32)
                ft = first + (np.arange(n) + 0.5) * (span - first) / n
                E[r] = np.log10(np.maximum(np.interp(Z, ft, s, right=0.0), 1.0))
                D[r] = dep if dep > 0 else np.nan
            E[:, Z < 1.0] = 0.0                   # the transmit band at the top: drawn as a bright bar, not water
        finally:
            b.close()
    return t[idx], Z, E, D


def rsd_find(folder, rsds, say):
    """The card's recordings, pass 1: what stood up, on the CHIRP, one file at a time (a day's columns together would
    not fit). [(t, lat, lon, bottom, height, run m)] and each file's time span."""
    class A:
        t_from = t_to = None
    found, spans = [], []
    for rec in T.rsd_recordings(folder, rsds, A, say):
        d, t = rec['d'], rec['t']
        Z, E, _ = S.column(d)
        found += find(t, rec['lat'], rec['lon'], d['D'], standing(Z, E, d['D']), boat_mph(t, rec['log'], rec['lat']))
        spans.append((rec['name'], float(t[0]), float(t[-1])))
        del Z, E
    return found, spans


def rsd_pictures(folder, rsds, cands, out_dir, say):
    """Pass 2: each file again, picturing the candidates in its time, CHIRP beside the ClearVu when the card has it."""
    class A:
        t_from = t_to = None
    paths = {os.path.basename(p): p for p in rsds}
    left = {c['no']: c for c in cands}
    for rec in T.rsd_recordings(folder, rsds, A, lambda s: None):
        d, t = rec['d'], rec['t']
        here = [c for c in left.values() if t[0] + HALF_S <= c['t'] <= t[-1] - HALF_S]
        if not here:
            continue
        Z, E, _ = S.column(d)
        cv = None
        path = paths.get(rec['name'])
        if path:
            try:
                off = float(np.nanmedian(t * 1000.0 - d['clock']))   # the card's one clock: the CHIRP's offset holds
                cv = rsd_clearvu(path, off, [(c['t'] - HALF_S - 1, c['t'] + HALF_S + 1) for c in here])
            except Exception as e:
                say(f'{rec["name"]}: ClearVu not read ({type(e).__name__}); CHIRP alone')
        for c in here:
            ch = strip(t, Z, E, d['D'], c['t'])
            if ch is None:
                continue
            cvs = strip(cv[0], cv[1], cv[2], cv[3], c['t']) if cv else None
            name = f'w{c["no"]:02d}'
            picture(os.path.join(out_dir, 'img', name + '.jpg'), ch, cvs,
                    f'{name}: something {c["height_ft"]:g} ft up off a {c["bottom_ft"]:g} ft bottom at 0 s')
            c['picture'] = f'img\\{name}.jpg'
            c['clearvu'] = bool(cvs)
            left.pop(c['no'], None)
        del Z, E, cv


def near_of(cands, near):
    """The candidates within NEAR_M of a bite or a snag, each marked with the nearest one ('near': 'snag 12:37, 41 m').
    near: [{'lat', 'lon', 'why'}]; None pictures them all (a run by hand)."""
    if near is None:
        return list(cands)
    pts = [p for p in near if p.get('lat') is not None and p.get('lon') is not None]
    out = []
    for c in cands:
        best = None
        for p in pts:
            x, y = S.metres(np.array([c['lat'], p['lat']]), np.array([c['lon'], p['lon']]), c['lat'])
            d = float(np.hypot(x[1] - x[0], y[1] - y[0]))
            if d <= NEAR_M and (best is None or d < best[1]):
                best = (str(p.get('why') or ''), d)
        if best:
            c['near'] = f'{best[0]}, {best[1]:.0f} m'
            out.append(c)
    return out


def run(folder, say=print, near=None):
    """Find, keep and picture the trip's candidates. Returns {'candidates': n, 'answered': n} or None (no recordings).
    TrollMap's own recordings when the trip has them, else the card's (12/19: the 17 trips before 12/18).
    near: the day's bites and snags [{'lat', 'lon', 'why'}]; only candidates within NEAR_M of one are pictured
    (the trip reader passes them; None, a run by hand, pictures every one)."""
    bins = sorted(glob.glob(os.path.join(folder, 'sonar', 'echomap_cols_*.bin')))
    rsds = [] if bins else sorted(glob.glob(os.path.join(folder, '**', '*.RSD'), recursive=True))
    if not bins and not rsds:
        return None

    class A:
        t_from = t_to = None
    out_dir = os.path.join(folder, 'wood')
    found, beams = [], []
    if rsds:
        found, _ = rsd_find(folder, rsds, lambda s: None)
    for rec in T.bin_recordings(folder, bins, A, lambda s: None) if bins else ():
        d, t, lat, lon, log = rec['d'], rec['t'], rec['lat'], rec['lon'], rec['log']
        Z, E, _ = S.column(d)
        mph = boat_mph(t, log, lat)
        found += find(t, lat, lon, d['D'], standing(Z, E, d['D']), mph)
        # ClearVu from the same recording: the shown 800 kHz channel (12/18's status: 3 at 760-920 kHz; the side beams
        # 2 and 5 are 440-490 kHz with 2,048 samples a column).
        raw, chans, fixes, cols = T.read_bin(os.path.join(folder, 'sonar', rec['name']))
        cvch = [c for c, v, lo, hi in chans if v == 0 and hi > 600000 and c != rec['ch']]
        cv = None
        if cvch:
            for c in cvch:
                try:
                    dc = T.decode_wifi(raw, cols, c)
                except Exception:
                    continue
                if np.isfinite(dc['D']).sum() > 200 and np.nanmedian(dc['R']) < 400:
                    off = np.nanmedian(t * 1000.0 - d['clock'])
                    cv = ((dc['clock'] + off) / 1000.0, dc)
                    break
        del raw
        beams.append((t, Z, E, d['D'], cv))
    cands = merge(found)
    if os.path.isdir(os.path.join(out_dir, 'img')):
        for old in glob.glob(os.path.join(out_dir, 'img', 'w*.jpg')):
            os.remove(old)
    os.makedirs(os.path.join(out_dir, 'img'), exist_ok=True)
    want = near_of(cands, near)
    if rsds:
        rsd_pictures(folder, rsds, want, out_dir, say)
    for c in want if not rsds else ():
        for t, Z, E, D, cv in beams:
            ch = strip(t, Z, E, D, c['t'])
            if ch is None:
                continue
            cvs = None
            if cv:
                tcv, dc = cv
                Zc, Ec, _ = S.column(dc)
                cvs = strip(tcv, Zc, Ec, dc['D'], c['t'])
            name = f'w{c["no"]:02d}'
            picture(os.path.join(out_dir, 'img', name + '.jpg'), ch, cvs,
                    f'{name}: something {c["height_ft"]:g} ft up off a {c["bottom_ft"]:g} ft bottom at 0 s')
            c['picture'] = f'img\\{name}.jpg'
            c['clearvu'] = bool(cvs)
            break
    with open(os.path.join(out_dir, 'candidates.json'), 'w', encoding='utf-8') as fh:
        json.dump({'trip': os.path.basename(folder), 'rule': {'stand_ft': STAND_FT, 'run_max_m': RUN_MAX_M,
                   'flat_ft': FLAT_FT, 'min_mph': MIN_MPH, 'same_m': SAME_M}, 'candidates': cands}, fh, indent=1)
    # The read's words, kept beside the pictures (read() uses prompt_text() itself).
    text = prompt_text()
    if text:
        with open(os.path.join(out_dir, 'prompt.txt'), 'w', encoding='utf-8') as fh:
            fh.write(text)
    ans = os.path.join(out_dir, 'answers.json')
    answered = 0
    if os.path.exists(ans):
        with open(ans, encoding='utf-8') as fh:
            answered = len(json.load(fh))
    pics = sum(1 for c in cands if c.get('picture'))
    say(f'Wood: {len(cands)} things stood up off the bottom under the boat ({pics} pictured'
        + (f', the ones within {NEAR_M:g} m of a bite or a snag' if near is not None else '')
        + f', {sum(1 for c in cands if c.get("clearvu"))} with ClearVu), in {out_dir}. Wood or fish is the read: '
        f'python scripts\\wood_from_trip.py "{folder}" --read --dry first.')
    return {'candidates': len(cands), 'pictured': pics, 'answered': answered,
            'clearvu': sum(1 for c in cands if c.get('clearvu')),
            **({'near_m': NEAR_M} if near is not None else {})}


GRASS_KIND = '- "grass": weeds or grass growing up off the bed: a soft, ragged layer or many clumps along a stretch of bed'
GRASS_HOW = ('- Grass and weeds draw on both views as a soft, ragged layer on the bed, often many short tufts in a row; wood '
             'is one shape with a clear top.')


def prompt_text():
    """The 11/1 test's words (the kit's prompt.txt), made to fit any water, and GRASS (12/19, mine): the card trips
    from 11/8 on include water with grass to 20 ft, and with no word for it a tuft standing 2 ft would come back as
    wood and put wood in a plan that is not there. Grass is not wood: it never reaches registry\\wood\\."""
    src = os.path.join(KIT, 'prompt.txt')
    if not os.path.exists(src):
        return None
    with open(src, encoding='utf-8') as fh:
        text = fh.read()
    text = text.replace('recorded while trolling a slow, stained river in South Carolina',
                        'recorded while trolling a lake or river in South Carolina')
    text = text.replace('near the kayak\'s path', 'under the kayak\'s path')
    text = text.replace('is the river bed.', 'is the bed (the bottom).')
    text = text.replace('- "nothing": the bed with nothing standing on it',
                        GRASS_KIND + '\n- "nothing": the bed with nothing standing on it')
    text = text.replace('- Fish show as separate marks or arches in the water.',
                        '- Fish show as separate marks or arches in the water.\n' + GRASS_HOW)
    text = text.replace('"kind": "wood" | "low_wood" | "drop_off" | "fish" | "nothing"',
                        '"kind": "wood" | "low_wood" | "drop_off" | "fish" | "grass" | "nothing"')
    return text


def first_look(c):
    """THE ONES WORTH A READ FIRST (12/19, mine): seen on two passes (wood stays put, a fish does not), or standing 2 ft
    or more (the words' own line between wood and low wood). 878 of the 3,698 with ClearVu on the card trips."""
    return c.get('looks', 1) >= 2 or c.get('height_ft', 0) >= 2.0


def parse(text):
    """The JSON object in an answer, fences or not (the kit's ask_claude.py)."""
    s = re.sub(r'^```(?:json)?\s*|\s*```$', '', (text or '').strip())
    m = re.search(r'\{.*\}', s, re.S)
    try:
        return json.loads(m.group(0)) if m else None
    except ValueError:
        return None


def read(folder, say=print, dry=False, limit=0, first=False):
    """THE READ (12/19, his "sure... just remember these are free credits"): each picture WITH ClearVu to Claude through
    the Worker's /claude/look, the fish photos' route, with the page's own address and token (trip_reader.repo_values(),
    as the trip summaries are sent). A picture of the CHIRP alone is not sent: the words tell wood from a fish or a
    drop-off by the ClearVu (11/1). Answers go to <trip>\\wood\\answers.json as they come, each with the candidate's
    time, so a re-found trip never takes an old answer; a second run asks only what is missing. Stops on a refused
    token, a spent credit, no key, or three failures in a row. `first`: only first_look()'s (two passes, or 2 ft up).
    Returns {'asked', 'answered', 'left', 'stopped'}."""
    import base64, time, urllib.error, urllib.request
    out_dir = os.path.join(folder, 'wood')
    cj = os.path.join(out_dir, 'candidates.json')
    if not os.path.exists(cj):
        return None
    with open(cj, encoding='utf-8') as fh:
        cands = json.load(fh)['candidates']
    prompt = prompt_text()
    if prompt is None:
        with open(os.path.join(out_dir, 'prompt.txt'), encoding='utf-8') as fh:
            prompt = fh.read()
    ans_path = os.path.join(out_dir, 'answers.json')
    done = {}
    if os.path.exists(ans_path):
        with open(ans_path, encoding='utf-8') as fh:
            done = json.load(fh)

    def current(c):
        a = done.get(f'w{c["no"]:02d}')
        return a if a and a.get('parsed') and abs(float(a.get('t', -1e9)) - c['t']) < 1 else None
    want = [c for c in cands if c.get('picture') and c.get('clearvu') and (not first or first_look(c))]
    todo = [c for c in want if not current(c)]
    if limit:
        todo = todo[:limit]
    if dry:
        return {'asked': 0, 'answered': len(want) - len([c for c in want if not current(c)]), 'left': len(todo),
                'stopped': 'dry run'}
    url, token = T.repo_values()
    if not url or not token:
        return {'asked': 0, 'answered': 0, 'left': len(todo), 'stopped': "the page's address or token not found"}
    asked, fails, stopped = 0, 0, None
    for c in todo:
        name = f'w{c["no"]:02d}'
        with open(os.path.join(out_dir, c['picture']), 'rb') as fh:
            data = base64.b64encode(fh.read()).decode()
        body = json.dumps({'prompt': prompt, 'images': [{'data': data}]}).encode('utf-8')
        req = urllib.request.Request(url.rstrip('/') + '/claude/look', data=body, method='POST', headers={
            'Content-Type': 'application/json', 'X-Sync-Token': token, 'User-Agent': 'TrollMap-trip-reader/1'})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                status, d = r.status, json.loads(r.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            try:
                status, d = e.code, json.loads(e.read().decode('utf-8'))
            except ValueError:
                status, d = e.code, {'error': f'HTTP {e.code}'}
        except (urllib.error.URLError, OSError, ValueError) as e:
            status, d = 0, {'error': f'{type(e).__name__}'}
        asked += 1
        if status == 401:
            stopped = 'the Worker refused the token (401)'
            break
        if status != 200:
            if d.get('creditOut') or d.get('noKey'):
                stopped = 'the API credit is spent' if d.get('creditOut') else 'the Worker has no API key'
                break
            say(f'  {name}: {status} {d.get("error")}')
            fails += 1
            if fails >= 3:
                stopped = 'three failures in a row'
                break
            continue
        fails = 0
        a = parse(d.get('text'))
        tm = d.get('_trollmap') or {}
        done[name] = {'t': c['t'], 'text': d.get('text'), 'parsed': a, 'model': tm.get('model'),
                      'seconds': tm.get('seconds')}
        with open(ans_path, 'w', encoding='utf-8') as fh:
            json.dump(done, fh, indent=1)
        say(f'  {name}: {a.get("kind") if a else "no JSON"}  top {a.get("top_ft") if a else "-"}  '
            f'bottom {a.get("bottom_ft") if a else "-"}  ({tm.get("seconds")} s)')
        time.sleep(0.5)
    have = sum(1 for c in want if current(c))
    return {'asked': asked, 'answered': have, 'left': len(want) - have, 'stopped': stopped}


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    folder = os.path.normpath(sys.argv[1])
    if '--read' in sys.argv:
        r = read(folder, dry='--dry' in sys.argv, first='--first' in sys.argv)
        if r is None:
            sys.exit('No candidates.json in that trip\'s wood\\: run without --read first')
        print(r)
        sys.exit(0)
    r = run(folder)
    if r is None:
        sys.exit('No recordings in that trip folder (TrollMap\'s in sonar\\, or the card\'s .RSD)')
