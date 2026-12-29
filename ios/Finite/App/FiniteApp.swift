import SwiftUI

@main
struct FiniteApp: App {
    @State private var model = AppModel()
    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .tint(Theme.accent)
                .onOpenURL { model.handle(url: $0) }
        }
        .commands { FiniteCommands(model: model) }
    }
}

/// Keyboard shortcuts on iPad with a keyboard.
struct FiniteCommands: Commands {
    let model: AppModel
    var body: some Commands {
        CommandMenu("Go") {
            Button("Home") { model.section = .home }.keyboardShortcut("1")
            Button("New post") { model.section = .post }.keyboardShortcut("n")
            Button("You") { model.section = .you }.keyboardShortcut("2")
            Button("Letters") { model.section = .letters }.keyboardShortcut("3")
            Button("Instead") { model.section = .instead }.keyboardShortcut("4")
            Button("Search") { model.section = .search }.keyboardShortcut("f")
            Button("Settings") { model.section = .settings }.keyboardShortcut(",")
            Divider()
            Button("Refresh") { model.refreshToken &+= 1 }.keyboardShortcut("r")
        }
    }
}

enum Place: String, CaseIterable, Identifiable, Hashable {
    case home, post, you, circle, letters, instead, search, settings
    var id: String { rawValue }
    var title: String {
        switch self {
        case .home: "Home"; case .post: "Post"; case .you: "You"; case .circle: "Circle"
        case .letters: "Letters"; case .instead: "Instead"; case .search: "Search"; case .settings: "Settings"
        }
    }
    var icon: String {
        switch self {
        case .home: "house"; case .post: "plus.app"; case .you: "person"; case .circle: "circle.dashed"
        case .letters: "envelope"; case .instead: "leaf"; case .search: "magnifyingglass"; case .settings: "gearshape"
        }
    }
}

@MainActor @Observable
final class AppModel {
    enum Phase { case loading, signedOut, signedIn }
    var phase: Phase = .loading
    var me: Me?
    var section: Place = .home
    var refreshToken = 0
    var toast: String?
    /// A circle code opened from a link or the camera, waiting to be accepted.
    var pendingCircleToken: String?

    init() {
        NotificationCenter.default.addObserver(forName: .finiteLoggedOut, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.me = nil; self?.phase = .signedOut }
        }
        Task {
            #if DEBUG
            // Debug builds only, for simulator screenshots: -finite.demoLogin user:password  -finite.place letters
            let d = UserDefaults.standard
            if let creds = d.string(forKey: "finite.demoLogin"), let i = creds.firstIndex(of: ":") {
                try? await API.shared.login(username: String(creds[..<i]), password: String(creds[creds.index(after: i)...]))
            }
            if let p = d.string(forKey: "finite.place").flatMap(Place.init(rawValue:)) { section = p }
            #endif
            await load()
            #if DEBUG
            if let p = UserDefaults.standard.string(forKey: "finite.place").flatMap(Place.init(rawValue:)) { section = p }
            #endif
        }
    }

    func load() async {
        do { me = try await API.shared.me(); phase = .signedIn }
        catch let e as APIError where e.status == 401 { phase = .signedOut }
        catch { phase = me == nil ? .signedOut : .signedIn; if me == nil { show(error.localizedDescription) } }
    }

    func refreshMe() async { if let m = try? await API.shared.me() { me = m } }

    func signedIn() async { await load(); section = .home }

    func logout() async {
        await API.shared.logout()
        me = nil; phase = .signedOut
    }

    func show(_ message: String) {
        toast = message
        Task { try? await Task.sleep(for: .seconds(3)); if toast == message { toast = nil } }
    }

    func handle(url: URL) {
        // finite://c/<token> or https://<server>/c/<token>
        let text = url.scheme == "finite" ? "https://x/\(url.host ?? "")\(url.path)" : url.absoluteString
        if let t = Imaging.circleToken(from: text) { pendingCircleToken = t; section = .circle }
    }
}
