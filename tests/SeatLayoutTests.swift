import SwiftUI

@main @MainActor
enum SeatLayoutTests {
    static func measure(_ view: some View, width: CGFloat) -> CGSize {
        let renderer = ImageRenderer(content: view)
        renderer.proposedSize = ProposedViewSize(width: width, height: nil)
        var size: CGSize = .zero
        renderer.render { measured, _ in size = measured }
        return size
    }

    static func card(_ name: String) -> some View {
        VStack(spacing: 3) {
            HStack(spacing: 3) {
                Color.red.frame(width: 17, height: 11)
                SeatName(name: name)
                Spacer(minLength: 0)
                Color.black.frame(width: 9, height: 9)
            }
            Color.blue.frame(width: 68, height: 16)
        }
        .padding(.horizontal, 5).padding(.vertical, 4)
        .frame(maxWidth: .infinity, minHeight: 44, maxHeight: .infinity)
    }

    static func main() {
        let sample = "WanderingMerchantOfMilan"
        let parts = SeatName(name: sample).balancedName.split(separator: "\n")
        precondition(parts.joined() == sample && parts.allSatisfy { $0.count >= 9 })
        let wide = String(repeating: "W", count: 24)
        let narrow = String(repeating: "i", count: 24)
        let mixed = "This_Is_A_24_Char_Name01"
        for name in [wide, narrow, mixed] {
            precondition(name.count == 24)
            for width: CGFloat in [40, 56, 78, 115, 170, 300] {
                let fit = measure(SeatName(name: name), width: width)
                let minimum = measure(Text(name).font(.system(size: 11, weight: .bold))
                    .fixedSize(horizontal: false, vertical: true), width: width)
                precondition(fit.width <= width + 1 && fit.height >= minimum.height)
            }
        }
        for width: CGFloat in [218, 296, 320, 351, 369, 406] {
            let small = measure(SeatGrid(maximumColumns: 4) {
                card("Ada"); card("Lee"); card("Bob"); card("Sam")
            }, width: width)
            let large = measure(SeatGrid(maximumColumns: 4) {
                card(wide); card("Lee"); card("Bob"); card("Sam")
            }, width: width)
            precondition(small.width == width && large.width == width)
            precondition(large.height > small.height)
            if width >= 351 { precondition(small.height == 44) }
        }
        print("Seat cards fit the longest legal names and retain compact rows for short names.")
    }
}
