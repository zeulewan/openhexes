import SwiftUI

@main
struct OpenHexesApp: App {
    var body: some Scene {
        WindowGroup {
            GameContainer()
                .ignoresSafeArea(.container)
        }
    }
}

private struct GameContainer: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> GameViewController {
        GameViewController()
    }

    func updateUIViewController(_ controller: GameViewController, context: Context) {}
}
