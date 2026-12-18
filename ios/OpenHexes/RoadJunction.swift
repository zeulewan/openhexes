import CoreGraphics

// Measurements are fractions of one hex edge, so the gap scales with the board.
struct RoadJunction {
    static let outlineWidth: CGFloat = 0.20
    static let highlightWidth: CGFloat = 0.31

    private var counts: [Int: Int] = [:]
    private var hasHighlight = false

    mutating func add(owner: Int, highlighted: Bool) {
        counts[owner, default: 0] += 1
        hasHighlight = hasHighlight || highlighted
    }

    func endpoint(for owner: Int, at corner: CGPoint, toward other: CGPoint) -> CGPoint {
        // At a two-against-one junction, leave the through road intact.
        guard counts.count == 2, counts[owner] == 1, counts.values.contains(2) else { return corner }
        // Both roads have round caps. The gold highlight widens one of them.
        let capWidth = hasHighlight ? Self.highlightWidth : Self.outlineWidth
        let inset = (Self.outlineWidth + capWidth) / 2 + 0.05
        return CGPoint(x: corner.x + (other.x - corner.x) * inset,
                       y: corner.y + (other.y - corner.y) * inset)
    }
}
