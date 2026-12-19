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
  4. THE READ IS HIS CALL. Claude reads each picture through the Worker's /claude/look, the fish photos' route, on his
     API credit (11/1: 29 of 34 right on wood or not, tops within 1 ft on 18 of 20). Nothing here sends anything:
     ask_claude.py in <trip>\\wood\\ does, when he runs it. Read wood goes into registry\\wood\\ and the plan only then.

WRITES <trip>\\wood\\candidates.json, <trip>\\wood\\img\\wNN.jpg, and ask_claude.py + prompt.txt beside them.

    python scripts\\wood_from_trip.py F:\\TrollMapPipeline\\18Dec26_Trip
"""
import glob, json, os, shutil, sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sonar_depths as S
import trip_reader as T

STAND_FT, GAP_FT, LEVEL = 0.8, 0.5, 0.75       # stage_h.py's
RUN_MAX_M, FLAT_FT, FLAT_S, MIN_PINGS = 12.0, 1.0, 3.0, 3   # clear_chirp.py's
MIN_MPH = 1.0                                   # stage1.py's P['min_mph']
SAME_M = 5.0                                    # mine: one thing seen on two passes
HALF_S = 10.0                                   # the pictures' 20 s (cv_api_test)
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


def run(folder, say=print):
    """Find, keep and picture the trip's candidates. Returns {'candidates': n, 'answered': n} or None (no recordings)."""
    bins = sorted(glob.glob(os.path.join(folder, 'sonar', 'echomap_cols_*.bin')))
    if not bins:
        return None

    class A:
        t_from = t_to = None
    out_dir = os.path.join(folder, 'wood')
    found, beams = [], []
    for rec in T.bin_recordings(folder, bins, A, lambda s: None):
        d, t, lat, lon, log = rec['d'], rec['t'], rec['lat'], rec['lon'], rec['log']
        Z, E, _ = S.column(d)
        lx, ly = S.metres(log[:, 1], log[:, 2], float(np.nanmedian(lat)))
        cum = np.r_[0, np.cumsum(np.hypot(np.diff(lx), np.diff(ly)))]
        mph = np.r_[np.nan, np.diff(cum) / np.maximum(np.diff(log[:, 0]), 1e-6)] * 2.23694
        mph = np.interp(t, log[:, 0], np.convolve(np.nan_to_num(mph), np.ones(5) / 5, mode='same'))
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
    for c in cands:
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
    json.dump({'trip': os.path.basename(folder), 'rule': {'stand_ft': STAND_FT, 'run_max_m': RUN_MAX_M,
               'flat_ft': FLAT_FT, 'min_mph': MIN_MPH, 'same_m': SAME_M}, 'candidates': cands},
              open(os.path.join(out_dir, 'candidates.json'), 'w', encoding='utf-8'), indent=1)
    # The read, ready for him: the kit's own script and words, the words made to fit any water.
    for f in ('ask_claude.py', 'prompt.txt'):
        src = os.path.join(KIT, f)
        if os.path.exists(src):
            text = open(src, encoding='utf-8').read()
            if f == 'prompt.txt':
                text = text.replace('recorded while trolling a slow, stained river in South Carolina',
                                    'recorded while trolling a lake or river in South Carolina')
                text = text.replace('near the kayak\'s path', 'under the kayak\'s path')
            open(os.path.join(out_dir, f), 'w', encoding='utf-8').write(text)
    ans = os.path.join(out_dir, 'answers.json')
    answered = len(json.load(open(ans, encoding='utf-8'))) if os.path.exists(ans) else 0
    pics = sum(1 for c in cands if c.get('picture'))
    say(f'Wood: {len(cands)} things stood up off the bottom under the boat ({pics} pictured, '
        f'{sum(1 for c in cands if c.get("clearvu"))} with ClearVu), in {out_dir}. Wood or fish is the read, his call: '
        f'python "{os.path.join(out_dir, "ask_claude.py")}" --dry first.')
    return {'candidates': len(cands), 'pictured': pics, 'answered': answered}


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    r = run(os.path.normpath(sys.argv[1]))
    if r is None:
        sys.exit('No TrollMap recordings in that trip folder\'s sonar\\')
