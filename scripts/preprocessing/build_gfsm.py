"""Clip Waleed (2026) GFSM v1 EI-5 to Lahore. CC BY 4.0, doi:10.5281/zenodo.20568218."""
import hashlib
import json
import subprocess
import tempfile
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image
from rasterio.features import bounds, geometry_mask
from rasterio.io import MemoryFile
from rasterio.transform import from_origin, array_bounds
from rasterio.warp import reproject, transform_geom, transform_bounds, Resampling

DATA = Path("public/data")
ARCHIVE = "GFSM_N20E060.zip"
MD5 = "4aa85bba3c2a3aadc215bce71248ae01"
URL = "https://zenodo.org/records/20568218/files/" + ARCHIVE + "?download=1"
COLORS = ["2c7bb6", "abd9e9", "ffffbf", "fdae61", "d7191c"]


def download(path):
    subprocess.run(["curl", "-fLSs", "--retry", "2", "--max-time", "600",
                    "-o", str(path), URL], check=True)
    with path.open("rb") as f:
        if hashlib.file_digest(f, "md5").hexdigest() != MD5:
            raise ValueError("GFSM archive checksum mismatch")


def build(path):
    feature = json.loads((DATA / "boundary/lahore_district.geojson").read_text())["features"][0]
    shape = transform_geom(4326, 3857, feature["geometry"])
    w, s, e, n = bounds(shape)
    transform = from_origin(w, n, 30, 30)
    grid = np.zeros((int((n-s)/30)+1, int((e-w)/30)+1), dtype="uint8")
    inside = geometry_mask([shape], grid.shape, transform, invert=True)
    sources = []
    with zipfile.ZipFile(path) as archive:
        for name in sorted(archive.namelist()):
            if not name.lower().endswith(".tif") or "__MACOSX" in name:
                continue
            with MemoryFile(archive.read(name)) as mem, mem.open() as tile:
                left, bottom, right, top = transform_bounds(tile.crs, 3857, *tile.bounds)
                if left >= e or bottom >= n or right <= w or top <= s:
                    continue
                print("GFSM", name, tile.crs, tile.res, tile.nodata)
                sources.append(name)
                values = tile.read(1, masked=True).filled(0)
                if not np.isin(values, range(6)).all():
                    raise ValueError("Unexpected GFSM classes")
                reproject(values, grid, src_transform=tile.transform, src_crs=tile.crs,
                          dst_transform=transform, dst_crs=3857, src_nodata=0, dst_nodata=0,
                          init_dest_nodata=False, resampling=Resampling.nearest)
    grid[~inside] = 0
    campus = json.loads((DATA / "fis/alerts.json").read_text())[0]["bounds"]
    x0, y0, x1, y1 = transform_bounds(4326, 3857, *campus)
    rows, cols = np.ogrid[:grid.shape[0], :grid.shape[1]]
    x, y = transform * (cols + .5, rows + .5)
    area = inside & (x >= x0) & (x < x1) & (y >= y0) & (y < y1)

    def counts(mask):
        result = np.bincount(grid[mask], minlength=6)
        if not result.sum() or result[0] > .2 * result.sum():
            raise ValueError(f"Insufficient GFSM coverage {result}")
        return result.tolist()

    meta = dict(bounds=transform_bounds(3857, 4326, *array_bounds(*grid.shape, transform)),
                campus=campus, district=counts(inside), forecast=counts(area), colors=COLORS,
                tiles=sources, source=URL, license="CC BY 4.0", author="M. Waleed (2026)",
                changes="Lahore clip, nearest neighbour to EPSG:3857, palette and cell counts")
    out = DATA / "gfsm"
    out.mkdir(exist_ok=True)
    image = Image.fromarray(grid)
    image.putpalette(bytes.fromhex("000000" + "".join(COLORS)))
    image.save(out / "lahore.png", transparency=0, bits=4)
    (out / "meta.json").write_text(json.dumps(meta))
    print("GFSM", meta)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        archive = Path(tmp) / ARCHIVE
        download(archive)
        build(archive)
