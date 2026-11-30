"""Reopen full-contour timber stair solids with the OpenCascade IFC kernel.

uv run --no-project --python 3.12 --with ifcopenshell --with manifold3d scripts/audit-full-contour-ifc.py
"""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

import ifcopenshell
import ifcopenshell.geom
from ifcopenshell.util.shape import get_faces, get_vertices
import manifold3d
import numpy as np


def read_solid(product, settings):
    shape = ifcopenshell.geom.create_shape(settings, product)
    mesh = manifold3d.Mesh64(np.array(get_vertices(shape.geometry), dtype=np.float64, order="C", copy=True),
                             np.array(get_faces(shape.geometry), dtype=np.uint64, order="C", copy=True))
    mesh.merge()
    solid = manifold3d.Manifold(mesh)
    assert solid.status() == manifold3d.Error.NoError and solid.volume() > 0, product.Tag
    return solid


with TemporaryDirectory() as folder:
    run(["node", "scripts/verify-full-riser-geometry.mjs", folder], check=True)
    settings = ifcopenshell.geom.settings()
    settings.set("use-world-coords", True)
    pieces = pairs = 0
    worst = 0
    files = list(Path(folder).glob("*.ifc"))
    assert len(files) == 16
    for file in files:
        model = ifcopenshell.open(file)
        solids = {}
        for part in model.by_type("IfcPlate") + model.by_type("IfcSlab") + model.by_type("IfcMember"):
            solids[part.Tag] = read_solid(part, settings)
            pieces += 1
        for mark, board in solids.items():
            if not mark.endswith("-SB"):
                continue
            box = board.bounding_box()
            for host_id, host in solids.items():
                if host_id.endswith("-SB"):
                    continue
                other = host.bounding_box()
                if all(min(box[i+3], other[i+3]) > max(box[i], other[i]) for i in range(3)):
                    clash = abs((board ^ host).volume()) * 1e9
                    # Large shared faces accumulate tiny overlaps from mesh rounding.
                    assert clash < 1, (file.name, mark, host_id, clash)
                    worst = max(worst, clash)
                    pairs += 1
    print(f"{len(files)} IFC4-trappen: {pieces} gesloten onderdelen, {pairs} paren, grootste overlap {worst:.3f} mm³.")
