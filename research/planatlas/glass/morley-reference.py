"""Independent glass plate benchmarks. Units are N and mm.

uv run --with scikit-fem --with scipy python research/planatlas/glass/morley-reference.py
"""
import argparse
from dataclasses import dataclass

import numpy as np
from scipy.sparse import diags
from scipy.sparse.linalg import spsolve
from skfem import Basis, BilinearForm, ElementTriMorley, MeshTri, asm
from skfem.helpers import dd, ddot, trace


@dataclass(frozen=True)
class Case:
    width: float
    depth: float
    side: float
    rear: float
    plies: int
    dead_pressure: float
    position: str
    spacing: float
    expected_mm: float


CASES = {
    "tread-field": Case(1022.64, 266.99, 22, 2, 2, .00150823845, "field", 4, .85540),
    "end-nose": Case(1022.36, 79.52, 21.86, 10.1, 2, .00150823845, "nose", 2, 4.54807),
    "broken-end-field": Case(1022.36, 79.52, 21.86, 10.1, 1, .00150823845, "field", 3, 5.05494),
    "broken-end-nose": Case(1022.36, 79.52, 21.86, 10.1, 1, .0004905, "nose", 2, 7.22004),
    "broken-end-corner": Case(1022.36, 79.52, 21.86, 10.1, 1, .0004905, "corner", 2, 28.29),
}


def axis(length, cuts, spacing):
    points = np.unique(np.round([0, *cuts, length], 8))
    spans = [np.linspace(lo, hi, int(np.ceil((hi-lo)/spacing))+1)[:-1]
             for lo, hi in zip(points[:-1], points[1:])]
    return np.concatenate([*spans, [length]])


def calculate(case):
    foot, front, band = 50., 19.99, 52.56
    patch_x = (case.depth-foot)/2 if case.position == "field" else 0
    patch_y = 0 if case.position == "corner" else (case.width-foot)/2
    xs = axis(case.depth, [front, case.depth-case.rear, patch_x, patch_x+foot], case.spacing)
    ys = axis(case.width, [case.side, case.side+band, case.width-case.side-band,
                           case.width-case.side, patch_y, patch_y+foot], case.spacing)
    mesh = MeshTri.init_tensor(xs, ys)
    basis = Basis(mesh, ElementTriMorley())
    modulus, poisson, ply = 70000., .23, 20.
    rigidity = modulus*case.plies*ply**3/(12*(1-poisson**2))

    @BilinearForm
    def bending(u, v, w):
        return rigidity*((1-poisson)*ddot(dd(u), dd(v)) + poisson*trace(dd(u))*trace(dd(v)))

    stiffness = asm(bending, basis)
    area = basis.dx.sum(axis=1)
    x, y = mesh.p[:, mesh.t].mean(axis=1)
    near_side = np.minimum(y, case.width-y)
    support = (x > front) & (x < case.depth-case.rear) & (near_side > case.side) & (near_side < case.side+band)
    patch = (x > patch_x) & (x < patch_x+foot) & (y > patch_y) & (y < patch_y+foot)
    load = np.zeros(basis.N)
    spring = np.zeros_like(load)
    for vertex in mesh.t:
        dofs = basis.nodal_dofs[0, vertex]
        np.add.at(load, dofs, area*(case.dead_pressure+1000*patch/foot**2)/3)
        np.add.at(spring, dofs, area*support/3)  # bedding 1 N/mm³

    active = spring > 0
    for _ in range(80):
        solution = spsolve(stiffness + diags(spring*active), load)
        compressed = (spring > 0) & (solution > 0)
        if np.array_equal(active, compressed):
            break
        active = compressed
    else:
        raise RuntimeError("Contact set did not converge")
    reaction = spring*np.maximum(solution, 0)
    np.testing.assert_allclose(reaction.sum(), load.sum(), rtol=1e-5)
    displacement = abs(solution[basis.nodal_dofs[0]]).max()
    np.testing.assert_allclose(displacement, case.expected_mm, rtol=.002)
    return displacement, solution[spring > 0].max()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case", choices=CASES)
    args = parser.parse_args()
    for name in ([args.case] if args.case else CASES):
        movement, pressure = calculate(CASES[name])
        print(f"{name}: {movement:.5f} mm, {pressure:.5f} MPa bearing pressure", flush=True)
