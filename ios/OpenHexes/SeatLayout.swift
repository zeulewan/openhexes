import SwiftUI

struct SeatName: View {
    let name: String
    var size: CGFloat = 12
    var design: Font.Design = .default

    // The flag and status glyphs get their intrinsic width. Fit the whole
    // username into the remaining space without changing the row height.
    var body: some View {
        let label = Text(verbatim: name.split(whereSeparator: { $0.isNewline }).joined(separator: " "))
        let font = Font.system(size: size, weight: .bold, design: design)
        ViewThatFits(in: .horizontal) {
            label.font(font).fixedSize()
            label.font(.system(size: size, weight: .bold).width(.condensed)).fixedSize()
            label.font(.system(size: size, weight: .semibold).width(.compressed))
                .minimumScaleFactor(min(1, 10 / size))
                .allowsTightening(true)
                .truncationMode(.middle)
        }
        .lineLimit(1)
        .accessibilityLabel(name)
    }
}

// Keep a minimum width for the counters and let the label fit within it.
struct SeatGrid: Layout {
    let maximumColumns: Int
    private let spacing: CGFloat = 4

    private func frames(width: CGFloat, subviews: Subviews) -> [CGRect] {
        var result: [CGRect] = []
        var y: CGFloat = 0
        while result.count < subviews.count {
            var columns = min(maximumColumns, subviews.count - result.count)
            while true {
                let cell = (width + spacing) / CGFloat(columns) - spacing
                if cell < 80, columns > 1 {
                    columns -= 1
                    continue
                }
                let proposal = ProposedViewSize(width: cell, height: nil)
                let row = subviews[result.count..<(result.count + columns)]
                let height = row.map { $0.sizeThatFits(proposal).height }.max() ?? 0
                if height > 56, columns > 2 {
                    columns -= 1
                    continue
                }
                for index in 0..<columns {
                    result.append(CGRect(x: CGFloat(index) * (cell + spacing), y: y, width: cell, height: height))
                }
                y += height + spacing
                break
            }
        }
        return result
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? 320
        return CGSize(width: width, height: frames(width: width, subviews: subviews).last?.maxY ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (card, frame) in zip(subviews, frames(width: bounds.width, subviews: subviews)) {
            card.place(at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY),
                       proposal: ProposedViewSize(frame.size))
        }
    }
}
