#!/usr/bin/env python3
"""trip_reader.py -- what a trip's sonar showed, read from TrollMap's own recordings, with nobody at the keyboard.

Personal use only, not for distribution or resale; not for navigation.

Ryan, 2026-12-18, once the recordings came off the phone by themselves: "so what would we need to do now to have the
app actually do all of the things that you do with a sonar recording after a fishing trip", then "start wherever you
like... i think all of those sound very useful". This is the first of them: where the fish sat, read the way
sonar_depths.py reads a card recording (every rule is that script's, imported, not copied), but from the recordings
TrollMap makes over the ECHOMAP's Wi-Fi. Those are the card's pings sample for sample (12/18, Second Mill: 474 of 475
2D pings identical, SECOND_MILL_WATER_TEST_2026-12-18.md section 7), so the same rules hold.

    python scripts\\trip_reader.py F:\\TrollMapPipeline\\18Dec26_Trip [--from 16:29 --to 17:01]

READS <trip>\\sonar\\echomap_cols_*.bin (TrollMapReceiver puts them there). The down beam is the 2D CHIRP channel,
the shown channel the recording's first status message gives 140-240 kHz. TIME AND PLACE: from 1.8 on, each recording
carries a fix record every second (the phone's clock, the sonar's clock, the ECHOMAP's position, depth and water
temperature). Older recordings have none, so the day's autopilot log in <trip>\\phone (its ECHO lines, the same fixes
at the phone's time) stands in, lined up with the recording by the bottom depth.
WRITES <trip>\\trip_summary.txt and <trip>\\trip_summary.json. Never writes to a recording.

THEN HANDS THE SUMMARY TO THE APP (12/18, next steps 1 and 2: the card the morning after, and the fish depths feeding
the next plan on that water). The JSON goes to the Worker's sync store as type `trip`, id `trip_<folder>`, the same
POST the page makes for a turn spot, with the address and token read out of the repo (js/core/state.js,
js/utils/worker-auth.js) so there is one copy of each. The page pulls it on its next load into `settings`. Sent once:
<trip>\\trip_summary.sent holds the hash of what was sent, so a summary that changes is sent again and one that has not
is not. Every run also sends any other trip folder beside this one whose summary was never sent (the PC offline, or the
Worker not taking trips yet). A recording with no time and place, or nothing at trolling speed, has nothing to send.

    python scripts\\trip_reader.py F:\\TrollMapPipeline\\18Dec26_Trip --send-only     (send what is there, read nothing)
    python scripts\\trip_reader.py F:\\TrollMapPipeline\\18Dec26_Trip --no-send       (read, keep it on the PC)
"""
import argparse, glob, hashlib, json, os, re, struct, sys
import urllib.error, urllib.parse, urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone

import numpy as np
import lz4.frame

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sonar_depths as S
import arch_count as AC

FIX_ID = 0xF0F1
COL_IDS = (0x7EB, 0x7ED)
NONE_ZZ = 4294967295        # the sonar's "no bottom", as its zigzag varint


def gv(d, i):
    v = s = 0
    while True:
        b = d[i]; i += 1; v |= (b & 0x7f) << s; s += 7
        if not b & 0x80:
            return v, i


def fields(d, i, end):
    """A Ddf struct between i and end: {field: (start, size)}."""
    n, i = gv(d, i); out = {}
    for _ in range(n):
        if i >= end:
            break
        tag, i = gv(d, i); size = tag & 7; num = tag >> 3
        if size == 7:
            size, i = gv(d, i)
        out[num] = (i, size); i += size
    return out


def var(d, f, k):
    return gv(d, f[k][0])[0] if k in f and f[k][1] else None


def zz_ft(u):
    """A depth field (zigzag varint of mm) in feet; None for 'no bottom'."""
    if u is None or u == NONE_ZZ:
        return np.nan
    mm = (u >> 1) ^ -(u & 1)
    return mm / 304.8


def status_channels(d, i, end):
    """[(channel, view 0/1/2, fmin Hz, fmax Hz)] from a status message (EchomapCore.statusChannels)."""
    out = []
    top = fields(d, i, end).get(1)
    if not top:
        return out
    cs = fields(d, top[0], top[0] + top[1]).get(0)
    if not cs:
        return out
    p, end2 = cs[0], cs[0] + cs[1]
    n, p = gv(d, p)
    for _ in range(n):
        if p >= end2:
            break
        c = [-1, -1, -1, -1]
        cnt, p = gv(d, p)
        for _ in range(cnt):
            tag, p = gv(d, p); num, size = tag >> 3, tag & 7
            if size == 7:
                size, p = gv(d, p)
            if num == 0: c[0] = gv(d, p)[0]
            elif num == 36: c[1] = gv(d, p)[0]
            elif num == 4:
                f = fields(d, p, p + size)
                if 0 in f: c[2] = gv(d, f[0][0])[0]
                if 1 in f: c[3] = gv(d, f[1][0])[0]
            p += size
        out.append(tuple(c))
    return out


def read_bin(path):
    """The recording's status channels, fix records, and every column's (channel, sonar ms, count, last, bottom, where)."""
    raw = open(path, 'rb').read()
    chans, fixes, cols = None, [], []
    i = 0
    while i + 8 <= len(raw):
        mid, hi, ln = struct.unpack_from('<HHI', raw, i)
        b, e = i + 8, i + 8 + ln
        i = e
        if e > len(raw):
            break
        if mid == 0x7D4 and chans is None:
            try: chans = status_channels(raw, b, e)
            except Exception: chans = []
        elif mid == FIX_ID and ln >= 48:
            fixes.append(struct.unpack_from('<qqdddd', raw, b))
        elif mid in COL_IDS:
            try:
                f = fields(raw, b, e)
                seq = fields(raw, f[17][0], f[17][0] + f[17][1]) if 17 in f else {}
                ch = var(raw, f, 0)
                buf = f.get(3)
                L, j = gv(raw, buf[0]) if buf else (0, 0)
                cols.append((ch, var(raw, seq, 1), var(raw, f, 7), var(raw, f, 9), var(raw, f, 10), j, L))
            except Exception:
                continue
    return raw, chans or [], fixes, cols


def down_beam(chans, cols):
    """The 2D CHIRP channel: shown, 140-240 kHz. Without a status, the varying-length channel with the lowest id."""
    two_d = [c for c, v, lo, hi in chans if v == 0 and 0 < hi <= 300000]
    if two_d:
        return two_d[0]
    counts = defaultdict(set)
    for c in cols:
        counts[c[0]].add(c[2])
    varying = sorted(ch for ch, s in counts.items() if len(s) > 1)
    return varying[-1] if varying else None


def decode_wifi(raw, cols, ch):
    """The down beam as sonar_depths.decode() gives a card's: clock (sonar ms), D and R (ft), n, cols (4:1, 600)."""
    rows, out = [], []
    for c, ms, cnt, last, bot, j, L in cols:
        if c != ch or not L or ms is None or not cnt:
            continue
        s = np.frombuffer(lz4.frame.decompress(raw[j:j + L]), dtype='<u2')
        m = (s.size // S.DS) * S.DS
        col = np.zeros(S.WIDTH, np.uint16)
        v = s[:m].reshape(-1, S.DS).mean(axis=1)[:S.WIDTH]
        col[:v.size] = v
        rows.append((ms, zz_ft(bot), zz_ft(last), 80 + 2 * s.size))
        out.append(col)
    a = np.array(rows, dtype=float)
    return {'clock': a[:, 0], 'D': a[:, 1], 'R': a[:, 2], 'n': a[:, 3], 'cols': np.stack(out)}


def log_fixes(folder, day):
    """The ECHO lines of the day's biggest autopilot log in <trip>\\phone: [(epoch ms, lat, lon, depth ft, temp F)]."""
    logs = glob.glob(os.path.join(folder, 'phone', f'trollmap_autopilot_log_{day:%Y-%m-%d}*.txt'))
    if not logs:
        return None, None
    path = max(logs, key=os.path.getsize)
    out = []
    rx = re.compile(r'^(\d\d):(\d\d):(\d\d(?:\.\d+)?) ECHO (?:depth ([\d.]+) ft )?temp ([\d.]+) F at (-?[\d.]+),(-?[\d.]+)')
    for line in open(path, encoding='utf-8', errors='replace'):
        m = rx.match(line)
        if not m:
            continue
        h, mi, s, dep, tf, la, lo = m.groups()
        local = datetime(day.year, day.month, day.day, int(h), int(mi), tzinfo=S.EASTERN) + timedelta(seconds=float(s))
        out.append((local.timestamp() * 1000, float(la), float(lo), float(dep) if dep else np.nan, float(tf)))
    return (np.array(out) if out else None), os.path.basename(path)


def line_up_by_depth(d, fx, guess_ms):
    """The phone-minus-sonar clock offset (ms) that best puts the recording's bottom on the log's, near the guess."""
    ok = np.isfinite(fx[:, 3])
    if ok.sum() < 30:
        return guess_ms, None
    tp, dp = fx[ok, 0], fx[ok, 3]
    good = np.isfinite(d['D'])
    if good.sum() < 30:
        return guess_ms, None
    sc, sd = d['clock'][good], d['D'][good]
    best = None
    for step, span, centre in ((1000, 300000, guess_ms), (100, 3000, None)):
        if centre is None and best is None:
            break
        c0 = centre if centre is not None else best[1]
        for off in np.arange(c0 - span, c0 + span + 1, step):
            want = tp - off
            inside = (want >= sc[0]) & (want <= sc[-1])
            if inside.sum() < 30:
                continue
            err = float(np.median(np.abs(np.interp(want[inside], sc, sd) - dp[inside])))
            if best is None or err < best[0]:
                best = (err, float(off))
    return (best[1], best[0]) if best else (guess_ms, None)


def in_window(t, started, a):
    """--from / --to, on the recording's own day."""
    keep = np.ones(len(t), bool)
    for hhmm, side in ((a.t_from, 1), (a.t_to, -1)):
        if hhmm:
            hh, mm = map(int, hhmm.split(':'))
            edge = started.replace(hour=hh, minute=mm, second=0).timestamp()
            keep &= (t >= edge) if side > 0 else (t <= edge)
    return keep


def bin_recordings(folder, bins, a, say):
    """TrollMap's own recordings, one at a time, with the time and place each column was made."""
    for path in bins:
        name = os.path.basename(path)
        stamp = re.search(r'(\d{8})_(\d{6})', name)
        started = datetime.strptime(stamp.group(1) + stamp.group(2), '%Y%m%d%H%M%S').replace(tzinfo=S.EASTERN)
        raw, chans, fixes, cols = read_bin(path)
        ch = down_beam(chans, cols)
        if ch is None:
            say(f'{name}: no down beam in it; skipped'); continue
        d = decode_wifi(raw, cols, ch)
        del raw
        if len(d['clock']) < 200:
            say(f'{name}: {len(d["clock"])} columns, too short; skipped'); continue
        if np.isfinite(d['D']).sum() < 200:
            say(f'{name}: the sonar never found a bottom (out of the water); skipped'); continue
        if fixes:
            fx = np.array(fixes, dtype=float)               # phone ms, sonar ms, lat, lon, depth m, temp C
            ok = fx[:, 1] > 0
            off = float(np.median(fx[ok, 0] - fx[ok, 1])) if ok.any() else None
            where = np.c_[fx[:, 0], fx[:, 2], fx[:, 3], fx[:, 4] * 3.28084, fx[:, 5] * 9 / 5 + 32]
            how = f'{len(fx):,} fix records in the recording'
            if off is None:
                say(f'{name}: fix records but no sonar time in them; skipped'); continue
        else:
            where, logname = log_fixes(folder, started.date())
            if where is None:
                say(f'{name}: no fix records (made before 1.8) and no autopilot log for {started:%Y-%m-%d} in phone\\; '
                    'no time or place, skipped'); continue
            guess = started.timestamp() * 1000 - d['clock'][0]
            off, err = line_up_by_depth(d, where, guess)
            how = f'no fix records (before 1.8); {logname}\'s ECHO lines, lined up by the bottom' + \
                  (f' (median {err:.2f} ft apart)' if err is not None else ' (not checked: too few depths)')
        t = (d['clock'] + off) / 1000.0
        keep = in_window(t, started, a)
        if keep.sum() < 200:
            say(f'{name}: under 200 columns in the window asked for; skipped'); continue
        for k in ('clock', 'D', 'R', 'n', 'cols'):
            d[k] = d[k][keep]
        t = t[keep]
        wt = where[:, 0] / 1000.0
        lat = np.interp(t, wt, where[:, 1]); lon = np.interp(t, wt, where[:, 2])
        d['lat'], d['lon'] = lat, lon
        log = where[:, :3].copy(); log[:, 0] = wt
        log = log[np.isfinite(log[:, 1]) & np.isfinite(log[:, 2])]
        inrec = (wt >= t[0]) & (wt <= t[-1])
        # 12/28: the water temperature only where the ECHOMAP had a bottom, so the transducer was in the water; at the
        # ramp out of the water it reads the air (21 Dec: 42.9 F among 53-55). Then the card path's own rule below:
        # within 5 C (9 F) of the middle reading. The plan now shows this beside the gauge (12/28, his "Sure").
        wet = inrec & np.isfinite(where[:, 4]) & np.isfinite(where[:, 3]) & (where[:, 3] > 0)
        tf = where[wet, 4]
        tp = where[wet][:, [0, 1, 2, 4]]
        if tf.size:
            near = np.abs(tf - np.median(tf)) < 9
            tf, tp = tf[near], tp[near]
        tp[:, 0] /= 1000.0
        yield {'name': name, 'ch': ch, 'd': d, 't': t, 'lat': lat, 'lon': lon, 'log': log, 'how': how,
               'temps': tf.tolist(), 'temp_pts': tp.tolist()}


def rsd_recordings(folder, rsds, a, say):
    """THE CARD'S RECORDINGS (.RSD), for a trip made before TrollMap recorded: every trip on the drive from 9/26 to
    12/5 (12/19). Read with sonar_depths.py's own decoder and clock rule, the same pings (12/18: the Wi-Fi recording is
    the card's, ping for ping). Time and speed from the unit's GPX track when the folder has one; the place from each
    ping's own position. The water temperature is in each ping, in Celsius."""
    gpx, why, glog, _ = S.pick_gpx(folder, rsds)
    say(f'Track: {os.path.basename(gpx)} ({why})' if gpx
        else f'Track: none ({why}); time from each file\'s name, speed from its own positions')
    for f in rsds:
        name = os.path.basename(f)
        t0 = S.start_of(f)
        if t0 is None:
            say(f'{name}: no start time in its name; skipped'); continue
        ch = S.down_channel(f)
        d = S.decode(f, ch)
        if len(d['clock']) < 200:
            say(f'{name}: {len(d["clock"])} pings, too short; skipped'); continue
        if np.isfinite(d['D']).sum() < 200:
            say(f'{name}: the sonar never found a bottom; skipped'); continue
        d['clock'], nbad = S.fix_clock(d['clock'])
        off, gap = S.align(d, t0, glog)
        t = t0 + off + d['clock'] / 1000.0
        keep = in_window(t, datetime.fromtimestamp(t0, S.EASTERN), a) & np.isfinite(t)
        if keep.sum() < 200:
            say(f'{name}: under 200 pings in the window asked for; skipped'); continue
        for k in ('clock', 'D', 'R', 'n', 'cols', 'lat', 'lon', 'temp'):
            d[k] = d[k][keep]
        t = t[keep]
        lat, lon = d['lat'], d['lon']
        if len(glog) > 1:
            inw = (glog[:, 0] >= t[0] - 120) & (glog[:, 0] <= t[-1] + 120)
            log = glog[inw] if inw.sum() > 1 else glog
            how = (f"the card's recording; its clock {off:+.1f} s on the unit's track"
                   + (f' (median {gap:.1f} m off it)' if gap is not None else ' (not checked)')
                   + f', {nbad} misread clocks fixed')
        else:
            first = np.unique(np.floor(t), return_index=True)[1]
            log = np.c_[t[first], lat[first], lon[first]]
            how = "the card's recording; no track, so the time is the file's name and the speed its own positions"
        okt = np.isfinite(d['temp']) & (d['temp'] > 0) & (d['temp'] < 40)
        tc = d['temp'][okt]
        tp = np.c_[t[okt], lat[okt], lon[okt], d['temp'][okt] * 9 / 5 + 32]
        # A few pings carry a misread temperature (12/19, 30 Nov: 32 F and 97 F among 55-57); kept within 5 C of the
        # recording's own middle reading (mine).
        if tc.size:
            near = np.abs(tc - np.median(tc)) < 5
            tc, tp = tc[near], tp[near]
        yield {'name': name, 'ch': ch, 'd': d, 't': t, 'lat': lat, 'lon': lon, 'log': log, 'how': how,
               'temps': (tc[::50] * 9 / 5 + 32).tolist(), 'temp_pts': tp[::10].tolist()}


# ── WHAT WAS UNDER EACH BITE (next step 6, 12/19) ────────────────────────────────────────────────────────────────
# A bite is a fish in his journal (its waypoint's time: his mark press at the bite, his routine of 11/30) or a mark he
# labelled "Missed bite" in the app. A pause press within three minutes after one is that bite (his press comes 20-50 s
# after it: 11/30); a press alone is not a bite until fish mode is built (bites_for()), and then gets the minute his
# routine takes as well. The minute and a half before a bite is what the boat went over while the lures came up behind
# it (a 76 ft lead at 2 mph is about 25 s back). All three numbers mine.
BITE_BEFORE_S = 90
PAUSE_AFTER_S = 180
PAUSE_EXTRA_S = 60
# THE FISH BUTTON (12/19): a press on the phone within this long of a fish or missed bite in the journal is that bite
# (his ECHOMAP mark and the press come seconds apart, either way round); mine.
FISH_SAME_S = 120
# HIS OWN DEPTHS (next step 5, 12/19): the bottom under the boat, every trip, kept as the middle reading of each 10 m
# square it went over (mine: about the GPS's own wander), as the sounder read it that day, at that day's water level.
CELL_M = 10
# The water trolled over is kept in steps of this many feet (12/27, his fish by the arch): fine enough for the planner to
# band it as it likes, small enough to send (mine).
WATER_BIN_FT = 2


def water_fish(arch_fish, water_m):
    """What is kept of his fish by the arch: {'bin_ft', 'km': [[from ft, km trolled]], 'fish': [[water ft, depth ft]]}."""
    km = [[k * WATER_BIN_FT, round(m / 1000.0, 3)] for k, m in sorted(water_m.items()) if m > 0]
    return {'bin_ft': WATER_BIN_FT, 'km': km, 'fish': arch_fish}


def water_fish_said(wf, say):
    """His fish by the arch a mile, by depth of water, for the summary's text: 10 ft bands, any with fish or a quarter mile."""
    if not wf['km']:
        return
    say('')
    say(f"HIS FISH BY THE ARCH (arch_count.py: one for each crest, every fish, not stripers only): {len(wf['fish']):,} at trolling speed")
    say('  water ft    miles   fish   a mile   how deep (middle half)')
    for lo in range(0, 100, 10):
        mi = sum(k for f, k in wf['km'] if lo <= f < lo + 10) / 1.609344
        zs = [z for w, z in wf['fish'] if lo <= w < lo + 10]
        if mi < 0.25 and not zs:
            continue
        q = np.percentile(zs, [25, 75]) if len(zs) >= 4 else None
        say(f'  {lo:3d}-{lo + 10:<3d}   {mi:6.2f}  {len(zs):5d}  {len(zs) / mi if mi else 0:7.1f}   '
            + (f'{q[0]:.0f}-{q[1]:.0f} ft' if q is not None else ''))


def app_get(path):
    """A read from the app's sync store with the page's own address and token (repo_values()). None on any failure."""
    url, token = repo_values()
    if not url or not token:
        return None
    req = urllib.request.Request(url + path, headers={'X-Sync-Token': token, 'User-Agent': 'TrollMap-trip-reader/1'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode('utf-8') or 'null')
    except Exception:
        return None


def num(v):
    try:
        x = float(v)
        return x if np.isfinite(x) else None
    except (TypeError, ValueError):
        return None


def iso_t(s):
    try:
        return datetime.fromisoformat(str(s).replace('Z', '+00:00')).timestamp() if s else None
    except ValueError:
        return None


def clock_t(day, s):
    """'9:23 AM' on `day`, Eastern, as epoch seconds; None if it does not read."""
    m = re.match(r'^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?\s*$', str(s or ''))
    if not m:
        return None
    h, mi, sec, ap = int(m.group(1)), int(m.group(2)), int(m.group(3) or 0), (m.group(4) or '').upper()
    if ap == 'PM' and h < 12:
        h += 12
    if ap == 'AM' and h == 12:
        h = 0
    return datetime(day.year, day.month, day.day, h, mi, sec, tzinfo=S.EASTERN).timestamp()


def logged_bites(day, say):
    """His fish and his "Missed bite" marks on `day`, read from the app's sync store (never written)."""
    out = []
    j = app_get('/sync/item/catch/catches')
    if j is None:
        say("The app's journal could not be read; the bites below are the box's pause presses only.")
    for c in (j or {}).get('data') or []:
        if str(c.get('date')) != day.isoformat():
            continue
        wp = c.get('waypoint') or {}
        t = iso_t(wp.get('time')) or clock_t(day, c.get('time'))
        if t is None:
            continue
        out.append({'kind': 'catch', 'name': str(wp.get('name') or ''), 't': t, 'lat': num(c.get('lat')),
                    'lon': num(c.get('lon')), 'species': str(c.get('species') or ''), 'lure': str(c.get('lure') or ''),
                    'length_in': str(c.get('length') or '')})
    lst = app_get('/sync/list-updates')
    near = {day.isoformat(), (day + timedelta(days=1)).isoformat()}
    for item in (lst or {}).get('items') or []:
        key = str(item.get('key') or '')
        if not key.startswith('mark/') or item.get('deleted') or not any(n in urllib.parse.unquote(key) for n in near):
            continue
        m = app_get('/sync/item/' + key)
        if not m or m.get('label') != 'missed_bite' or str(m.get('date')) != day.isoformat():
            continue
        t = iso_t(m.get('time'))
        if t is not None:
            out.append({'kind': 'missed bite', 'name': str(m.get('name') or ''), 't': t, 'lat': num(m.get('lat')),
                        'lon': num(m.get('lon'))})
    return out


def pause_presses(folder, day):
    """The box's pause presses that day ('STOP pause' in the autopilot logs in <trip>\\phone), each once."""
    rx = re.compile(r'^(\d\d):(\d\d):(\d\d(?:\.\d+)?) STOP pause\b')
    seen = set()
    for p in glob.glob(os.path.join(folder, 'phone', f'trollmap_autopilot_log_{day:%Y-%m-%d}*.txt')):
        with open(p, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                m = rx.match(line)
                if m:
                    local = datetime(day.year, day.month, day.day, int(m.group(1)), int(m.group(2)),
                                     tzinfo=S.EASTERN) + timedelta(seconds=float(m.group(3)))
                    seen.add(round(local.timestamp(), 1))
    return sorted(seen)


def fish_presses(folder, day):
    """The Fish button's presses that day ('FISH on' in the autopilot logs in <trip>\\phone), each once, with the
    ECHOMAP's place, depth and water at that second when the line has them: [{t, lat, lon, depth_ft, water_f}]."""
    rx = re.compile(r'^(\d\d):(\d\d):(\d\d(?:\.\d+)?) FISH on\b(?: (-?[\d.]+),(-?[\d.]+))?(?: ([\d.]+)ft)?(?: ([\d.]+)F)?')
    seen = {}
    for p in glob.glob(os.path.join(folder, 'phone', f'trollmap_autopilot_log_{day:%Y-%m-%d}*.txt')):
        with open(p, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                m = rx.match(line)
                if m:
                    local = datetime(day.year, day.month, day.day, int(m.group(1)), int(m.group(2)),
                                     tzinfo=S.EASTERN) + timedelta(seconds=float(m.group(3)))
                    t = round(local.timestamp(), 1)
                    seen[t] = {'t': t, 'lat': num(m.group(4)), 'lon': num(m.group(5)), 'depth_ft': num(m.group(6)),
                               'water_f': num(m.group(7))}
    return [seen[t] for t in sorted(seen)]


# A FISH PRESS THAT WAS NOT A FISH (12/26, his "I hit the fish on button instead of the left 10"). The log cannot tell it from
# a bite: Fish, then Fish back 12 s later, both times. So what he says goes in <trip>\\not_fish.txt, a press a line:
# "15:06:01  his words". A press within NOT_FISH_S of a time there is left out.
NOT_FISH_S = 5


def not_fish(folder, day):
    """The times in <trip>\\not_fish.txt, as seconds. [] without the file."""
    path = os.path.join(folder, 'not_fish.txt')
    if not os.path.exists(path):
        return []
    with open(path, encoding='utf-8-sig', errors='replace') as fh:
        found = [re.match(r'\s*(\d{1,2}):(\d\d):(\d\d)\b', line) for line in fh]
    return [datetime(day.year, day.month, day.day, *(int(x) for x in m.groups()), tzinfo=S.EASTERN).timestamp() for m in found if m]


# A FISH PRESS AT THE LAUNCH, OR BEFORE ANYTHING WAS IN THE WATER, IS NOT A BITE (1/1/27). His two tests that day were read
# as bites: the Fish button on the run out at 11:06 (85 m from where the day started, the first rod in at 11:11, 323 m
# out) and at the ramp at 17:01 (31 m), trying Hover. His: "yeah... and i was at the ramp for the second one... maybe that
# would prevent it? if i am within x feet of the launch lol?". So a press with no fish or missed bite in the journal
# beside it is left out within LAUNCH_NOT_FISH_M of where the day's track starts, or before the On the boat card first
# said what was in the water, on a day it said so. 100 m: both tests inside it, and the nearest to its day's start of
# the 40 fish in his journal with a trip start was 206 m (a largemouth, 10/31; the nearest stripers 277 and 280 m).
LAUNCH_NOT_FISH_M = 100


def first_rods_said(folder, day):
    """When the card first said which rods were in the water that day ("RODS in the water: R1 ..."), as seconds; None."""
    rx = re.compile(r'^(\d\d):(\d\d):(\d\d(?:\.\d+)?) RODS in the water: (?!none said)')
    first = None
    for p in glob.glob(os.path.join(folder, 'phone', f'trollmap_autopilot_log_{day:%Y-%m-%d}*.txt')):
        with open(p, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                m = rx.match(line)
                if m:
                    t = (datetime(day.year, day.month, day.day, int(m.group(1)), int(m.group(2)), tzinfo=S.EASTERN)
                         + timedelta(seconds=float(m.group(3)))).timestamp()
                    if first is None or t < first:
                        first = t
    return first


def metres_apart(a, b):
    """Metres between two (lat, lon), flat over a few km."""
    x = np.radians(b[1] - a[1]) * np.cos(np.radians((a[0] + b[0]) / 2)) * 6371000.0
    y = np.radians(b[0] - a[0]) * 6371000.0
    return float(np.hypot(x, y))


# A SNAG IN THE BOX'S LOG (12/21, for the wood pictures near snags and bites, his "snags and bites works for me"). On a
# snag the box drops its hold with "turning the wrong way?" while the boat slows hard: 12/21 12:37, 1.9 to 1.0 mph; 12/5
# 09:03, 2.0 to 1.2 (the 0061 snag). A rejoin that outran its turn drops the same way at its speed (eleven on 12/5).
# Since firmware 12/23a the box knows a snag itself and says "SNAG? ..." (snag.h), usually before that.
SNAG_SLOW_MPH = 0.5      # mine: the speed the 15-25 s before less the slowest from 10 s before to 3 s after


def snag_stops(folder, day, secs):
    """The box's "SNAG?" and "turning the wrong way?" stops that day with the boat slowing hard: [{t, lat, lon}], each once."""
    rx = re.compile(r'^(\d\d):(\d\d):(\d\d(?:\.\d+)?) (?:SNAG\?|.*turning the wrong way)')
    seen = set()
    for p in glob.glob(os.path.join(folder, 'phone', f'trollmap_autopilot_log_{day:%Y-%m-%d}*.txt')):
        with open(p, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                m = rx.match(line)
                if m:
                    local = datetime(day.year, day.month, day.day, int(m.group(1)), int(m.group(2)),
                                     tzinfo=S.EASTERN) + timedelta(seconds=float(m.group(3)))
                    seen.add(round(local.timestamp()))
    sx = np.array(sorted(secs)) if secs else np.zeros((0, 5))
    out = []
    for t in sorted(seen):
        if any(abs(t - o['t']) < 60 for o in out) or not len(sx):
            continue
        before = sx[(sx[:, 0] >= t - 25) & (sx[:, 0] <= t - 15), 4]
        at = sx[(sx[:, 0] >= t - 10) & (sx[:, 0] <= t + 3), 4]
        before, at = before[np.isfinite(before)], at[np.isfinite(at)]
        if not before.size or not at.size or float(np.median(before)) - float(at.min()) < SNAG_SLOW_MPH:
            continue
        k = int(np.argmin(np.abs(sx[:, 0] - t)))
        out.append({'t': t, 'lat': round(float(sx[k, 1]), 6), 'lon': round(float(sx[k, 2]), 6),
                    'mph': [round(float(np.median(before)), 1), round(float(at.min()), 1)]})
    return out


def hazard_marks(day):
    """His marks labelled "Hazard" on `day` (a snag he marked), from the app's sync store: [{t, lat, lon}]."""
    out = []
    lst = app_get('/sync/list-updates')
    near = {day.isoformat(), (day + timedelta(days=1)).isoformat()}
    for item in (lst or {}).get('items') or []:
        key = str(item.get('key') or '')
        if not key.startswith('mark/') or item.get('deleted') or not any(n in urllib.parse.unquote(key) for n in near):
            continue
        m = app_get('/sync/item/' + key)
        if not m or m.get('label') != 'hazard' or str(m.get('date')) != day.isoformat():
            continue
        t = iso_t(m.get('time'))
        if t is not None and num(m.get('lat')) is not None:
            out.append({'t': t, 'lat': num(m.get('lat')), 'lon': num(m.get('lon'))})
    return out


def course(lat, lon):
    """Degrees from the first point to the last, or None if the boat moved under 5 m."""
    if len(lat) < 2:
        return None
    x, y = S.metres(np.array([lat[0], lat[-1]]), np.array([lon[0], lon[-1]]), float(lat[0]))
    dx, dy = float(x[1] - x[0]), float(y[1] - y[0])
    return None if np.hypot(dx, dy) < 5 else float(np.degrees(np.arctan2(dx, dy)) % 360)


def under_bite(b, sx, marks):
    """What the sonar showed in the minute and a half before bite `b` (more for a pause press alone)."""
    before = BITE_BEFORE_S + (PAUSE_EXTRA_S if b['kind'] == 'pause press' else 0)
    t = b['t']
    m = (sx[:, 0] >= t - before) & (sx[:, 0] <= t + 5) if len(sx) else np.zeros(0, bool)
    out = {'window_s': before, 'sonar': bool(m.sum() >= 10)}
    if b.get('lat') is None and len(sx):
        k = int(np.argmin(np.abs(sx[:, 0] - t)))
        if abs(sx[k, 0] - t) < 30:
            b['lat'], b['lon'] = round(float(sx[k, 1]), 6), round(float(sx[k, 2]), 6)
    if not out['sonar']:
        return out
    w = sx[m]
    D = w[:, 3][np.isfinite(w[:, 3])]
    if D.size:
        out['bottom_ft'] = [round(float(D.min()), 1), round(float(np.median(D)), 1), round(float(D.max()), 1)]
    out['mph'] = round(float(np.median(w[:, 4])), 1)
    half = w[:, 0] < t - before / 2
    c1, c2 = course(w[half, 1], w[half, 2]), course(w[~half, 1], w[~half, 2])
    if c1 is not None and c2 is not None:
        out['turn_deg'] = int(round(abs((c2 - c1 + 180) % 360 - 180)))
    out['marks'] = [[int(round(mt - t)), round(z, 1), bool(sol)] for z, sol, mt in marks if t - before <= mt <= t + 5]
    return out


def bites_for(folder, day, secs, all_marks, say, launch=None):
    """Every bite that day with what was under the boat before it, oldest first.

    A PAUSE PRESS IS NOT A BITE. The pause button ends a hold ("HOLD off: pause" in the log) and stays stop-everything
    (his 12/19: "keeping the pause button as just the stop everything makes the most sense"), so a press with no fish or
    missed bite logged in the three minutes before it is counted and said, not read.

    A FISH PRESS IS (12/19, the phone's Fish button, his 12/18: "a missed bite is still going to get that button press...
    because i am going to press then set the hook"). One within FISH_SAME_S of a fish or missed bite in the journal is
    that bite, which keeps its time and gets the press beside it; one on its own is a bite of its own, at the press."""
    logged = sorted(logged_bites(day, say), key=lambda b: b['t'])
    bites = list(logged)
    lone = [p for p in pause_presses(folder, day) if not any(b['t'] <= p <= b['t'] + PAUSE_AFTER_S for b in logged)]
    if lone:
        say(f'{len(lone)} pause press{"es" if len(lone) != 1 else ""} with no fish or missed bite logged before '
            f'{"them" if len(lone) != 1 else "it"}: not counted as bites (the pause button ends a hold until fish mode '
            'is built).')
    presses, wrong = fish_presses(folder, day), not_fish(folder, day)
    left = [f for f in presses if any(abs(f['t'] - w) <= NOT_FISH_S for w in wrong)]
    if left:
        say(f'{len(left)} Fish press{"es" if len(left) != 1 else ""} not a fish (not_fish.txt): '
            + ', '.join(datetime.fromtimestamp(f['t'], S.EASTERN).strftime('%H:%M:%S') for f in left) + '. Left out.')
    rods_from = first_rods_said(folder, day)
    tests = []
    for f in presses:
        if f in left:
            continue
        same = [b for b in bites if b['kind'] in ('catch', 'missed bite') and abs(b['t'] - f['t']) <= FISH_SAME_S]
        if not same:
            at_launch = (launch is not None and f['lat'] is not None and f['lon'] is not None
                         and metres_apart(launch, (f['lat'], f['lon'])) <= LAUNCH_NOT_FISH_M)
            if at_launch or (rods_from is not None and f['t'] < rods_from):
                tests.append((f, 'at the launch' if at_launch else 'before anything was in the water'))
                continue
        if same:
            b = min(same, key=lambda b: abs(b['t'] - f['t']))
            b.setdefault('fish_press', round(f['t'] - b['t']))
            continue
        bites.append({'kind': 'fish press', 'name': '', 't': f['t'], 'lat': f['lat'], 'lon': f['lon'],
                      **({'depth_ft': f['depth_ft']} if f['depth_ft'] is not None else {}),
                      **({'water_f': f['water_f']} if f['water_f'] is not None else {})})
    if tests:
        say(f'{len(tests)} Fish press{"es" if len(tests) != 1 else ""} not a bite: '
            + ', '.join(f'{datetime.fromtimestamp(f["t"], S.EASTERN).strftime("%H:%M:%S")} ({why})' for f, why in tests)
            + f'. Left out (within {LAUNCH_NOT_FISH_M} m of the launch, or before the card said a rod was in).')
    bites.sort(key=lambda b: b['t'])
    sx = np.array(sorted(secs)) if secs else np.zeros((0, 5))
    marks = [(z, sol, mt) for z, pk, h, ob, sol, mt, la, lo in all_marks]
    out = []
    for b in bites:
        u = under_bite(b, sx, marks)
        out.append({**b, 't': int(round(b['t'])), 'time': datetime.fromtimestamp(b['t'], S.EASTERN).strftime('%H:%M:%S'),
                    **u})
    return out


def bites_summary(bites):
    """Across the day's bites that had sonar: where the arches before them sat, the water and the speed (middle half,
    and the middle reading). None with no bite on the sonar. Too few bites (under 4) give the range, not quartiles."""
    on = [b for b in bites if b.get('sonar')]
    if not on:
        return None
    def q(v):
        v = np.asarray(v, float)
        if not v.size:
            return None
        return [round(float(x), 1) for x in (np.percentile(v, [25, 50, 75]) if v.size >= 4 else (v.min(), np.median(v), v.max()))]
    return {'bites': len(bites), 'with_sonar': len(on),
            'arches_ft_q': q([z for b in on for s, z, sol in (b.get('marks') or []) if sol]),
            'marks_ft_q': q([z for b in on for s, z, sol in (b.get('marks') or [])]),
            'bottom_ft_q': q([b['bottom_ft'][1] for b in on if b.get('bottom_ft')]),
            'mph_q': q([b['mph'] for b in on if b.get('mph') is not None])}


def depth_cells(secs):
    """The bottom under the boat, one middle reading per CELL_M square: [[lon, lat, ft, readings]]."""
    if not secs:
        return []
    a = np.array(secs, float)
    a = a[np.isfinite(a[:, 1]) & np.isfinite(a[:, 2]) & np.isfinite(a[:, 3]) & (a[:, 3] > 0.5)]
    if not len(a):
        return []
    x, y = S.metres(a[:, 1], a[:, 2], float(np.median(a[:, 1])))
    key = np.floor(x / CELL_M).astype(np.int64) * 10_000_000 + np.floor(y / CELL_M).astype(np.int64)
    order = np.argsort(key, kind='stable')
    key, a = key[order], a[order]
    cuts = np.r_[0, np.nonzero(np.diff(key))[0] + 1, len(key)]
    out = []
    for i in range(len(cuts) - 1):
        g = a[cuts[i]:cuts[i + 1]]
        out.append([round(float(np.median(g[:, 2])), 5), round(float(np.median(g[:, 1])), 5),
                    round(float(np.median(g[:, 3])), 1), int(len(g))])
    return out


# ── WHICH WAY A RAMP RUNS (12/22) ───────────────────────────────────────────────────────────────────────────────
# Ryan, after backing out of Clearwater between two docks with the box holding the way the bow happened to point:
# "Straight back isn't helpful if I'm not sitting straight to start with"; the ramp's own line instead, "That might be
# more useful", then "ramp line for backing can be built". He leaves a ramp along it and comes back in along it, so every
# trip has two readings of which way it runs, whatever the box did: at Clearwater, 10 over 6 trips from September to
# December, all 222-238. Each is kept as the way OUT over the water from where he sat; the app sets them side by side and
# uses a ramp's line only where they agree (js/utils/ramp-line.js). The numbers are mine:
#   RAMP_AT_M     how far out the bearing is taken: past a fix's wobble (2 m in 25 is 5 degrees), short of where he turns
#   RAMP_SAT_M    still sitting there: the last fix this near the first, before he is RAMP_LEFT_M away
#   RAMP_BEND_DEG the way to 10 m and the way to RAMP_AT_M this far apart is a turn, not a way out
RAMP_AT_M, RAMP_SAT_M, RAMP_LEFT_M, RAMP_BEND_DEG = 25.0, 6.0, 40.0, 20.0


def _way(p):
    """The way a track leaves its first fix: (index it left at, bearing) or None. `p` is [t, lat, lon] rows."""
    x, y = S.metres(p[:, 1], p[:, 2], float(p[0, 1]))
    d0 = np.hypot(x - x[0], y - y[0])
    gone = np.nonzero(d0 > RAMP_LEFT_M)[0]
    if not gone.size:
        return None
    i0 = int(np.nonzero(d0[:gone[0]] <= RAMP_SAT_M)[0][-1])
    d = np.hypot(x - x[i0], y - y[i0])
    at = [np.nonzero(d[i0:] >= m)[0] for m in (10.0, RAMP_AT_M)]
    if not at[1].size:
        return None
    a, b = i0 + int(at[0][0]), i0 + int(at[1][0])
    if a == b:                      # one fix to the next jumped the whole way: no track to read
        return None
    brg = [float(np.degrees(np.arctan2(x[k] - x[i0], y[k] - y[i0])) % 360) for k in (a, b)]
    if abs((brg[1] - brg[0] + 180) % 360 - 180) > RAMP_BEND_DEG:
        return None
    return i0, brg[1]


def ramp_ways(fixes):
    """The day's way out of its ramp and its way back in, both as the bearing OUT: [{'way', 'at': [lon, lat], 'deg'}].
    `fixes` are the day's [t, lat, lon]. A day that never got 300 m from where it started has none."""
    p = np.asarray(fixes, float)
    if p.ndim != 2 or len(p) < 20:
        return []
    p = p[np.isfinite(p).all(axis=1)]
    p = p[np.unique(p[:, 0], return_index=True)[1]]
    if len(p) < 20:
        return []
    x, y = S.metres(p[:, 1], p[:, 2], float(p[0, 1]))
    if np.hypot(x - x[0], y - y[0]).max() < 300:
        return []
    out = []
    for way, q in (('out', p), ('in', p[::-1])):
        w = _way(q)
        if w:
            out.append({'way': way, 'at': [round(float(q[w[0], 2]), 6), round(float(q[w[0], 1]), 6)], 'deg': round(w[1])})
    return out


# THE MOTOR'S OWN STATUS (12/28). Firmware 12/28b on logs "MSTAT <hex>" to the phone's day log every 2 s (each second in
# the slow throttle test). His: "Is there anything we are capturing and not using fully?", then "Ok" to the reader reading
# it. Read 12/28 in the garage (WHAT_WE_GET_AND_DONT_USE_YET, THE_SLOW_THROTTLE_TEST): 16-bit words, high byte first,
# signed. Bytes 4-5 the prop's speed number (forward negative; about 190 at any throttle above 0, then about 6 a percent,
# 800 at full in air), 10-11 the battery volts x 64, 30-31 and 34-35 two temperatures (units not known: cold starts at a
# known air temperature give them), 36-37 the watts; byte 21 the run state (3 running), 22 the start-up (04) or running
# (14) mode, 25 a fault.
MSTAT_RX = re.compile(r'^(\d\d):(\d\d):(\d\d(?:\.\d+)?) MSTAT ([0-9A-Fa-f]+)\s*$')
PROP_BIN = 20            # mine: the curve's steps of the prop's number (about 3% of throttle)
STEADY_PROP = 10         # mine: within this of the reading before (2 s earlier) is a steady speed; the garage noise was +-4
COLD_OFF_S = 1800        # mine: a status after 30 min without one is the motor switched on again
COURSE_S = 30            # mine: the heading over the last 30 s (course() wants 5 m; 0.5 mph covers 6.7 m in 30 s)


def _word(b, i):
    return int.from_bytes(b[i:i + 2], 'big', signed=True)


def motor_lines(folder, day):
    """The motor's status that day, each time once: [{t, run, mode, fault, prop, watts, volts, temp_a, temp_b}], the prop
    forward positive."""
    seen = {}
    for p in glob.glob(os.path.join(folder, 'phone', f'trollmap_autopilot_log_{day:%Y-%m-%d}*.txt')):
        with open(p, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                m = MSTAT_RX.match(line)
                if not m or len(m.group(4)) % 2:
                    continue
                b = bytes.fromhex(m.group(4))
                if len(b) < 38 or b[0] != 0xA0:
                    continue
                local = datetime(day.year, day.month, day.day, int(m.group(1)), int(m.group(2)),
                                 tzinfo=S.EASTERN) + timedelta(seconds=float(m.group(3)))
                t = round(local.timestamp(), 1)
                seen[t] = {'t': t, 'run': b[21], 'mode': b[22], 'fault': b[25], 'prop': -_word(b, 4),
                           'watts': _word(b, 36), 'volts': round(_word(b, 10) / 64, 2),
                           'temp_a': _word(b, 30), 'temp_b': _word(b, 34)}
    return [seen[t] for t in sorted(seen)]


# THE SLOW THROTTLE TEST'S STEPS (firmware 12/28c on), for his water run in two directions: each step's line as the box
# said it, with the boat's course over the step's last COURSE_S and the ECHOMAP's speed over its last 15 s (the box's
# own reading), so the two directions pair up.
SLOW_RX = re.compile(r'^(\d\d):(\d\d):(\d\d(?:\.\d+)?) SLOW ([\d.]+)% \((\d+) of (\d+)\): motor (\S+), '
                     r'(?:boat (?:([\d.]+) mph|--), )?speed number (\d+) to (\d+)(?:, watts (-?\d+) to (-?\d+))?')


def slow_steps(folder, day, secs):
    """The slow throttle test's steps that day: [{t, pct, step, of, motor, boat_mph, prop, watts, course, echomap_mph}]."""
    sx = np.array(sorted(secs)) if secs else np.zeros((0, 5))
    seen = {}
    for p in glob.glob(os.path.join(folder, 'phone', f'trollmap_autopilot_log_{day:%Y-%m-%d}*.txt')):
        with open(p, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                m = SLOW_RX.match(line)
                if not m:
                    continue
                g = m.groups()
                local = datetime(day.year, day.month, day.day, int(g[0]), int(g[1]),
                                 tzinfo=S.EASTERN) + timedelta(seconds=float(g[2]))
                t = local.timestamp()
                st = {'t': int(round(t)), 'pct': float(g[3]), 'step': int(g[4]), 'of': int(g[5]), 'motor': g[6],
                      'boat_mph': num(g[7]), 'prop': [int(g[8]), int(g[9])],
                      'watts': [int(g[10]), int(g[11])] if g[10] is not None else None, 'course': None, 'echomap_mph': None}
                w = sx[(sx[:, 0] >= t - COURSE_S) & (sx[:, 0] <= t)] if len(sx) else sx
                if len(w):
                    c = course(w[:, 1], w[:, 2])
                    st['course'] = None if c is None else int(round(c))
                    mp = w[w[:, 0] >= t - 15, 4]
                    mp = mp[np.isfinite(mp)]
                    st['echomap_mph'] = round(float(np.median(mp)), 2) if len(mp) else None
                seen[st['t']] = st
    return [seen[k] for k in sorted(seen)]


def motor_summary(folder, day, secs, say):
    """The motor's day: readings, running time, boat speed and watts by the prop's speed and the heading where the speed
    was steady, its starts (the temperatures then), faults, the battery's volts, the slow throttle test. None without any."""
    ms = motor_lines(folder, day)
    steps = slow_steps(folder, day, secs)
    if not ms and not steps:
        return None
    out = {}
    say('')
    say("THE MOTOR (its own status, firmware 12/28b on)")
    if ms:
        run = [m for m in ms if m['run'] == 3]
        tr = np.array([m['t'] for m in run])
        out['readings'] = len(ms)
        out['running_min'] = round(float(np.clip(np.diff(tr), 0, 5).sum()) / 60, 1) if len(tr) > 1 else 0.0
        sx = np.array(sorted(secs)) if secs else np.zeros((0, 5))
        cells, prev = defaultdict(list), None
        for m in ms:
            steady = (prev is not None and m['t'] - prev['t'] <= 5 and m['run'] == 3 and prev['run'] == 3
                      and m['prop'] > 0 and abs(m['prop'] - prev['prop']) <= STEADY_PROP)
            prev = m
            if not steady or not len(sx):
                continue
            near = sx[(sx[:, 0] >= m['t'] - 1) & (sx[:, 0] <= m['t'] + 1), 4]
            near = near[np.isfinite(near)]
            if not len(near):
                continue
            w = sx[(sx[:, 0] >= m['t'] - COURSE_S) & (sx[:, 0] <= m['t'])]
            c = course(w[:, 1], w[:, 2]) if len(w) else None
            octant = None if c is None else int(((c + 22.5) % 360) // 45)
            cells[(m['prop'] // PROP_BIN * PROP_BIN, octant)].append((float(np.median(near)), m['watts']))
        out['curve_cols'] = ['prop_from', 'heading_octant_from_N', 'n', 'mph', 'watts']
        out['curve'] = [[lo, oc, len(v), round(float(np.median([x[0] for x in v])), 2),
                         round(float(np.median([x[1] for x in v])), 1)]
                        for (lo, oc), v in sorted(cells.items(), key=lambda kv: (kv[0][0], -1 if kv[0][1] is None else kv[0][1]))]
        starts, last = [], None
        for m in ms:
            if last is None or m['t'] - last > COLD_OFF_S:
                starts.append({'t': int(m['t']), 'temp_a': m['temp_a'], 'temp_b': m['temp_b'],
                               'off_min': None if last is None else int(round((m['t'] - last) / 60))})
            last = m['t']
        out['starts'] = starts
        faults, inf = [], False
        for m in ms:
            if m['fault'] and not inf:
                faults.append({'t': int(m['t']), 'byte25': m['fault']})
            inf = bool(m['fault'])
        if faults:
            out['faults'] = faults
        vr = [m['volts'] for m in run]
        if vr:
            out['volts'] = [round(float(np.median(vr[:10])), 2), round(float(np.median(vr[-10:])), 2)]
        say(f"  {len(ms):,} readings, {out['running_min']:g} min running"
            + (f"; battery {out['volts'][0]:g} V at the start, {out['volts'][1]:g} V at the end (motor's reading)" if vr else '') + '.')
        by = defaultdict(list)
        for lo, oc, n, mph, wt in out['curve']:
            by[lo].extend([(mph, wt)] * n)
        for lo in sorted(by):
            v = by[lo]
            if len(v) >= 5:
                say(f"  prop {lo}-{lo + PROP_BIN - 1}: {np.median([x[0] for x in v]):.2f} mph, "
                    f"{np.median([x[1] for x in v]):g} W ({len(v)} steady readings, every heading)")
        for s0 in starts:
            say(f"  on at {datetime.fromtimestamp(s0['t'], S.EASTERN):%H:%M}"
                + (f" after {s0['off_min']} min off" if s0['off_min'] else ' (the first reading on the phone)')
                + f": temperatures {s0['temp_a']} and {s0['temp_b']} (units not known yet)")
        for f0 in faults:
            say(f"  fault byte {f0['byte25']:02X} at {datetime.fromtimestamp(f0['t'], S.EASTERN):%H:%M:%S}")
    if steps:
        out['slow_test'] = steps
        for st in steps:
            say(f"  slow test {st['pct']:g}% ({st['step']} of {st['of']})"
                + (f" heading {st['course']}" if st['course'] is not None else '')
                + (f": boat {st['boat_mph']:g} mph" if st['boat_mph'] is not None else ':')
                + (f" (ECHOMAP {st['echomap_mph']:g})" if st['echomap_mph'] is not None else '')
                + f"{',' if st['boat_mph'] is not None else ''} prop {st['prop'][0]}-{st['prop'][1]}"
                + (f", {st['watts'][0]}-{st['watts'][1]} W" if st['watts'] else ''))
    return out


# THE CHOP HE RODE (12/28, firmware 12/28f on): "WAVE rms <deg> p90 <deg> max <deg> swing <s> n <samples>" each minute,
# how far the box's up swung from the minute's middle (wave.h). His "Ok whats next" to #3 of WHAT_WE_GET_AND_DONT_USE_YET.
# Kept for each minute, marked trolling when the ECHOMAP's speed that minute was in the trolling range and no Fish press
# came in the 5 minutes before (him reeling rocks the boat too). By the hour, for the planner's waves to be set beside.
WAVE_RX = re.compile(r'^(\d\d):(\d\d):(\d\d(?:\.\d+)?) WAVE rms ([\d.]+) p90 ([\d.]+) max ([\d.]+) swing ([\d.]+) n (\d+)')
FISH_ROCK_S = 300        # mine: the minutes up to 5 min after a Fish press are left out of the trolling ones


def wave_lines(folder, day):
    """The box's WAVE lines that day, each once: [{t, rms, p90, max, swing, n}]."""
    seen = {}
    for p in glob.glob(os.path.join(folder, 'phone', f'trollmap_autopilot_log_{day:%Y-%m-%d}*.txt')):
        with open(p, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                m = WAVE_RX.match(line)
                if not m:
                    continue
                g = m.groups()
                local = datetime(day.year, day.month, day.day, int(g[0]), int(g[1]),
                                 tzinfo=S.EASTERN) + timedelta(seconds=float(g[2]))
                t = int(round(local.timestamp()))
                seen[t] = {'t': t, 'rms': float(g[3]), 'p90': float(g[4]), 'max': float(g[5]), 'swing': float(g[6]),
                           'n': int(g[7])}
    return [seen[t] for t in sorted(seen)]


def chop_summary(folder, day, secs, slow_mph, say):
    """The day's chop: each minute [t, rms, p90, max, swing, trolling 0/1] and, by the hour, the trolling minutes'
    middle p90 and rms. None without WAVE lines."""
    wl = wave_lines(folder, day)
    if not wl:
        return None
    sx = np.array(sorted(secs)) if secs else np.zeros((0, 5))
    fish = [f['t'] for f in fish_presses(folder, day)]
    rows, hours = [], defaultdict(list)
    for w in wl:
        sp = sx[(sx[:, 0] > w['t'] - 60) & (sx[:, 0] <= w['t']), 4] if len(sx) else np.zeros(0)
        sp = sp[np.isfinite(sp)]
        trolling = bool(len(sp) >= 30 and S.DRIFT_MPH <= float(np.median(sp)) < slow_mph
                        and not any(0 <= w['t'] - f < FISH_ROCK_S + 60 for f in fish))
        rows.append([w['t'], w['rms'], w['p90'], w['max'], w['swing'], int(trolling)])
        if trolling:
            hours[datetime.fromtimestamp(w['t'], S.EASTERN).hour].append(w)
    out = {'cols': ['t', 'rms', 'p90', 'max', 'swing', 'trolling'], 'minutes': rows,
           'by_hour': [[h, len(v), round(float(np.median([x['p90'] for x in v])), 2),
                        round(float(np.median([x['rms'] for x in v])), 2)] for h, v in sorted(hours.items())]}
    say('')
    say(f"THE CHOP (the box's compass chip, firmware 12/28f on): {len(rows)} minutes, "
        f"{sum(r[5] for r in rows)} of them trolling with no fish on")
    for h, n, p90, rms in out['by_hour']:
        say(f"  {h:02d}:00  the boat's tilt swung {p90:g} degrees (90th percentile; RMS {rms:g}) over {n} minutes")
    return out


# HIS WATER TEMPERATURE ALONG THE ROUTE (12/28, his "I'm guessing temp along the route is next?"; #4 part 2 of
# WHAT_WE_GET_AND_DONT_USE_YET). The trip kept only its lowest, middle and highest; now a point a minute, the minute's
# middle reading where the boat was, from the same readings (wet, near the middle). Time of day warms the surface as
# well as place changes it: the point's time goes with it. The minute is mine.
TEMP_BIN_S = 60


def water_route(pts):
    """[[t, lat, lon, F], ...] -> a point a minute [[lon, lat, F, t]] with the warmest and coolest, or None."""
    P = np.array([q for q in pts if len(q) == 4], float) if pts else np.zeros((0, 4))
    P = P[np.all(np.isfinite(P), axis=1)] if len(P) else P
    if not len(P):
        return None
    P = P[np.argsort(P[:, 0])]
    b = np.floor(P[:, 0] / TEMP_BIN_S).astype(np.int64)
    out = []
    for k in np.unique(b):
        q = P[b == k]
        out.append([round(float(np.median(q[:, 2])), 6), round(float(np.median(q[:, 1])), 6),
                    round(float(np.median(q[:, 3])), 1), int(round(float(np.median(q[:, 0]))))])
    hot = max(out, key=lambda r: r[2])
    cold = min(out, key=lambda r: r[2])
    return {'cols': ['lon', 'lat', 'F', 't'], 'pts': out, 'warmest': hot, 'coolest': cold}


# THE PUSH THE BOAT FELT (12/29, #2 of WHAT_WE_GET_AND_DONT_USE_YET). His 12/28: "Wind on the lakes has been higher than
# forecast", and of reading it from the logs: "You can work on the wind push". With the speed held, the box gives the
# motor what it takes to keep the boat at the set speed over the ground (CRUISE lines, about once a second), so into the
# wind (or a current) it gives more and with it less. Over straight stretches at trolling speed, the throttle against the
# way the boat went is a wave: thr = a0 + a1 x speed + b cos(course) + d sin(course). Its size is half the gap between
# straight into it and straight with it, its peak the way it came from. Each hour needs the boat to have gone more than
# one way. Set beside the wind the day's saved plan was laid with (its windByHour, the NBM). Not a wind meter: the
# throttle says how hard the boat was pushed, not how fast the air moved, and it cannot tell wind from current.
CRUISE_RX = re.compile(r'^(\d\d):(\d\d):(\d\d(?:\.\d+)?) CRUISE ([\d.]+) gps \S+ thr (\d+)% (go|wait) (\S+)')
PUSH_WIN_S = 30          # mine: a stretch of 30 s; the box says its throttle about once a second
PUSH_STRAIGHT = 0.95     # mine: the stretch's straight distance against its path; a turn is left out
PUSH_HELD_MPH = 0.3      # mine: the boat within this of the set speed, so the hold was holding
PUSH_THR_SPREAD = 20     # mine: the throttle within 20 points over the stretch (a gust or a weed tolerated)
PUSH_MIN_HOUR = 8        # mine: stretches an hour
PUSH_ONE_WAY_R = 0.85    # mine: an hour whose ways average to more than this (1 = all one way) is one way only


def cruise_lines(folder, day):
    """The box's speed hold that day, each once: [(t, set mph, throttle %, holding)], holding = 'go' and the motor running."""
    seen = {}
    for p in glob.glob(os.path.join(folder, 'phone', f'trollmap_autopilot_log_{day:%Y-%m-%d}*.txt')):
        with open(p, encoding='utf-8', errors='replace') as fh:
            for line in fh:
                m = CRUISE_RX.match(line)
                if not m:
                    continue
                g = m.groups()
                local = datetime(day.year, day.month, day.day, int(g[0]), int(g[1]),
                                 tzinfo=S.EASTERN) + timedelta(seconds=float(g[2]))
                tt = round(local.timestamp(), 1)
                seen[tt] = (tt, float(g[3]), float(g[4]), g[5] == 'go' and g[6] == 'running')
    return [seen[k] for k in sorted(seen)]


def push_stretches(cruise, secs, fish, slow_mph):
    """The straight stretches at trolling speed with the hold holding: [(t, set, mph, throttle, course)]."""
    if not cruise or not secs:
        return []
    C = np.array(cruise, float)
    sx = np.array(sorted(secs), float)
    out = []
    b = np.floor(C[:, 0] / PUSH_WIN_S)
    for k in np.unique(b):
        c = C[b == k]
        t0, t1 = k * PUSH_WIN_S, (k + 1) * PUSH_WIN_S
        if len(c) < 15 or not np.all(c[:, 3] == 1) or len(np.unique(c[:, 1])) != 1:
            continue
        if not (S.DRIFT_MPH <= c[0, 1] < slow_mph) or c[:, 2].min() <= 1 or np.ptp(c[:, 2]) > PUSH_THR_SPREAD:
            continue
        if any(-60 <= t0 - f <= FISH_ROCK_S for f in fish):
            continue
        e = sx[(sx[:, 0] >= t0) & (sx[:, 0] < t1)]
        e = e[np.isfinite(e[:, 1]) & np.isfinite(e[:, 2])]
        if len(e) < 15 or e[-1, 0] - e[0, 0] < 10:
            continue
        x, y = S.metres(e[:, 1], e[:, 2], float(e[0, 1]))
        path = float(np.hypot(np.diff(x), np.diff(y)).sum())
        dx, dy = float(x[-1] - x[0]), float(y[-1] - y[0])
        straight = float(np.hypot(dx, dy))
        if path <= 0 or straight / path < PUSH_STRAIGHT:
            continue
        mph = straight / float(e[-1, 0] - e[0, 0]) * 2.23694
        if abs(mph - c[0, 1]) > PUSH_HELD_MPH:
            continue
        out.append((float(t0), float(c[0, 1]), round(mph, 2), float(np.median(c[:, 2])),
                    round(float(np.degrees(np.arctan2(dx, dy)) % 360), 1)))
    return out


def push_fit(W, a1=None):
    """thr = a0 + a1 x mph + b cos + d sin over stretches W; with a1 given, only a0, b, d. {a1, push, pm, from, rms, n}."""
    W = np.asarray(W, float)
    v, T, c = W[:, 2], W[:, 3], np.radians(W[:, 4])
    cols = [np.ones(len(W))] + ([v] if a1 is None else []) + [np.cos(c), np.sin(c)]
    A = np.column_stack(cols)
    y = T if a1 is None else T - a1 * v
    co, *_ = np.linalg.lstsq(A, y, rcond=None)
    res = y - A @ co
    s2 = float(res @ res) / max(len(y) - A.shape[1], 1)
    cov = s2 * np.linalg.pinv(A.T @ A)
    ib = 2 if a1 is None else 1
    bb, dd = float(co[ib]), float(co[ib + 1])
    amp = float(np.hypot(bb, dd))
    u = np.array([bb, dd]) / amp if amp > 0 else np.array([1.0, 0.0])
    pm = float(np.sqrt(max(float(u @ cov[ib:ib + 2, ib:ib + 2] @ u), 0.0)))
    return {'a1': float(co[1]) if a1 is None else float(a1), 'push': amp, 'pm': pm,
            'from': float(np.degrees(np.arctan2(dd, bb)) % 360), 'rms': float(np.sqrt(s2)), 'n': len(y)}


def plan_wind(day):
    """The wind the day's saved plan was laid with: {name, model, by_hour {h: [mph, deg, gust]}, other} from the newest plan
    saved for that date in the app's sync store, or None."""
    lst = app_get('/sync/list-updates')
    best = None
    for item in (lst or {}).get('items') or []:
        key = str(item.get('key') or '')
        if not key.startswith('plan/') or item.get('deleted'):
            continue
        pl = app_get('/sync/item/' + key)
        meta = (pl or {}).get('meta') or {}
        if str(meta.get('date')) != day.isoformat():
            continue
        cond = ((pl.get('plan') or {}).get('conditions') or {})
        wb = cond.get('windByHour') or []
        if not wb:
            continue
        saved = str(pl.get('savedAt') or item.get('lastModified') or '')
        if best is None or saved > best[0]:
            best = (saved, {'name': str(meta.get('name') or key), 'model': str(cond.get('windModel') or ''),
                            'by_hour': {int(w['hour']): [num(w.get('mph')), num(w.get('deg')), num(w.get('gustMph'))]
                                        for w in wb if isinstance(w, dict) and w.get('hour') is not None},
                            'other': cond.get('windOther') or None})
    return best[1] if best else None


COMPASS16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']


def compass(deg):
    return COMPASS16[int(((deg % 360) + 11.25) // 22.5) % 16]


def push_summary(folder, day, secs, slow_mph, say, wind=None):
    """The push the boat felt, by the hour, beside the plan's wind. None without the speed hold's lines."""
    cr = cruise_lines(folder, day)
    if not cr:
        return None
    fish = [f['t'] for f in fish_presses(folder, day)]
    W = push_stretches(cr, secs, fish, slow_mph)
    say('')
    say(f"THE PUSH THE BOAT FELT (the box's speed hold): {len(W)} straight half-minutes at trolling speed")
    if len(W) < 20:
        say('  too few to read.')
        return {'stretches': len(W)}
    day_fit = push_fit(W)
    a1 = day_fit['a1']
    out = {'stretches': len(W), 'throttle_per_mph': round(a1, 1),
           'cols': ['hour', 'stretches', 'from_deg', 'more_into_pct', 'pm_pct', 'water_mph', 'set_mph', 'fc_mph', 'fc_deg', 'fc_gust'],
           'hours': [], 'one_way_hours': []}
    if wind:
        out['plan'] = {'name': wind['name'], 'model': wind['model'], 'other': wind['other']}
    hours = defaultdict(list)
    for w in W:
        hours[datetime.fromtimestamp(w[0], S.EASTERN).hour].append(w)
    say(f"  the throttle it took: {a1:.0f}% more for each mph more (that day, at trolling speed)")
    for h in sorted(hours):
        q = np.array(hours[h], float)
        cs = np.radians(q[:, 4])
        R = float(np.hypot(np.cos(cs).mean(), np.sin(cs).mean()))
        if len(q) < PUSH_MIN_HOUR or R > PUSH_ONE_WAY_R:
            out['one_way_hours'].append(h)
            continue
        f = push_fit(q, a1)
        fc = (wind or {}).get('by_hour', {}).get(h) if wind else None
        row = [h, f['n'], int(round(f['from'])), round(2 * f['push'], 1), round(2 * f['pm'], 1),
               round(f['push'] / a1, 2) if a1 > 0 else None, round(float(q[:, 1].mean()), 1),
               fc[0] if fc else None, fc[1] if fc else None, fc[2] if fc else None]
        out['hours'].append(row)
        said = (f"; the plan's forecast {compass(fc[1])} {fc[0]:g} mph" + (f', gusts {fc[2]:g}' if fc[2] is not None else '')
                if fc and fc[0] is not None and fc[1] is not None else '')
        unclear = ' (not clear: the +- is half of it or more)' if row[4] >= row[3] / 2 else ''
        say(f"  {h:02d}:00  pushed from the {compass(f['from'])} ({row[2]} deg): {row[3]:g}% more throttle straight into it "
            f"than straight with it (+-{row[4]:g}){unclear}, {f['n']} stretches at {row[6]:g} mph{said}")
    if out['one_way_hours']:
        say('  one way only (no read): ' + ', '.join(f'{h:02d}:00' for h in out['one_way_hours']))
    if wind and wind.get('other'):
        o = wind['other']
        say(f"  the plan also had {o.get('model', 'another model')}: {o.get('otherMph')} mph at {o.get('hour')}:00 where "
            f"its own said {o.get('mph')}")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('folder')
    ap.add_argument('--from', dest='t_from', help='HH:MM, only from then (a check against a card recording)')
    ap.add_argument('--to', dest='t_to', help='HH:MM, only to then')
    ap.add_argument('--slow', type=float, default=3.0, help='trolling is under this (mph); 3 as sonar_depths without a plan')
    ap.add_argument('--out', help='write the summary under this name instead of trip_summary (never sent to the app)')
    ap.add_argument('--send-only', action='store_true', help='read nothing; send this trip\'s summary (and any unsent beside it)')
    ap.add_argument('--no-send', action='store_true', help='keep the summary on the PC')
    a = ap.parse_args()
    folder = os.path.normpath(a.folder)
    if a.send_only:
        send_pending(folder)
        return
    bins = sorted(glob.glob(os.path.join(folder, 'sonar', 'echomap_cols_*.bin')))
    rsds = sorted({os.path.normcase(r): r for r in glob.glob(os.path.join(folder, '*.RSD'))
                   + glob.glob(os.path.join(folder, '*.rsd'))}.values())
    if not bins and not rsds:
        sys.exit(f'No TrollMap recordings in {folder}\\sonar and no card recordings (.RSD) in {folder}')
    L = []
    say = L.append
    say('Personal use only, not for distribution or resale; not for navigation.')
    say(f'TRIP SUMMARY -- {os.path.basename(folder)}, from '
        + ("TrollMap's own sonar recordings" if bins else "the ECHOMAP card's recordings (.RSD)"))

    keys = ('all', 'big')
    day = {'dist': np.zeros(len(S.LAYERS)), 'all': np.zeros(len(S.LAYERS)), 'big': np.zeros(len(S.LAYERS))}
    per_hour = defaultdict(lambda: {'dist': np.zeros(len(S.LAYERS)), 'all': np.zeros(len(S.LAYERS)), 'big': np.zeros(len(S.LAYERS))})
    all_marks, track, temps, bottoms, zones = [], [], [], [], set()
    temp_pts = []                           # 12/28: the water temperature with its time and place
    bait_z, false_bottoms = [], 0           # 12/22: the bait, kept apart from the fish; the bait read as the bottom
    all_fixes = []                          # the day's track, for which way the ramp runs (ramp_ways())
    secs = []                   # one sample a second: [t, lat, lon, bottom ft, mph], for the bites and his depths
    arch_fish, water_m = [], defaultdict(float)   # 12/27: his fish by the arch, and the water trolled over (arch_count.py)
    files_out, slow_s, rec_s = [], 0.0, 0.0
    t_first, t_last = None, None
    source = bin_recordings(folder, bins, a, say) if bins else rsd_recordings(folder, rsds, a, say)
    for rec in source:
        name, ch, d, t, lat, lon, log, how = (rec[k] for k in ('name', 'ch', 'd', 't', 'lat', 'lon', 'log', 'how'))
        # THE BAIT READ AS THE BOTTOM (12/22, his 15:06 photo: "The sonar thought the bait were the bottom"): those
        # pings have no bottom: no 11 ft reading goes into his depths, and no fish is measured off a bait ball.
        d['D'], fb = S.no_false_bottom(d['D'], t)
        false_bottoms += fb
        all_fixes.extend(log[:, :3].tolist())
        Z, E, top = S.column(d)
        bait = []
        marks, valid, used = S.screen_marks(Z, E, d['D'], t, bait=bait)
        lat0 = float(np.nanmedian(lat))
        lx, ly = S.metres(log[:, 1], log[:, 2], lat0)
        cum = np.r_[0, np.cumsum(np.hypot(np.diff(lx), np.diff(ly)))]
        mph = np.r_[np.nan, np.diff(cum) / np.maximum(np.diff(log[:, 0]), 1e-6)] * 2.23694
        # One fix a second jitters; a 5 s running mean, as the unit's own speed would read.
        mph = np.convolve(np.nan_to_num(mph), np.ones(5) / 5, mode='same')
        dd = np.interp(t, log[:, 0], cum)
        step = np.r_[0, np.clip(np.diff(dd), 0, None)]
        sog = np.interp(t, log[:, 0], mph)
        slow = (sog < a.slow) & (sog >= S.DRIFT_MPH) & (t >= log[0, 0]) & (t <= log[-1, 0])
        dt = np.r_[0, np.clip(np.diff(t), 0, 2)]
        slow_s += float(dt[slow].sum()); rec_s += float(dt.sum())
        hours = np.array([datetime.fromtimestamp(x, S.EASTERN).hour for x in t])
        zones.update(datetime.fromtimestamp(x, S.EASTERN).tzname() for x in t[::max(1, len(t) // 50)])
        for i, z0 in enumerate(S.LAYERS):
            zz = (Z >= z0) & (Z < z0 + 2)
            if not zz.any():
                continue
            has = valid[:, zz].mean(axis=1) > 0.5
            sw = step * (has & slow)
            day['dist'][i] += sw.sum()
            for h in np.unique(hours):
                per_hour[h]['dist'][i] += sw[hours == h].sum()
        for p, z, pk, npg, tall, lit in marks:
            if slow[p]:
                all_marks.append((z, pk, int(hours[p]), float(d['D'][p]) - z, S.solid(pk, npg, lit, float(sog[p]), z),
                                  float(t[p]), float(lat[p]), float(lon[p])))
        bait_z.extend(mk[1] for mk in bait if slow[mk[0]])
        # HIS FISH COUNTED BY THE ARCH (12/27, arch_count.py: "the arch shape is what i use to count them"), each with the
        # water under it, and the water trolled over in WATER_BIN_FT steps, so a plan can lay the day over the water his
        # fish were over (trip-summary.js hisFishWater()). At trolling speed, as everything else here.
        Dw = d['D']
        for p, z in AC.in_recording(Z, E, Dw, t):
            if slow[p] and np.isfinite(Dw[p]):
                arch_fish.append([round(float(Dw[p]), 1), round(float(z), 1)])
        ok = slow & np.isfinite(Dw)
        wb = np.floor(np.where(ok, Dw, 0) / WATER_BIN_FT).astype(int)
        for k in np.unique(wb[ok]):
            water_m[int(k)] += float(step[ok & (wb == k)].sum())
        bottoms.extend(d['D'][np.isfinite(d['D']) & slow].tolist())
        t_first = float(t[0]) if t_first is None else min(t_first, float(t[0]))
        t_last = float(t[-1]) if t_last is None else max(t_last, float(t[-1]))
        temps.extend(rec['temps'])
        temp_pts.extend(rec.get('temp_pts') or [])
        first = np.unique(np.floor(t), return_index=True)[1]
        secs.extend(np.c_[t[first], lat[first], lon[first], d['D'][first], sog[first]].tolist())
        sel = np.arange(0, len(t), 40)
        # A place it never had is None, which trip_record() leaves out: a NaN is not JSON, and one in what is sent would keep
        # the page from reading the trip at all (12/22: 4 in 21 Dec's track, none of them sent).
        track.extend([[round(float(lon[k]), 6), round(float(lat[k]), 6), round(float(d['D'][k]), 1) if np.isfinite(d['D'][k]) else None,
                       int(t[k])] if np.isfinite(lon[k]) and np.isfinite(lat[k]) else [None, None, None, int(t[k])] for k in sel])
        files_out.append({'file': name, 'channel': int(ch), 'columns': int(len(t)), 'how': how,
                          'from': datetime.fromtimestamp(t[0], S.EASTERN).strftime('%H:%M:%S'),
                          'to': datetime.fromtimestamp(t[-1], S.EASTERN).strftime('%H:%M:%S'), 'marks': len(marks)})
        say(f'{name}: 2D channel {ch}, {len(t):,} columns, {files_out[-1]["from"]}-{files_out[-1]["to"]}; {how}; '
            f'{used} two-minute stretches on the screen\'s scale, {len(marks):,} marks')
        del E, valid, d

    summary = {'trip': os.path.basename(folder), 'made': datetime.now(S.EASTERN).isoformat(timespec='seconds'),
               'files': files_out, 'recorded_min': round(rec_s / 60, 1), 'trolling_min': round(slow_s / 60, 1),
               'trolling_mph': [S.DRIFT_MPH, a.slow]}
    # THE DAY AND THE HOURS, for the app: a plan reads a trip by its date (trip-summary.js), and the folder's name is
    # the day the files came off the phone, not always the day they were made.
    if t_first is not None:
        summary['date'] = datetime.fromtimestamp(t_first, S.EASTERN).strftime('%Y-%m-%d')
        summary['from_t'], summary['to_t'] = int(t_first), int(t_last)
    if bottoms:
        summary['bottom_ft'] = [round(float(x), 1) for x in np.percentile(bottoms, [10, 50, 90])]
    if temps:
        summary['water_f'] = [round(float(min(temps)), 1), round(float(np.median(temps)), 1), round(float(max(temps)), 1)]
    wr = water_route(temp_pts)
    if wr:
        summary['water_route'] = wr
    say(f'Recorded {rec_s / 60:.0f} min, {slow_s / 60:.0f} min of it at trolling speed ({S.DRIFT_MPH}-{a.slow} mph).'
        + (f' Bottom {summary["bottom_ft"][0]:.0f}-{summary["bottom_ft"][2]:.0f} ft (p10-p90) at trolling speed.' if bottoms else '')
        + (f' Water {summary["water_f"][0]:.1f}-{summary["water_f"][2]:.1f} F.' if temps else ''))
    if wr:
        hm = lambda r: datetime.fromtimestamp(r[3], S.EASTERN).strftime('%H:%M')
        say(f'Water along the route: a reading a minute, {len(wr["pts"])} of them; warmest {wr["warmest"][2]:g} F at '
            f'{hm(wr["warmest"])}, coolest {wr["coolest"][2]:g} F at {hm(wr["coolest"])}.')
    # THE BAIT, APART FROM THE FISH (12/22, his "I am seeing bait at about 10-15 ft and big fish under it"): marks lit
    # deeper than S.MAX_THICK_FT a ping, which are not counted as marks. Where it sat, for him to read beside the fish.
    if bait_z:
        bq = [round(float(x), 1) for x in np.percentile(bait_z, [25, 50, 75])] if len(bait_z) >= 10 else None
        summary['bait_marks'] = len(bait_z)
        if bq:
            summary['bait_depth_ft_q'] = bq
        say(f'Bait (marks lit deeper than {S.MAX_THICK_FT:g} ft a ping, not counted as fish): {len(bait_z):,}'
            + (f', depth {bq[0]:g}/{bq[1]:g}/{bq[2]:g} ft (quartiles).' if bq else '.'))
    if false_bottoms:
        summary['false_bottoms'] = false_bottoms
        say(f'The bottom jumped more than {S.JUMP_FT:g} ft in one ping and came back {false_bottoms} time'
            f'{"s" if false_bottoms != 1 else ""} (something read as the bottom, as the bait at 15:06 on 12/22): '
            'no bottom there.')
    if not all_marks:
        say('No marks at trolling speed.')
        summary['marks'] = 0
    else:
        M = np.array([(z, ob, sol) for z, _, _, ob, sol, _, _, _ in all_marks], float)
        nb = int(M[:, 2].sum())
        say(f'{len(M):,} marks at trolling speed, {nb:,} of them solid arches (the bigger marks).')
        say(f'  all marks: {S.where_they_sat(M[:, 0], M[:, 1])}.')
        say(f'  solid arches: {S.where_they_sat(M[M[:, 2] > 0, 0], M[M[:, 2] > 0, 1])}.')
        q = lambda v: [round(float(x), 1) for x in np.percentile(v, [25, 50, 75])] if len(v) >= 10 else None
        summary['marks'] = len(M)
        summary['solid_arches'] = nb
        summary['marks_depth_ft_q'] = q(M[:, 0]); summary['marks_off_bottom_ft_q'] = q(M[:, 1])
        summary['arches_depth_ft_q'] = q(M[M[:, 2] > 0, 0]); summary['arches_off_bottom_ft_q'] = q(M[M[:, 2] > 0, 1])
        summary['within_6ft_of_bottom'] = round(float(np.mean(M[:, 1] <= 6)), 3)
        # THE WATER UNDER THEM: the bottom under each mark (its depth plus how far off the bottom it sat). A plan
        # needs both numbers, the depth to run a bait at and the water to look for them over (fishDepthEvidence()).
        A = M[M[:, 2] > 0]
        summary['marks_bottom_ft_q'] = q(M[:, 0] + M[:, 1]); summary['arches_bottom_ft_q'] = q(A[:, 0] + A[:, 1])
        if len(A):
            summary['arches_within_6ft_of_bottom'] = round(float(np.mean(A[:, 1] <= 6)), 3)
        # HOW DEEP THE FISH WENT (next step 3, 12/19), the deepest tenth of the marks. A thermocline could not be read
        # off these recordings: at his gain the middle of the water is recorded as zeros and the deep part brightens
        # with the gain's own ramp, so a faint band never stands out (9/26 and 12/5 read side by side, 12/19). Where
        # the fish went is what the sonar does measure, and the plan sets it against the oxygen line.
        if len(M) >= 10:
            summary['marks_depth_ft_p90'] = round(float(np.percentile(M[:, 0], 90)), 1)
        for z, pk, h, ob, sol, tt, la, lo in all_marks:
            i = int((z - S.LAYERS[0]) // 2)
            if not 0 <= i < len(S.LAYERS):
                continue
            for acc in (day, per_hour[h]):
                acc['all'][i] += 1
                if sol:
                    acc['big'][i] += 1
        rows, rel = S.table(day, keys)
        summary['layers'] = [{'from_ft': float(r[0]), 'km': round(float(r[1]), 2), 'marks': r[2], 'arches': r[3],
                              'per_volume': round(float(ra), 2), 'arches_per_volume': round(float(rb), 2)}
                             for r, ra, rb in zip(rows, rel['all'], rel['big'])]
        band = densest(day, 'big') or densest(day, 'all')
        if band:
            summary['densest_10ft'] = band
        say('')
        say("BY 2 FT LAYER, per volume of water (the cone taken out); the trip's average = 1.00")
        say('  layer ft     water km   marks  bigger    all  bigger')
        for r, ra, rb in zip(rows, rel['all'], rel['big']):
            say(f'  {r[0]:4.1f}-{r[0] + 2:4.1f}   {r[1]:7.1f}  {r[2]:6d} {r[3]:6d}   {ra:5.2f}  {rb:5.2f}')
        if band:
            say(f'The densest 10 ft of water for the {band["of"]}: {band["from_ft"]:g}-{band["to_ft"]:g} ft '
                f'({band["times_average"]:.2f}x the trip\'s average, {band["marks"]} marks).')
        say('')
        say(f'BY HOUR ({"/".join(sorted(zones))})')
        hours_out = []
        for h in sorted(per_hour):
            acc = per_hour[h]
            if not acc['all'].sum():
                continue
            b = densest(acc, 'all')
            hours_out.append({'hour': int(h), 'marks': int(acc['all'].sum()), 'arches': int(acc['big'].sum()),
                              'densest_10ft': b})
            say(f'  {h:02d}:00  {int(acc["all"].sum()):5d} marks, {int(acc["big"].sum())} solid arches'
                + (f'; thickest {b["from_ft"]:g}-{b["to_ft"]:g} ft' if b else ''))
        summary['by_hour'] = hours_out
        summary['arch_spots'] = [[round(lo, 6), round(la, 6), round(z, 1), int(tt)] for z, pk, h, ob, sol, tt, la, lo in all_marks if sol]
    summary['track'] = track
    if water_m:
        summary['water_fish'] = water_fish(arch_fish, water_m)
        water_fish_said(summary['water_fish'], say)
    ways = [] if a.t_from or a.t_to else ramp_ways(all_fixes)
    if ways:
        summary['ramp_ways'] = ways
        say('The ramp, as he left it and came back in, both as the way out: '
            + ', '.join(f'{w["way"]} {w["deg"]} degrees' for w in ways) + '.')
    summary['depths'] = {'cell_m': CELL_M, 'pts': depth_cells(secs)}
    near = []                                   # the bites and snags the wood is pictured near (12/21)
    if t_first is not None:
        trip_day = datetime.fromtimestamp(t_first, S.EASTERN).date()
        start = min(all_fixes, key=lambda q: q[0]) if all_fixes and not (a.t_from or a.t_to) else None
        bites = bites_for(folder, trip_day, secs, all_marks, say, launch=(start[1], start[2]) if start else None)
        summary['bites'] = bites
        snags = snag_stops(folder, trip_day, secs) + hazard_marks(trip_day)
        if snags:
            summary['snags'] = [{'t': int(round(g['t'])), 'lat': g['lat'], 'lon': g['lon']} for g in snags]
            say(f'Snags ({len(snags)}): ' + ', '.join(datetime.fromtimestamp(g['t'], S.EASTERN).strftime('%H:%M')
                                                      + (f' ({g["mph"][0]:g} to {g["mph"][1]:g} mph)' if g.get('mph') else ' (marked Hazard)')
                                                      for g in snags) + '.')
        mo = motor_summary(folder, trip_day, secs, say)   # 12/28: the motor's own status, when the log has it
        if mo:
            summary['motor'] = mo
        ch = chop_summary(folder, trip_day, secs, a.slow, say)   # 12/28: the chop he rode, when the log has it
        if ch:
            summary['chop'] = ch
        pu = push_summary(folder, trip_day, secs, a.slow, say, plan_wind(trip_day))   # 12/29: the push the boat felt
        if pu:
            summary['push'] = pu
        near = ([{'lat': b.get('lat'), 'lon': b.get('lon'), 'why': f'bite {b["time"][:5]}'} for b in bites]
                + [{'lat': g['lat'], 'lon': g['lon'],
                    'why': f'snag {datetime.fromtimestamp(g["t"], S.EASTERN).strftime("%H:%M")}'} for g in snags])
        if bites:
            say('')
            say(f'BITES ({len(bites)}, from the journal, his "Missed bite" marks and the Fish button): what the sonar showed in the minute '
                'and a half before each')
        for b in bites:
            what = {'catch': f'{b.get("species") or "fish"}' + (f' {b["length_in"]}"' if b.get('length_in') else ''),
                    'missed bite': 'missed bite', 'pause press': 'pause press, nothing logged',
                    'fish press': 'Fish pressed, nothing logged'}[b['kind']]
            line = f'  {b["time"]} {b.get("name") or ""} {what}: '
            if not b.get('sonar'):
                line += 'no sonar recording at the time'
            else:
                mk = b.get('marks') or []
                ar = [z for s, z, sol in mk if sol]
                line += (f'bottom {b["bottom_ft"][1]:g} ft' if b.get('bottom_ft') else 'no bottom')
                line += f', {b.get("mph", 0):g} mph' + (f', turning {b["turn_deg"]} deg' if b.get('turn_deg') else '')
                line += (f'; {len(mk)} marks before it' + (f', {len(ar)} arches at {min(ar):g}-{max(ar):g} ft' if ar else '')
                         if mk else '; no marks before it')
            say(line)
        bs = bites_summary(bites)
        if bs:
            summary['bites_summary'] = bs
            say(f'  Before the {bs["with_sonar"]} bites with sonar: '
                + (f'arches at {bs["arches_ft_q"][0]:g}-{bs["arches_ft_q"][2]:g} ft (middle half), ' if bs.get('arches_ft_q') else '')
                + (f'over {bs["bottom_ft_q"][0]:g}-{bs["bottom_ft_q"][2]:g} ft of water, ' if bs.get('bottom_ft_q') else '')
                + (f'at {bs["mph_q"][0]:g}-{bs["mph_q"][2]:g} mph' if bs.get('mph_q') else '') + '.')
    say(f'His depths: {len(summary["depths"]["pts"]):,} squares of {CELL_M} m with the bottom under the boat.')
    # WOOD (next step 4, 12/19): what stood up off the bottom under the boat, found and pictured by wood_from_trip.py on
    # TrollMap's own recordings (they carry the ClearVu the read needs). The read is his call; until then a count.
    if bins and not a.t_from and not a.t_to:
        try:
            import wood_from_trip
            w = wood_from_trip.run(folder, say, near=near)
            if w:
                summary['wood'] = w
        except Exception as e:                                  # never lose the summary over the wood
            say(f'Wood: not looked for ({type(e).__name__}: {e})')
    say('')
    say("Each number is the recording's, not a forecast. Per volume of water, so a deep layer is not favoured by the "
        "wider beam; a shallow layer swept by a narrow beam is a thin sample: read the km column.")
    base = a.out or 'trip_summary'
    text = '\n'.join(L) + '\n'
    open(os.path.join(folder, base + '.txt'), 'w', encoding='utf-8').write(text)
    with open(os.path.join(folder, base + '.json'), 'w', encoding='utf-8') as fh:
        json.dump(summary, fh, separators=(',', ':'))
    print(text)
    print(f'-> {os.path.join(folder, base)}.txt and .json')
    if base == 'trip_summary' and not a.no_send:
        send_pending(folder)


# ── HANDING IT TO THE APP ──────────────────────────────────────────────────────────────────────────────────────────
TRIP_DIR = re.compile(r'^\d{1,2}[A-Z][a-z]{2}\d{2}_Trip$')
MAX_BYTES = 800 * 1024          # cloud-sync.js holds a record under 900 KB (D1's 1 MB row); a little under that again


def repo_values():
    """The Worker's address and the sync token, read out of the page's own files so there is one copy of each.

    scripts\\ is a junction to TrollMap-Dev\\Scripts, so the repo is found from the file's real path, and the folder
    beside the junction is tried too."""
    here = os.path.dirname(os.path.realpath(__file__))
    for repo in (os.path.dirname(here), os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                                     'TrollMap-Dev')):
        try:
            state = open(os.path.join(repo, 'js', 'core', 'state.js'), encoding='utf-8').read()
            auth = open(os.path.join(repo, 'js', 'utils', 'worker-auth.js'), encoding='utf-8').read()
        except OSError:
            continue
        url = re.search(r"export const CF_WORKER_URL\s*=\s*'([^']+)'", state)
        tok = re.search(r"export const SYNC_TOKEN\s*=\s*'([^']+)'", auth)
        if url and tok:
            return url.group(1), tok.group(1)
    return None, None


def trip_record(summary):
    """What is sent: the summary with the keys the page files it under, and without the track.

    THE TRACK STAYS ON THE PC. Until 12/19 every page load pulled every synced record one at a time (the list's `since`
    was a number and the rows' times are text, so the Worker listed them all; cloud-sync.js now asks for what changed),
    and a day's track is most of a summary's size. What the page needs from it is where the trip was, so it gets the
    launch and a dozen points along the way (trip-summary.js finds the water from them). The whole JSON stays in the
    trip folder for what is built on the PC."""
    # 12/19: the arch spots stay on the PC too (32 KB on 30 Nov, and nothing on the page reads them); his depths go,
    # one middle reading a 10 m square (60 KB for a five-hour day), because the map's "My depths" draws them.
    rec = {k: v for k, v in summary.items() if k not in ('track', 'arch_spots')}
    pts = [p for p in (summary.get('track') or []) if p[0] is not None and p[1] is not None]
    if pts:
        rec['launch'] = pts[0][:2]
        step = max(1, len(pts) // 12)
        rec['along'] = [p[:2] for p in pts[::step]][:13]
    rec['id'] = rec['key'] = 'trip_' + summary['trip']
    rec['kind'] = 'trip_summary'
    # THE SENDING TIME, IN THE PAGE'S OWN SPELLING. The Worker lists what changed since a page last looked by comparing
    # these as strings, and the page writes `new Date().toISOString()`: a "-05:00" time, or the hour the summary was
    # made, would sort before a later look and never be listed.
    rec['lastModified'] = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%f')[:-3] + 'Z'
    return rec, json.dumps(rec, separators=(',', ':'), allow_nan=False).encode('utf-8')


def worth_sending(summary):
    """A recording with a time and a place, and something at trolling speed. A garage test has neither."""
    return bool(summary.get('files')) and bool(summary.get('track')) and (summary.get('trolling_min') or 0) > 0


def send_one(folder, url, token):
    """Send <folder>\\trip_summary.json unless what was last sent is the same. Returns a line saying what happened."""
    name = os.path.basename(folder)
    path = os.path.join(folder, 'trip_summary.json')
    if not os.path.exists(path):
        return None
    raw = open(path, 'rb').read()
    digest = hashlib.sha256(raw).hexdigest()
    sent = os.path.join(folder, 'trip_summary.sent')
    if os.path.exists(sent) and open(sent, encoding='utf-8').read().split()[:1] == [digest]:
        return None
    summary = json.loads(raw.decode('utf-8'))
    if not worth_sending(summary):
        open(sent, 'w', encoding='utf-8').write(f'{digest}\nnot sent: no time and place, or nothing at trolling speed\n')
        return f'{name}: nothing to send (no time and place, or nothing at trolling speed)'
    rec, body = trip_record(summary)
    if len(body) > MAX_BYTES:
        return f'{name}: not sent -- {len(body):,} bytes is more than a synced record can hold'
    # A NAME OF ITS OWN. Cloudflare turns Python's default User-Agent away before the Worker sees it ("error code:
    # 1010", 12/18, the first try).
    req = urllib.request.Request(f'{url}/sync/item/trip/{rec["id"]}', data=body, method='POST',
                                 headers={'Content-Type': 'application/json', 'X-Sync-Token': token,
                                          'User-Agent': 'TrollMap-trip-reader/1'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            reply = json.loads(r.read().decode('utf-8') or '{}')
    except urllib.error.HTTPError as e:
        text = ' '.join(e.read().decode('utf-8', 'replace').split())[:200]
        if e.code == 400 and 'unknown type' in text:
            return f'{name}: not sent -- the Worker does not take trip summaries yet (it will once the page is pushed); ' \
                   'it goes with the next run'
        return f'{name}: not sent -- the Worker answered {e.code}: {text}; it goes with the next run'
    except (urllib.error.URLError, OSError) as e:
        return f'{name}: not sent -- no answer from the Worker ({e}); it goes with the next run'
    open(sent, 'w', encoding='utf-8').write(f'{digest}\nsent {datetime.now(S.EASTERN).isoformat(timespec="seconds")} '
                                            f'as trip/{rec["id"]}, {len(body):,} bytes\n')
    return f'{name}: sent to the app as trip/{rec["id"]} ({reply.get("bytes", len(body)):,} bytes)'


def send_pending(folder):
    """This trip first, then any trip folder beside it whose summary has not gone (newest folder first)."""
    url, token = repo_values()
    if not url or not token:
        print('Not sent: the Worker address or the sync token was not found in the repo (js/core/state.js, '
              'js/utils/worker-auth.js)')
        return
    root = os.path.dirname(folder)
    others = [os.path.join(root, n) for n in os.listdir(root)
              if TRIP_DIR.match(n) and os.path.normcase(os.path.join(root, n)) != os.path.normcase(folder)]
    others.sort(key=lambda p: os.path.getmtime(p), reverse=True)
    for f in [folder] + others:
        line = send_one(f, url, token)
        if line:
            print(line)


def densest(acc, k, width_ft=10):
    """The 10 ft of water with the most marks per volume (density less one standard error, as sonar_depths' summary)."""
    sel = acc['dist'] > 0
    if not sel.any() or not acc[k].sum():
        return None
    vol = acc['dist'] / 100 * (S.LAYERS + 1)
    avg = acc[k][sel].sum() / vol[sel].sum()
    nl = width_ft // 2
    best = None
    for i in range(len(S.LAYERS) - nl + 1):
        g = list(range(i, i + nl))
        if not sel[g].all():
            continue
        n, v = acc[k][g].sum(), vol[g].sum()
        score = (n - np.sqrt(n)) / v
        if best is None or score > best[0]:
            best = (score, i, int(n), n / v)
    if not best:
        return None
    _, i, n, dv = best
    return {'of': 'solid arches' if k == 'big' else 'marks', 'from_ft': float(S.LAYERS[i]),
            'to_ft': float(S.LAYERS[i] + 2 * nl), 'times_average': round(float(dv / avg), 2), 'marks': n}


if __name__ == '__main__':
    main()
