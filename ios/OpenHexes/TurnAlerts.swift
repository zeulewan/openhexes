import SwiftUI
import UserNotifications

@MainActor
final class TurnAlertDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    let alerts = TurnAlerts()

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        alerts.registered(deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        alerts.registrationFailed()
    }

    // The active game already signals turns with its own sound and UI.
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping @Sendable (UNNotificationPresentationOptions) -> Void
    ) {
        Task { @MainActor in completionHandler([]) }
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping @Sendable () -> Void
    ) {
        let tapped = response.actionIdentifier == UNNotificationDefaultActionIdentifier
        let code = response.notification.request.content.userInfo["roomCode"] as? String
        // UIKit may immediately restore a scene from this callback.
        // Complete on the main actor, even when the alert is stale.
        Task { @MainActor in
            defer { completionHandler() }
            if tapped, let code, self.alerts.requested { self.alerts.roomCode = code }
        }
    }
}

@MainActor @Observable
final class TurnAlerts {
    private static let preference = "OpenHexes.turnAlerts"
    private(set) var requested = UserDefaults.standard.bool(forKey: TurnAlerts.preference)
    private(set) var permission: UNAuthorizationStatus = .notDetermined
    private(set) var failed = false
    var roomCode: String?

    @ObservationIgnored private weak var store: GameStore?
    @ObservationIgnored private var check: Task<Void, Never>?

    private var permitted: Bool {
        permission == .authorized || permission == .provisional || permission == .ephemeral
    }

    func foreground(_ store: GameStore) {
        #if OPENHEXES_PUSH
        self.store = store
        if requested {
            refresh()
        } else if UserDefaults.standard.object(forKey: Self.preference) != nil {
            // An explicit opt-out may have happened offline. Carry it
            // through to the next authenticated room connection.
            store.setTurnAlerts("")
        }
        #endif
    }

    func setRequested(_ enabled: Bool) {
        requested = enabled
        UserDefaults.standard.set(enabled, forKey: Self.preference)
        if enabled {
            refresh(prompt: true)
        } else {
            check?.cancel()
            check = nil
            failed = false
            roomCode = nil
            store?.setTurnAlerts("")
            UIApplication.shared.unregisterForRemoteNotifications()
        }
    }

    // Returning from the iOS permission prompt can trigger a foreground
    // event. Let the existing check finish instead of starting a second one.
    func refresh(prompt: Bool = false) {
        guard requested, check == nil else { return }
        failed = false
        check = Task {
            defer { if !Task.isCancelled { check = nil } }
            let center = UNUserNotificationCenter.current()
            var settings = await center.notificationSettings()
            guard !Task.isCancelled else { return }
            if prompt && settings.authorizationStatus == .notDetermined {
                do {
                    _ = try await center.requestAuthorization(options: [.alert, .sound])
                    settings = await center.notificationSettings()
                } catch {
                    if !Task.isCancelled { failed = true }
                    return
                }
            }
            guard !Task.isCancelled, requested else { return }
            permission = settings.authorizationStatus
            if permitted {
                UIApplication.shared.registerForRemoteNotifications()
            } else if permission == .notDetermined {
                // A restored preference alone must never trigger a prompt.
                setRequested(false)
            } else {
                store?.setTurnAlerts("")
            }
        }
    }

    func registered(_ token: Data) {
        guard requested, permitted, !token.isEmpty else { return }
        failed = false
        store?.setTurnAlerts(token.map { String(format: "%02x", $0) }.joined())
    }

    func registrationFailed() {
        guard requested, permitted else { return }
        failed = true
    }
}

struct TurnAlertSettings: View {
    let store: GameStore
    let alerts: TurnAlerts

    var body: some View {
        Section {
            Toggle(isOn: Binding(get: { alerts.requested }, set: alerts.setRequested)) {
                Label(store.t("Turn notifications"), systemImage: "bell")
            }
            .accessibilityIdentifier("turn-alerts")
            if alerts.requested && alerts.permission == .denied,
               let settings = URL(string: UIApplication.openNotificationSettingsURLString) {
                Link(store.t("Open Settings"), destination: settings)
            } else if alerts.failed {
                Button(store.t("Try again")) { alerts.refresh(prompt: true) }
            }
        } footer: {
            if alerts.requested && alerts.permission == .denied {
                Text(store.t("Allow notifications in iPhone Settings to receive turn alerts."))
            } else if alerts.failed {
                Text(store.t("Couldn’t register for notifications. Try again later."))
            } else {
                Text(store.t("Notify me when it’s my turn in an online game and the app is in the background."))
            }
        }
    }
}
