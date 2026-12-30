#if OPENHEXES_PREVIEWS
import SceneKit
import simd

/// A single watertight die. The corner arcs, sockets, lips and paint share the
/// same depth buffer. Build the mesh once and instance it for both finishes.
struct PreviewDiceMesh {
    private typealias Vector = SIMD3<Float>
    private let core: Float = 0.36
    private let half: Float = 0.5
    private var vertices: [SCNVector3] = []
    private var normals: [SCNVector3] = []
    private var enamel: [Int32] = []
    private var inlay: [Int32] = []
    private var rotation = simd_quatf()

    private static let dots = [
        [], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]
    ]

    /// Rotation from local front to a physical face, in opposite pairs.
    static func face(_ number: Int) -> simd_quatf {
        let right = Vector(1, 0, 0)
        let up = Vector(0, 1, 0)
        switch number {
        case 2: return simd_quatf(angle: .pi / 2, axis: up)
        case 3: return simd_quatf(angle: -.pi / 2, axis: right)
        case 4: return simd_quatf(angle: .pi / 2, axis: right)
        case 5: return simd_quatf(angle: -.pi / 2, axis: up)
        case 6: return simd_quatf(angle: .pi, axis: up)
        default: return simd_quatf(angle: 0, axis: up)
        }
    }

    @MainActor static let geometry: SCNGeometry = {
        var mesh = PreviewDiceMesh()
        for face in 1...6 {
            mesh.rotation = Self.face(face)
            mesh.bevels()
            for cell in 0..<9 {
                let center = Vector(Float(cell % 3 - 1) * 0.24, Float(cell / 3 - 1) * 0.24, 0.5)
                if dots[face].contains(cell) {
                    mesh.dimple(at: center, radius: face == 1 ? 0.098 : 0.081)
                } else {
                    mesh.flat(at: center)
                }
            }
        }
        return SCNGeometry(sources: [SCNGeometrySource(vertices: mesh.vertices), SCNGeometrySource(normals: mesh.normals)],
                           elements: [SCNGeometryElement(indices: mesh.enamel, primitiveType: .triangles),
                                      SCNGeometryElement(indices: mesh.inlay, primitiveType: .triangles)])
    }()

    private mutating func add(_ point: Vector, _ normal: Vector) {
        vertices.append(SCNVector3(rotation.act(point)))
        normals.append(SCNVector3(rotation.act(normal)))
    }

    private mutating func bevels() {
        // Project the outer bands of each face onto a rounded box. Adjacent
        // faces meet with identical normals, even at the spherical corners.
        let radius = half - core
        let band = (0...6).map { core + Float($0) * radius / 6 }
        let stops = band.reversed().map { -$0 } + [-0.12, 0.12] + band
        let stride = Int32(stops.count)
        for (i, y) in stops.enumerated() {
            for (j, x) in stops.enumerated() {
                let origin = Vector(min(core, max(-core, x)), min(core, max(-core, y)), core)
                let normal = simd_normalize(Vector(x, y, half) - origin)
                let index = Int32(vertices.count)
                add(origin + normal * radius, normal)
                guard i > 0, j > 0 else { continue }
                if (7...9).contains(i) && (7...9).contains(j) { continue }
                let start = index - stride - 1
                enamel += [start, start + 1, index, start, index, index - 1]
            }
        }
    }

    private mutating func flat(at center: Vector) {
        let start = Int32(vertices.count)
        for x in [Vector(-0.12, -0.12, 0), Vector(0.12, -0.12, 0), Vector(0.12, 0.12, 0), Vector(-0.12, 0.12, 0)] {
            add(center + x, Vector(0, 0, 1))
        }
        enamel += [start, start + 1, start + 2, start, start + 2, start + 3]
    }

    private struct Section {
        let radius: Float
        let depth: Float
        let slope: Float

        init(_ radius: Float, _ depth: Float, _ slope: Float) {
            self.radius = radius
            self.depth = depth
            self.slope = slope
        }
    }

    private mutating func dimple(at center: Vector, radius: Float) {
        // Sweep the cross section from the painted well, over its rolled rim,
        // to the perimeter of one square cell on the face.
        let profile = [
            Section(0.29, 0.026, 0.15), Section(0.64, 0.020, 0.32), Section(0.86, 0.012, 0.55),
            Section(0.94, 0.005, 0.84), Section(1, 0.001, 0.34), Section(1.06, 0, 0), Section(0, 0, 0)
        ]
        let start = Int32(vertices.count)
        add(center - Vector(0, 0, 0.028), Vector(0, 0, 1))
        let segments: Int32 = 32
        for (ring, section) in profile.enumerated() {
            let base = Int32(vertices.count)
            for segment in 0..<segments {
                let theta = Float(segment) * 2 * .pi / Float(segments)
                let axis = Vector(cos(theta), sin(theta), 0)
                let distance = section.radius == 0 ? 0.12 / max(abs(axis.x), abs(axis.y)) : radius * section.radius
                let normal = simd_normalize(Vector(0, 0, 1) - axis * section.slope)
                add(center + axis * distance - Vector(0, 0, section.depth), normal)
                let a = base + segment
                let b = base + (segment + 1) % segments
                if ring == 0 {
                    inlay += [start, a, b]
                } else {
                    let pair = [a - segments, a, b, a - segments, b, b - segments]
                    if ring <= 3 { inlay += pair } else { enamel += pair }
                }
            }
        }
    }
}
#endif
