import SwiftUI

struct TodayInfo: Decodable {
    var show: Bool?
    var place: String?
    var weather: Weather?
    var links: [Idea.Link]?
    struct Weather: Decodable { let temp: Int; let unit: String; let text: String; var high: Int?; var low: Int? }
}

@MainActor @Observable
final class HomeModel {
    var feed: Feed?
    var friends: [User] = []
    var today: TodayInfo?
    var loading = true
    var error: String?
    private var seen = Set<Int>()

    func load() async {
        error = nil
        async let f = API.shared.feed()
        async let fr = API.shared.friends()
        async let t: TodayInfo? = try? API.shared.get("/api/today")
        do { feed = try await f } catch { self.error = error.localizedDescription }
        friends = (try? await fr) ?? friends
        today = await t
        loading = false
    }

    /// Counted once, when a post has been on screen.
    func appeared(_ item: FeedItem) {
        guard ["post", "recap"].contains(item.kind), let id = item.post?.id, !seen.contains(id) else { return }
        seen.insert(id)
        Task { await API.shared.markSeen(id) }
    }

    func done() async {
        await API.shared.done()
        await load()
    }
}

struct HomeView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.horizontalSizeClass) private var hsize
    @State private var model = HomeModel()
    @State private var showDown = false
    private var isDown: Bool { model.feed?.state == "down" }

    var body: some View {
        Group {
            if model.feed?.state == "down", let until = ISO.date(model.feed?.downUntil ?? app.me?.downUntil) {
                PhoneDownLock(until: until) { Task { await model.load(); await app.refreshMe() } }
            } else {
                content
            }
        }
        .paperBackground()
        // Phone down closes Finite: no tabs, no buttons, just the timer.
        .toolbar(isDown ? .hidden : .automatic, for: .tabBar, .navigationBar)
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Wordmark(testMode: model.feed?.testMode == true)
            }
            .sharedBackgroundVisibility(.hidden)
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button { showDown = true } label: { Image(systemName: "moon") }.accessibilityLabel("Put your phone down")
                NavigationLink(value: Place.letters) {
                    Image(systemName: "envelope").overlay(alignment: .topTrailing) {
                        if (app.me?.lettersWaiting ?? 0) > 0 { Circle().fill(Theme.accent).frame(width: 8, height: 8).offset(x: 3, y: -2) }
                    }
                }.accessibilityLabel((app.me?.lettersWaiting ?? 0) > 0 ? "Letters: a new one is here" : "Letters")
                NavigationLink(value: Place.search) { Image(systemName: "magnifyingglass") }.accessibilityLabel("Search")
            }
        }
        .toolbarBackground(Theme.paper, for: .navigationBar)
        .finiteDestinations()
        .sheet(isPresented: $showDown) { PhoneDownSheet { Task { await model.load(); await app.refreshMe() } }.presentationDetents([.medium, .large]) }
        .task(id: app.refreshToken) { await model.load() }
        .refreshable { await model.load(); await app.refreshMe() }
    }

    @ViewBuilder var content: some View {
        if hsize == .regular {
            // iPad: the delivery in a readable column, your day and your circle beside it.
            ScrollView {
                // Two columns when there's room (landscape, or the sidebar hidden); one wide column otherwise.
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: 28) {
                        feedColumn.frame(minWidth: 480, maxWidth: 600)
                        VStack(spacing: 16) {
                            if let t = model.today { TodayCard(today: t) }
                            CircleColumn(friends: model.friends)
                        }
                        .frame(width: 300)
                    }
                    VStack(spacing: 16) {
                        CircleRow(friends: model.friends, me: app.me?.user)
                        if let t = model.today { TodayCard(today: t) }
                        feedColumn
                    }
                    .frame(maxWidth: 620)
                }
                .padding(24)
                .frame(maxWidth: .infinity)
            }
        } else {
            ScrollView {
                VStack(spacing: 14) {
                    notices
                    CircleRow(friends: model.friends, me: app.me?.user)
                    if let t = model.today { TodayCard(today: t, compact: true) }
                    feedBody
                }
                .padding(.horizontal, 12).padding(.bottom, 30)
            }
            .background(alignment: .top) {
                LinearGradient(colors: [Theme.accent.opacity(0.09), .clear], startPoint: .top, endPoint: .bottom).frame(height: 360).ignoresSafeArea()
            }
        }
    }

    var feedColumn: some View {
        VStack(spacing: 14) { notices; feedBody }
    }

    @ViewBuilder var notices: some View {
        if (app.me?.lettersWaiting ?? 0) > 0 {
            NavigationLink(value: Place.letters) {
                HStack(spacing: 12) {
                    Image(systemName: "envelope").font(.title3).foregroundStyle(Theme.accent).frame(width: 42, height: 42).background(Theme.accent.opacity(0.14), in: RoundedRectangle(cornerRadius: 12))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(app.me?.lettersWaiting == 1 ? "A letter came this morning" : "\(app.me?.lettersWaiting ?? 0) letters came this morning").font(.body.weight(.semibold))
                        Text("Open it when you have a quiet minute").font(.footnote).foregroundStyle(Theme.muted)
                    }
                    Spacer()
                }.padding(14).card()
            }.buttonStyle(.plain)
        }
    }

    @ViewBuilder var feedBody: some View {
        if model.loading && model.feed == nil {
            SkeletonPost(); SkeletonPost()
        } else if let e = model.error, model.feed == nil {
            EmptyState(title: "Couldn’t load", message: e)
            Button("Try again") { Task { await model.load() } }.buttonStyle(SecondaryButton(full: false))
        } else if let f = model.feed {
            switch f.state ?? "ok" {
            case "bedtime":
                EmptyState(title: "Finite is resting.", message: "Back at \(Fmt.time(ISO.date(f.until))). Sleep well. Your circle is still here if you need them.")
            case "waiting":
                QuoteEnd(next: ISO.date(f.nextDelivery), finished: true)
            default:
                let items = f.items ?? []
                if !items.isEmpty {
                    DeliveryHeader(count: items.filter { ["post", "ig"].contains($0.kind) }.count, at: ISO.date(f.lastDelivery), next: ISO.date(f.nextDelivery), testMode: f.testMode == true)
                }
                ForEach(items) { item in
                    FeedItemView(item: item).onAppear { model.appeared(item) }
                }
                QuoteEnd(next: ISO.date(f.nextDelivery), finished: false) { Task { await model.done() } }
            }
        }
    }
}

struct DeliveryHeader: View {
    let count: Int
    let at: Date?
    let next: Date?
    let testMode: Bool
    var body: some View {
        VStack(spacing: 4) {
            if !testMode, let at { Text("\(Fmt.time(at)) delivery".uppercased()).font(.caption.weight(.bold)).tracking(1.4).foregroundStyle(Theme.accent) }
            Text(count == 1 ? "1 new post" : "\(count) new posts").font(.serif(26))
            if let next, !testMode { Text("newest first · next at \(Fmt.time(next))").font(.footnote).foregroundStyle(Theme.muted) }
        }
        .padding(.vertical, 10)
        .accessibilityElement(children: .combine)
    }
}

/// The end of the feed: a quote, and a way to close the delivery.
struct QuoteEnd: View {
    let next: Date?
    let finished: Bool
    var onDone: (() -> Void)? = nil
    var body: some View {
        let q = Quotes.forHour()
        VStack(spacing: 16) {
            Text(finished ? "That’s everything." : "You’re all caught up.").font(.caption.weight(.bold)).tracking(1.4).foregroundStyle(Theme.accent).textCase(.uppercase)
            Text("“\(q.text)”").font(.serif(22)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            Text("— \(q.by)\(q.source.map { ", \($0)" } ?? "")").font(.footnote).foregroundStyle(Theme.muted)
            if let next { Text("Next delivery at \(Fmt.time(next))").font(.subheadline).foregroundStyle(Theme.muted).padding(.top, 4) }
            if let onDone { Button("I’m done") { Haptics.soft(); onDone() }.buttonStyle(SecondaryButton(full: false)) }
            NavigationLink(value: Place.instead) { Text("Find something to do") }.buttonStyle(PrimaryButton(full: false))
        }
        .padding(.vertical, 36).padding(.horizontal, 22)
        .frame(maxWidth: .infinity)
    }
}

struct CircleRow: View {
    let friends: [User]
    let me: User?
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 14) {
                if let me {
                    NavigationLink(value: ProfileRoute(username: me.username)) { face(me, "You", ring: false) }.buttonStyle(.plain)
                }
                ForEach(friends) { f in
                    NavigationLink(value: ProfileRoute(username: f.username)) { face(f, f.firstName, ring: true) }.buttonStyle(.plain)
                }
                NavigationLink(value: Place.circle) {
                    VStack(spacing: 6) {
                        Image(systemName: "plus").font(.title3).foregroundStyle(Theme.muted).frame(width: 62, height: 62)
                            .overlay(Circle().strokeBorder(Theme.line, style: StrokeStyle(lineWidth: 1.5, dash: [4, 4])))
                        Text("Add").font(.caption).foregroundStyle(Theme.muted)
                    }
                }.buttonStyle(.plain).accessibilityLabel("Add someone to your circle")
            }
            .padding(.horizontal, 4).padding(.vertical, 6)
        }
    }
    func face(_ u: User, _ label: String, ring: Bool) -> some View {
        VStack(spacing: 6) { Avatar(user: u, size: 62, ring: ring); Text(label).font(.caption.weight(ring ? .semibold : .regular)).lineLimit(1) }
            .frame(width: 72).accessibilityElement(children: .combine).accessibilityLabel(label)
    }
}

struct CircleColumn: View {
    let friends: [User]
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionLabel("Your circle")
            if friends.isEmpty { Text("Add people you know, in person.").font(.subheadline).foregroundStyle(Theme.muted) }
            ForEach(friends) { f in
                NavigationLink(value: ProfileRoute(username: f.username)) {
                    HStack(spacing: 10) { Avatar(user: f, size: 36, ring: true); Text(f.displayName).font(.subheadline.weight(.medium)); Spacer() }
                }.buttonStyle(.plain)
            }
            NavigationLink(value: Place.circle) { Label("Add someone here with you", systemImage: "qrcode") }.font(.subheadline).padding(.top, 4)
        }
        .padding(16).card()
    }
}

struct TodayCard: View {
    let today: TodayInfo
    var compact = false
    var body: some View {
        if let w = today.weather {
            HStack(spacing: 10) {
                Image(systemName: symbol(w.text)).foregroundStyle(Theme.muted)
                Text("\(w.temp)°").font(.body.weight(.semibold))
                Text(w.text).foregroundStyle(Theme.muted).lineLimit(1)
                Spacer()
                if let p = today.place, !compact { Text(p).font(.footnote).foregroundStyle(Theme.muted) }
            }
            .padding(.horizontal, 16).padding(.vertical, 12)
            .background(Theme.line.opacity(0.5), in: Capsule())
            .accessibilityElement(children: .combine)
        }
    }
    func symbol(_ t: String) -> String {
        let s = t.lowercased()
        if s.contains("thunder") { return "cloud.bolt" }
        if s.contains("snow") { return "cloud.snow" }
        if s.contains("rain") || s.contains("drizzle") || s.contains("shower") { return "cloud.rain" }
        if s.contains("fog") { return "cloud.fog" }
        if s.contains("partly") { return "cloud.sun" }
        if s.contains("cloud") || s.contains("overcast") { return "cloud" }
        return "sun.max"
    }
}

struct FeedItemView: View {
    let item: FeedItem
    var body: some View {
        switch item.kind {
        case "post", "recap":
            if let p = item.post { PostCard(post: p, label: item.label) }
        case "memory":
            if let p = item.post {
                VStack(alignment: .leading, spacing: 8) {
                    Text(item.yearsAgo == 1 ? "A year ago today" : "\(item.yearsAgo ?? 0) years ago today").font(.caption.weight(.bold)).tracking(1.2).foregroundStyle(Theme.accent).textCase(.uppercase).padding(.leading, 6)
                    PostCard(post: p)
                }
            }
        case "ig":
            if let m = item.ig { OtherPostCard(post: m, label: item.label) }
        case "birthday":
            if let u = item.user {
                HStack(spacing: 12) {
                    Avatar(user: u, size: 44, ring: true)
                    VStack(alignment: .leading) { Text("It’s \(u.firstName)’s birthday").font(.body.weight(.semibold)); Text("Text them, or better, call.").font(.footnote).foregroundStyle(Theme.muted) }
                    Spacer()
                }.padding(14).card()
            }
        default:
            EmptyView()
        }
    }
}

struct Wordmark: View {
    var testMode = false
    var body: some View {
        HStack(spacing: 7) {
            Circle().trim(from: 0, to: 0.82).stroke(Theme.ink, style: StrokeStyle(lineWidth: 2.2, lineCap: .round)).frame(width: 17, height: 17).rotationEffect(.degrees(-60))
            Text("Finite").font(.serif(22, .medium)).fixedSize()
            if testMode { Text("Test mode").font(.caption2.weight(.semibold)).padding(.horizontal, 7).padding(.vertical, 3).background(Theme.line, in: Capsule()).fixedSize() }
        }
        .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
    }
}

