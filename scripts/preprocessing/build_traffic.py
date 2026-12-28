"""Road network for the illustrative traffic layer.

    python3 scripts/preprocessing/build_traffic.py <data-raw dir>

Reads osm_roads.geojsonseq (OpenStreetMap, from fetch-data.yml) and writes
public/data/traffic/14/<x>_<y>.json: the drivable roads of Lahore District, split
at every junction, one file per z14 tile (by the middle of each road piece).

Each file: {"e": [[ax, ay, bx, by, cls, oneway, level, lanes, tunnel, [dx, dy, ...]], ...]}
  ax, ay / bx, by  end points, integer 1e-6 degrees (junction keys: equal = same node)
  cls      0 motorway 1 trunk 2 primary 3 secondary 4 tertiary 5 minor 6 service
  oneway   1 = only a→b, 0 = both ways (roundabouts count as one-way)
  level    OSM layer; bridges at least 1, tunnels at most -1
  lanes    OSM lanes if mapped, else 0
  tunnel   1 = tunnel or covered road (cars there are hidden)
  dx, dy   inner points, as steps from the previous point (1e-6 degrees)
Only for the moving cars on the map: not used by the flood model.
"""
import json, math, os, sys
from collections import defaultdict
from shapely.geometry import shape, Point
from shapely.prepared import prep

RAW = sys.argv[1]
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public/data/traffic/14")
os.makedirs(OUT, exist_ok=True)
Z = 14

CLS = {"motorway": 0, "motorway_link": 0, "trunk": 1, "trunk_link": 1, "primary": 2, "primary_link": 2,
       "secondary": 3, "secondary_link": 3, "tertiary": 4, "tertiary_link": 4,
       "unclassified": 5, "residential": 5, "living_street": 5, "service": 6}

dist = json.load(open(os.path.join(ROOT, "public/data/boundary/lahore_district.geojson")))
district = prep(shape(dist["features"][0]["geometry"]).buffer(0.003))


def q(v):
    return int(round(v * 1e6))


# The lightweight map can draw arterials even without a tile provider.
# Group by road name so the demonstration can highlight affected roads.
arterials = defaultdict(list)
ways = []
for line in open(os.path.join(RAW, "osm_roads.geojsonseq"), encoding="utf8"):
    line = line.strip().lstrip("\x1e")
    if not line:
        continue
    f = json.loads(line)
    p = f["properties"]
    g = f["geometry"]
    if g["type"] != "LineString":
        continue
    hw = p.get("highway")
    if hw not in CLS:
        continue
    if hw == "service" and p.get("service") in ("parking_aisle", "driveway", "drive-through"):
        continue
    if p.get("access") in ("no", "private") or p.get("motor_vehicle") in ("no", "private") or p.get("area") == "yes":
        continue
    pts = [(q(x), q(y)) for x, y in g["coordinates"]]
    pts = [pt for i, pt in enumerate(pts) if i == 0 or pt != pts[i - 1]]
    if len(pts) < 2:
        continue
    ow = p.get("oneway", "")
    oneway = 0
    if ow in ("yes", "1", "true") or p.get("junction") in ("roundabout", "circular") or hw in ("motorway",):
        oneway = 1
    if ow == "-1":
        oneway = 1
        pts = pts[::-1]
    try:
        level = int(float(p.get("layer", "0")))
    except ValueError:
        level = 0
    if p.get("bridge") not in (None, "no"):
        level = max(level, 1)
    tunnel = 1 if (p.get("tunnel") not in (None, "no") or p.get("covered") == "yes") else 0
    if tunnel:
        level = min(level, -1)
    try:
        lanes = int(float(str(p.get("lanes", "0")).split(";")[0]))
    except ValueError:
        lanes = 0
    if CLS[hw] <= 3 and not tunnel:
        line = shape(g)
        if district.intersects(line):
            simple = line.simplify(0.00012)
            arterials[(min(CLS[hw], 2), p.get("name", ""))].append(
                [[round(x, 5), round(y, 5)] for x, y in simple.coords])
    ways.append((pts, CLS[hw], oneway, level, max(0, min(lanes, 8)), tunnel))

with open(os.path.join(OUT, "..", "arterials.geojson"), "w") as stream:
    json.dump({"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"class": cls, "name": name},
         "geometry": {"type": "MultiLineString", "coordinates": lines}}
        for (cls, name), lines in arterials.items()
    ]}, stream, separators=(",", ":"))

# a node is a junction if more than one way uses it, or a way passes it twice
use = defaultdict(int)
for pts, *_ in ways:
    for pt in pts:
        use[pt] += 1
    use[pts[0]] += 1
    use[pts[-1]] += 1

tiles = defaultdict(list)
n_edges = 0
for pts, cls, oneway, level, lanes, tunnel in ways:
    start = 0
    for i in range(1, len(pts)):
        if i == len(pts) - 1 or use[pts[i]] > 1:
            seg = pts[start:i + 1]
            start = i
            mid = seg[len(seg) // 2] if len(seg) > 2 else ((seg[0][0] + seg[-1][0]) // 2, (seg[0][1] + seg[-1][1]) // 2)
            lon, lat = mid[0] / 1e6, mid[1] / 1e6
            if not district.contains(Point(lon, lat)):
                continue
            n = 2 ** Z
            tx = int((lon + 180) / 360 * n)
            r = math.radians(lat)
            ty = int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n)
            inner = []
            for k in range(1, len(seg) - 1):
                inner += [seg[k][0] - seg[k - 1][0], seg[k][1] - seg[k - 1][1]]
            tiles[(tx, ty)].append([seg[0][0], seg[0][1], seg[-1][0], seg[-1][1], cls, oneway, level, lanes, tunnel, inner])
            n_edges += 1

for f in os.listdir(OUT):
    os.remove(os.path.join(OUT, f))
total = 0
for (tx, ty), edges in tiles.items():
    s = json.dumps({"e": edges}, separators=(",", ":"))
    total += len(s)
    open(os.path.join(OUT, f"{tx}_{ty}.json"), "w").write(s)
json.dump({"z": Z, "tiles": sorted(f"{x}_{y}" for x, y in tiles), "edges": n_edges,
           "source": "OpenStreetMap contributors (ODbL), drivable roads only",
           "note": "For the illustrative traffic layer only. Not real or live traffic."},
          open(os.path.join(ROOT, "public/data/traffic/index.json"), "w"))
print("ways", len(ways), "edges", n_edges, "tiles", len(tiles), "MB", round(total / 1e6, 1))

# Extra demo views on approaches to flood hotspots. Only publish positions
# supported by an above-ground road in the same OSM extract as the map.
def add_approaches():
    path = os.path.join(ROOT, "public/data/fis/demo.json")
    with open(path) as source:
        demo = json.load(source)
    for number, spot in enumerate(["HS-01", "HS-05", "HS-12", "HS-14", "PU-east", "PU-west"], 21):
        camera_id = f"CAM-{number}"
        if any(c["id"] == camera_id for c in demo["cameras"]):
            continue
        if spot.startswith("PU-"):
            # Demo approaches within the forecast footprint. Read depth from the
            # active grid only. Never borrow readings from a different hotspot.
            east = spot == "PU-east"
            h = dict(name="Punjab University " + ("east" if east else "west"),
                     lon=74.30627 if east else 74.294, lat=31.50118 if east else 31.494, uc=None)
            spot = None
        else:
            h = next(h for h in demo["hotspots"] if h["id"] == spot)
        kx, ky = 111320 * math.cos(math.radians(h["lat"])), 111320
        tx = int((h["lon"] + 180) / 360 * 2**Z)
        ty = int((1 - math.asinh(math.tan(math.radians(h["lat"]))) / math.pi) / 2 * 2**Z)
        best = None
        for i in range(tx-1, tx+2):
            for j in range(ty-1, ty+2):
                for edge in tiles.get((i, j), []):
                    if edge[6] or edge[8] or edge[4] > 5:
                        continue
                    x, y = edge[:2]
                    steps = edge[9]
                    points = [(x, y)]
                    for dx, dy in zip(steps[::2], steps[1::2]):
                        x, y = x+dx, y+dy
                        points.append((x, y))
                    points.append(edge[2:4])
                    for (a, b), (c, d) in zip(points, points[1:]):
                        u, v = (c-a)*kx, (d-b)*ky
                        length = math.hypot(u, v)
                        if length < 5e6:
                            continue
                        lon = (a+c)/2e6 - 7*v/length/kx
                        lat = (b+d)/2e6 + 7*u/length/ky
                        distance = math.hypot((lon-h["lon"])*kx, (lat-h["lat"])*ky)
                        if not 160 < distance < 350:
                            continue
                        score = (edge[4], abs(distance-220), lon, lat)
                        if best is None or score < best:
                            best = score
        if best:
            _, _, lon, lat = best
            demo["cameras"].append(dict(id=camera_id, name=h["name"]+" approach",
                hotspot=spot, uc=h["uc"], lon=round(lon, 6), lat=round(lat, 6),
                status="Online", stream_url="", kind="urban", roadside=True))
    print("Roadside demo cameras:", len(demo["cameras"]))
    with open(path, "w") as out:
        json.dump(demo, out, separators=(",", ":"))

add_approaches()
