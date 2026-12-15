import AVFoundation
import SwiftUI

@MainActor @Observable
final class GameAudio {
    static let shared = GameAudio()
    let channels = [("master", "Master volume"), ("build", "Building"), ("dice", "Dice"),
                    ("cards", "Cards and trades"), ("turn", "Turns and rooms"), ("timer", "Timer warning"),
                    ("event", "Events and victories"), ("click", "Controls")]
    var enabled = UserDefaults.standard.object(forKey: "OpenHexes.sound") as? Bool ?? true {
        didSet {
            UserDefaults.standard.set(enabled, forKey: "OpenHexes.sound")
            if !enabled { players.values.forEach { $0.stop() } }
        }
    }
    private var volumes = UserDefaults.standard.dictionary(forKey: "OpenHexes.volume") as? [String: Double] ?? [:]
    @ObservationIgnored private var players: [String: AVAudioPlayer] = [:]
    @ObservationIgnored private var previousTake: [String: Int] = [:]
    private let takes = ["dice": 5, "build": 3, "cards": 3]
    private init() {}

    func level(_ key: String) -> Double { volumes[key] ?? (key == "master" ? 70 : 85) }

    func set(_ key: String, value: Double) {
        volumes[key] = value
        UserDefaults.standard.set(volumes, forKey: "OpenHexes.volume")
    }

    func play(_ key: String) {
        let group = ["win", "robber"].contains(key) ? "event" : key
        let volume = Float(level(group) * level("master") / 10000)
        guard enabled, volume > 0 else { return }
        let sample = chooseTake(key)
        if players[sample] == nil {
            guard let url = Bundle.main.url(forResource: sample, withExtension: "wav", subdirectory: "themes/audio") else { return }
            try? AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default)
            players[sample] = try? AVAudioPlayer(contentsOf: url)
        }
        guard let player = players[sample] else { return }
        player.volume = volume
        player.currentTime = 0
        player.play()
    }

    private func chooseTake(_ key: String) -> String {
        guard let count = takes[key],
              let index = (1...count).filter({ $0 != previousTake[key] }).randomElement() else { return key }
        previousTake[key] = index
        return index == 1 ? key : key + String(index)
    }

    func timerWarning() { play("timer") }
    func turn() { play("turn") }

    func feedback(_ game: Game, previous: Game?) {
        guard let previous, game.actions > previous.actions else { return }
        if let sound = game.sound { play(sound) }
        if game.current != previous.current && game.current == game.seat && game.phase == "roll" { turn() }
    }
}

struct AudioSettings: View {
    let store: GameStore
    @Bindable var audio = GameAudio.shared

    var body: some View {
        Form {
            Toggle(store.t("Sound effects"), isOn: $audio.enabled)
            Section {
                ForEach(audio.channels, id: \.0) { key, label in
                    VStack(spacing: 3) {
                        HStack {
                            Text(store.t(label))
                            Spacer()
                            Text("\(Int(audio.level(key)))%").monospacedDigit().foregroundStyle(.secondary)
                        }
                        Slider(value: Binding(get: { audio.level(key) }, set: { audio.set(key, value: $0) }),
                               in: 0...100, step: 5) { moving in
                            if !moving { audio.play(key == "master" ? "build" : key) }
                        }
                        .accessibilityLabel(store.t(label))
                    }
                }
            }
            .disabled(!audio.enabled)
        }
        .navigationTitle(store.t("Sound effects"))
    }
}
