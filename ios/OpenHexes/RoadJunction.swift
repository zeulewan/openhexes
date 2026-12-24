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
        // A lone road or a player's continuous route reaches the corner.
        guard counts.count > 1, counts[owner] == 1 else { return corner }
        // Both roads have round caps. The gold highlight widens one of them.
        let capWidth = hasHighlight ? Self.highlightWidth : Self.outlineWidth
        let clearance = (Self.outlineWidth + capWidth) / 2 + 0.05
        // When both tips retreat along edges 120° apart, their separation is √3 times the inset.
        let inset = counts.values.contains(2) ? clearance : clearance / sqrt(3)
        return CGPoint(x: corner.x + (other.x - corner.x) * inset,
                       y: corner.y + (other.y - corner.y) * inset)
    }
}
