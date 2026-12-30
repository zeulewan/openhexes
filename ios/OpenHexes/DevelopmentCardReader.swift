#if OPENHEXES_PREVIEWS
import SwiftUI

/// The card at the front of the fan is the one shown here. Opening it
/// never plays it, including when only one legal action is available.
struct DevelopmentCardReader: View {
    let game: Game
    let store: GameStore
    let card: Game.Card
    let blocked: Bool
    let done: () -> Void
    @State private var choosing = false
    @State private var first = Terrain.wood
    @State private var second = Terrain.brick

    private var playable: Bool { game.playable.contains(card.type) }
    private var plenty: Bool { card.type == "yearOfPlenty" }
    private var available: Bool {
        !plenty || (game.bank[first.id, default: 0] >= (first == second ? 2 : 1) && game.bank[second.id, default: 0] > 0)
    }

    var body: some View {
        ZStack {
            Color.black.opacity(0.58).ignoresSafeArea()
                .onTapGesture(perform: done)
                .accessibilityHidden(true)
            VStack(spacing: 12) {
                ZStack {
                    DevelopmentArt(face: card.face)
                        .shadow(color: .black.opacity(0.42), radius: 10, y: 5)
                }
                .frame(maxWidth: 460)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(card.name)
                .accessibilityValue(card.detail)
                .accessibilityIdentifier("development-face-" + card.face)
                if choosing && playable {
                    resources
                }
                HStack(spacing: 16) {
                    Button(action: done) {
                        Image(systemName: "xmark").font(.headline)
                            .frame(width: 48, height: 48)
                            .background(.regularMaterial, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(store.t("Close"))
                    .accessibilityIdentifier("development-close")
                    if playable {
                        Button(action: play) {
                            Text(store.t("Play")).font(.headline)
                                .frame(minWidth: 100, minHeight: 48).padding(.horizontal, 14)
                                .foregroundStyle(.white)
                                .background(Color(hex: "285843"), in: Capsule())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier(choosing ? "confirm-development" : "play-" + card.face)
                        .disabled(blocked || (choosing && !available))
                        .opacity(blocked || (choosing && !available) ? 0.55 : 1)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .accessibilityAction(.escape, done)
    }

    private var resources: some View {
        VStack(spacing: 4) {
            HStack {
                picker(store.t("Resource"), choice: $first).accessibilityIdentifier("development-first")
                if plenty { picker(store.t("Second resource"), choice: $second).accessibilityIdentifier("development-second") }
            }
            if !available {
                Text(store.t("The bank doesn't have enough.")).font(.footnote)
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 6)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    private func picker(_ label: String, choice: Binding<Terrain>) -> some View {
        Picker(label, selection: choice) {
            ForEach(Terrain.resources) { Text(store.t($0.name)).tag($0) }
        }
        .pickerStyle(.menu)
        .frame(minHeight: 44)
    }

    private func play() {
        guard playable, !blocked else { return }
        var fields: [String: Any] = ["card": card.type]
        if plenty || card.type == "monopoly" {
            guard choosing else { choosing = true; return }
            guard available else { return }
            fields["res"] = plenty ? [first.id, second.id] : first.id
        }
        if store.action("playDev", fields) { done() }
    }
}
#endif
