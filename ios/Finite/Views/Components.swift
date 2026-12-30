import SwiftUI

/// A photo from the Finite server. Uses the app's session, so private photos load with your login.
struct RemoteImage: View {
    let path: String?
    var contentMode: ContentMode = .fill
    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        ZStack {
            if let image {
                Image(uiImage: image).resizable().aspectRatio(contentMode: contentMode)
                    .transition(.opacity)
            } else {
                Rectangle().fill(Theme.line.opacity(0.6))
                    .overlay { if failed { Image(systemName: "photo").foregroundStyle(Theme.muted) } }
                    .shimmer(active: !failed)
            }
        }
        .animation(.easeOut(duration: 0.2), value: image != nil)
        .task(id: path) { await load() }
    }

    private func load() async {
        guard let url = API.shared.url(path) else { failed = true; return }
        if let hit = ImageCache.shared.object(forKey: url as NSURL) { image = hit; return }
        do {
            let (data, res) = try await API.shared.session.data(from: url)
            guard (res as? HTTPURLResponse)?.statusCode == 200, let img = UIImage(data: data) else { failed = true; return }
            let ready = await img.byPreparingForDisplay() ?? img
            ImageCache.shared.setObject(ready, forKey: url as NSURL)
            image = ready
        } catch { failed = true }
    }
}

enum ImageCache { static let shared: NSCache<NSURL, UIImage> = { let c = NSCache<NSURL, UIImage>(); c.countLimit = 300; return c }() }

struct Avatar: View {
    let user: User?
    var size: CGFloat = 40
    var ring = false
    var body: some View {
        Group {
            if let a = user?.avatar {
                RemoteImage(path: a)
            } else {
                ZStack {
                    LinearGradient(colors: [Theme.accent.opacity(0.35), Theme.accent.opacity(0.15)], startPoint: .topLeading, endPoint: .bottomTrailing)
                    Text(user?.initial ?? "·").font(.serif(size * 0.42)).foregroundStyle(Theme.ink)
                }
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .padding(ring ? 3 : 0)
        .overlay { if ring { Circle().strokeBorder(Theme.accent, lineWidth: 2) } }
        .accessibilityHidden(true)
    }
}

/// Grey shapes while something loads.
struct Shimmer: ViewModifier {
    var active: Bool
    @State private var x: CGFloat = -1
    func body(content: Content) -> some View {
        content.overlay {
            if active {
                GeometryReader { g in
                    LinearGradient(colors: [.clear, Theme.paper.opacity(0.5), .clear], startPoint: .leading, endPoint: .trailing)
                        .frame(width: g.size.width * 0.6)
                        .offset(x: x * g.size.width * 1.3)
                }
                .clipped()
                .onAppear { withAnimation(.easeInOut(duration: 1.3).repeatForever(autoreverses: false)) { x = 1 } }
            }
        }
    }
}
extension View { func shimmer(active: Bool = true) -> some View { modifier(Shimmer(active: active)) } }

struct SkeletonPost: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Circle().fill(Theme.line).frame(width: 36, height: 36)
                RoundedRectangle(cornerRadius: 6).fill(Theme.line).frame(width: 120, height: 12)
            }.padding(14)
            Rectangle().fill(Theme.line.opacity(0.7)).aspectRatio(0.8, contentMode: .fit)
            RoundedRectangle(cornerRadius: 6).fill(Theme.line).frame(width: 200, height: 12).padding(14)
        }
        .shimmer()
        .card(Theme.postRadius)
        .clipShape(RoundedRectangle(cornerRadius: Theme.postRadius, style: .continuous))
        .accessibilityLabel("Loading")
    }
}

struct EmptyState: View {
    let title: String
    var message: String? = nil
    var body: some View {
        VStack(spacing: 12) {
            Circle().trim(from: 0, to: 0.82).stroke(Theme.muted.opacity(0.5), style: StrokeStyle(lineWidth: 3, lineCap: .round))
                .frame(width: 34, height: 34).rotationEffect(.degrees(-60))
            Text(title).font(.serif(22)).multilineTextAlignment(.center)
            if let message { Text(message).font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.center) }
        }
        .padding(.vertical, 40).padding(.horizontal, 24)
        .frame(maxWidth: .infinity)
    }
}

/// A grid of a person's posts; questions show as words.
struct PostGrid: View {
    let posts: [GridPost]
    var columns = 3
    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 3), count: columns), spacing: 3) {
            ForEach(posts) { p in
                NavigationLink(value: PostRoute(id: p.id)) {
                    Color.clear.aspectRatio(1, contentMode: .fit)
                        .overlay {
                            if let c = p.cover { RemoteImage(path: c) }
                            else {
                                ZStack {
                                    LinearGradient(colors: [Theme.accent.opacity(0.25), Theme.accent.opacity(0.08)], startPoint: .topLeading, endPoint: .bottomTrailing)
                                    Text(p.caption ?? "").font(.serif(13)).lineLimit(4).multilineTextAlignment(.center).padding(8).foregroundStyle(Theme.ink)
                                }
                            }
                        }
                        .overlay(alignment: .topTrailing) {
                            if (p.count ?? 1) > 1 { Image(systemName: "square.on.square.fill").font(.caption).foregroundStyle(.white).shadow(radius: 2).padding(6) }
                        }
                        .clipped()
                }
                .buttonStyle(.plain)
                .accessibilityLabel(p.kind == "ask" ? "Question: \(p.caption ?? "")" : "Post")
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}

struct PostRoute: Hashable { let id: Int }
struct ProfileRoute: Hashable { let username: String }
/// An account on another platform (Bluesky, Mastodon, Tumblr…), by its Finite key.
struct OtherRoute: Hashable { let username: String }

/// Shared navigation targets, so any screen can open a post or a person.
struct FiniteDestinations: ViewModifier {
    func body(content: Content) -> some View {
        content
            .navigationDestination(for: PostRoute.self) { PostDetailView(id: $0.id) }
            .navigationDestination(for: ProfileRoute.self) { ProfileView(username: $0.username) }
            .navigationDestination(for: OtherRoute.self) { OtherProfileView(username: $0.username) }
            .navigationDestination(for: Place.self) { place in
                switch place {
                case .instead: InsteadView()
                case .circle: CircleView()
                case .search: SearchView()
                default: EmptyView()
                }
            }
    }
}
extension View { func finiteDestinations() -> some View { modifier(FiniteDestinations()) } }
