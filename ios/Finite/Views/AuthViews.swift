import SwiftUI

/// No email, no phone number: a name, a username, a password, and a recovery code you keep.
struct WelcomeView: View {
    @State private var mode: Mode?
    enum Mode: String, Identifiable { case login, signup; var id: String { rawValue } }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) { Circle().trim(from: 0, to: 0.82).stroke(Theme.ink, style: StrokeStyle(lineWidth: 2.4, lineCap: .round)).frame(width: 20, height: 20).rotationEffect(.degrees(-60)); Text("Finite").font(.serif(24, .medium)) }
                .padding(.top, 24)
            Text("Social media,\nthe way it was\nmeant to be.").font(.serif(40, .medium)).padding(.top, 36).fixedSize(horizontal: false, vertical: true)
            VStack(alignment: .leading, spacing: 18) {
                point("Your circle", "People you actually know, added in person.")
                point("Newest first", "Everyone you follow, in order. No algorithm, no suggestions.")
                point("Once an hour", "New posts arrive on the hour. Read, close, live.")
                point("Then it ends", "No counts, no ads, no endless feed.")
            }.padding(.top, 36)
            Spacer(minLength: 24)
            Button("Create an account") { mode = .signup }.buttonStyle(PrimaryButton())
            Button("Log in") { mode = .login }.buttonStyle(SecondaryButton()).padding(.top, 10)
            Text("No email needed.").font(.footnote).foregroundStyle(Theme.muted).frame(maxWidth: .infinity).padding(.top, 14)
        }
        .frame(maxWidth: 520)
        .padding(.horizontal, 24).padding(.bottom, 20)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .paperBackground()
        .sheet(item: $mode) { m in
            NavigationStack { m == .login ? AnyView(LoginView()) : AnyView(SignupView()) }
                .presentationDragIndicator(.visible)
        }
    }

    func point(_ t: String, _ s: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Circle().trim(from: 0, to: 0.82).stroke(Theme.accent, lineWidth: 1.8).frame(width: 11, height: 11).rotationEffect(.degrees(-60))
            VStack(alignment: .leading, spacing: 2) { Text(t).font(.body.weight(.semibold)); Text(s).font(.subheadline).foregroundStyle(Theme.muted) }
        }
    }
}

struct ServerField: View {
    @State private var text = API.shared.base.absoluteString
    @State private var open = false
    var body: some View {
        DisclosureGroup("Server", isExpanded: $open) {
            TextField("https://…", text: $text).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                .onSubmit { _ = API.shared.setServer(text) }
                .onChange(of: text) { _, v in _ = API.shared.setServer(v) }
            Text("Your Finite server. Leave it unless you run your own.").font(.footnote).foregroundStyle(Theme.muted)
        }
        .tint(Theme.muted)
    }
}

struct LoginView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var username = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        Form {
            Section {
                TextField("Username", text: $username).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField("Password", text: $password).textContentType(.password).onSubmit(go)
            } footer: { if let error { Text(error).foregroundStyle(.red) } }
            Section { Button(action: go) { HStack { Spacer(); if busy { ProgressView() } else { Text("Log in").bold() }; Spacer() } }.disabled(busy || username.isEmpty || password.isEmpty) }
            Section { ServerField() }
        }
        .scrollContentBackground(.hidden).paperBackground()
        .navigationTitle("Log in")
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
    }

    func go() {
        busy = true; error = nil
        Task {
            do { try await API.shared.login(username: username.trimmingCharacters(in: .whitespaces), password: password); Haptics.success(); await model.signedIn(); dismiss() }
            catch { self.error = error.localizedDescription; Haptics.warn() }
            busy = false
        }
    }
}

struct SignupView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var username = ""
    @State private var password = ""
    @State private var invite = ""
    @State private var busy = false
    @State private var error: String?
    @State private var recovery: String?
    @State private var saved = false

    var body: some View {
        Form {
            if let recovery {
                Section {
                    Text("Your recovery code").font(.headline)
                    Text(recovery).font(.system(.title3, design: .monospaced)).textSelection(.enabled).padding(.vertical, 6)
                    Text("Finite has no email, so this is the only way back in if you forget your password. Save it somewhere safe; it won’t be shown again.").font(.footnote).foregroundStyle(Theme.muted)
                    Button("Copy") { UIPasteboard.general.string = recovery; Haptics.tap() }
                    Toggle("I saved it", isOn: $saved)
                }
                Section { Button("Continue") { Task { await model.signedIn(); dismiss() } }.bold().disabled(!saved) }
            } else {
                Section {
                    TextField("Your name", text: $name).textContentType(.name)
                    TextField("Username", text: $username).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("Password (8+ characters)", text: $password).textContentType(.newPassword)
                } footer: { Text("No email or phone number. You’ll get a recovery code instead.") }
                Section { TextField("Invite code (if you have one)", text: $invite).textInputAutocapitalization(.never).autocorrectionDisabled() }
                if let error { Section { Text(error).foregroundStyle(.red) } }
                Section { Button(action: go) { HStack { Spacer(); if busy { ProgressView() } else { Text("Create account").bold() }; Spacer() } }.disabled(busy || name.isEmpty || username.isEmpty || password.count < 8) }
                Section { ServerField() }
            }
        }
        .scrollContentBackground(.hidden).paperBackground()
        .navigationTitle(recovery == nil ? "Create an account" : "One more thing")
        .interactiveDismissDisabled(recovery != nil)
        .toolbar { if recovery == nil { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } } }
    }

    func go() {
        busy = true; error = nil
        Task {
            do { recovery = try await API.shared.signup(name: name, username: username.trimmingCharacters(in: .whitespaces), password: password, invite: invite); Haptics.success() }
            catch { self.error = error.localizedDescription; Haptics.warn() }
            busy = false
        }
    }
}
