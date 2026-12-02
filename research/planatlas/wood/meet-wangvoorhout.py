"""Meet de verticale afstand tussen trede en zaagkant op originele De Vries-IFC's.

uv run --with ifcopenshell --with numpy python research/planatlas/wood/meet-wangvoorhout.py
Optioneel accepteert --bronmap een map met de uitgepakte IFC-bestanden.
"""
import argparse
import hashlib
import io
import zipfile
from pathlib import Path
from urllib.request import urlopen

import ifcopenshell
import ifcopenshell.geom
import numpy as np
from ifcopenshell.util import shape


SOURCES = {
    "Bovenkwart-Dicht-2100x2100x1000x1000": "6522649f1d233b44d077c19fd6188aef7246d82526415adf97e6d2461b7470eb",
    "Onderkwart-Dicht-2200x2000x1000x1000": "78b53bc49982023c3a75e4604a9f811e77907ec12d09692b38fdbafe686b2a6b",
    "Tweekwart-Dicht-3160x1000": "71baad364be87316e989403eaf917e2ea8ca9db9685d7a03fc54db53cccef746",
}


def read_source(key, sha, folder):
    if folder:
        candidates = [p.read_bytes() for p in folder.glob(f"{key}*.ifc")]
    else:
        url = f"https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/{key}-IFC.zip"
        with urlopen(url, timeout=60) as response, zipfile.ZipFile(io.BytesIO(response.read())) as archive:
            candidates = [archive.read(name) for name in archive.namelist() if name.lower().endswith(".ifc")]
    data = next(d for d in candidates if hashlib.sha256(d).hexdigest() == sha)
    return ifcopenshell.file.from_string(data.decode("ascii"))


def top_at(triangles, point):
    # Barycentric interpolation on the original IFC facets. Vertical faces
    # have no area in plan and are irrelevant to the upper bound.
    top = []
    for a, b, c in triangles:
        basis = np.column_stack([b[:2]-a[:2], c[:2]-a[:2]])
        if abs(np.linalg.det(basis)) < 1e-7:
            continue
        s, t = np.linalg.solve(basis, point-a[:2])
        if min(s, t, 1-s-t) >= -1e-7:
            top.append(a[2]+s*(b[2]-a[2])+t*(c[2]-a[2]))
    return max(top, default=None)


def measure(model):
    settings = ifcopenshell.geom.settings()
    settings.set("use-world-coords", True)
    treads, risers, cheeks = [], [], []
    for part in model.by_type("IfcBuildingElementPart"):
        mesh = ifcopenshell.geom.create_shape(settings, part)
        vertices = shape.get_vertices(mesh.geometry)*1000
        dx, dy, height = np.ptp(vertices, axis=0)
        level = vertices[:, 2].max()
        edges = vertices[shape.get_edges(mesh.geometry)]
        top_edges = edges[np.max(abs(edges[:, :, 2]-level), axis=1) < .001, :, :2]
        if abs(height-38) < .001:
            treads.append((level, top_edges))
        elif 100 < height < 200:
            risers.append((level, top_edges))
        elif abs(min(dx, dy)-38) < .01 and max(dx, dy) > 500:
            cheeks.append(vertices[shape.get_faces(mesh.geometry)])
    treads.sort(key=lambda e: e[0])
    risers.sort(key=lambda e: e[0])
    assert len(treads) == len(risers) == 16 and len(cheeks) == 4
    results = []
    for i, (z, tread) in enumerate(treads[:-1]):
        riser = risers[i][1]
        ends = riser[:, 1]-riser[:, 0]
        axis = ends[np.argmax(np.linalg.norm(ends, axis=1))]
        normal = np.array([axis[1], -axis[0]])/np.linalg.norm(axis)
        if (risers[i+1][1].mean(axis=(0, 1))-riser.mean(axis=(0, 1))) @ normal < 0:
            normal = -normal
        vectors = tread[:, 1]-tread[:, 0]
        lengths = np.linalg.norm(vectors, axis=1)
        parallel = tread[(lengths > 500) & (abs(vectors @ normal) < lengths*.001)]
        nose = parallel[np.argmin(parallel.mean(axis=1) @ normal)]
        for end in nose:
            tops = [h for cheek in cheeks if (h := top_at(cheek, end)) is not None]
            if tops:
                results.append((i+1, max(tops)-z))
    return results


if __name__ == "__main__":
    options = argparse.ArgumentParser(description=__doc__)
    options.add_argument("--bronmap", type=Path)
    folder = options.parse_args().bronmap
    for key, sha in SOURCES.items():
        records = measure(read_source(key, sha, folder))
        values = [v for _, v in records]
        assert values and np.isfinite(values).all()
        print(f"{key}: {len(values)} neuseinden op wang, verticaal {min(values):.3f} tot {max(values):.3f} mm")
        print(" ".join(f"TD{i:02}={v:.2f}" for i, v in records))
