// Cap triangles are already intersected with all six box faces, including
// the holes in each part. Testing an on-plane fragment again after Float32
// interpolation can cut away half a coplanar face on WebGL2.
@fragment
fn fs_section_cap(in: VertexOut) -> @location(0) vec4<f32> {
    return vec4<f32>(encode(to_linear(in.color.rgb)), 1.0);
}
