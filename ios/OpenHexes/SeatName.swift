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
