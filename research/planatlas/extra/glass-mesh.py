"""Project the horizontal tread faces of the licensed 3D Stair Design specimen.

uv run --python 3.12 --with numpy --with trimesh --with shapely --with requests python research/planatlas/extra/glass-mesh.py
"""
import hashlib
import json
import os
from pathlib import Path
import struct

import numpy as np
import requests
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union
import trimesh


UID = "d0e2f691f2934a88acd851272632d29d"
MODEL = f"https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-126/{UID}.glb"
HERE = Path(__file__).resolve().parent
file = Path(os.environ.get("TEMP", "/tmp")) / "oss-planatlas-extra" / (UID + ".glb")
file.parent.mkdir(exist_ok=True, parents=True)
if not file.exists():
    response = requests.get(MODEL, timeout=30)
    response.raise_for_status()
    file.write_bytes(response.content)
raw = file.read_bytes()
assert hashlib.sha256(raw).hexdigest() == "197ed816a2359e52528216a6efde0c95bdff8cea954766a0de5e1eddd57b2387"
header = json.loads(raw[20:20+struct.unpack("<I",raw[12:16])[0]])["asset"]["extras"]
assert "CC-BY-4.0" in header["license"] and "glass tread" in header["title"]
scene = trimesh.load(file, force="scene", process=False)
drawings = []
end_plates = []
for node in scene.graph.nodes_geometry:
    transform, mesh_id = scene.graph[node]
    mesh = scene.geometry[mesh_id]
    material = mesh.visual.material
    if material.name != "x0023_TREAD1110.3" or material.alphaMode != "BLEND":
        continue
    world = mesh.copy()
    world.apply_transform(transform)
    triangles = world.vertices[world.faces[world.face_normals[:, 1] > 0.999]] * 1000
    levels = np.round(triangles[:, :, 1].mean(axis=1), 1)
    for level in np.unique(levels):
        surface = unary_union([Polygon(face[:, [0, 2]]) for face in triangles[levels == level]])
        # The final floor edge is a narrow strip, identified separately from the 15 full-depth steps.
        x0, z0, x1, z1 = surface.bounds
        assert surface.geom_type == "Polygon" and surface.is_valid and not surface.interiors
        contour = [[round(x,3), round(z,3)] for x,z in list(surface.simplify(.001,preserve_topology=True).exterior.coords)[:-1]]
        z_mm = float(triangles[levels == level, :, 1].mean())
        panel = {"elevationMm":round(z_mm,3),"outlineMm":contour}
        if x1-x0<100:
            panel["bodyThicknessMm"]=round(float(np.ptp(world.vertices[:,1]))*1000,3)
            end_plates.append(panel)
        else:
            drawings.append(panel)
drawings.sort(key=lambda tread:tread["elevationMm"])
assert len(drawings)==15
assert len(end_plates)==1 and len(end_plates[0]["outlineMm"])==8
# Read the edge from the independent floor finish at the transverse midline.
floor_node = next(n for n in scene.graph.nodes_geometry if "OBJECT3DF_Carpet3" in n)
transform, mesh_id = scene.graph[floor_node]
floor = scene.geometry[mesh_id].copy()
floor.apply_transform(transform)
faces = floor.vertices[floor.faces[np.abs(floor.face_normals[:,1])>.999]]*1000
plan = unary_union([Polygon(f[:,[0,2]]) for f in faces])
terminal = end_plates[0]["outlineMm"]
y_mid = (min(p[1] for p in terminal)+max(p[1] for p in terminal))/2
rear = max(p[0] for p in terminal)
sections = plan.intersection(LineString([(plan.bounds[0]-1,y_mid),(plan.bounds[2]+1,y_mid)]))
floor_edge = next(section.bounds[0] for section in sections.geoms if section.bounds[0]<=rear<section.bounds[2])
end_plates[0]["floorEdgeMm"]=round(floor_edge,3)
row = dict(id="sketchfab-"+UID, title=header["title"], source="3D Stair Design · Rob Demaray",
           url=header["source"], sourceArchiveUrl=MODEL, locator="Staircon-export · 15 transparante tredebladen, eindplaat en vloerrand",
           countKind="modelprojectie", license="CC BY 4.0 (GLB-archiefversie)", licenseUrl="https://creativecommons.org/licenses/by/4.0/",
           categories=["glas","steektrap"], evidence="De vijftien horizontale bovenvlakken van de glazen treden vormen een rechte vlucht. Het afzonderlijke bovenvlak van de eindplaat heeft acht hoekpunten. Het vloervlak in het GLB geeft de ligging van de sparingsrand.",
           sourceLicense=header["license"], sourceAuthor=header["author"], fileSha256=hashlib.sha256(raw).hexdigest(),
           provenance="Objaverse 1.0, oorspronkelijke CC-BY-4.0-vermelding in GLB asset.extras. De huidige Sketchfab-vermelding geeft Standard aan. Projectie van de gearchiveerde versie.",
           geometry="steektrap", projection="glTF horizontale wereldassen X/Z naar mm", treads=drawings, floorPlate=end_plates[0])
records_file = HERE/"records.json"
records = [r for r in json.loads(records_file.read_text(encoding="utf8")) if r["id"] != row["id"]]
records.append(row)
records_file.write_text(json.dumps(records,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
print("15 glazen tredecontouren, eindplaat en vloerrand uit het modelbestand")
