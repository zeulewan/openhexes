import SwiftUI
import Translation

// The text is still the language identifier. Flags are decorative and never replace the label.
struct LanguageFlag: View {
    let id: String
    private static let flags = [
        "en": "🇬🇧", "es": "🇪🇸", "pt": "🇧🇷", "fr": "🇫🇷", "de": "🇩🇪", "it": "🇮🇹",
        "ar": "🇸🇦", "bg": "🇧🇬", "bn": "🇧🇩", "cs": "🇨🇿", "da": "🇩🇰", "el": "🇬🇷",
        "fi": "🇫🇮", "he": "🇮🇱", "hi": "🇮🇳", "hr": "🇭🇷", "hu": "🇭🇺", "id": "🇮🇩",
        "ja": "🇯🇵", "kn": "🇮🇳", "ko": "🇰🇷", "lt": "🇱🇹", "mr": "🇮🇳", "nl": "🇳🇱",
        "no": "🇳🇴", "pl": "🇵🇱", "ro": "🇷🇴", "ru": "🇷🇺", "sk": "🇸🇰", "sl": "🇸🇮",
        "sv": "🇸🇪", "ta": "🇮🇳", "te": "🇮🇳", "th": "🇹🇭", "tr": "🇹🇷", "uk": "🇺🇦",
        "vi": "🇻🇳", "zh": "🇨🇳", "zh-Hant": "🇹🇼"
    ]

    var body: some View {
        Group {
            if let flag = Self.flags[id] {
                Text(flag)
            } else {
                Image(systemName: "globe")
            }
        }
        .font(.system(size: 19))
        .accessibilityHidden(true)
    }
}

struct LanguageList: View {
    let store: GameStore

    var body: some View {
        List(store.catalog.languages) { item in
            Button {
                store.setLanguage(item.id)
            } label: {
                HStack {
                    LanguageFlag(id: item.id)
                    Text(item.name)
                    Spacer()
                    if store.language == item.id {
                        Image(systemName: "checkmark").foregroundStyle(.tint)
                    }
                }
                .frame(minHeight: 34)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(store.language == item.id ? .isSelected : [])
            .accessibilityIdentifier("language-" + item.id)
        }
        .accessibilityIdentifier("language-picker")
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let note = store.catalog.languages.first(where: { $0.id == store.language })?.desc {
                VStack(spacing: 6) {
                    Text(note).font(.footnote).multilineTextAlignment(.center)
                    if #available(iOS 18.0, *) {
                        GameTranslationButton(store: store, id: store.language).id(store.language)
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity)
                .background(.regularMaterial)
            }
        }
        .navigationTitle(store.t("Language"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

// Selecting a menu language never requests a download. Apple presents any
// language pack confirmation only after the player chooses to translate.
@available(iOS 18.0, *)
private struct GameTranslationButton: View {
    let store: GameStore
    let id: String
    @State private var supported = false
    @State private var configuration: TranslationSession.Configuration?
    @State private var progress: Double = 0
    @State private var failure: String?

    private let source = Locale.Language(identifier: "en")
    private var target: Locale.Language {
        let codes = ["zh": "zh-Hans", "no": "nb"]
        return Locale.Language(identifier: codes[id] ?? id)
    }

    var body: some View {
        VStack {
            if let failure {
                Text(failure).font(.footnote).foregroundStyle(.secondary)
            }
            if configuration != nil {
                ProgressView(value: progress).padding(.vertical, 6)
            } else if supported {
                Button {
                    failure = nil
                    progress = 0
                    configuration = .init(source: source, target: target)
                } label: {
                    Label(store.t("Translate game on this device"), systemImage: "translate")
                }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("translate-game")
            }
        }
        .task {
            let status = await LanguageAvailability().status(from: source, to: target)
            supported = status == .installed || status == .supported
        }
        .translationTask(configuration) { session in
            await translate(session)
        }
    }

    @MainActor private func translate(_ session: TranslationSession) async {
        defer { configuration = nil }
        do {
            try await session.prepareTranslation()
            let phrases = store.translationPhrases()
            var output = Array(repeating: "", count: phrases.count)
            for start in stride(from: 0, to: phrases.count, by: 32) {
                try Task.checkCancellation()
                guard store.language == id else { return }
                let end = min(start + 32, phrases.count)
                let batch = (start..<end).map { TranslationSession.Request(sourceText: phrases[$0], clientIdentifier: String($0)) }
                let responses = try await session.translations(from: batch)
                for response in responses {
                    guard let key = response.clientIdentifier, let index = Int(key), (start..<end).contains(index) else { continue }
                    output[index] = response.targetText
                }
                progress = Double(end) / Double(phrases.count)
            }
            try Task.checkCancellation()
            if !store.applyTranslations(output, for: id) { failure = store.t("Translation is unavailable for this language.") }
        } catch {
            if !Task.isCancelled { failure = error.localizedDescription }
        }
    }
}
