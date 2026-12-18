import CoreGraphics

@main
enum RoadJunctionTests {
    static func main() {
        let corner = CGPoint(x: 18, y: 34)
        for owners in [[0], [0, 1], [1, 1], [0, 1, 2], [1, 1, 1]] {
            var junction = RoadJunction()
            for owner in owners { junction.add(owner: owner, highlighted: false) }
            for owner in owners {
                precondition(junction.endpoint(for: owner, at: corner, toward: .zero) == corner)
            }
        }

        // Try both draw orders and either side holding Longest Road.
        for owners in [[1, 1, 0], [1, 0, 1], [0, 1, 1], [0, 0, 1]] {
            let through = owners.sorted()[1]
            let incoming = 1 - through
            for highlight in [-1, 0, 1] {
                var junction = RoadJunction()
                for owner in owners { junction.add(owner: owner, highlighted: owner == highlight) }
                for scale: CGFloat in [28, 45, 90, 180] {
                    for direction in 0..<6 {
                        let angle = CGFloat(direction) * .pi / 3 - .pi / 6
                        let other = CGPoint(x: corner.x + scale * cos(angle), y: corner.y + scale * sin(angle))
                        precondition(junction.endpoint(for: through, at: corner, toward: other) == corner)
                        let end = junction.endpoint(for: incoming, at: corner, toward: other)
                        let inset = hypot(end.x - corner.x, end.y - corner.y) / scale
                        let width = highlight == -1 ? RoadJunction.outlineWidth : RoadJunction.highlightWidth
                        let gap = inset - (RoadJunction.outlineWidth + width) / 2
                        precondition(abs(gap - 0.05) < 0.0001)
                        precondition(abs(hypot(other.x - end.x, other.y - end.y) / scale + inset - 1) < 0.0001)
                    }
                }
            }
        }
    }
}
