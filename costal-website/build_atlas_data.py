"""Build the atlas's browser data from the project's GIS exports."""
from collections import Counter
from pathlib import Path
import argparse
import csv
import json
import math
import re
import sqlite3
import struct
import tempfile

import numpy as np
from PIL import Image, ImageOps

SITE = Path(__file__).resolve().parent
ROOT = SITE.parent
OUTPUT = ROOT / "outputs/geospatial"
COAST = OUTPUT / "coastal_change"
ASSETS = SITE / "assets"
YEARS = range(2000, 2026)
HORIZONS = (2030, 2035)
CENTER = (11.115, 34.713)
METRES_LON = 111320 * math.cos(math.radians(CENTER[1]))
METRES_LAT = 110940


def export_js(filename, variable, content):
    path = ASSETS / filename
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"window.{variable} = " + json.dumps(content, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + ";\n", encoding="utf-8")


def utm_to_lonlat(easting, northing):
    """Inverse Transverse Mercator, WGS 84 / UTM 32N."""
    a, eccentricity_sq, scale = 6378137.0, 0.00669437999014, 0.9996
    second_ecc = eccentricity_sq / (1 - eccentricity_sq)
    e1 = (1 - math.sqrt(1 - eccentricity_sq)) / (1 + math.sqrt(1 - eccentricity_sq))
    mu = northing / (a * scale * (1 - eccentricity_sq / 4 - 3 * eccentricity_sq**2 / 64 - 5 * eccentricity_sq**3 / 256))
    foot = (mu + (3 * e1 / 2 - 27 * e1**3 / 32) * math.sin(2 * mu)
            + (21 * e1**2 / 16 - 55 * e1**4 / 32) * math.sin(4 * mu)
            + 151 * e1**3 / 96 * math.sin(6 * mu) + 1097 * e1**4 / 512 * math.sin(8 * mu))
    cosine, sine, tangent = math.cos(foot), math.sin(foot), math.tan(foot)
    c, t = second_ecc * cosine**2, tangent**2
    n = a / math.sqrt(1 - eccentricity_sq * sine**2)
    r = a * (1 - eccentricity_sq) / (1 - eccentricity_sq * sine**2)**1.5
    d = (easting - 500000) / (n * scale)
    lat = foot - n * tangent / r * (d**2 / 2 - (5 + 3*t + 10*c - 4*c*c - 9*second_ecc) * d**4 / 24
                                    + (61 + 90*t + 298*c + 45*t*t - 252*second_ecc - 3*c*c) * d**6 / 720)
    lon = (d - (1 + 2*t + c) * d**3 / 6 + (5 - 2*c + 28*t - 3*c*c + 8*second_ecc + 24*t*t) * d**5 / 120) / cosine
    return [round(9 + math.degrees(lon), 6), round(math.degrees(lat), 6)]


def geometry(blob):
    if blob[:2] != b"GP":
        raise ValueError("Expected a GeoPackage geometry")
    envelope = (blob[3] >> 1) & 7
    offset = 8 + (0, 32, 48, 48, 64)[envelope]
    endian = "<" if blob[offset] else ">"
    kind = struct.unpack_from(endian + "I", blob, offset + 1)[0]
    offset += 5

    def point():
        nonlocal offset
        x, y = struct.unpack_from(endian + "dd", blob, offset)
        offset += 16
        return utm_to_lonlat(x, y)

    def count():
        nonlocal offset
        size = struct.unpack_from(endian + "I", blob, offset)[0]
        offset += 4
        return size

    if kind == 1:
        return point()
    if kind == 2:
        return [point() for _ in range(count())]
    if kind == 3:
        return [[point() for _ in range(count())] for _ in range(count())]
    raise ValueError(f"Unsupported WKB type {kind}")


def features(database, query, geometry_type):
    result = []
    for row in database.execute(query):
        values = dict(row)
        coordinates = geometry(values.pop("geom"))
        result.append({"type": "Feature", "geometry": {"type": geometry_type, "coordinates": coordinates}, "properties": values})
    return result


def compact_line(coordinates, threshold=0.000026):
    result = [coordinates[0]]
    for point in coordinates[1:-1]:
        if math.dist(result[-1], point) >= threshold:
            result.append(point)
    result.append(coordinates[-1])
    return [[round(value, 6) for value in point] for point in result]


def linear_fit(pairs):
    x = np.array([year for year, _ in pairs], dtype=float)
    y = np.array([value for _, value in pairs], dtype=float)
    mean_x, mean_y = x.mean(), y.mean()
    spread = np.square(x - mean_x).sum()
    slope = np.dot(x - mean_x, y - mean_y) / spread
    residual = y - (mean_y + slope * (x - mean_x))
    sigma = math.sqrt(float(np.dot(residual, residual)) / (len(x) - 2))
    return float(slope), float(mean_y), float(mean_x), float(spread), sigma


def get_projections(series):
    train = [(year, value) for year, value in series if year <= 2020]
    test = [(year, value) for year, value in series if year > 2020]
    if len(train) < 10 or len(test) < 3 or train[-1][0] < 2018 or series[-1][0] != 2025:
        return None
    slope, y0, x0, _, _ = linear_fit(train)
    mae = float(np.mean([abs(y0 + slope * (year - x0) - value) for year, value in test]))
    baseline = float(np.mean([abs(train[-1][1] - value) for _, value in test]))
    if mae >= baseline:
        return None
    slope, y0, x0, spread, sigma = linear_fit(series)
    # Approximate 95% prediction interval for a future position under the linear model.
    degrees = len(series) - 2
    normal = 1.959964
    critical = normal + (normal**3 + normal) / (4 * degrees) + (5 * normal**5 + 16 * normal**3 + 3 * normal) / (96 * degrees**2)
    forecast = {}
    for year in HORIZONS:
        mean = y0 + slope * (year - x0)
        width = critical * sigma * math.sqrt(1 + 1 / len(series) + (year - x0)**2 / spread)
        forecast[year] = [round(value, 2) for value in (mean, mean - width, mean + width)]
    return {"years": forecast, "mae": round(mae, 2), "baseline": round(baseline, 2), "slope": round(slope, 3)}


def boundary_segments(ring):
    points = np.asarray(ring, dtype=float) * [METRES_LON, METRES_LAT]
    starts = points[:-1]
    delta = np.diff(points, axis=0)
    area = np.sum(starts[:, 0] * points[1:, 1] - starts[:, 1] * points[1:, 0])
    length = np.linalg.norm(delta, axis=1)
    valid = length > 0
    return starts[valid], delta[valid], length[valid], 1 if area > 0 else -1


def forecast_coordinates(point, segments, distances):
    starts, delta, length, orientation = segments
    local = np.asarray(point) * [METRES_LON, METRES_LAT]
    weights = np.clip(np.einsum("ij,ij->i", local - starts, delta) / length**2, 0, 1)
    nearest = np.argmin(np.square(starts + weights[:, None] * delta - local).sum(axis=1))
    dx, dy = delta[nearest] / length[nearest] * orientation
    return [[round(point[0] + distance * dy / METRES_LON, 6),
             round(point[1] - distance * dx / METRES_LAT, 6)] for distance in distances]


def write_maps():
    with sqlite3.connect((OUTPUT / "geospatial/kerkennah_results.gpkg").resolve().as_uri() + "?mode=ro", uri=True) as database:
        database.row_factory = sqlite3.Row
        islands = features(database, "SELECT geom, name AS island, area_km2 FROM islands", "Polygon")
        roads = features(database, "SELECT geom, edge_id, u, v, length_m, cut_100m, cut_500m, is_bridge FROM road_edges", "LineString")
        critical = {row["edge_id"]: [row["rank"], round(row["damage_pp"], 2)]
                    for row in database.execute("SELECT edge_id, rank, damage_pp FROM critical_bridges")}
        endpoints = features(database, "SELECT geom, node_id FROM route_endpoints ORDER BY fid", "Point")
        sectors = database.execute("SELECT COUNT(*) FROM coastal_sectors").fetchone()[0]

    original_rings = {f["properties"]["island"]: boundary_segments(f["geometry"]["coordinates"][0]) for f in islands}
    for island in islands:
        island["geometry"]["coordinates"] = [compact_line(ring) for ring in island["geometry"]["coordinates"]]

    for road in roads:
        props = road["properties"]
        props["length_m"] = round(props["length_m"], 2)
        props["rank"], props["damage_pp"] = critical.get(props["edge_id"], (None, None))
    nodes = len({f["properties"][key] for f in roads for key in ("u", "v")})
    bounds = [round(value, 3) for value in (
        min(p[0] for f in islands for p in f["geometry"]["coordinates"][0]) - 0.022,
        min(p[1] for f in islands for p in f["geometry"]["coordinates"][0]) - 0.022,
        max(p[0] for f in islands for p in f["geometry"]["coordinates"][0]) + 0.022,
        max(p[1] for f in islands for p in f["geometry"]["coordinates"][0]) + 0.022,
    )]
    export_js("maps.js", "atlasMaps", {"islands": islands, "roads": roads, "endpoints": endpoints,
                                      "counts": [nodes, len(roads), len(critical), sectors], "bounds": bounds})

    shorelines = {year: [] for year in YEARS}
    source = json.loads((COAST / "annual_shorelines.geojson").read_text(encoding="utf-8"))
    for feature in source["features"]:
        props = feature["properties"]
        geometry_type = feature["geometry"]["type"]
        if geometry_type not in ("LineString", "MultiLineString"):
            raise ValueError(f"Unexpected shoreline type {geometry_type}")
        lines = feature["geometry"]["coordinates"]
        if geometry_type == "LineString":
            lines = [lines]
        shorelines[props["year"]].extend(compact_line(line) for line in lines if len(line) > 1)

    source = json.loads((COAST / "coastal_rates.geojson").read_text(encoding="utf-8"))
    sites = []
    categories = Counter()
    for feature in source["features"]:
        props = feature["properties"]
        point = [round(value, 6) for value in feature["geometry"]["coordinates"]]
        values = [props.get(f"dist_{year}") for year in YEARS]
        series = [(year, value) for year, value in zip(YEARS, values) if isinstance(value, (float, int)) and math.isfinite(value)]
        projection = get_projections(series) if props["certainty"] == "good" else None
        if projection and props["island"] in original_rings:
            for year in HORIZONS:
                values_for_year = projection["years"][year]
                projection["years"][year] = {"offset": values_for_year, "positions": forecast_coordinates(point, original_rings[props["island"]], values_for_year)}
        else:
            projection = None
        categories[props["trend"]] += 1
        sites.append([props["uid"], *point, props["island"], props["trend"], props["rate_time"], values, projection])
    with (COAST / "annual_coverage.csv").open(encoding="utf-8-sig", newline="") as stream:
        coverage = {row["year"]: [round(float(row["length_km"]), 1), round(float(row["good_pct"]), 1)] for row in csv.DictReader(stream)}
    export_js("coast.js", "atlasCoast", {"observed": shorelines, "sites": sites, "coverage": coverage,
                                        "trend": dict(categories), "retained": sum(site[-1] is not None for site in sites)})
    print(f"{len(sites)} coastal samples, {sum(site[-1] is not None for site in sites)} validated projections, {len(roads)} edges")
    return bounds


def write_terrain(bounds, elevation_dir):
    folder = Path(elevation_dir)
    paths = (folder / "kerkennah-copernicus-glo30-west.tif", folder / "kerkennah-copernicus-glo30.tif")
    if not all(path.is_file() for path in paths):
        raise FileNotFoundError(f"Expected both Copernicus GeoTIFF tiles in {folder}")
    west, south, east, north = bounds
    cols, rows = 181, 125
    samples = np.zeros((rows, cols))
    for path in paths:
        with Image.open(path) as tile:
            array = np.asarray(tile)
            scale_x, scale_y, _ = tile.tag_v2[33550]
            tie = tile.tag_v2[33922]
            x0, y0 = tie[3:5]
            longitudes = np.linspace(west, east, cols)
            latitudes = np.linspace(north, south, rows)
            cols_index = np.floor((longitudes - x0) / scale_x).astype(int)
            rows_index = np.floor((y0 - latitudes) / scale_y).astype(int)
            are_valid = np.where((cols_index >= 0) & (cols_index < array.shape[1]))[0]
            samples[:, are_valid] = array[np.ix_(rows_index, cols_index[are_valid])]
    samples = np.maximum(0, samples)
    export_js("terrain.js", "atlasTerrain", {"bounds": bounds, "cols": cols, "rows": rows,
                                             "values": np.round(samples, 1).ravel().tolist()})
    print(f"Terrain samples: {samples.size}, {samples.min():.1f} to {samples.max():.1f} m")


PHOTO_LABELS = {
    "32.44": "Coucher de soleil sur la mer",
    "32.49 (1)": "Route bordée de palmiers",
    "32.51": "Barques éclairées au crépuscule",
    "32.58 (1)": "Barque au mouillage et estran",
    "32.59 (3)": "Habitations le long du rivage",
    "33.00 (2)": "Palmeraie de Kerkennah",
    "33.00 (4)": "Coucher de soleil sur un rivage végétalisé",
    "33.02 (1)": "Jetée et barques de pêche",
    "33.02 (2)": "Rivage rocheux",
    "33.02 (4)": "Oiseau marin dans le ciel",
    "33.16": "Barques colorées dans le port",
    "33.17": "Port et fresque du front de mer",
    "33.20": "Entrée du port et balise rouge",
}


def write_photos(folder):
    target = ASSETS / "photos"
    target.mkdir(parents=True, exist_ok=True)
    photos = []
    for path in sorted(Path(folder).glob("WhatsApp Image 2026-12-10 at 11.*.jpeg")):
        match = re.fullmatch(r"WhatsApp Image 2026-12-10 at 11\.(\d\d\.\d\d) PM(?: \((\d+)\))?\.jpeg", path.name)
        if not match:
            continue
        time, variant = match.groups()
        key = f"{time} ({variant})" if variant else time
        name = f"kerkennah-{time.replace('.', '-')}{f'-{variant}' if variant else ''}.webp"
        label = PHOTO_LABELS.get(key, "Paysage de Kerkennah")
        with Image.open(path) as original:
            photo = ImageOps.exif_transpose(original).convert("RGB")
            photo.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
            photo.save(target / name, quality=83, method=4)
            photos.append([name, label, photo.width, photo.height])
    if not photos:
        raise ValueError("No matching user photos were found")
    export_js("photos.js", "atlasPhotos", photos)
    print(f"{len(photos)} photos")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos", type=Path, help="Original image folder")
    parser.add_argument("--elevation-dir", type=Path, default=Path(tempfile.gettempdir()), help="Directory containing the two downloaded elevation tiles")
    args = parser.parse_args()
    extent = write_maps()
    write_terrain(extent, args.elevation_dir)
    if args.photos:
        write_photos(args.photos)

