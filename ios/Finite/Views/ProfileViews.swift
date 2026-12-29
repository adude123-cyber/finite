import SwiftUI

struct YouView: View {
    @Environment(AppModel.self) private var app
    var body: some View {
        Group {
            if let me = app.me { ProfileView(username: me.user.username, isTab: true) } else { ProgressRing() }
        }
        .finiteDestinations()
    }
}

struct ProfileView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.horizontalSizeClass) private var hsize
    let username: String
    var isTab = false
    @State private var profile: Profile?
    @State private var error: String?
    @State private var reporting = false
    @State private var writing = false

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                if let p = profile { content(p) }
                else if let error { EmptyState(title: "Not here", message: error) }
                else { ProgressRing().padding(60) }
            }
            .frame(maxWidth: 680).frame(maxWidth: .infinity)
            .padding(16)
        }
        .paperBackground()
        .navigationTitle(profile.map { $0.isSelf == true ? "@\($0.user.username)" : $0.user.displayName } ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let p = profile, p.isSelf != true {
                ToolbarItem(placement: .topBarTrailing) { Button { reporting = true } label: { Image(systemName: "ellipsis") }.accessibilityLabel("More") }
            }
        }
        .sheet(isPresented: $reporting) { if let p = profile { ReportSheet(kind: "user", id: p.user.id, user: p.user).presentationDetents([.medium]) } }
        .sheet(isPresented: $writing) { if let p = profile { NavigationStack { LetterComposeView(to: p.user) }.presentationDragIndicator(.visible) } }
        .task(id: app.refreshToken) { await load() }
        .refreshable { await load(); await app.refreshMe() }
    }

    @ViewBuilder func content(_ p: Profile) -> some View {
        let isSelf = p.isSelf == true
        VStack(spacing: 6) {
            Avatar(user: p.user, size: 92)
            Text(p.user.displayName).font(.serif(28, .medium)).padding(.top, 6)
            Text("@\(p.user.username)").font(.subheadline).foregroundStyle(Theme.muted)
            if let b = p.user.bio, !b.isEmpty { Text(b).font(.body).multilineTextAlignment(.center).padding(.top, 4) }
            if p.relation == "circle", let s = p.friendsSince {
                Label("In your circle since \(Date(timeIntervalSince1970: s / 1000).formatted(.dateTime.month(.wide).year()))", systemImage: "circle.fill")
                    .labelStyle(DotLabel()).font(.footnote).foregroundStyle(Theme.muted).padding(.top, 2)
            } else if p.followsYou == true { Text("Follows you").font(.footnote).foregroundStyle(Theme.muted) }
        }
        .frame(maxWidth: .infinity)

        if isSelf {
            HStack(spacing: 10) {
                NavigationLink(value: Place.circle) { Text("Your circle") }.buttonStyle(SecondaryButton())
                ShareLink(item: API.shared.base.appending(path: "u/\(p.user.username)")) { Text("Share profile") }.buttonStyle(SecondaryButton())
            }
            youLinks
        } else if p.relation == "circle" {
            HStack(spacing: 10) {
                NavigationLink(value: Place.instead) { Text("Make a plan") }.buttonStyle(PrimaryButton())
                Button("Write a letter") { writing = true }.buttonStyle(SecondaryButton())
            }
            Text("In your circle: all their posts, any time, and you can comment. Seeing each other is better.").font(.footnote).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
        } else {
            followButton(p)
        }

        if p.posts.isEmpty {
            EmptyState(title: isSelf ? "Your posts will live here" : "Nothing yet", message: isSelf ? "Share today’s from the Post tab." : nil)
        } else {
            PostGrid(posts: p.posts, columns: hsize == .regular ? 4 : 3)
        }
        if let t = p.tagged, !t.isEmpty {
            SectionLabel("With friends").padding(.top, 6)
            PostGrid(posts: t, columns: hsize == .regular ? 4 : 3)
        }
    }

    var youLinks: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
            link("Letters", "envelope", Place.letters, dot: (app.me?.lettersWaiting ?? 0) > 0)
            link("Instead", "leaf", Place.instead)
            link("Search", "magnifyingglass", Place.search)
        }
    }
    func link(_ t: String, _ icon: String, _ place: Place, dot: Bool = false) -> some View {
        NavigationLink(value: place) {
            VStack(spacing: 6) { Image(systemName: icon).font(.title3); Text(t).font(.footnote.weight(.semibold)) }
                .frame(maxWidth: .infinity).padding(.vertical, 14).card(18)
                .overlay(alignment: .topTrailing) { if dot { Circle().fill(Theme.accent).frame(width: 8, height: 8).padding(10) } }
        }.buttonStyle(.plain)
    }

    @ViewBuilder func followButton(_ p: Profile) -> some View {
        let rel = p.relation ?? "none"
        Button(rel == "following" ? "Following ✓" : rel == "requested" ? "Requested · cancel" : p.followMode == "open" ? "Follow" : "Ask to follow") {
            Task {
                do {
                    if rel == "following" || rel == "requested" { try await API.shared.unfollow(p.user.id) }
                    else { let r = try await API.shared.follow(p.user.id); Haptics.tap(); app.show(r == "requested" ? "Request sent." : "Following. Their latest post is in your next delivery.") }
                    await load()
                } catch { app.show(error.localizedDescription) }
            }
        }
        .buttonStyle(rel == "none" ? AnyButtonStyle(PrimaryButton()) : AnyButtonStyle(SecondaryButton()))
        Text(rel == "following" ? "Just their latest post here, and in your deliveries. If you know each other, add each other in person to see everything." : "Follow to see their posts. To be in each other’s circle, meet up and scan their code.")
            .font(.footnote).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
    }

    func load() async {
        do { profile = try await API.shared.profile(username) } catch { self.error = error.localizedDescription }
    }
}

struct DotLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 6) { Circle().fill(Theme.accent).frame(width: 6, height: 6); configuration.title }
    }
}

struct AnyButtonStyle: ButtonStyle {
    private let make: (Configuration) -> AnyView
    init<S: ButtonStyle>(_ s: S) { make = { AnyView(s.makeBody(configuration: $0)) } }
    func makeBody(configuration: Configuration) -> some View { make(configuration) }
}
