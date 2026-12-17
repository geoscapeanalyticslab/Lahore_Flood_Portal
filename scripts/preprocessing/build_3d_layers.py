"""Features for the 3D city view (runs in layers3d.yml).

    python build_3d_layers.py <raw dir> <out dir>

Writes newline-delimited GeoJSON for tippecanoe:
  buildings.geojsonseq  every Overture building footprint in the model area.
      h  = height in metres when the source gives it (OpenStreetMap height,
           or building:levels x 3.2 m); otherwise absent
      hs = 'osm-height' | 'osm-levels' | 'none'
      c  = 0..4 colour index (decoration only, from the feature id)
      n  = storeys used for drawing: from h where mapped, otherwise an
           illustrative Lahore-like count from footprint size + id hash
           (most houses 2-3 storeys, plazas 3-5, a few towers) — NOT measured
  roofx.geojsonseq      roof-top details for the close-up view, placed by rule:
      a stair room ("mumty", k=m) on most houses and a water tank (k=t) on top;
      b/t = base/top height (m), c = colour index
  trees.geojsonseq      tree crowns: OpenStreetMap natural=tree points, plus one
      crown every ~20 m on ESA WorldCover 2021 "tree cover" pixels (10 m), as a
      small hexagon with r (crown radius, m) and h (top height, m) — the size is a
      display convention, not a measurement.
  roads.geojsonseq      OSM roads (for placing illustrative vehicles)
"""
import hashlib, json, math, os, sys
import numpy as np
import duckdb
import rasterio

from shapely.geometry import shape, Point, Polygon
from shapely import affinity
from shapely.prepared import prep

RAW, OUT = sys.argv[1], sys.argv[2]
# Only Lahore District is shown: every feature must touch the district polygon.
_d = json.load(open(os.path.join(os.path.dirname(__file__), "..", "..", "public/data/boundary/lahore_district.geojson")))
DIST = prep(shape(_d["features"][0]["geometry"]))
os.makedirs(OUT, exist_ok=True)
W, S, E, N = map(float, os.environ.get("BBOX", "73.96,31.17,74.69,31.75").split(","))

# ---------------------------------------------------------------- buildings
con = duckdb.connect()
con.execute("INSTALL spatial; LOAD spatial; SET geometry_always_xy = true;")
rows = con.execute("""
SELECT id, ST_AsGeoJSON(geometry) g, height, num_floors, sources[1].dataset ds
FROM read_parquet('buildings.parquet')
""").fetchall()
stats = {"total": 0, "osm-height": 0, "osm-levels": 0, "none": 0, "roofx": 0}
M2 = 111320.0 ** 2 * math.cos(math.radians(31.5))  # m² per square degree here


def storeys(area, r):
    """Illustrative storey count for an unmapped building (Lahore-like mix)."""
    table = [
        (40, [(0.4, 1), (1.0, 2)]),
        (120, [(0.45, 2), (0.85, 3), (1.0, 4)]),
        (400, [(0.25, 2), (0.65, 3), (0.9, 4), (1.0, 5)]),
        (1500, [(0.3, 3), (0.65, 4), (0.9, 5), (1.0, 6)]),
        (1e12, [(0.3, 2), (0.6, 4), (0.85, 6), (1.0, 9)]),
    ]
    for lim, opts in table:
        if area < lim:
            for cut, n in opts:
                if r < cut:
                    return n
    return 3


def box(cx, cy, w, d, ang, lat):
    """w x d metre rectangle centred at (cx, cy) degrees, rotated by ang degrees."""
    kx = 1 / (111320.0 * math.cos(math.radians(lat))); ky = 1 / 111320.0
    pts = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]
    a = math.radians(ang)
    return Polygon([(cx + (x * math.cos(a) - y * math.sin(a)) * kx, cy + (x * math.sin(a) + y * math.cos(a)) * ky) for x, y in pts])


fx = open(os.path.join(OUT, "roofx.geojsonseq"), "w")
with open(os.path.join(OUT, "buildings.geojsonseq"), "w") as f:
    for bid, g, h, fl, ds in rows:
        geom = shape(json.loads(g))
        if not DIST.intersects(geom):
            continue
        hx = hashlib.md5(str(bid).encode()).hexdigest()
        p = {"c": int(hx[:2], 16) % 5}
        r1, r2, r3 = int(hx[2:6], 16) / 65536, int(hx[6:10], 16) / 65536, int(hx[10:14], 16) / 65536
        area = geom.area * M2
        if h is not None and 2 <= h <= 400:
            p["h"] = round(float(h), 1); p["hs"] = "osm-height"
        elif fl is not None and 1 <= fl <= 120:
            p["h"] = round(float(fl) * 3.2, 1); p["hs"] = "osm-levels"
        else:
            p["hs"] = "none"
        p["n"] = max(1, round(p["h"] / 3.2)) if "h" in p else storeys(area, r1)
        # roof-tops on houses and small blocks (not on big sheds or towers)
        if 50 <= area <= 3000 and p["n"] <= 8 and geom.geom_type == "Polygon":
            try:
                top = p["n"] * 3.2 + 0.3
                mrr = geom.minimum_rotated_rectangle
                xs, ys = mrr.exterior.coords.xy
                ang = math.degrees(math.atan2((ys[1] - ys[0]) * 111320.0, (xs[1] - xs[0]) * 111320.0 * math.cos(math.radians(ys[0]))))
                rp = geom.representative_point()
                # stair room towards one corner of the roof
                cx, cy = rp.x + (xs[int(r2 * 4)] - rp.x) * 0.45, rp.y + (ys[int(r2 * 4)] - rp.y) * 0.45
                lat = rp.y
                parts = []
                mm = box(cx, cy, 2.8, 3.2, ang, lat)
                tank_base = top
                if r3 < 0.8 and geom.contains(mm):
                    parts.append({"k": "m", "b": top, "t": round(top + 2.6, 2), "c": p["c"], "g": mm})
                    tank_base = top + 2.6
                    tx, ty = cx, cy
                else:
                    tx, ty = rp.x, rp.y
                tk = box(tx, ty, 1.5, 1.5, ang + 45 * (r3 > 0.5), lat)
                if geom.buffer(0).contains(tk) or tank_base > top:
                    parts.append({"k": "t", "b": round(tank_base, 2), "t": round(tank_base + 1.4, 2), "c": int(hx[14:16], 16) % 3, "g": tk})
                for q in parts:
                    gg = q.pop("g")
                    fx.write(json.dumps({"type": "Feature", "properties": q, "geometry": {"type": "Polygon", "coordinates": [list(map(list, gg.exterior.coords))]}}) + "\n")
                    stats["roofx"] += 1
            except Exception:
                pass
        stats[p["hs"]] += 1
        stats["total"] += 1
        f.write('{"type":"Feature","properties":%s,"geometry":%s}\n' % (json.dumps(p), g))
fx.close()
print("buildings", stats)

# ---------------------------------------------------------------- trees
# Each tree is drawn in low-poly parts so it reads as a tree, not a block:
# a wooden trunk and two branches, and a crown of lumps. Positions are real
# (OpenStreetMap trees, ESA WorldCover tree-cover pixels); size and shape are a
# display convention, not measurements.
def ngon(lon, lat, r_m, n=10, rot=0.0):
    dlat = r_m / 111320.0
    dlon = r_m / (111320.0 * math.cos(math.radians(lat)))
    ring = [[round(lon + dlon * math.cos(rot + 2 * math.pi * k / n), 7), round(lat + dlat * math.sin(rot + 2 * math.pi * k / n), 7)]
            for k in range(n)]
    ring.append(ring[0])
    return {"type": "Polygon", "coordinates": [ring]}

def box(lon, lat, length_m, width_m, ang):
    """thin rectangle from (lon, lat) outwards along angle ang (a branch seen from above)"""
    kx = 1 / (111320.0 * math.cos(math.radians(lat))); ky = 1 / 111320.0
    ux, uy = math.cos(ang), math.sin(ang)
    px, py = -uy * width_m / 2, ux * width_m / 2
    pts = [(px, py), (ux * length_m + px, uy * length_m + py), (ux * length_m - px, uy * length_m - py), (-px, -py)]
    ring = [[round(lon + x * kx, 7), round(lat + y * ky, 7)] for x, y in pts]
    ring.append(ring[0])
    return {"type": "Polygon", "coordinates": [ring]}

def tree_parts(lo, la, r, h, g):
    """A low-poly tree: a wooden trunk you can see, two branches spreading under the
    crown, and a crown made of lumps (two side lumps and a rounded top)."""
    rot = (lo * 1e5 % 1.0) * math.pi
    kx = 1 / (111320.0 * math.cos(math.radians(la))); ky = 1 / 111320.0
    g2 = (g + 1) % 4
    off = r * 0.38
    a1, a2 = rot, rot + math.pi * 0.9
    parts = [
        # wood: trunk up into the crown, two branches
        {"p": "t", "b": 0, "t": round(h * 0.62, 1), "g": g, "geom": ngon(lo, la, max(0.45, r * 0.13), 6, rot)},
        {"p": "w", "b": round(h * 0.40, 1), "t": round(h * 0.45, 1), "g": g, "geom": box(lo, la, r * 0.75, 0.35, a1 + 0.4)},
        {"p": "w", "b": round(h * 0.44, 1), "t": round(h * 0.49, 1), "g": g, "geom": box(lo, la, r * 0.7, 0.35, a2 - 0.3)},
        # crown: two lumps side by side, a big middle and a rounded top
        {"p": "c", "b": round(h * 0.47, 1), "t": round(h * 0.76, 1), "g": g2, "geom": ngon(lo + math.cos(a1) * off * kx, la + math.sin(a1) * off * ky, r * 0.62, 8, rot)},
        {"p": "c", "b": round(h * 0.50, 1), "t": round(h * 0.80, 1), "g": g, "geom": ngon(lo + math.cos(a2) * off * kx, la + math.sin(a2) * off * ky, r * 0.6, 8, rot + 0.5)},
        {"p": "c", "b": round(h * 0.70, 1), "t": round(h, 1), "g": g, "geom": ngon(lo, la, r * 0.58, 8, rot + 0.3)},
    ]
    return parts

rng = np.random.default_rng(7)
ntree = 0
with open(os.path.join(OUT, "trees.geojsonseq"), "w") as f:
    def put(lo, la, r, h, src):
        global ntree
        g = int(rng.integers(0, 4))
        for part in tree_parts(lo, la, r, h, g):
            geom = part.pop("geom")
            part["s"] = src
            f.write(json.dumps({"type": "Feature", "properties": part, "geometry": geom}) + "\n")
        ntree += 1
    for line in open(os.path.join(RAW, "osm_green.geojsonseq")):
        ft = json.loads(line.strip("\x1e"))
        if ft["properties"].get("natural") == "tree" and ft["geometry"]["type"] == "Point":
            lo, la = ft["geometry"]["coordinates"]
            if DIST.contains(Point(lo, la)):
                put(lo, la, 3.5, 9.0, "osm")
    with rasterio.open(os.path.join(RAW, "worldcover_2021.tif")) as src:
        wc = src.read(1)
        T = src.transform
    rr, cc = np.nonzero(wc == 10)
    keep = ((rr % 2) == 0) & ((cc % 2) == 0)  # one crown per 2x2 pixels (~20 m)
    rr, cc = rr[keep], cc[keep]
    jit = rng.uniform(0.2, 1.8, size=(len(rr), 2))
    rad = rng.uniform(3.0, 5.0, size=len(rr))
    top = rng.uniform(7.0, 13.0, size=len(rr))
    for k in range(len(rr)):
        lo = T.c + (cc[k] + jit[k, 0]) * T.a
        la = T.f + (rr[k] + jit[k, 1]) * T.e
        if DIST.contains(Point(lo, la)):
            put(lo, la, float(rad[k]), float(top[k]), "wc")
print("trees", ntree)

# ---------------------------------------------------------------- parks and green areas (OSM)
npark = 0
with open(os.path.join(OUT, "parks.geojsonseq"), "w") as f:
    for line in open(os.path.join(RAW, "osm_green.geojsonseq")):
        ft = json.loads(line.strip("\x1e"))
        p = ft["properties"]
        if ft["geometry"]["type"] in ("Polygon", "MultiPolygon") and (p.get("leisure") == "park" or p.get("landuse") == "forest" or p.get("natural") == "wood"):
            if DIST.intersects(shape(ft["geometry"])):
                f.write(json.dumps({"type": "Feature", "properties": {"k": p.get("leisure") or p.get("landuse") or p.get("natural")}, "geometry": ft["geometry"]}) + "\n")
                npark += 1
print("parks", npark)

# ---------------------------------------------------------------- green ground (ESA WorldCover)
# Tree cover, shrubland and grassland pixels, merged into ~30 m blocks and outlined, so
# green ground shows as light green on the map. Real land cover; the colour is a style.
from rasterio.features import shapes as _shapes
from shapely.geometry import mapping as _mapping
g10 = np.isin(wc, (10, 20, 30)).astype(np.uint8)
H, W2 = (g10.shape[0] // 3) * 3, (g10.shape[1] // 3) * 3
blk = g10[:H, :W2].reshape(H // 3, 3, W2 // 3, 3).sum(axis=(1, 3)) >= 5
T3 = T * T.scale(3, 3)
ngreen = 0
with open(os.path.join(OUT, "greens.geojsonseq"), "w") as f:
    for geom, val in _shapes(blk.astype(np.uint8), mask=blk, transform=T3):
        g = shape(geom).simplify(0.00012)
        if g.is_empty or g.area < 2e-8 or not DIST.intersects(g):
            continue
        f.write(json.dumps({"type": "Feature", "properties": {}, "geometry": _mapping(g)}) + "\n")
        ngreen += 1
print("greens", ngreen)

# ---------------------------------------------------------------- roads
keep_hw = {"motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified",
           "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link", "service", "living_street"}
# Road width (m) by class, for the bridge decks; lanes x 3.4 m + 1 m where OSM gives lanes
ROAD_W = {"motorway": 22, "trunk": 20, "primary": 16, "secondary": 12, "tertiary": 9, "motorway_link": 8, "trunk_link": 8,
          "primary_link": 7.5, "secondary_link": 7, "tertiary_link": 6.5, "residential": 6, "unclassified": 6, "service": 4.5, "living_street": 4.5}
from shapely.geometry import LineString as _LS
from shapely.ops import substring as _sub
KX, KY = 111320.0 * math.cos(math.radians(31.5)), 111320.0
to_m = lambda c: [(x * KX, y * KY) for x, y in c]
to_d = lambda c: [[round(x / KX, 7), round(y / KY, 7)] for x, y in c]
nr = nb = 0
fb = open(os.path.join(OUT, "bridges.geojsonseq"), "w")
with open(os.path.join(OUT, "roads.geojsonseq"), "w") as f:
    for line in open(os.path.join(RAW, "osm_roads.geojsonseq")):
        ft = json.loads(line.strip("\x1e"))
        pr = ft["properties"]
        hw = pr.get("highway")
        if not (hw in keep_hw and ft["geometry"]["type"] == "LineString" and DIST.intersects(shape(ft["geometry"]))):
            continue
        try:
            ly = int(float(pr.get("layer", "0")))
        except ValueError:
            ly = 0
        try:
            ln = int(float(str(pr.get("lanes", "0")).split(";")[0]))
        except ValueError:
            ln = 0
        br = pr.get("bridge") not in (None, "no")
        tn = pr.get("tunnel") not in (None, "no") or pr.get("covered") == "yes"
        q = {"hw": hw, "name": pr.get("name:en") or pr.get("name")}
        if ln > 0: q["ln"] = min(ln, 8)
        if pr.get("oneway") in ("yes", "1", "-1", "true"): q["ow"] = 1
        if br: q["br"] = 1
        if tn: q["tn"] = 1
        f.write(json.dumps({"type": "Feature", "properties": q, "geometry": ft["geometry"]}) + "\n")
        nr += 1
        # ---- flyovers and bridges as 3D decks: ~12 m pieces, ramping up from the ends,
        # with railings and piers (heights match the traffic layer: 5.5 m per OSM layer)
        if br and not tn:
            try:
                L = _LS(to_m(ft["geometry"]["coordinates"]))
                if L.length < 8:
                    continue
                w = (ln * 3.4 + 1) if ln else ROAD_W.get(hw, 6)
                top_full = 5.5 * max(1, ly)
                npc = max(1, int(L.length // 12))
                step = L.length / npc
                for i in range(npc):
                    a0, a1 = i * step, (i + 1) * step
                    seg = _sub(L, a0, a1)
                    dend = min((a0 + a1) / 2, L.length - (a0 + a1) / 2)
                    top = round(max(1.6, min(top_full, 1.6 + 0.14 * dend)), 2)
                    deck = seg.buffer(w / 2, cap_style=2, join_style=2)
                    fb.write(json.dumps({"type": "Feature", "properties": {"k": "d", "b": round(max(0, top - 1.1), 2), "t": top}, "geometry": {"type": "Polygon", "coordinates": [to_d(deck.exterior.coords)]}}) + "\n")
                    for side in (1, -1):
                        rl = seg.offset_curve(side * (w / 2 - 0.2))
                        if rl.is_empty or rl.geom_type != "LineString":
                            continue
                        rail = rl.buffer(0.18, cap_style=2)
                        fb.write(json.dumps({"type": "Feature", "properties": {"k": "r", "b": top, "t": round(top + 0.9, 2)}, "geometry": {"type": "Polygon", "coordinates": [to_d(rail.exterior.coords)]}}) + "\n")
                    nb += 1
                # piers every ~28 m where the deck is high enough
                for d in [x for x in np.arange(14, L.length - 10, 28)]:
                    dend = min(d, L.length - d)
                    top = max(1.6, min(top_full, 1.6 + 0.14 * dend))
                    if top < 3.5:
                        continue
                    pt = L.interpolate(d)
                    pier = pt.buffer(1.1, cap_style=3)
                    fb.write(json.dumps({"type": "Feature", "properties": {"k": "p", "b": 0, "t": round(top - 1.1, 2)}, "geometry": {"type": "Polygon", "coordinates": [to_d(pier.exterior.coords)]}}) + "\n")
            except Exception:
                pass
fb.close()
print("roads", nr, "bridge pieces", nb)
json.dump({"buildings": stats, "trees": ntree, "parks": npark, "roads": nr, "bridge_pieces": nb}, open(os.path.join(OUT, "layers3d_stats.json"), "w"))
