import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var app
    @State private var confirmLogout = false
    @State private var deleting = false
    @State private var password = ""

    var body: some View {
        List {
            if let me = app.me {
                Section {
                    NavigationLink(value: ProfileRoute(username: me.user.username)) {
                        HStack(spacing: 12) {
                            Avatar(user: me.user, size: 52)
                            VStack(alignment: .leading) { Text(me.user.displayName).font(.headline); Text("@\(me.user.username) · your profile").font(.footnote).foregroundStyle(Theme.muted) }
                        }
                    }
                }
                Section("People") {
                    NavigationLink(value: Place.circle) { LabeledContent("Your circle", value: "\(me.circleSize ?? 0) of \(me.circleMax ?? 150)") }
                    NavigationLink(value: Place.letters) { Text("Letters") }
                    NavigationLink(value: Place.search) { Text("Find people") }
                }
                Section {
                    LabeledContent("Deliveries", value: "Every hour")
                    if let b = me.settings?.bedtime { LabeledContent("Bedtime", value: "\(minutes(b.start)) – \(minutes(b.end))") } else { LabeledContent("Bedtime", value: "Off") }
                    NavigationLink { BlockingView() } label: { Text("Block other apps") }
                } header: { Text("Your rhythm") } footer: {
                    Text("Change your rhythm on the web, in Settings. Loosening it takes effect tomorrow; tightening it is immediate.")
                }
                Section("Finite") {
                    Link("About", destination: URL(string: "#/about", relativeTo: API.shared.base)!.absoluteURL)
                    Link("Privacy policy", destination: URL(string: "#/privacy", relativeTo: API.shared.base)!.absoluteURL)
                    Link("Terms", destination: URL(string: "#/terms", relativeTo: API.shared.base)!.absoluteURL)
                    LabeledContent("Server", value: API.shared.base.host() ?? "")
                }
                Section {
                    Button("Log out") { confirmLogout = true }
                    Button("Delete account", role: .destructive) { deleting = true }
                }
            }
        }
        .scrollContentBackground(.hidden).paperBackground()
        .navigationTitle("Settings")
        .finiteDestinations()
        .confirmationDialog("Log out of Finite?", isPresented: $confirmLogout, titleVisibility: .visible) {
            Button("Log out", role: .destructive) { Task { await app.logout() } }
        }
        .alert("Delete your account?", isPresented: $deleting) {
            SecureField("Password", text: $password)
            Button("Delete for good", role: .destructive) {
                Task { do { try await API.shared.deleteAccount(password: password); password = ""; app.me = nil; app.phase = .signedOut } catch { app.show(error.localizedDescription) } }
            }
            Button("Cancel", role: .cancel) { password = "" }
        } message: { Text("This deletes your account, posts, photos, comments, circle and followers for good.") }
        .task { await app.refreshMe() }
    }

    func minutes(_ m: Int) -> String {
        var c = DateComponents(); c.hour = m / 60; c.minute = m % 60
        return Calendar.current.date(from: c)?.formatted(date: .omitted, time: .shortened) ?? ""
    }
}
