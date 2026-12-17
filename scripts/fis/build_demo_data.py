"""Demo data for the Flood Intelligence System dashboard (Lahore).

Everything here is DEMO DATA, made up for demonstration, except:
  - UC areas: zones around OpenStreetMap place points (not official Union Council
    boundaries), population from WorldPop 2020 (CC BY 4.0) on the model grid;
  - place coordinates: OpenStreetMap place points;
  - river risk zones: from the three dummy Ravi runs of this portal.
Department figures (PMD, Rescue 1122, WASA, shelters, cameras) are invented but
internally consistent: each place has one record that every tab reads.

Run:  python scripts/fis/build_demo_data.py <dir with ravi_*.max.png>
Writes public/data/fis/*.json
"""
import json, math, os, random, sys
import numpy as np
from PIL import Image
from rasterio.features import shapes
from rasterio.transform import Affine
from shapely.geometry import shape, mapping, Point
from shapely.ops import unary_union

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "public/data/fis"); os.makedirs(OUT, exist_ok=True)
RV = sys.argv[1] if len(sys.argv) > 1 else "/tmp/rv"
rnd = random.Random(1122)

# ---------------- model grid (z12 Web Mercator, as the city model) ----------------
Z, NX, NY = 12, 2092, 1946
W0, N0, E0, S0 = 73.96820068359375, 31.742474731571523, 74.68643188476562, 31.17256610498158
TS = 256 * 2 ** Z
def lon2x(lo): return (lo + 180) / 360 * TS
def lat2y(la):
    r = math.radians(la); return (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * TS
def x2lon(x): return x / TS * 360 - 180
def y2lat(y): return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / TS))))
PX0, PY0 = lon2x(W0), lat2y(N0)
def to_ll(geom):
    """grid px geometry -> lon/lat"""
    from shapely import transform as _tf
    return _tf(geom, lambda c: np.column_stack([(c[:, 0] + PX0) / TS * 360 - 180, np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (c[:, 1] + PY0) / TS))))]))
def cell(lo, la): return int(lat2y(la) - PY0), int(lon2x(lo) - PX0)

cache = os.path.join(ROOT, "scripts/citysim/cache")
meta = json.load(open(f"{cache}/units_z12.json"))
loc = np.fromfile(f"{cache}/locality_z12.bin", dtype=np.uint16).reshape(NY, NX)
pop = np.fromfile(f"{cache}/pop_z12.bin", dtype=np.float32).reshape(NY, NX)
L = meta["localities"]
def place(name):
    for l in L:
        if l["name"] == name: return round(l["lon"], 5), round(l["lat"], 5)
    raise KeyError(name)

# ---------------- Union Council areas (demo) ----------------
ucs, uc_index = [], {}
popsum = np.bincount(loc.ravel()[loc.ravel() < 65535], weights=pop.ravel()[loc.ravel() < 65535], minlength=len(L))
geoms = {}
for g, v in shapes(loc.astype(np.int32), mask=loc < 65535, transform=Affine.identity()):
    geoms.setdefault(int(v), []).append(shape(g))
for i, l in enumerate(L):
    if i not in geoms: continue
    gg = to_ll(unary_union(geoms[i]).simplify(1.2)).simplify(0.0004)
    if gg.is_empty: continue
    p = int(round(popsum[i]))
    hh = max(1, round(p / 6.4))
    uid = f"UC-{i + 1:03d}"
    uc_index[i] = uid
    ucs.append({"type": "Feature", "properties": {
        "id": uid, "name": l["name"], "tehsil": l["tehsil"], "pop": p, "hh": hh,
        "vuln_hh": round(hh * rnd.uniform(0.07, 0.22)),
        "secretary": f"UC Secretary, {l['name']} (demo)",
        "phone": f"042-35{rnd.randint(100, 999)}{rnd.randint(1000, 9999)} (demo)",
        "lon": round(l["lon"], 5), "lat": round(l["lat"], 5)}, "geometry": mapping(gg)})
def uc_at(lo, la):
    j, i = cell(lo, la)
    v = int(loc[j, i]) if 0 <= j < NY and 0 <= i < NX else 65535
    return uc_index.get(v)

# ---------------- flood-prone hotspots (urban) ----------------
HOT = [  # name, lon/lat source, typical ponding depth (m), drain capacity (mm/h), roads
    ("Lakshmi Chowk", (74.32285, 31.56365), 0.75, 18, ["McLeod Road", "Abbott Road"]),
    ("Mozang Chungi", place("Mozang Chungi"), 0.55, 20, ["Mozang Road", "Ferozepur Road"]),
    ("Qartaba Chowk", (74.3112, 31.5458), 0.60, 20, ["Jail Road", "Ferozepur Road"]),
    ("Shadman", place("Shadman"), 0.45, 22, ["Jail Road", "Shadman Road"]),
    ("Ichhra", place("Ichhra"), 0.50, 20, ["Ferozepur Road"]),
    ("Samanabad", place("Samanabad"), 0.40, 22, ["Multan Road"]),
    ("Chauburji", place("New Chauburji Park"), 0.45, 20, ["Multan Road", "Lake Road"]),
    ("Garhi Shahu", place("Garhi Shahu"), 0.50, 20, ["Allama Iqbal Road"]),
    ("Gulberg (Main Boulevard)", place("Gulberg"), 0.35, 25, ["Main Boulevard Gulberg"]),
    ("Anarkali", place("Old Anarkali"), 0.40, 18, ["Lower Mall"]),
    ("Islampura", place("Islampura"), 0.45, 18, ["Bund Road"]),
    ("Sanda", place("Sanda"), 0.50, 18, ["Sanda Road"]),
    ("Mughalpura", place("Mughalpura"), 0.40, 20, ["Mughalpura Road"]),
    ("Data Nagar", place("Data Nagar"), 0.45, 18, ["Ravi Road"]),
    ("Township", place("Township"), 0.35, 25, ["Akbar Chowk"]),
    ("Johar Town", place("Johar Town"), 0.30, 28, ["Maulana Shaukat Ali Road"]),
]
hot = []
for k, (name, (lo, la), typ, cap, roads) in enumerate(HOT):
    hot.append({"id": f"HS-{k + 1:02d}", "name": name, "lon": lo, "lat": la, "uc": uc_at(lo, la),
                "typical_depth_m": typ, "drain_capacity_mm_h": cap, "roads": roads,
                "depth_now_m": round(rnd.choice([0, 0, 0.02, 0.05, 0.08]), 2)})

# ---------------- PMD forecast points (hourly, next 24 h) ----------------
STA = ["Lakshmi Chowk", "Qartaba Chowk", "Shadman", "Gulberg (Main Boulevard)", "Samanabad", "Islampura", "Mughalpura", "Township", "Johar Town", "Data Nagar"]
def series(peak_h, peak_mm, base):
    return [round(max(0, base * rnd.uniform(0.2, 1.0) + peak_mm * math.exp(-((h - peak_h) / 1.4) ** 2)), 1) for h in range(24)]
pmd = []
for s in STA:
    h = next(x for x in hot if x["name"] == s)
    if s == "Lakshmi Chowk":
        ser = [32.0, 28.0] + series(6, 6, 1.2)[2:]          # 60 mm in the next 2 hours (the scenario)
    else:
        near = math.hypot(h["lon"] - 74.32285, h["lat"] - 31.56365) * 100  # km-ish
        f = max(0.15, 1 - near / 9)
        ser = [round(30 * f * rnd.uniform(0.7, 1.0), 1), round(24 * f * rnd.uniform(0.6, 1.0), 1)] + series(6, 5 * f, 1.0)[2:]
    pmd.append({"id": f"PMD-{len(pmd) + 1:02d}", "name": s, "hotspot": h["id"], "lon": h["lon"], "lat": h["lat"], "uc": h["uc"], "hourly_mm": ser})

# ---------------- WASA disposal / pumping stations ----------------
WS = ["Lakshmi Chowk", "Mozang Chungi", "Qartaba Chowk", "Samanabad", "Garhi Shahu", "Gulberg (Main Boulevard)", "Islampura", "Sanda", "Mughalpura", "Data Nagar", "Township", "Johar Town"]
wasa = []
for k, s in enumerate(WS):
    h = next(x for x in hot if x["name"] == s)
    pumps = rnd.randint(4, 10); working = pumps - rnd.choice([0, 0, 0, 1, 1, 2])
    wasa.append({"id": f"WASA-{k + 1:02d}", "name": f"WASA Disposal Station {s.split(' (')[0]}", "hotspot": h["id"], "uc": h["uc"],
                 "lon": round(h["lon"] + rnd.uniform(-0.006, 0.006), 5), "lat": round(h["lat"] + rnd.uniform(-0.006, 0.006), 5),
                 "capacity_cusecs": rnd.choice([150, 200, 250, 300, 400, 500]), "pumps": pumps, "pumps_working": working,
                 "generator": rnd.choice(["Ready", "Ready", "Ready", "Under repair"]),
                 "dewatering_machines": rnd.randint(2, 8), "machines_free": None})
for w in wasa: w["machines_free"] = max(0, w["dewatering_machines"] - rnd.randint(0, 2))

# ---------------- Rescue 1122 stations ----------------
RS = ["Shadman", "Data Nagar", "Mughalpura", "Samanabad", "Township", "Johar Town", "Gulberg (Main Boulevard)", "Islampura"]
rescue = []
for k, s in enumerate(RS):
    h = next(x for x in hot if x["name"] == s)
    rescue.append({"id": f"R1122-{k + 1:02d}", "name": f"Rescue 1122 Station {s.split(' (')[0]}", "uc": h["uc"],
                   "lon": round(h["lon"] + rnd.uniform(-0.008, 0.008), 5), "lat": round(h["lat"] + rnd.uniform(-0.008, 0.008), 5),
                   "teams": rnd.randint(3, 7), "rescuers": rnd.randint(28, 60), "ambulances": rnd.randint(3, 8), "boats": rnd.randint(0, 4),
                   "first_aid_kits": rnd.randint(40, 160), "status": "Ready"})
rescue[1]["boats"] = 6  # near the Ravi
INC_T = ["Vehicle stuck in water", "Water entered houses", "Electrocution risk (wet wires)", "Roof collapse (old building)", "Person stranded", "Underpass flooded"]
incidents = []
for k in range(6):
    h = hot[[0, 1, 7, 9, 11, 13][k]]
    incidents.append({"id": f"INC-{k + 1:03d}", "type": INC_T[k], "hotspot": h["id"], "uc": h["uc"], "lon": h["lon"], "lat": h["lat"],
                      "reported": f"{rnd.randint(6, 9):02d}:{rnd.randint(0, 59):02d}", "status": rnd.choice(["Pending", "Dispatched", "On Site", "Completed"])})

# ---------------- shelters ----------------
SH = ["Shadman", "Samanabad", "Islampura", "Sanda", "Data Nagar", "Mughalpura", "Garhi Shahu", "Township", "Johar Town", "Anarkali", "Ichhra", "Qartaba Chowk"]
KIND = ["Govt High School", "Govt Girls High School", "Community Centre", "Govt College"]
shelters = []
for k, s in enumerate(SH):
    h = next(x for x in hot if x["name"] == s)
    cap = rnd.choice([150, 200, 250, 300, 400, 500])
    shelters.append({"id": f"SH-{k + 1:02d}", "name": f"{rnd.choice(KIND)} {s.split(' (')[0]} (demo)", "uc": h["uc"],
                     "lon": round(h["lon"] + rnd.uniform(-0.007, 0.007), 5), "lat": round(h["lat"] + rnd.uniform(-0.007, 0.007), 5),
                     "capacity": cap, "occupied": 0, "status": "Closed", "facilities": rnd.sample(["Water", "Toilets", "First aid", "Generator", "Kitchen", "Women's area"], 4)})
# the river side
for name, (lo, la) in [("Govt High School Shahdara (demo)", (74.3080, 31.6230)), ("Community Centre Ravi Town (demo)", (74.2960, 31.5900)), ("Govt College Babu Sabu (demo)", (74.2560, 31.5440))]:
    shelters.append({"id": f"SH-{len(shelters) + 1:02d}", "name": name, "uc": uc_at(lo, la), "lon": lo, "lat": la, "capacity": 400, "occupied": 0, "status": "Closed", "facilities": ["Water", "Toilets", "First aid", "Kitchen"]})

# ---------------- cameras ----------------
cams = []
for h in hot:
    cams.append({"id": f"CAM-{len(cams) + 1:02d}", "name": f"{h['name']} camera", "hotspot": h["id"], "uc": h["uc"],
                 "lon": round(h["lon"] + 0.0004, 5), "lat": round(h["lat"] + 0.0003, 5),
                 "status": "Online", "stream_url": "", "kind": "urban"})
for name, lo, la in [("Ravi Bridge (Shahdara)", 74.2930, 31.6000), ("Ravi bank, Data Nagar", 74.3140, 31.6080), ("Ravi bank, Babu Sabu", 74.2560, 31.5560), ("Bund Road, Niaz Baig", 74.2364, 31.4900)]:
    cams.append({"id": f"CAM-{len(cams) + 1:02d}", "name": name, "hotspot": None, "uc": uc_at(lo, la), "lon": lo, "lat": la, "status": "Online", "stream_url": "", "kind": "river"})
cams[5]["status"] = "Offline"; cams[13]["status"] = "Offline"

# ---------------- riverine risk zones from the three dummy Ravi runs ----------------
def wet(id_, cm):
    r = np.asarray(Image.open(f"{RV}/{id_}.max.png"))[..., 0].astype(int)
    return r >= cm
low, mid, ext = wet("ravi_low", 15), wet("ravi_mid", 15), wet("ravi_ext", 15)
from scipy import ndimage
vh = low | ndimage.binary_dilation(low, iterations=2)
hi_ = mid & ~vh
mo = ext & ~vh & ~mid
near = ndimage.binary_dilation(ext | vh, iterations=int(1500 / 32.6)) & ~(ext | vh | mid)
river_area = vh | mid | ext
low_ = near & ndimage.binary_dilation(river_area, iterations=int(3000 / 32.6))
CL = [("Very High", vh, "In the river bed and flooded even in the low flow (1 lakh cusecs)", "Irrigation Dept + Rescue 1122 (evacuation)"),
      ("High", hi_, "Flooded at a medium flow (2 lakh cusecs)", "PDMA / District Administration + Rescue 1122"),
      ("Moderate", mo, "Flooded only in the extreme flow (4.5 lakh cusecs)", "District Administration + WASA"),
      ("Low", low_, "Within 1.5 km of the extreme flood edge — flooded if a bund breaks", "Union Council + District Administration (awareness)")]
zones = []
sh_pts = [(s["id"], Point(s["lon"], s["lat"])) for s in shelters]
for cls, m, reason, dept in CL:
    m = ndimage.binary_opening(m, iterations=1) if cls != "Very High" else m
    lab, n = ndimage.label(m)
    sizes = ndimage.sum(np.ones_like(lab), lab, index=range(1, n + 1))
    for k in range(1, n + 1):
        if sizes[k - 1] < 25: continue  # < ~0.03 km²
        part = lab == k
        g = unary_union([shape(gg) for gg, v in shapes(part.astype(np.uint8), mask=part, transform=Affine.identity())])
        gl = to_ll(g.simplify(1.0)).simplify(0.0003)
        if gl.is_empty: continue
        c = gl.representative_point()
        nearest = min(sh_pts, key=lambda t: t[1].distance(c))[0]
        zones.append({"type": "Feature", "properties": {
            "id": f"RZ-{len(zones) + 1:03d}", "cls": cls, "reason": reason, "dept": dept,
            "pop": int(round(float(pop[part].sum()))), "area_km2": round(float(part.sum()) * 32.6 ** 2 / 1e6, 2),
            "shelter": nearest, "uc": uc_at(c.x, c.y)}, "geometry": mapping(gl)})

def dump(name, obj):
    json.dump(obj, open(os.path.join(OUT, name), "w"), separators=(",", ":"))
dump("ucs.geojson", {"type": "FeatureCollection", "features": ucs})
dump("river_zones.geojson", {"type": "FeatureCollection", "features": zones})
dump("demo.json", {"note": "DEMO DATA — invented for demonstration, internally consistent. Not real department records.",
                   "generated_for": "Lahore District", "hotspots": hot, "pmd": pmd, "wasa": wasa, "rescue": rescue,
                   "incidents": incidents, "shelters": shelters, "cameras": cams,
                   "scenario": {"pmd": "PMD-01", "rain_mm": 60, "hours": 2, "hotspot": "HS-01", "radius_km": 1.6}})
print("ucs", len(ucs), "zones", len(zones), {c: sum(1 for z in zones if z['properties']['cls'] == c) for c, *_ in CL},
      "files", [(f, os.path.getsize(os.path.join(OUT, f)) // 1024) for f in os.listdir(OUT)])

# ---------------- cameras on the roadside ----------------
# Move every camera to the edge of the nearest drivable road (OpenStreetMap network of
# the traffic layer), 7 m off the centreline, so the pole stands beside the road.
def snap_cameras(path=os.path.join(OUT, "demo.json")):
    TR = os.path.join(ROOT, "public/data/traffic/14")
    d = json.load(open(path))
    def tile(lo, la):
        n = 2 ** 14
        x = int((lo + 180) / 360 * n)
        y = int((1 - math.log(math.tan(math.radians(la)) + 1 / math.cos(math.radians(la))) / math.pi) / 2 * n)
        return x, y
    KX = 111320 * math.cos(math.radians(31.5)); KY = 111320
    for c in d["cameras"]:
        x0, y0 = tile(c["lon"], c["lat"])
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                f = os.path.join(TR, f"{x0 + dx}_{y0 + dy}.json")
                if not os.path.exists(f): continue
                for e in json.load(open(f))["e"]:
                    ax, ay, bx, by, cls = e[0] / 1e6, e[1] / 1e6, e[2] / 1e6, e[3] / 1e6, e[4]
                    pts = [(ax, ay)]
                    inner = e[9]
                    px, py = e[0], e[1]
                    for k in range(0, len(inner), 2):
                        px += inner[k]; py += inner[k + 1]; pts.append((px / 1e6, py / 1e6))
                    pts.append((bx, by))
                    for (p0, q0), (p1, q1) in zip(pts, pts[1:]):
                        ux, uy = (p1 - p0) * KX, (q1 - q0) * KY
                        L2 = ux * ux + uy * uy or 1
                        t = max(0, min(1, (((c["lon"] - p0) * KX) * ux + ((c["lat"] - q0) * KY) * uy) / L2))
                        sx, sy = p0 + t * (p1 - p0), q0 + t * (q1 - q0)
                        dd = math.hypot((c["lon"] - sx) * KX, (c["lat"] - sy) * KY) + cls * 6  # prefer bigger roads
                        if best is None or dd < best[0]:
                            L = math.sqrt(L2)
                            best = (dd, sx, sy, -uy / L, ux / L)
        if best and best[0] < 400:
            _, sx, sy, nx_, ny_ = best
            c["lon"], c["lat"] = round(sx + nx_ * 7 / KX, 6), round(sy + ny_ * 7 / KY, 6)
            c["roadside"] = True
    json.dump(d, open(path, "w"), separators=(",", ":"))
    print("cameras snapped", sum(1 for c in d["cameras"] if c.get("roadside")), "of", len(d["cameras"]))

snap_cameras()
