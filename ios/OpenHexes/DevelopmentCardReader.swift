#if OPENHEXES_PREVIEWS
import SwiftUI

/// The card at the front of the fan is the one shown here. Opening it
/// never plays it, including when only one legal action is available.
struct DevelopmentCardReader: View {
    let game: Game
    let store: GameStore
    let card: Game.Card
    let origin: CGRect?
    let blocked: Bool
    let done: () -> Void
    @Environment(\.gameTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var expanded = false
    @State private var choosing = false
    @State private var first = Terrain.wood
    @State private var second = Terrain.brick

    private var playable: Bool { game.playable.contains(card.type) }
    private var rules: String { theme.skeuomorphic ? card.detail : card.rules(in: game, store: store) }
    private var descriptionForVoiceOver: String {
        if !theme.skeuomorphic, let reason = card.unavailable { return rules + " " + reason }
        return rules
    }
    private var plenty: Bool { card.type == "yearOfPlenty" }
    private var available: Bool {
        !plenty || (game.bank[first.id, default: 0] >= (first == second ? 2 : 1) && game.bank[second.id, default: 0] > 0)
    }

    var body: some View {
        ZStack {
            Color.black.opacity(expanded ? 0.58 : 0)
                .padding(.vertical, -100).ignoresSafeArea()
                .onTapGesture(perform: dismiss)
                .accessibilityHidden(true)
            VStack(spacing: 12) {
                ZStack {
                    if theme.skeuomorphic {
                        DevelopmentArt(face: card.face)
                            .shadow(color: .black.opacity(0.42), radius: 10, y: 5)
                            .visualEffect { [expanded, origin] content, geometry in
                                let target = geometry.frame(in: .named("card-reader"))
                                let source = origin ?? target
                                let scale = min(source.width / max(1, target.width), source.height / max(1, target.height))
                                return content
                                    .scaleEffect(expanded ? 1 : scale)
                                    .rotationEffect(.degrees(expanded ? 0 : 3))
                                    .offset(x: expanded ? 0 : source.midX - target.midX,
                                            y: expanded ? 0 : source.midY - target.midY)
                            }
                    } else {
                        FlatDevelopmentCard(card: card, rules: rules)
                    }
                }
                .frame(maxWidth: 460)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(card.name)
                .accessibilityValue(descriptionForVoiceOver)
                .accessibilityIdentifier("development-face-" + card.face)
                if choosing && playable {
                    resources
                }
                HStack(spacing: 16) {
                    Button(action: dismiss) {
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
                                .foregroundStyle(theme.skeuomorphic ? Color.white : theme.color("actionInk"))
                                .background(theme.skeuomorphic ? Color(hex: "285843") : theme.color("action"), in: Capsule())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier(choosing ? "confirm-development" : "play-" + card.face)
                        .disabled(blocked || (choosing && !available))
                        .opacity(blocked || (choosing && !available) ? 0.55 : 1)
                    }
                }
                .opacity(expanded ? 1 : 0)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .accessibilityAction(.escape, dismiss)
        .allowsHitTesting(expanded)
        .onAppear {
            withAnimation(reduceMotion || !theme.skeuomorphic ? nil : .spring(duration: 0.42, bounce: 0.08)) { expanded = true }
        }
    }

    private func dismiss() {
        guard expanded else { return }
        if reduceMotion || !theme.skeuomorphic || origin == nil { done(); return }
        withAnimation(.smooth(duration: 0.3)) {
            expanded = false
        } completion: {
            done()
        }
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
