#!/usr/bin/env python3
"""satellite_water.py -- what the satellites saw of a lake's water: how clear (Sentinel-2) and how warm (Landsat).

Personal use only, not for distribution or resale; not for navigation.

Ryan, 12/28: "What is out in the world on my boat that would make the planner better? What would help make sure that the sweeps
actually get to where the fish are? Is there data or sources that we haven't tapped yet?", then "Start where you want and work
your way through", and of which to build first, "Whichever makes the most sense".

CHECKED BEFORE BUILT (claude/WHAT_ELSE_IS_OUT_THERE_FOR_THE_PLANNER_2026-12-28.md):
  - CLARITY. On Wateree, 153 of the state's Secchi readings (the stations the app's own clarity reads) against a Sentinel-2 pass
    within a day: log Secchi against log red, r = -0.67; the Secchi it predicts off by 0.48 ft median, p90 1.4 ft. Today the app's
    clarity is a rain model on the Secchi average. Sentinel-2 passes about every 5 days; Wateree was clear five times in December.
  - TEMPERATURE. Wateree 11/9, Landsat 9 at 11 AM against his ECHOMAP within the hour: his minus the satellite -0.7 F median, the
    two rising and falling together along his route (r = +0.68). Across a lake: 1.1-1.4 F in winter, 4-8 F in March and April
    (the time of Braschler 1988's run up the rivers at 57 F), 2.6-3.6 F through summer and fall. Clear passes are rarer.

WHAT IT DOES
  fit   the lake's own clarity rule: each Secchi reading at the app's stations (/lake-clarity measured.stations, the Water
        Quality Portal) against a Sentinel-2 L2A pass within FIT_DAYS, the red band over water pixels (scene class 6) in a
        FIT_BOX_DEG box; Secchi = a x red^b, fitted in logs. A lake's water is its own (red clay, tannin), so no lake borrows
        another's rule. Writes registry/satellite/<slug>.fit.json.
  seen  the newest clear pass of each within --days before --date: Sentinel-2 red over the lake (inside its boundary, off the
        shore by a pixel) through the lake's rule to feet of Secchi, and Landsat surface temperature (pixel QA water, no cloud)
        in F; each in CELL_M squares, with the lake's p10/p50/p90 and how much of the lake was clear. Writes
        registry/satellite/<slug>.seen.json and a picture in _reports.

Both read only: Planetary Computer's STAC and its data API (Microsoft; free, no account), the Water Quality Portal, and the app's
/lake-clarity with the page's own address and token (never printed). Every number named below as mine is mine.

    python F:\\TrollMapPipeline\\scripts\\satellite_water.py fit --slug wateree_lake --lake "Lake Wateree"
    python F:\\TrollMapPipeline\\scripts\\satellite_water.py seen --slug wateree_lake [--date 2026-12-28] [--days 10]
"""
import argparse, csv, io, json, math, os, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import numpy as np

ROOT = r'F:\TrollMapPipeline'
REPO = os.path.join(ROOT, 'TrollMap-Dev')
OUT_DIR = os.path.join(ROOT, 'registry', 'satellite')
REPORTS = os.path.join(ROOT, '_reports')
STAC = 'https://planetarycomputer.microsoft.com/api/stac/v1/search'
DATA = 'https://planetarycomputer.microsoft.com/api/data/v1/item/crop/'
UA = {'User-Agent': 'TrollMap-satellite-water/1'}

FIT_DAYS = 1            # mine: a pass within a day of the Secchi reading
FIT_BOX_DEG = 0.00075   # mine: about 150 m across
FIT_MIN_PX = 20         # mine: water pixels in that box
FIT_MIN_N = 30          # mine: readings before a lake has a rule of its own
CLOUD_MAX = 60          # mine: the scene's own cloud cover, %; the pixels decide after that
CELL_M = 250            # mine: the squares the lake is told in
PIX_M = 30              # Sentinel-2 red is 10 m and Landsat's thermal 100 m (given at 30): read both at 30
MIN_CLEAR = 0.3         # mine: a pass that saw under 30% of the lake is not the lake
SCL_WATER = 6           # Sentinel-2 scene classification: water


def get(url, data=None, ctype=None, timeout=120):
    h = dict(UA)
    if ctype:
        h['Content-Type'] = ctype
    with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=h), timeout=timeout) as r:
        return r.read()


def stac(collection, geom, t0, t1, limit=50):
    """Items of a collection over a bbox [w,s,e,n] or a point [lon,lat], newest first."""
    body = {'collections': [collection], 'datetime': f'{t0}T00:00:00Z/{t1}T23:59:59Z', 'limit': limit,
            'query': {'eo:cloud_cover': {'lt': CLOUD_MAX}}}
    if len(geom) == 2:
        body['intersects'] = {'type': 'Point', 'coordinates': list(geom)}
    else:
        body['bbox'] = list(geom)
    fs = json.loads(get(STAC, json.dumps(body).encode(), 'application/json'))['features']
    return sorted(fs, key=lambda f: f['properties']['datetime'], reverse=True)


def crop(collection, item, bbox, asset, wh):
    """One asset of one item over bbox, resampled to wh = (width, height), as [data, mask] (numpy)."""
    q = urllib.parse.urlencode({'collection': collection, 'item': item, 'assets': asset, 'nodata': 0,
                                'width': wh[0], 'height': wh[1]})
    raw = get(DATA + ','.join(f'{v:.6f}' for v in bbox) + '.npy?' + q)
    return np.load(io.BytesIO(raw), allow_pickle=False)


def s2_red(dn, baseline):
    """Sentinel-2 L2A red DN to reflectance: from processing baseline 04.00 (2022) on, the DN carries an offset of 1000."""
    dn = np.asarray(dn, float)
    return (dn - 1000.0) / 10000.0 if float(baseline or 0) >= 4 else dn / 10000.0


def landsat_f(dn):
    """Landsat Collection 2 Level-2 surface temperature DN to F (USGS scale 0.00341802, offset 149 K)."""
    return (np.asarray(dn, float) * 0.00341802 + 149.0 - 273.15) * 9 / 5 + 32


def landsat_clear_water(qa):
    """Pixel QA: water (bit 7) and none of dilated cloud, cirrus, cloud, shadow (bits 1-4)."""
    q = np.asarray(qa, np.int64)
    return (((q >> 7) & 1) == 1) & ((((q >> 1) | (q >> 2) | (q >> 3) | (q >> 4)) & 1) == 0)


def fit_rule(pairs):
    """Secchi = a x red^b fitted in logs over [(red, secchi_ft)]: {a, b, r, n, median_err_ft, p90_err_ft} or None."""
    P = [(r, s) for r, s in pairs if r > 0 and s > 0]
    if len(P) < 3:
        return None
    x, y = np.log([p[0] for p in P]), np.log([p[1] for p in P])
    b, c = np.polyfit(x, y, 1)
    err = np.abs(np.exp(c + b * x) - np.exp(y))
    return {'a': round(float(math.exp(c)), 5), 'b': round(float(b), 4), 'r': round(float(np.corrcoef(x, y)[0, 1]), 3),
            'n': len(P), 'median_err_ft': round(float(np.median(err)), 2), 'p90_err_ft': round(float(np.percentile(err, 90)), 2)}


def secchi_from(red, rule):
    red = np.asarray(red, float)
    with np.errstate(invalid='ignore', divide='ignore'):
        return np.where(red > 0, rule['a'] * np.power(np.where(red > 0, red, 1.0), rule['b']), np.nan)


def cells(lon, lat, val, cell_m=CELL_M):
    """Values on a pixel grid to squares of cell_m: [[lon, lat, median, n]] for the squares with any value."""
    ok = np.isfinite(val)
    if not ok.any():
        return []
    lat0 = float(np.nanmean(lat[ok]))
    kx = 111320 * math.cos(math.radians(lat0))
    ix = np.floor(lon[ok] * kx / cell_m).astype(np.int64)
    iy = np.floor(lat[ok] * 110540 / cell_m).astype(np.int64)
    key = ix * 1000003 + iy
    order = np.argsort(key)
    k, v, lo, la = key[order], val[ok][order], lon[ok][order], lat[ok][order]
    starts = np.r_[0, np.nonzero(np.diff(k))[0] + 1, len(k)]
    out = []
    for a, b in zip(starts[:-1], starts[1:]):
        out.append([round(float(np.mean(lo[a:b])), 5), round(float(np.mean(la[a:b])), 5), round(float(np.median(v[a:b])), 2),
                    int(b - a)])
    return out


def repo_values():
    url = re.search(r"export const CF_WORKER_URL\s*=\s*'([^']+)'", open(os.path.join(REPO, 'js', 'core', 'state.js'), encoding='utf-8').read())
    tok = re.search(r"export const SYNC_TOKEN\s*=\s*'([^']+)'", open(os.path.join(REPO, 'js', 'utils', 'worker-auth.js'), encoding='utf-8').read())
    return (url.group(1) if url else None), (tok.group(1) if tok else None)


def app_stations(lake):
    url, tok = repo_values()
    q = urllib.parse.urlencode({'lake': lake, 'n': str(time.time())})
    d = json.loads(urllib.request.urlopen(urllib.request.Request(f'{url}/lake-clarity?{q}', headers={**UA, 'X-Sync-Token': tok}),
                                          timeout=60).read().decode())
    return ((d.get('measured') or {}).get('stations')) or []


def wqp_secchi(site, since):
    q = urllib.parse.urlencode({'siteid': site, 'characteristicName': 'Depth, Secchi disk depth', 'startDateLo': since,
                                'mimeType': 'csv', 'dataProfile': 'resultPhysChem', 'providers': 'STORET'})
    out = []
    for r in csv.DictReader(io.StringIO(get('https://www.waterqualitydata.us/data/Result/search?' + q).decode('utf-8', 'replace'))):
        try:
            v = float(r.get('ResultMeasureValue'))
        except (TypeError, ValueError):
            continue
        u = (r.get('ResultMeasure/MeasureUnitCode') or '').lower()
        ft = v * 3.28084 if u in ('m', 'meters') else v / 30.48 if u == 'cm' else v / 12 if u == 'in' else v
        out.append((r['ActivityStartDate'], round(ft, 2)))
    return out


def fit(slug, lake, since='06-01-2017', jobs=6, say=print):
    stations = app_stations(lake)
    if not stations:
        say(f'{lake}: the app has no Secchi stations for it; no rule.')
        return None
    readings = []
    for s in stations:
        try:
            readings += [{'site': s['id'], 'lat': s['lat'], 'lon': s['lon'], 'date': d, 'ft': ft} for d, ft in wqp_secchi(s['id'], since)]
        except Exception as e:
            say(f"  {s['id']}: the Water Quality Portal did not answer ({type(e).__name__})")
        time.sleep(0.3)
    say(f'{lake}: {len(stations)} stations, {len(readings)} Secchi readings since {since}')

    def one(r):
        d = datetime.strptime(r['date'], '%Y-%m-%d')
        try:
            fs = stac('sentinel-2-l2a', [r['lon'], r['lat']], f'{d - timedelta(days=FIT_DAYS):%Y-%m-%d}', f'{d + timedelta(days=FIT_DAYS):%Y-%m-%d}', 10)
        except Exception:
            return None
        bb = [r['lon'] - FIT_BOX_DEG, r['lat'] - FIT_BOX_DEG, r['lon'] + FIT_BOX_DEG, r['lat'] + FIT_BOX_DEG]
        for f in fs:
            try:
                b4 = crop('sentinel-2-l2a', f['id'], bb, 'B04', (15, 15))
                scl = crop('sentinel-2-l2a', f['id'], bb, 'SCL', (15, 15))
            except Exception:
                continue
            w = (scl[0] == SCL_WATER) & (b4[1] > 0) & (b4[0] > 0)
            if w.sum() < FIT_MIN_PX:
                continue
            red = float(np.median(s2_red(b4[0][w], f['properties'].get('s2:processing_baseline'))))
            return {**r, 'pass': f['properties']['datetime'][:10], 'item': f['id'], 'red': round(red, 4)}
        return None

    with ThreadPoolExecutor(jobs) as ex:
        pairs = [p for p in ex.map(one, readings) if p]
    rule = fit_rule([(p['red'], p['ft']) for p in pairs])
    out = {'slug': slug, 'lake': lake, 'made': datetime.now(timezone.utc).isoformat(timespec='seconds'), 'readings': len(readings),
           'pairs': pairs, 'rule': rule if rule and rule['n'] >= FIT_MIN_N else None,
           'why': None if rule and rule['n'] >= FIT_MIN_N else f'{len(pairs)} readings with a clear pass, under {FIT_MIN_N}'}
    os.makedirs(OUT_DIR, exist_ok=True)
    json.dump(out, open(os.path.join(OUT_DIR, f'{slug}.fit.json'), 'w', encoding='utf-8'), indent=1)
    if out['rule']:
        r = out['rule']
        say(f"  rule: Secchi = {r['a']} x red^{r['b']} (r {r['r']:+.2f}, n {r['n']}); off by {r['median_err_ft']} ft median, p90 {r['p90_err_ft']}")
    else:
        say(f"  no rule: {out['why']}")
    return out


def boundary(slug):
    from shapely.geometry import shape
    from shapely.ops import unary_union
    g = json.load(open(os.path.join(ROOT, 'registry', 'boundaries', f'{slug}.geojson'), encoding='utf-8'))
    geom = unary_union([shape(f['geometry']) for f in g['features']])
    return geom, list(geom.bounds)


def grid_for(bbox):
    lat0 = (bbox[1] + bbox[3]) / 2
    w = int(round((bbox[2] - bbox[0]) * 111320 * math.cos(math.radians(lat0)) / PIX_M))
    h = int(round((bbox[3] - bbox[1]) * 110540 / PIX_M))
    s = max(w, h) / 1500.0                       # the data API's own limit; a bigger lake is read coarser
    if s > 1:
        w, h = int(w / s), int(h / s)
    lon = bbox[0] + (np.arange(w) + 0.5) / w * (bbox[2] - bbox[0])
    lat = bbox[3] - (np.arange(h) + 0.5) / h * (bbox[3] - bbox[1])
    LON, LAT = np.meshgrid(lon, lat)
    return (w, h), LON, LAT


def inside(geom, LON, LAT):
    import shapely
    from scipy import ndimage
    m = shapely.contains_xy(geom, LON, LAT)
    return ndimage.binary_erosion(m, iterations=1)    # a pixel off the shore (mine): the shore pixels read the bank


def summary(v):
    v = v[np.isfinite(v)]
    return [round(float(np.percentile(v, q)), 1) for q in (10, 50, 90)] if v.size else None


def seen(slug, date=None, days=10, say=print):
    geom, bb = boundary(slug)
    pad = 0.002
    bbox = [bb[0] - pad, bb[1] - pad, bb[2] + pad, bb[3] + pad]
    wh, LON, LAT = grid_for(bbox)
    lake = inside(geom, LON, LAT)
    end = datetime.strptime(date, '%Y-%m-%d') if date else datetime.now()
    t0, t1 = f'{end - timedelta(days=days):%Y-%m-%d}', f'{end:%Y-%m-%d}'
    out = {'slug': slug, 'made': datetime.now(timezone.utc).isoformat(timespec='seconds'), 'to': t1, 'days': days, 'cell_m': CELL_M}
    fitp = os.path.join(OUT_DIR, f'{slug}.fit.json')
    rule = (json.load(open(fitp, encoding='utf-8')).get('rule') if os.path.exists(fitp) else None)

    # clarity, Sentinel-2
    if not rule:
        out['clarity'] = {'why': 'no clarity rule of its own for this lake yet (fit first)' if not os.path.exists(fitp)
                          else 'too few Secchi readings with a clear pass for a rule of its own'}
    else:
        out['clarity'] = {'why': f'no Sentinel-2 pass from {t0} to {t1} saw {MIN_CLEAR:.0%} of the lake clear'}
        for f in stac('sentinel-2-l2a', bbox, t0, t1):
            try:
                b4 = crop('sentinel-2-l2a', f['id'], bbox, 'B04', wh)
                scl = crop('sentinel-2-l2a', f['id'], bbox, 'SCL', wh)
            except Exception as e:
                say(f"  {f['id']}: not read ({type(e).__name__})"); continue
            w = lake & (scl[0] == SCL_WATER) & (b4[1] > 0) & (b4[0] > 0)
            share = float(w.sum()) / max(int(lake.sum()), 1)
            if share < MIN_CLEAR:
                continue
            red = np.where(w, s2_red(b4[0], f['properties'].get('s2:processing_baseline')), np.nan)
            sec = secchi_from(red, rule)
            out['clarity'] = {'pass': f['properties']['datetime'][:16] + 'Z', 'item': f['id'], 'clear_share': round(share, 2),
                              'secchi_ft_p10_50_90': summary(sec), 'rule': rule,
                              'cells': cells(LON, LAT, np.where(w, sec, np.nan)), 'cols': ['lon', 'lat', 'secchi_ft', 'px']}
            out['_sec'] = sec
            break
    # temperature, Landsat
    out['temperature'] = {'why': f'no Landsat pass from {t0} to {t1} saw {MIN_CLEAR:.0%} of the lake clear'}
    for f in stac('landsat-c2-l2', bbox, t0, t1):
        if not str(f['properties'].get('platform', '')).startswith('landsat-'):
            continue
        try:
            st = crop('landsat-c2-l2', f['id'], bbox, 'lwir11', wh)
            qa = crop('landsat-c2-l2', f['id'], bbox, 'qa_pixel', wh)
        except Exception as e:
            say(f"  {f['id']}: not read ({type(e).__name__})"); continue
        w = lake & landsat_clear_water(qa[0]) & (st[1] > 0) & (st[0] > 0)
        share = float(w.sum()) / max(int(lake.sum()), 1)
        if share < MIN_CLEAR:
            continue
        F = np.where(w, landsat_f(st[0]), np.nan)
        out['temperature'] = {'pass': f['properties']['datetime'][:16] + 'Z', 'item': f['id'], 'clear_share': round(share, 2),
                              'f_p10_50_90': summary(F), 'cells': cells(LON, LAT, F), 'cols': ['lon', 'lat', 'f', 'px']}
        out['_f'] = F
        break
    pics = picture(slug, bbox, out)
    sec, F = out.pop('_sec', None), out.pop('_f', None)
    os.makedirs(OUT_DIR, exist_ok=True)
    json.dump(out, open(os.path.join(OUT_DIR, f'{slug}.seen.json'), 'w', encoding='utf-8'))
    c, t = out['clarity'], out['temperature']
    say(f'{slug}, {t0} to {t1}:')
    say('  clarity: ' + (f"{c['pass'][:10]}, {c['clear_share']:.0%} of the lake clear, Secchi {c['secchi_ft_p10_50_90'][0]}-"
                         f"{c['secchi_ft_p10_50_90'][2]} ft (p10-p90), middle {c['secchi_ft_p10_50_90'][1]}" if 'pass' in c else c['why']))
    say('  temperature: ' + (f"{t['pass'][:10]}, {t['clear_share']:.0%} clear, {t['f_p10_50_90'][0]}-{t['f_p10_50_90'][2]} F (p10-p90), "
                             f"middle {t['f_p10_50_90'][1]}" if 'pass' in t else t['why']))
    if pics:
        say(f'  picture: {pics}')
    return out


def picture(slug, bbox, out):
    panels = [(k, out.get('_sec' if k == 'clarity' else '_f')) for k in ('clarity', 'temperature')]
    panels = [(k, a) for k, a in panels if a is not None]
    if not panels:
        return None
    try:
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
    except Exception:
        return None
    fig, axes = plt.subplots(1, len(panels), figsize=(6.5 * len(panels), 6.5), dpi=110, squeeze=False)
    for ax, (k, a) in zip(axes[0], panels):
        lo, hi = np.nanpercentile(a, 2), np.nanpercentile(a, 98)
        im = ax.imshow(a, extent=[bbox[0], bbox[2], bbox[1], bbox[3]], cmap='YlGnBu' if k == 'clarity' else 'turbo',
                       vmin=lo, vmax=hi, origin='upper')
        plt.colorbar(im, ax=ax, label='Secchi, ft (deeper = clearer)' if k == 'clarity' else 'surface, F', fraction=0.046)
        ax.set_title(f"{slug}: {'clarity' if k == 'clarity' else 'water temperature'}, {out[k]['pass'][:10]}", fontsize=10)
        ax.set_xticks([]); ax.set_yticks([])
    fig.tight_layout()
    os.makedirs(REPORTS, exist_ok=True)
    p = os.path.join(REPORTS, f'satellite_{slug}.png')
    fig.savefig(p)
    plt.close(fig)
    return p


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('fit'); a.add_argument('--slug', required=True); a.add_argument('--lake', required=True)
    a.add_argument('--since', default='06-01-2017'); a.add_argument('--jobs', type=int, default=6)
    b = sub.add_parser('seen'); b.add_argument('--slug', required=True); b.add_argument('--date'); b.add_argument('--days', type=int, default=10)
    o = ap.parse_args()
    if o.cmd == 'fit':
        fit(o.slug, o.lake, o.since, o.jobs)
    else:
        seen(o.slug, o.date, o.days)


if __name__ == '__main__':
    main()
