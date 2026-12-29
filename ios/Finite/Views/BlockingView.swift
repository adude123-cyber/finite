import SwiftUI
#if canImport(FamilyControls)
import FamilyControls
import ManagedSettings
#endif

/// Blocks the apps you choose with Apple's Screen Time. Apple doesn't let apps pick for you:
/// you tap the apps (Instagram, TikTok…) in Apple's own picker. Turning the block off waits 15 minutes.
struct BlockingView: View {
    @Environment(AppModel.self) private var app
    @AppStorage("finite.block.on") private var on = false
    @AppStorage("finite.block.offAt") private var offAt: Double = 0
    #if canImport(FamilyControls)
    @State private var selection = BlockStore.loadSelection()
    #endif
    @State private var picking = false
    @State private var authorized = false
    @State private var problem: String?

    private var waitLeft: Int { max(0, Int(ceil((offAt - Date().timeIntervalSince1970) / 60))) }

    var body: some View {
        List {
            Section {
                Text("Finite shows you the people you care about, then ends. Most other apps are built never to end. Blocking them is the single best thing you can do for your attention.")
                    .font(.subheadline).foregroundStyle(Theme.muted)
            }.listRowBackground(Color.clear)
            #if canImport(FamilyControls)
            Section {
                Button(picking ? "Choosing…" : "Choose apps to block") { Task { await authorize(); if authorized { picking = true } } }
                LabeledContent("Chosen", value: "\(selection.applicationTokens.count) apps · \(selection.categoryTokens.count) categories")
                Toggle("Block them", isOn: Binding(get: { on }, set: { want in toggle(want) }))
                    .disabled(selection.applicationTokens.isEmpty && selection.categoryTokens.isEmpty)
                if offAt > 0 {
                    TimelineView(.periodic(from: .now, by: 30)) { _ in
                        if waitLeft > 0 { Text("Unblocking in \(waitLeft) min. Still want to?").font(.footnote).foregroundStyle(Theme.muted) }
                        else { Button("Unblock now") { BlockStore.clear(); on = false; offAt = 0 } }
                    }
                    Button("Keep them blocked") { offAt = 0 }
                }
            } footer: {
                Text("instagram.com and the other sites are blocked in Safari too. Turning the block off waits 15 minutes, so it takes a decision, not a reflex.")
            }
            #endif
            if let problem { Section { Text(problem).foregroundStyle(.red) } }
        }
        .scrollContentBackground(.hidden).paperBackground()
        .navigationTitle("Block other apps")
        #if canImport(FamilyControls)
        .familyActivityPicker(isPresented: $picking, selection: $selection)
        .onChange(of: selection) { _, s in BlockStore.saveSelection(s); if on { BlockStore.apply(s) } }
        #endif
    }

    #if canImport(FamilyControls)
    func authorize() async {
        do { try await AuthorizationCenter.shared.requestAuthorization(for: .individual); authorized = true; problem = nil }
        catch { authorized = false; problem = "Screen Time didn’t allow it: \(error.localizedDescription). Blocking needs a real iPhone or iPad with Screen Time on." }
    }
    func toggle(_ want: Bool) {
        if want { BlockStore.apply(selection); on = true; offAt = 0; Haptics.success() }
        else if offAt == 0 { offAt = Date().addingTimeInterval(15 * 60).timeIntervalSince1970; app.show("Okay. They unblock in 15 minutes if you still want.") }
    }
    #endif
}

#if canImport(FamilyControls)
enum BlockStore {
    static let store = ManagedSettingsStore(named: .init("finite"))
    static let key = "finite.block.selection"
    static let sites = ["instagram.com", "tiktok.com", "x.com", "twitter.com", "facebook.com", "reddit.com", "youtube.com/shorts"]

    static func loadSelection() -> FamilyActivitySelection {
        guard let d = UserDefaults.standard.data(forKey: key), let s = try? JSONDecoder().decode(FamilyActivitySelection.self, from: d) else { return FamilyActivitySelection() }
        return s
    }
    static func saveSelection(_ s: FamilyActivitySelection) { if let d = try? JSONEncoder().encode(s) { UserDefaults.standard.set(d, forKey: key) } }
    static func apply(_ s: FamilyActivitySelection) {
        store.shield.applications = s.applicationTokens.isEmpty ? nil : s.applicationTokens
        store.shield.applicationCategories = s.categoryTokens.isEmpty ? nil : .specific(s.categoryTokens)
        store.webContent.blockedByFilter = .specific(Set(sites.map { WebDomain(domain: $0) }))
    }
    static func clear() { store.clearAllSettings() }
}
#endif
