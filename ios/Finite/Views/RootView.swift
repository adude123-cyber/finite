import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var hsize

    var body: some View {
        ZStack(alignment: .top) {
            switch model.phase {
            case .loading:
                ProgressRing().frame(maxWidth: .infinity, maxHeight: .infinity).paperBackground()
            case .signedOut:
                WelcomeView()
            case .signedIn:
                if hsize == .regular { SidebarLayout() } else { TabLayout() }
            }
            if let t = model.toast {
                Toast(text: t).padding(.top, 8).transition(.move(edge: .top).combined(with: .opacity)).zIndex(10)
            }
        }
        .animation(.spring(duration: 0.35), value: model.toast)
        .animation(.easeInOut(duration: 0.25), value: model.phase)
    }
}

/// iPhone: four tabs, like the web app.
struct TabLayout: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        @Bindable var model = model
        TabView(selection: tabSelection) {
            NavigationStack(path: $homePath) { HomeView() }.tabItem { Label("Home", systemImage: "house") }.tag(Place.home)
            NavigationStack { ComposeView() }.tabItem { Label("Post", systemImage: "plus.app") }.tag(Place.post)
            NavigationStack { YouView() }.tabItem { Label("You", systemImage: "person") }.tag(Place.you)
            NavigationStack { SettingsView() }.tabItem { Label("Settings", systemImage: "gearshape") }.tag(Place.settings)
        }
        .sheet(item: Binding(get: { model.pendingCircleToken.map(IdentifiedString.init) }, set: { model.pendingCircleToken = $0?.value })) { t in
            JoinCircleSheet(token: t.value)
        }
        .onChange(of: model.section, initial: true) { _, s in openInHome(s) }
        #if DEBUG
        .task { if let id = UserDefaults.standard.object(forKey: "finite.post") as? String, let n = Int(id) { try? await Task.sleep(for: .seconds(2)); homePath.append(PostRoute(id: n)) } }
        #endif
    }
    @State private var homePath = NavigationPath()
    /// Letters, Circle, Instead and Search open inside Home on iPhone.
    private func openInHome(_ s: Place) {
        guard ![.home, .post, .you, .settings].contains(s) else { return }
        homePath = NavigationPath([s])
        model.section = .home
    }
    /// Sections that only exist in the iPad sidebar open inside Home on iPhone.
    private var tabSelection: Binding<Place> {
        Binding(get: { [.home, .post, .you, .settings].contains(model.section) ? model.section : .home },
                set: { model.section = $0; Haptics.soft() })
    }
}

/// iPad: a sidebar with every place, the screen on the right.
struct SidebarLayout: View {
    @Environment(AppModel.self) private var model
    @State private var visibility: NavigationSplitViewVisibility = .all
    var body: some View {
        @Bindable var model = model
        NavigationSplitView(columnVisibility: $visibility) {
            List(selection: Binding(get: { Optional(model.section) }, set: { if let s = $0 { model.section = s } })) {
                Section {
                    ForEach([Place.home, .post, .you]) { s in Label(s.title, systemImage: s.icon).tag(s) }
                }
                Section("Your people") {
                    ForEach([Place.circle, .letters, .search]) { s in
                        Label(s.title, systemImage: s.icon).tag(s)
                            .badge(s == .letters && (model.me?.lettersWaiting ?? 0) > 0 ? Text("New") : nil)
                    }
                }
                Section("Your life") {
                    ForEach([Place.instead, .settings]) { s in Label(s.title, systemImage: s.icon).tag(s) }
                }
            }
            .navigationTitle("Finite")
            .scrollContentBackground(.hidden)
            .background(Theme.paper)
        } detail: {
            NavigationStack { screen(model.section) }.id(model.section)
        }
        .navigationSplitViewStyle(.balanced)
        .sheet(item: Binding(get: { model.pendingCircleToken.map(IdentifiedString.init) }, set: { model.pendingCircleToken = $0?.value })) { t in
            JoinCircleSheet(token: t.value)
        }
    }

    @ViewBuilder func screen(_ s: Place) -> some View {
        switch s {
        case .home: HomeView()
        case .post: ComposeView()
        case .you: YouView()
        case .circle: CircleView()
        case .letters: LettersView()
        case .instead: InsteadView()
        case .search: SearchView()
        case .settings: SettingsView()
        }
    }
}

struct IdentifiedString: Identifiable { let value: String; var id: String { value } }

struct Toast: View {
    let text: String
    var body: some View {
        HStack(spacing: 10) {
            Circle().fill(Theme.accent).frame(width: 8, height: 8)
            Text(text).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
        }
        .padding(.horizontal, 18).padding(.vertical, 12)
        .background(.regularMaterial, in: Capsule())
        .shadow(color: .black.opacity(0.12), radius: 16, y: 6)
        .padding(.horizontal, 20)
        .accessibilityAddTraits(.updatesFrequently)
    }
}

/// Finite's mark: an open ring.
struct ProgressRing: View {
    @State private var spin = false
    var size: CGFloat = 36
    var body: some View {
        Circle().trim(from: 0, to: 0.82)
            .stroke(Theme.ink, style: StrokeStyle(lineWidth: size / 14, lineCap: .round))
            .frame(width: size, height: size)
            .rotationEffect(.degrees(spin ? 360 : 0))
            .animation(.linear(duration: 1.4).repeatForever(autoreverses: false), value: spin)
            .onAppear { spin = true }
            .accessibilityLabel("Loading")
    }
}
