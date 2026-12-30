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
    var free: Free?
    var loading = true
    var error: String?
    private var seen = Set<Int>()

    func load() async {
        error = nil
        async let f = API.shared.feed()
        async let fr = API.shared.friends()
        async let t: TodayInfo? = try? API.shared.get("/api/today")
        async let fr2: Free? = try? API.shared.free()
        do { feed = try await f } catch { self.error = error.localizedDescription }
        friends = (try? await fr) ?? friends
        today = await t
        free = await fr2
        loading = false
    }

    /// Counted once, when a post has been on screen.
    func appeared(_ item: FeedItem) {
        guard ["post", "recap"].contains(item.kind), let id = item.post?.id, !seen.contains(id) else { return }
        seen.insert(id)
        Task { await API.shared.markSeen(id) }
    }

    /// "I'm done": this delivery's posts fade and lift away as the page returns to the top, then the quote rises in.
    var closing = false
    func done() async {
        let start = Date()
        withAnimation(.easeOut(duration: 0.5)) { closing = true }
        _ = await API.shared.done()
        let left = 0.6 - Date().timeIntervalSince(start)
        if left > 0 { try? await Task.sleep(for: .seconds(left)) }
        await load()
        closing = false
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
            ScrollViewReader { proxy in
            ScrollView {
                Color.clear.frame(height: 0).id("top")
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
            .onChange(of: model.closing) { _, on in if on { withAnimation(.easeInOut(duration: 0.55)) { proxy.scrollTo("top", anchor: .top) } } }
            }
        } else {
            ScrollViewReader { proxy in
            ScrollView {
                VStack(spacing: 14) {
                    Color.clear.frame(height: 0).id("top")
                    CircleRow(friends: model.friends, me: app.me?.user)
                    notices
                    if let t = model.today { TodayCard(today: t, compact: true) }
                    feedBody
                }
                .padding(.horizontal, 12).padding(.bottom, 30)
            }
            .background(alignment: .top) {
                LinearGradient(colors: [Theme.accent.opacity(0.09), .clear], startPoint: .top, endPoint: .bottom).frame(height: 360).ignoresSafeArea()
            }
            .onChange(of: model.closing) { _, on in if on { withAnimation(.easeInOut(duration: 0.55)) { proxy.scrollTo("top", anchor: .top) } } }
            }
        }
    }

    var feedColumn: some View {
        VStack(spacing: 14) { notices; feedBody }
    }

    /// Free today sits right under your circle: it's about seeing them, not scrolling.
    @ViewBuilder var notices: some View {
        if !model.friends.isEmpty, let free = model.free {
            FreeCard(free: free) { Task { model.free = try? await API.shared.free() } }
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
                QuoteEnd(next: ISO.date(f.nextDelivery), finished: true, arrive: true)
            default:
                let items = f.items ?? []
                Group {
                    if !items.isEmpty {
                        DeliveryHeader(count: items.filter { ["post", "ig"].contains($0.kind) }.count, at: ISO.date(f.lastDelivery), next: ISO.date(f.nextDelivery), testMode: f.testMode == true)
                    }
                    ForEach(items) { item in
                        FeedItemView(item: item).onAppear { model.appeared(item) }
                    }
                    QuoteEnd(next: ISO.date(f.nextDelivery), finished: false, onDone: f.testMode == true ? nil : { Task { await model.done() } })
                }
                .opacity(model.closing ? 0 : 1)
                .offset(y: model.closing ? -14 : 0)
                .allowsHitTesting(!model.closing)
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
    var arrive = false
    var onDone: (() -> Void)? = nil
    @State private var shown = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        let q = Quotes.forHour()
        VStack(spacing: 16) {
            Text(finished ? "That’s everything." : "You’re all caught up.").font(.caption.weight(.bold)).tracking(1.4).foregroundStyle(Theme.accent).textCase(.uppercase)
                .modifier(Rise(on: shown || !arrive, delay: 0))
            Text("“\(q.text)”").font(.serif(22)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                .modifier(Rise(on: shown || !arrive, delay: 0.15))
            Text("— \(q.by)\(q.source.map { ", \($0)" } ?? "")").font(.footnote).foregroundStyle(Theme.muted)
                .modifier(Rise(on: shown || !arrive, delay: 0.35))
            Group {
                if let next { Text("Next delivery at \(Fmt.time(next))").font(.subheadline).foregroundStyle(Theme.muted).padding(.top, 4) }
                if let onDone { Button("I’m done") { Haptics.soft(); onDone() }.buttonStyle(SecondaryButton(full: false)) }
                NavigationLink(value: Place.instead) { Text("Find something to do") }.buttonStyle(PrimaryButton(full: false))
            }.modifier(Rise(on: shown || !arrive, delay: 0.55))
        }
        .onAppear { if arrive { if reduceMotion { shown = true } else { withAnimation { shown = true } } } }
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


/// Free today: friends who said they're free, an "I'm in" for each, and your own line. Gone at midnight.
struct FreeCard: View {
    @Environment(AppModel.self) private var app
    let free: Free
    var reload: () -> Void
    @State private var editing = false
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("FREE TODAY").font(.caption.weight(.bold)).tracking(1.4).foregroundStyle(Theme.calm).padding(.bottom, 6)
            ForEach(free.circle) { f in
                row {
                    ZStack(alignment: .bottomTrailing) {
                        Avatar(user: f.user, size: 42)
                        Circle().fill(Theme.calm).frame(width: 11, height: 11).overlay(Circle().stroke(Theme.card, lineWidth: 2))
                    }
                } text: {
                    Text(f.user.firstName).font(.body.weight(.semibold))
                    Text(f.note).font(.subheadline)
                    let others = f.going.filter { $0.id != app.me?.user.id }
                    if !others.isEmpty { going(others, suffix: others.count == 1 ? "is in too" : "are in too") }
                } trailing: {
                    Button(f.imIn ? "You’re in ✓" : "I’m in") {
                        Haptics.tap()
                        Task {
                            do {
                                try await API.shared.joinFree(f.user.id, !f.imIn)
                                if !f.imIn { app.show("\(f.user.firstName) will see you’re in. Text them to sort out the details.") }
                                reload()
                            } catch { app.show(error.localizedDescription) }
                        }
                    }
                    .buttonStyle(f.imIn ? AnyButtonStyle(SecondaryButton(full: false, compact: true)) : AnyButtonStyle(PrimaryButton(full: false, compact: true)))
                }
                Divider()
            }
            if editing {
                HStack(spacing: 8) {
                    TextField("Free after 6 for a walk", text: $text).focused($focused).submitLabel(.send).onSubmit(save)
                        .padding(.horizontal, 12).padding(.vertical, 10).background(Theme.paper, in: RoundedRectangle(cornerRadius: 12))
                        .onChange(of: text) { _, v in if v.count > 80 { text = String(v.prefix(80)) } }
                    Button("Share", action: save).font(.subheadline.weight(.semibold)).disabled(text.trimmingCharacters(in: .whitespaces).count < 2)
                    Button("Cancel") { editing = false }.font(.subheadline).foregroundStyle(Theme.muted)
                }.padding(.vertical, 10)
            } else if let mine = free.mine {
                row { Avatar(user: app.me?.user, size: 42) } text: {
                    Text("You").font(.body.weight(.semibold))
                    Text(mine.note).font(.subheadline)
                    if mine.going.isEmpty { Text("Your circle sees this today, then it’s gone.").font(.caption).foregroundStyle(Theme.muted) }
                    else { going(mine.going, suffix: mine.going.count == 1 ? "is in" : "are in") }
                } trailing: {
                    Menu {
                        Button("Change what you said") { text = mine.note; editing = true; focused = true }
                        Button("Not free any more", role: .destructive) { Task { try? await API.shared.clearFree(); reload() } }
                    } label: { Image(systemName: "ellipsis").foregroundStyle(Theme.muted).frame(width: 36, height: 36) }
                    .accessibilityLabel("Change or clear")
                }
            } else {
                Button { text = ""; editing = true; focused = true } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "plus").foregroundStyle(Theme.calm).frame(width: 42, height: 42)
                            .overlay(Circle().strokeBorder(Theme.calm.opacity(0.7), style: StrokeStyle(lineWidth: 1.5, dash: [4, 3])))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(free.circle.isEmpty ? "Free today?" : "Free too? Say so").font(.body.weight(.semibold))
                            Text("Tell your circle when, and what you’re up for").font(.caption).foregroundStyle(Theme.muted)
                        }
                        Spacer()
                    }.padding(.vertical, 8)
                }.buttonStyle(.plain)
            }
        }
        .padding(16)
        .card()
    }

    func save() {
        let note = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard note.count >= 2 else { return }
        Task {
            do { try await API.shared.setFree(note); Haptics.success(); editing = false; reload() }
            catch { app.show(error.localizedDescription) }
        }
    }

    func going(_ users: [User], suffix: String) -> some View {
        HStack(spacing: 6) {
            HStack(spacing: -6) { ForEach(users.prefix(3)) { Avatar(user: $0, size: 20).overlay(Circle().stroke(Theme.card, lineWidth: 1.5)) } }
            Text("\(users.map(\.firstName).formatted(.list(type: .and))) \(suffix)").font(.caption).foregroundStyle(Theme.muted)
        }.padding(.top, 3)
    }

    func row<A: View, B: View, C: View>(@ViewBuilder avatar: () -> A, @ViewBuilder text: () -> B, @ViewBuilder trailing: () -> C) -> some View {
        HStack(spacing: 12) {
            avatar()
            VStack(alignment: .leading, spacing: 1) { text() }.frame(maxWidth: .infinity, alignment: .leading)
            trailing()
        }.padding(.vertical, 9)
    }
}

/// Fades and lifts into place, a beat after the one before.
struct Rise: ViewModifier {
    let on: Bool
    let delay: Double
    func body(content: Content) -> some View {
        content.opacity(on ? 1 : 0).offset(y: on ? 0 : 10)
            .animation(.easeOut(duration: 0.6).delay(delay), value: on)
    }
}
