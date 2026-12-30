import SwiftUI

/// Search for people on Finite. Like the web app, it's only open while a delivery is, and it never suggests anyone.
struct SearchView: View {
    @State private var status: SearchStatus?
    @State private var q = ""
    @State private var results: [SearchResult] = []
    @State private var searched = false
    @State private var error: String?
    @State private var other: OtherSearch?
    @State private var looking = false

    var body: some View {
        List {
            if let s = status, !s.open {
                Section {
                    EmptyState(title: "Search opens with your next delivery", message: s.opensAt.flatMap(ISO.date).map { "Finite is resting. Search is back at \(Fmt.time($0))." } ?? "Finite is resting.")
                    NavigationLink(value: Place.circle) { Text("Adding someone you’re with? Your circle code works any time.") }.font(.footnote)
                }.listRowBackground(Color.clear)
            } else {
                if let error { Text(error).foregroundStyle(.red) }
                ForEach(results) { r in
                    NavigationLink(value: ProfileRoute(username: r.username)) {
                        HStack(spacing: 12) {
                            Avatar(user: r.asUser, size: 44)
                            VStack(alignment: .leading) { Text(r.displayName).font(.body.weight(.medium)); Text("@\(r.username)").font(.footnote).foregroundStyle(Theme.muted) }
                            Spacer()
                            if let rel = r.relation, rel != "none" { Text(rel == "circle" ? "Circle" : rel.capitalized).font(.caption).foregroundStyle(Theme.muted) }
                        }
                    }
                }
                .listRowBackground(Theme.card)
                if searched && results.isEmpty && error == nil { Text("No one on Finite by that name.").foregroundStyle(Theme.muted).listRowBackground(Color.clear) }
                if searched { otherSection }
                if !searched { Text("Find people on Finite, or follow public accounts elsewhere: Instagram, Bluesky, Threads, Mastodon, Pixelfed, Tumblr, YouTube, Pinterest, Vimeo, Letterboxd, Glass, Micro.blog, Nostr, Flickr or any blog with a feed. Paste a link or a handle. No logins needed.\n\nSearch finds only what you type for. No suggestions, no trending, no counts.").font(.footnote).foregroundStyle(Theme.muted).listRowBackground(Color.clear) }
            }
        }
        .scrollContentBackground(.hidden).paperBackground()
        .navigationTitle("Search").navigationBarTitleDisplayMode(.inline)
        .searchable(text: $q, placement: .navigationBarDrawer(displayMode: .always), prompt: "Name, @handle or a link")
        .textInputAutocapitalization(.never).autocorrectionDisabled()
        .onSubmit(of: .search) { run() }
        .task(id: q) {
            try? await Task.sleep(for: .milliseconds(400))
            if !Task.isCancelled, q.count >= 2 { run() }
        }
        .task { status = try? await API.shared.searchStatus() }
        .finiteDestinations()
    }

    @ViewBuilder var otherSection: some View {
        Section {
            if looking {
                HStack(spacing: 10) { ProgressView(); Text("Looking on Instagram, Bluesky, Mastodon, Tumblr, YouTube, Pinterest and more…").font(.footnote).foregroundStyle(Theme.muted) }
                    .listRowBackground(Color.clear)
            } else if let o = other {
                if o.results.isEmpty {
                    Text(o.unsupported.map { "\($0) doesn’t let anyone follow accounts without an account of their own, so Finite can’t show it." }
                         ?? o.error ?? "Nothing by that name elsewhere. Try their exact handle, like name.bsky.social or @name@server, or paste a link to their profile or blog.")
                        .font(.footnote).foregroundStyle(Theme.muted).listRowBackground(Color.clear)
                }
                ForEach(o.results) { hit in OtherHitRow(hit: hit) }.listRowBackground(Theme.card)
            }
        } header: { Text("Other platforms") }
    }

    func run() {
        let text = q.trimmingCharacters(in: .whitespaces)
        guard !text.isEmpty else { return }
        Task {
            looking = true
            let found = try? await API.shared.searchOther(text)
            if text == q.trimmingCharacters(in: .whitespaces) { other = found ?? OtherSearch(results: [], error: "Couldn’t search other platforms just now."); looking = false }
        }
        Task {
            do { results = try await API.shared.search(text.hasPrefix("@") ? String(text.dropFirst()) : text); error = nil }
            catch { self.error = error.localizedDescription; if (error as? APIError)?.status == 423 { status = try? await API.shared.searchStatus() } }
            searched = true
        }
    }
}

struct InsteadView: View {
    @Environment(AppModel.self) private var app
    @State private var data: Instead?
    @State private var mine = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let d = data {
                    if let first = d.ideas.first { hero(first) }
                    if d.ideas.count > 1 {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 10) { ForEach(d.ideas.dropFirst()) { idea in small(idea) } }
                        }
                    }
                    if let plans = d.plans, !plans.isEmpty {
                        SectionLabel("Plans with your circle")
                        ForEach(plans) { p in
                            HStack(spacing: 12) {
                                Avatar(user: p.author, size: 38)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(p.text).font(.body.weight(.medium))
                                    Text([p.place, p.startsAt.map { Date(timeIntervalSince1970: $0 / 1000).formatted(.dateTime.weekday(.wide).hour().minute()) }].compactMap { $0 }.joined(separator: " · ")).font(.footnote).foregroundStyle(Theme.muted)
                                }
                                Spacer()
                                Button(p.imIn == true ? "Going ✓" : "I’m in") { Task { try? await API.shared.post("/api/plans/\(p.id)/join", ["in": p.imIn != true]); await load() } }
                                    .buttonStyle(SecondaryButton(full: false)).font(.subheadline)
                            }.padding(14).card()
                        }
                    }
                    SectionLabel("Your list")
                    FlowChips(items: d.mine ?? []) { text in Task { try? await API.shared.didThis(text: text); Haptics.success(); app.show("Nice. Ticked off."); await load() } }
                    HStack {
                        TextField("Something you’d like to do more", text: $mine).padding(12).card(14)
                        Button("Add") { Task { var list = d.mine ?? []; list.append(mine); _ = try? await API.shared.send("PUT", "/api/instead/mine", body: ["items": list], as: Empty.self); mine = ""; await load() } }
                            .disabled(mine.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                    if let done = d.done, !done.isEmpty {
                        SectionLabel("Done today")
                        ForEach(done, id: \.self) { x in Label(x.text, systemImage: "checkmark.circle.fill").foregroundStyle(Theme.calm) }
                    }
                } else { ProgressRing().frame(maxWidth: .infinity).padding(60) }
            }
            .frame(maxWidth: 680).frame(maxWidth: .infinity)
            .padding(16)
        }
        .paperBackground()
        .navigationTitle("Instead").navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    func hero(_ idea: Idea) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Right now, you could").font(.caption.weight(.bold)).tracking(1.3).textCase(.uppercase).foregroundStyle(Theme.accent)
            HStack(spacing: 8) {
                Text(idea.kindName ?? idea.kind.capitalized).font(.caption.weight(.semibold)).padding(.horizontal, 9).padding(.vertical, 4).background(Theme.line, in: Capsule())
                if let m = idea.minutes { Text("\(m) min").font(.caption).foregroundStyle(Theme.muted) }
            }
            Text(idea.text).font(.serif(26))
            if let l = idea.link, let u = URL(string: l.url) { Link(destination: u) { Label(l.label, systemImage: "arrow.up.right") }.font(.subheadline.weight(.semibold)) }
            Button("I did this") { Task { try? await API.shared.didThis(idea); Haptics.success(); app.show("Nice."); await load() } }.buttonStyle(PrimaryButton()).padding(.top, 6)
        }
        .padding(20)
        .background(LinearGradient(colors: [Theme.accent.opacity(0.12), Theme.card], startPoint: .topLeading, endPoint: .bottom), in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).strokeBorder(Theme.line))
    }

    func small(_ idea: Idea) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(idea.kindName ?? idea.kind.capitalized).font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
            Text(idea.text).font(.body.weight(.medium)).lineLimit(3)
            Spacer(minLength: 0)
            Button("I did this") { Task { try? await API.shared.didThis(idea); Haptics.success(); await load() } }.font(.subheadline.weight(.semibold))
        }
        .padding(14).frame(width: 220, height: 150, alignment: .topLeading).card()
    }

    func load() async { data = try? await API.shared.instead() }
}

/// Wrapping chips for "Your list".
struct FlowChips: View {
    let items: [String]
    let onTap: (String) -> Void
    var body: some View {
        FlowLayout(spacing: 8) {
            ForEach(items, id: \.self) { t in
                Button { onTap(t) } label: { Label(t, systemImage: "circle").font(.subheadline).padding(.horizontal, 12).padding(.vertical, 8).card(99) }.buttonStyle(.plain)
            }
        }
    }
}

struct FlowLayout: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let w = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, maxX: CGFloat = 0
        for s in subviews {
            let z = s.sizeThatFits(.unspecified)
            if x + z.width > w, x > 0 { x = 0; y += row + spacing; row = 0 }
            x += z.width + spacing; row = max(row, z.height); maxX = max(maxX, x)
        }
        return CGSize(width: min(maxX, w), height: y + row)
    }
    func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = b.minX, y = b.minY, row: CGFloat = 0
        for s in subviews {
            let z = s.sizeThatFits(.unspecified)
            if x + z.width > b.maxX, x > b.minX { x = b.minX; y += row + spacing; row = 0 }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(z))
            x += z.width + spacing; row = max(row, z.height)
        }
    }
}

// MARK: - Phone down

struct PhoneDownSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(AppModel.self) private var app
    var onStart: () -> Void
    @State private var minutes = 60
    var body: some View {
        VStack(spacing: 18) {
            Image(systemName: "moon").font(.system(size: 34)).foregroundStyle(Theme.accent).frame(width: 80, height: 80).background(Theme.accent.opacity(0.13), in: Circle()).padding(.top, 20)
            Text("Put it down for a while").font(.serif(26))
            Text("Finite closes itself until the timer ends: no feed, no posting. When you come back, it shows what you did instead.").font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
            Picker("How long", selection: $minutes) {
                Text("30 min").tag(30); Text("1 hour").tag(60); Text("1½ h").tag(90); Text("2 hours").tag(120)
            }.pickerStyle(.segmented)
            Button("Start") {
                Task { do { try await API.shared.phoneDown(minutes: minutes); Haptics.success(); await app.refreshMe(); onStart(); dismiss() } catch { app.show(error.localizedDescription) } }
            }.buttonStyle(PrimaryButton())
            Spacer()
        }
        .padding(22).paperBackground()
    }
}

struct PhoneDownLock: View {
    let until: Date
    var onEnd: () -> Void
    @State private var summary: DownSummary?
    @State private var holding = false
    @State private var breathe = false

    var body: some View {
        VStack(spacing: 12) {
            if let s = summary {
                Text("\(Fmt.duration(minutes: s.minutes)) away").font(.serif(32))
                if let did = s.did, !did.isEmpty {
                    Text("While you were gone:").foregroundStyle(Theme.muted)
                    ForEach(did, id: \.self) { Label($0.text, systemImage: "checkmark.circle.fill").foregroundStyle(Theme.calm) }
                } else { Text("However you spent it, it was yours.").foregroundStyle(Theme.muted) }
                Button("Back to Finite") { onEnd() }.buttonStyle(PrimaryButton(full: false)).padding(.top, 8)
            } else {
                Image(systemName: "moon").font(.system(size: 38)).foregroundStyle(Theme.accent)
                    .frame(width: 90, height: 90).background(Theme.accent.opacity(0.13), in: Circle())
                    .scaleEffect(breathe ? 1.06 : 1).animation(.easeInOut(duration: 3).repeatForever(), value: breathe)
                Text("Phone down").font(.serif(28))
                TimelineView(.periodic(from: .now, by: 15)) { ctx in
                    let m = max(0, Int(ceil(until.timeIntervalSince(ctx.date) / 60)))
                    Text(Fmt.duration(minutes: m)).font(.serif(44)).monospacedDigit()
                        .onChange(of: m) { _, v in if v == 0 { finish() } }
                }
                Text("Finite opens again at \(Fmt.time(until)).").foregroundStyle(Theme.muted)
                // Ending early takes a deliberate hold, not a tap.
                Text(holding ? "Keep holding…" : "Hold to end early")
                    .font(.subheadline).foregroundStyle(Theme.muted)
                    .padding(.horizontal, 22).padding(.vertical, 12)
                    .background(alignment: .leading) { GeometryReader { g in Capsule().fill(Theme.accent.opacity(0.2)).frame(width: holding ? g.size.width : 0).animation(holding ? .linear(duration: 2.5) : .easeOut(duration: 0.2), value: holding) } }
                    .card(99)
                    .onLongPressGesture(minimumDuration: 2.5, pressing: { holding = $0 }) { finish() }
                    .padding(.top, 14)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction { finish() }
                NavigationLink(value: Place.instead) { Text("Tick off what you did") }.font(.subheadline.weight(.semibold)).padding(.top, 4)
            }
        }
        .padding(30)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(RadialGradient(colors: [Theme.accent.opacity(0.14), Theme.paper], center: .top, startRadius: 0, endRadius: 600).ignoresSafeArea())
        .onAppear { breathe = true }
    }

    func finish() {
        Task { summary = (try? await API.shared.endPhoneDown()) ?? DownSummary(minutes: 0, did: []); Haptics.success() }
    }
}

/// One account found on another platform: who, where, a few recent photos, and Follow.
struct OtherHitRow: View {
    let hit: OtherSearch.Hit
    @State private var following: Bool
    init(hit: OtherSearch.Hit) { self.hit = hit; _following = State(initialValue: hit.following) }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                NavigationLink(value: OtherRoute(username: hit.account.username)) {
                    HStack(spacing: 12) {
                        Avatar(user: hit.account.asUser, size: 44)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(hit.account.name ?? hit.account.label).font(.body.weight(.medium)).lineLimit(1)
                            Text("\(hit.account.label) · \(hit.account.platformName ?? "")").font(.footnote).foregroundStyle(Theme.muted).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                    }
                }.buttonStyle(.plain)
                OtherFollowButton(username: hit.account.username, following: $following)
            }
            let pics = hit.recent.filter { !$0.photos.isEmpty }.prefix(3)
            if !pics.isEmpty {
                HStack(spacing: 4) {
                    ForEach(Array(pics), id: \.id) { m in
                        Color.clear.aspectRatio(1, contentMode: .fit)
                            .overlay { RemoteImage(path: m.photos[0].url) }
                            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    }
                    ForEach(0..<(3 - pics.count), id: \.self) { _ in Color.clear.aspectRatio(1, contentMode: .fit) }
                }
            }
        }.padding(.vertical, 4)
    }
}

struct OtherFollowButton: View {
    @Environment(AppModel.self) private var app
    let username: String
    @Binding var following: Bool
    @State private var busy = false
    var body: some View {
        Button(following ? "Following" : "Follow") {
            busy = true
            Task {
                do {
                    try await API.shared.followOther(username, !following)
                    if !following { app.show("Following. Their latest post is in your next delivery."); Haptics.tap() }
                    following.toggle()
                } catch { app.show(error.localizedDescription) }
                busy = false
            }
        }
        .disabled(busy)
        .buttonStyle(following ? AnyButtonStyle(SecondaryButton(full: false, compact: true)) : AnyButtonStyle(PrimaryButton(full: false, compact: true)))
    }
}

/// A public account on another platform: who they are, Follow, and just their latest post.
struct OtherProfileView: View {
    let username: String
    @State private var data: OtherProfile?
    @State private var following = false
    @State private var error: String?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let d = data {
                    let a = d.account, where_ = a.platformName ?? "Instagram"
                    HStack(alignment: .top, spacing: 16) {
                        Avatar(user: a.asUser, size: 76)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(a.name ?? a.label).font(.serif(24))
                            Text("\(a.label) · on \(where_)").font(.footnote).foregroundStyle(Theme.muted)
                            if let b = a.bio, !b.isEmpty { Text(b).font(.subheadline).padding(.top, 2) }
                        }
                    }
                    OtherFollowButton(username: a.username, following: $following)
                    Text("A public \(where_) account. Their newest post comes with your next delivery. You don’t need a \(where_) account for this.")
                        .font(.footnote).foregroundStyle(Theme.muted)
                    ForEach(d.posts, id: \.id) { m in OtherPostCard(post: m.withAccount(a)) }
                    if d.posts.isEmpty { Text("Nothing to show yet. Finite shows photos and words, not videos.").foregroundStyle(Theme.muted).frame(maxWidth: .infinity) }
                } else if let error {
                    Text(error).foregroundStyle(Theme.muted).frame(maxWidth: .infinity).padding(.top, 40)
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                }
            }
            .padding(16).frame(maxWidth: 620).frame(maxWidth: .infinity)
        }
        .paperBackground()
        .navigationTitle(data?.account.label ?? "").navigationBarTitleDisplayMode(.inline)
        .task {
            do { let d = try await API.shared.otherProfile(username); data = d; following = d.following }
            catch { self.error = error.localizedDescription }
        }
    }
}

extension OtherPost {
    func withAccount(_ a: Account) -> OtherPost { var p = self; if p.account == nil { p.account = a }; return p }
}
