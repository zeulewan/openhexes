import SwiftUI
import UIKit

struct ShakeRollSetting: View {
    static let key = "OpenHexes.shakeToRoll"
    @AppStorage(Self.key) private var enabled = false
    let language: String

    private static let labels = [
        "ar": "هزّ الهاتف لرمي النرد", "bg": "Разклати за хвърляне на заровете", "bn": "পাশা ফেলতে ফোন ঝাঁকান",
        "cs": "Zatřesením hodit kostkami", "da": "Ryst for at slå med terningerne", "de": "Zum Würfeln schütteln",
        "el": "Κούνημα για ζαριά", "es": "Agitar para tirar los dados",
        "fi": "Heitä noppaa ravistamalla", "fr": "Secouer pour lancer les dés", "he": "ניעור להטלת קוביות",
        "hi": "पासा फेंकने के लिए फ़ोन हिलाएँ", "hr": "Protresi za bacanje kockica", "hu": "Dobás rázással",
        "id": "Goyangkan untuk melempar dadu", "it": "Agita per tirare i dadi", "ja": "振ってサイコロを投げる",
        "kn": "ದಾಳ ಉರುಳಿಸಲು ಫೋನ್ ಅಲುಗಾಡಿಸಿ", "ko": "흔들어서 주사위 굴리기", "lt": "Papurtykite, kad mestumėte kauliukus",
        "mr": "फासे टाकण्यासाठी फोन हलवा", "nl": "Schud om te gooien", "no": "Rist for å kaste terningene",
        "pl": "Potrząśnij, aby rzucić kośćmi", "pt": "Agitar para lançar os dados", "ro": "Agită pentru a arunca zarurile",
        "ru": "Встряхнуть, чтобы бросить кубики", "sk": "Zatrasením hodiť kockami", "sl": "Stresi za met kock",
        "sv": "Skaka för att kasta tärningarna", "ta": "பகடையை உருட்ட மொபைலை அசைக்கவும்",
        "te": "పాచికలు వేయడానికి ఫోన్ ఊపండి", "th": "เขย่าเพื่อทอยลูกเต๋า", "tr": "Zar atmak için salla",
        "uk": "Струсити, щоб кинути кубики", "vi": "Lắc để gieo xúc xắc",
        "zh": "摇一摇掷骰子", "zh-Hant": "搖一搖擲骰子"
    ]

    var body: some View {
        Toggle(Self.labels[language] ?? "Shake to roll", isOn: $enabled)
            .accessibilityIdentifier("shake-to-roll")
    }
}

private struct ShakeRollBlockedKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    var shakeRollBlocked: Bool {
        get { self[ShakeRollBlockedKey.self] }
        set { self[ShakeRollBlockedKey.self] = newValue }
    }
}

// Only the visible Roll button hosts a responder. UIKit recognizes the gesture
// without opening a motion data stream or changing shake-to-undo in other views.
struct ShakeRollTrigger: View {
    let store: GameStore
    let game: Game
    @AppStorage(ShakeRollSetting.key) private var enabled = false
    @Environment(\.scenePhase) private var scene
    @Environment(\.isEnabled) private var interactive
    @Environment(\.shakeRollBlocked) private var blocked

    private var eligible: Bool {
        let state = store.snapshot
        #if OPENHEXES_PREVIEWS
        guard store.beforeToss == nil else { return false }
        #endif
        guard state.screen == "game", !state.reconnecting, !state.busy, state.awaitingMove != true,
              state.spectating != true, let live = state.game, !live.paused, live.localRollPrompt,
              live.turn == game.turn, live.seat == game.seat else { return false }
        return live.players.contains { $0.id == live.seat && $0.kind == "human" && !$0.retired }
    }

    var body: some View {
        if enabled && scene == .active && interactive && !blocked && eligible {
            ShakeResponder {
                // A timer or a room update can get here before SwiftUI removes the button.
                if eligible { store.action("roll") }
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }
}

private struct ShakeResponder: UIViewControllerRepresentable {
    let roll: () -> Void

    func makeUIViewController(context: Context) -> Controller { Controller() }

    func updateUIViewController(_ controller: Controller, context: Context) {
        controller.roll = roll
    }

    static func dismantleUIViewController(_ controller: Controller, coordinator: ()) {
        controller.roll = nil
        controller.resignFirstResponder()
    }

    final class Controller: UIViewController {
        var roll: (() -> Void)?
        private var lastShake: ContinuousClock.Instant?

        override var canBecomeFirstResponder: Bool { true }

        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            becomeFirstResponder()
        }

        override func motionEnded(_ motion: UIEvent.EventSubtype, with event: UIEvent?) {
            guard motion == .motionShake, isFirstResponder,
                  let window = viewIfLoaded?.window, window.isKeyWindow,
                  window.windowScene?.activationState == .foregroundActive,
                  window.rootViewController?.presentedViewController == nil else {
                super.motionEnded(motion, with: event)
                return
            }
            let now = ContinuousClock.now
            if let lastShake, now - lastShake < .seconds(1) { return }
            lastShake = now
            roll?()
        }
    }
}
