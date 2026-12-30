import SwiftUI

struct DiceTotalSetting: View {
    static let key = "OpenHexes.showDiceTotal"
    @AppStorage(Self.key) private var enabled = true
    let language: String

    private static let labels = [
        "ar": "إظهار مجموع النرد", "bg": "Показвай сбора на заровете", "bn": "পাশার মোট দেখান",
        "cs": "Zobrazit součet kostek", "da": "Vis terningernes sum", "de": "Würfelsumme anzeigen",
        "el": "Εμφάνιση αθροίσματος ζαριών", "es": "Mostrar la suma de los dados",
        "fi": "Näytä noppien summa", "fr": "Afficher la somme des dés", "he": "הצגת סכום הקוביות",
        "hi": "पासों का कुल दिखाएँ", "hr": "Prikaži zbroj kockica", "hu": "A dobott összeg megjelenítése",
        "id": "Tampilkan jumlah dadu", "it": "Mostra il totale dei dadi", "ja": "サイコロの合計を表示",
        "kn": "ದಾಳಗಳ ಮೊತ್ತ ತೋರಿಸಿ", "ko": "주사위 합계 표시", "lt": "Rodyti kauliukų sumą",
        "mr": "फाशांची बेरीज दाखवा", "nl": "Som van de dobbelstenen tonen", "no": "Vis summen av terningene",
        "pl": "Pokaż sumę oczek", "pt": "Mostrar a soma dos dados", "ro": "Afișează suma zarurilor",
        "ru": "Показывать сумму кубиков", "sk": "Zobraziť súčet kociek", "sl": "Pokaži vsoto kock",
        "sv": "Visa tärningarnas summa", "ta": "பகடைகளின் கூட்டுத்தொகையைக் காட்டு",
        "te": "పాచికల మొత్తాన్ని చూపించు", "th": "แสดงผลรวมลูกเต๋า", "tr": "Zar toplamını göster",
        "uk": "Показувати суму кубиків", "vi": "Hiển thị tổng điểm xúc xắc",
        "zh": "显示骰子点数总和", "zh-Hant": "顯示骰子點數總和"
    ]

    var body: some View {
        Toggle(Self.labels[language] ?? "Show dice total", isOn: $enabled)
            .accessibilityIdentifier("show-dice-total")
    }
}

extension Game {
    // The engine keeps the previous throw when the next player gets the roll prompt.
    // Keep it readable between opponents' turns, but hide it for our own roll button.
    var displayedDice: [Int]? { localRollPrompt || phase == "setup" ? nil : dice }
}

struct DiceRollView: View {
    let dice: [Int]?
    let rollCount: Int
    let label: String
    let compact: Bool

    @Environment(\.gameTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    #if OPENHEXES_PREVIEWS
    @Environment(PreviewSession.self) private var preview: PreviewSession?
    #endif
    @AppStorage(DiceTotalSetting.key) private var showTotal = true
    @State private var lastRollCount: Int?
    @State private var animation: Pose?

    private struct Pose {
        let faces: [Int]
        let angle: Double
        let lift: CGFloat
    }

    private static let pipPositions = [
        [], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]
    ]

    private var settledFaces: [Int]? {
        guard let dice, dice.count == 2, dice.allSatisfy({ (1...6).contains($0) }) else { return nil }
        return dice
    }

    private var overWater: Bool {
        #if OPENHEXES_PREVIEWS
        return preview != nil
        #else
        return false
        #endif
    }

    var body: some View {
        let faces = animation?.faces ?? settledFaces
        let total = settledFaces?.reduce(0, +)
        let side: CGFloat = compact ? 17 : 24
        HStack(spacing: 4) {
            die(faces?[0], side: side, tinted: false)
                .rotationEffect(.degrees(animation?.angle ?? 0))
                .offset(y: -(animation?.lift ?? 0))
            die(faces?[1], side: side, tinted: true)
                .rotationEffect(.degrees(-(animation?.angle ?? 0)))
                .offset(y: (animation?.lift ?? 0) * 0.45)
            if showTotal {
                Text(total?.formatted() ?? "–")
                    .font((compact ? Font.caption2 : .callout).monospacedDigit().weight(.bold))
                    .foregroundStyle(overWater ? Color.white : theme.color("text"))
                    .shadow(color: .black.opacity(overWater ? 0.85 : 0), radius: 2, y: 1)
                    .frame(minWidth: compact ? 14 : 22)
                    .opacity(animation == nil ? 1 : 0)
            }
        }
        .fixedSize()
        .opacity(settledFaces == nil ? 0 : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue(settledFaces.map { "\($0[0]) + \($0[1]) = \($0[0] + $0[1])" } ?? "")
        .accessibilityIdentifier(settledFaces == nil ? "" : "dice-result")
        .accessibilityHidden(settledFaces == nil)
        .task(id: rollCount) {
            let previous = lastRollCount
            lastRollCount = rollCount
            animation = nil
            guard let previous, rollCount > previous, let faces = settledFaces, !reduceMotion else { return }

            #if OPENHEXES_PREVIEWS
            if preview != nil { return } // The action area already animated this roll.
            #endif
            let delays = [48, 54, 61, 69, 82, 96, 109]
            for (step, delay) in delays.enumerated() {
                withAnimation(.easeOut(duration: 0.075)) {
                    animation = Pose(
                        faces: [(faces[0] + step * 5) % 6 + 1, (faces[1] + step * 2 + 1) % 6 + 1],
                        angle: (step.isMultiple(of: 2) ? 1 : -1) * Double(22 - step * 3),
                        lift: CGFloat(max(0, 5 - step))
                    )
                }
                do {
                    try await Task.sleep(for: .milliseconds(delay))
                } catch {
                    return
                }
            }
            withAnimation(.easeOut(duration: 0.12)) { animation = nil }
        }
    }

    @ViewBuilder private func die(_ face: Int?, side: CGFloat, tinted: Bool) -> some View {
        #if OPENHEXES_PREVIEWS
        if preview != nil {
            PreviewDie(face: face, side: side, tinted: tinted, rolling: animation != nil)
                // Keep the anchors, total and VoiceOver value in the corner. The
                // scene owns the faces once it has drawn its first frame.
                .opacity(theme.skeuomorphic && preview?.dockMeshReady == true ? 0 : 1)
                .anchorPreference(key: PreviewDiceAnchors.self, value: .bounds) {
                    [tinted ? .endRed : .endIvory: $0]
                }
        } else {
            standardDie(face, side: side, tinted: tinted)
        }
        #else
        standardDie(face, side: side, tinted: tinted)
        #endif
    }

    private func standardDie(_ face: Int?, side: CGFloat, tinted: Bool) -> some View {
        let ink = theme.color(tinted ? "accentInk" : "tokenInk")
        return RoundedRectangle(cornerRadius: side * 0.22)
            .fill(theme.color(tinted ? "accent" : "token"))
            .overlay {
                Canvas { context, size in
                    guard let face else { return }
                    let spacing = side * 0.24
                    let dot = side * 0.135
                    for position in Self.pipPositions[face] {
                        let center = CGPoint(x: size.width / 2 + CGFloat(position % 3 - 1) * spacing,
                                             y: size.height / 2 + CGFloat(position / 3 - 1) * spacing)
                        let frame = CGRect(x: center.x - dot / 2, y: center.y - dot / 2, width: dot, height: dot)
                        context.fill(Path(ellipseIn: frame), with: .color(ink))
                    }
                }
            }
            .frame(width: side, height: side)
            .opacity(face == nil ? 0.48 : 1)
    }
}

#if OPENHEXES_PREVIEWS
/// Keep the final layout in the hierarchy during the flight. The hidden
/// anchors track rotation, mirroring, dynamic type and the board corner inset.
struct CornerDice: View {
    let game: Game
    let store: GameStore
    let obscured: Bool

    var body: some View {
        // Keep the placeholders measurable without exposing the result to VoiceOver early.
        let faces = store.beforeToss == nil ? game.displayedDice : nil
        DiceRollView(dice: faces, rollCount: game.rollCount ?? 0,
                     label: store.t("Roll"), compact: false)
            .transformPreference(PreviewDiceAnchors.self) { anchors in
                if obscured { anchors.removeAll() }
            }
            .dynamicTypeSize(...DynamicTypeSize.large)
            .padding(.horizontal, 5).padding(.vertical, 3)
            .allowsHitTesting(false)
            .transaction { $0.animation = nil }
    }
}
#endif
