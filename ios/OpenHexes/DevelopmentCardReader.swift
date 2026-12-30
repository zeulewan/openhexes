#if OPENHEXES_PREVIEWS
import SwiftUI
import UIKit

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
    @State private var zoomPercent = 100
    @State private var expanded = false
    @State private var choosing = false
    @State private var first = Terrain.wood
    @State private var second = Terrain.brick

    @AppStorage(BeginnerModeSetting.key) private var beginnerMode = false
    // The engine validates by type. The fan identifies the specific copy.
    private var justBought: Bool { card.turn == game.turn }
    private var playable: Bool { !justBought && game.playable.contains(card.type) }
    private var timingTip: String? {
        guard beginnerMode, card.type != "vp", game.current == game.seat, game.phase != "gameOver" else { return nil }
        if justBought { return store.t("You bought this card this turn. You can play it starting next turn.") }
        if game.devPlayed == true { return store.t("You can only play one development card per turn.") }
        return nil
    }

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
                    if theme.skeuomorphic, let scan = ThemeArt.asset("themes/tabletop/development/\(card.face).webp") {
                        InspectableCard(scan: scan, reduceMotion: reduceMotion, zoomPercent: $zoomPercent)
                            .aspectRatio(2.0 / 3, contentMode: .fit)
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
                .accessibilityValue(theme.skeuomorphic ? descriptionForVoiceOver + ", \(zoomPercent)%" : descriptionForVoiceOver)
                .accessibilityAdjustableAction { direction in
                    guard theme.skeuomorphic else { return }
                    switch direction {
                    case .increment: zoomPercent = min(300, zoomPercent + 50)
                    case .decrement: zoomPercent = max(100, zoomPercent - 50)
                    @unknown default: break
                    }
                }
                .accessibilityIdentifier("development-face-" + card.face)
                if let timingTip {
                    Text(timingTip)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, 12).padding(.vertical, 7)
                        .background(.black.opacity(0.76), in: RoundedRectangle(cornerRadius: 12))
                        .accessibilityIdentifier("development-timing")
                }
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
            zoomPercent = 100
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
            guard choosing else { zoomPercent = 100; choosing = true; return }
            guard available else { return }
            fields["res"] = plenty ? [first.id, second.id] : first.id
        }
        if store.action("playDev", fields) { done() }
    }
}

/// Keep the viewport fixed so the player's fingers never move the underlying
/// board or push the Close and Play buttons offscreen.
private struct InspectableCard: UIViewRepresentable {
    let scan: UIImage
    let reduceMotion: Bool
    @Binding var zoomPercent: Int

    func makeUIView(context: Context) -> CardViewport {
        CardViewport(frame: .zero)
    }

    func updateUIView(_ view: CardViewport, context: Context) {
        view.picture.image = scan
        view.reduceMotion = reduceMotion
        view.onZoom = { zoomPercent = $0 }
        view.applyZoom(zoomPercent)
    }
}

private final class CardViewport: UIScrollView, UIScrollViewDelegate {
    let picture = UIImageView()
    var onZoom: ((Int) -> Void)?
    var reduceMotion = false {
        didSet {
            if reduceMotion && !oldValue { picture.layer.transform = CATransform3DIdentity }
        }
    }
    private let surface = UIView()
    private let tilt = UIPanGestureRecognizer()
    private var panStart = CGPoint.zero
    private var baseSize = CGSize.zero
    private var reportedPercent = 100

    override init(frame: CGRect) {
        super.init(frame: frame)
        delegate = self
        maximumZoomScale = 3
        contentInsetAdjustmentBehavior = .never
        showsVerticalScrollIndicator = false
        showsHorizontalScrollIndicator = false
        scrollsToTop = false
        clipsToBounds = false
        picture.contentMode = .scaleAspectFit
        surface.addSubview(picture)
        addSubview(surface)

        let tap = UITapGestureRecognizer(target: self, action: #selector(toggleZoom))
        tap.numberOfTapsRequired = 2
        addGestureRecognizer(tap)
        tilt.maximumNumberOfTouches = 1
        tilt.addTarget(self, action: #selector(tip))
        addGestureRecognizer(tilt)
        panGestureRecognizer.minimumNumberOfTouches = 2
    }

    required init?(coder: NSCoder) { nil }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.size != baseSize, !bounds.isEmpty else { return }
        baseSize = bounds.size
        let current = zoomScale
        zoomScale = 1
        picture.layer.transform = CATransform3DIdentity
        surface.frame = CGRect(origin: .zero, size: baseSize)
        picture.frame = surface.bounds
        contentSize = baseSize
        zoomScale = current
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { surface }

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        clipsToBounds = zoomScale > 1.001
        picture.layer.transform = CATransform3DIdentity
    }

    func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) {
        let percent = Int((scale * 100).rounded())
        guard reportedPercent != percent else { return }
        reportedPercent = percent
        onZoom?(percent)
    }

    // VoiceOver changes and dismissal must not override an in-progress pinch.
    func applyZoom(_ percent: Int) {
        guard percent != reportedPercent else { return }
        reportedPercent = percent
        setZoomScale(CGFloat(percent) / 100, animated: !reduceMotion)
    }

    @objc private func toggleZoom(_ tap: UITapGestureRecognizer) {
        if zoomScale > 1.001 {
            setZoomScale(1, animated: !reduceMotion)
        } else {
            let point = tap.location(in: surface)
            let size = CGSize(width: bounds.width / 2.2, height: bounds.height / 2.2)
            zoom(to: CGRect(x: point.x - size.width / 2, y: point.y - size.height / 2,
                            width: size.width, height: size.height), animated: !reduceMotion)
        }
    }

    // The native two-finger pinch keeps its own anchor. One finger moves
    // the viewport at higher magnification and tips only the artwork.
    @objc private func tip(_ drag: UIPanGestureRecognizer) {
        guard !bounds.isEmpty else { return }
        if drag.state == .began { panStart = contentOffset }
        if drag.state == .began || drag.state == .changed {
            guard !isZooming, drag.numberOfTouches == 1 else {
                picture.layer.transform = CATransform3DIdentity
                return
            }
            let delta = drag.translation(in: window)
            if zoomScale > 1.001 {
                let x = max(0, min(panStart.x - delta.x, contentSize.width - bounds.width))
                let y = max(0, min(panStart.y - delta.y, contentSize.height - bounds.height))
                contentOffset = CGPoint(x: x, y: y)
            }
            guard !reduceMotion else { return }
            let limit: CGFloat = zoomScale > 1.001 ? 0.032 : 0.18
            let pitch = min(1, max(-1, -delta.y * 3 / bounds.height)) * limit
            let yaw = min(1, max(-1, delta.x * 3 / bounds.width)) * limit
            var pose = CATransform3DIdentity
            pose.m34 = -1 / (2 * bounds.height)
            pose = CATransform3DRotate(pose, pitch, 1, 0, 0)
            picture.layer.transform = CATransform3DRotate(pose, yaw, 0, 1, 0)
        } else {
            UIView.animate(withDuration: 0.32, delay: 0, usingSpringWithDamping: 0.8, initialSpringVelocity: 0,
                           options: [.allowUserInteraction, .beginFromCurrentState]) {
                self.picture.layer.transform = CATransform3DIdentity
            }
        }
    }
}
#endif
