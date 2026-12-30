import SwiftUI

struct SeatName: View {
    let name: String
    var size: CGFloat = 12
    var design: Font.Design = .default

    var body: some View {
        ViewThatFits(in: .horizontal) {
            Text(name).font(.system(size: size, weight: .bold, design: design)).fixedSize()
            if size > 12 {
                Text(name).font(.system(size: 12, weight: .bold, design: design)).fixedSize()
            }
            Text(name).fixedSize()
            if name.count >= 8 {
                // Prefer two balanced lines over a last line with one or two letters.
                Text(balancedName).fixedSize()
            }
            Text(name).fixedSize(horizontal: false, vertical: true)
        }
        .font(.system(size: 11, weight: .bold, design: design))
        .lineLimit(nil)
        .multilineTextAlignment(.leading)
        .accessibilityLabel(name)
    }

    var balancedName: String {
        let middle = name.count / 2
        let start = name.index(name.startIndex, offsetBy: middle)
        // Keep compound usernames together at a nearby word boundary.
        let split = [-1, 0, 1, -2, 2].compactMap { name.index(start, offsetBy: $0, limitedBy: $0 < 0 ? name.startIndex : name.endIndex) }
            .first { i in
                guard i > name.startIndex, i < name.endIndex else { return false }
                let last = name[name.index(before: i)]
                return (last.isLowercase && name[i].isUppercase) || last == "_" || last == "-"
            } ?? start
        return String(name[..<split]) + "\n" + name[split...]
    }
}

// Measure the complete card with its actual flag, badges and name. If a
// name needs more than two lines, try a wider row before wrapping further.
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
