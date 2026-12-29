import SwiftUI
import AVFoundation

/// Your circle: people you know, added in person with a code that changes every 30 seconds.
struct CircleView: View {
    @Environment(AppModel.self) private var app
    @State private var friends: [User] = []
    @State private var showCode = false
    @State private var scanning = false
    @State private var confirmRemove: User?

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    Text("\(friends.count) of \(app.me?.circleMax ?? 150) · people you actually know. Always open to you, and only your circle can comment.")
                        .font(.footnote).foregroundStyle(Theme.muted)
                    HStack(spacing: 10) {
                        Button { showCode = true } label: { Label("My code", systemImage: "qrcode") }.buttonStyle(PrimaryButton())
                        Button { scanning = true } label: { Label("Scan", systemImage: "camera") }.buttonStyle(SecondaryButton())
                    }
                }
                .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 8, leading: 4, bottom: 8, trailing: 4))
            }
            Section {
                if friends.isEmpty { Text("Nobody yet. When you’re with someone, show them your code.").foregroundStyle(Theme.muted) }
                ForEach(friends) { f in
                    NavigationLink(value: ProfileRoute(username: f.username)) {
                        HStack(spacing: 12) {
                            Avatar(user: f, size: 44, ring: true)
                            VStack(alignment: .leading) { Text(f.displayName).font(.body.weight(.medium)); Text("@\(f.username)").font(.footnote).foregroundStyle(Theme.muted) }
                        }
                    }
                    .swipeActions { Button("Remove", role: .destructive) { confirmRemove = f } }
                }
            }
            .listRowBackground(Theme.card)
        }
        .scrollContentBackground(.hidden).paperBackground()
        .navigationTitle("Your circle").navigationBarTitleDisplayMode(.inline)
        .finiteDestinations()
        .sheet(isPresented: $showCode) { CircleCodeSheet().presentationDetents([.large]) }
        .fullScreenCover(isPresented: $scanning) {
            ScannerSheet { token in scanning = false; app.pendingCircleToken = token }
        }
        .confirmationDialog("Remove \(confirmRemove?.displayName ?? "") from your circle?", isPresented: Binding(get: { confirmRemove != nil }, set: { if !$0 { confirmRemove = nil } }), titleVisibility: .visible) {
            Button("Remove", role: .destructive) {
                if let f = confirmRemove { Task { try? await API.shared.delete("/api/friends/\(f.id)"); await load() } }
            }
        } message: { Text("They aren’t told. You can add each other again in person.") }
        .task(id: app.refreshToken) { await load() }
        .refreshable { await load() }
    }

    func load() async { friends = (try? await API.shared.friends()) ?? friends }
}

/// The code that changes every 30 seconds, so the person has to be with you.
struct CircleCodeSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State private var code: CircleCode?
    @State private var image: UIImage?
    @State private var left: Double = 30

    var body: some View {
        NavigationStack {
            VStack(spacing: 20) {
                Text("Have them scan this").font(.serif(26))
                Text("With their phone’s camera, or Finite’s Scan button. It changes every 30 seconds, so you have to be together.").font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                ZStack {
                    RoundedRectangle(cornerRadius: 28, style: .continuous).fill(.white)
                    if let image { Image(uiImage: image).interpolation(.none).resizable().scaledToFit().padding(22) } else { ProgressView() }
                }
                .frame(width: 280, height: 280)
                .shadow(color: .black.opacity(0.08), radius: 20, y: 8)
                .accessibilityLabel("Your circle code")
                ProgressView(value: left, total: 30).tint(Theme.accent).frame(width: 200)
                Text("Changes in \(Int(left.rounded())) s").font(.footnote.monospacedDigit()).foregroundStyle(Theme.muted)
                Spacer()
            }
            .padding(24)
            .paperBackground()
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .task {
                UIApplication.shared.isIdleTimerDisabled = true
                defer { UIApplication.shared.isIdleTimerDisabled = false }
                while !Task.isCancelled {
                    if let c = try? await API.shared.circleCode() { code = c; image = Imaging.qr(c.url) }
                    // Tick the countdown until this code expires, then fetch the next.
                    while !Task.isCancelled {
                        let ms = (code?.expiresAt ?? 0) - Date().timeIntervalSince1970 * 1000
                        left = max(0, min(30, ms / 1000))
                        if ms <= 0 { break }
                        try? await Task.sleep(for: .milliseconds(250))
                    }
                    if code == nil { try? await Task.sleep(for: .seconds(2)) }
                }
            }
        }
    }
}

struct JoinCircleSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let token: String
    @State private var joined: User?
    @State private var error: String?
    var body: some View {
        VStack(spacing: 16) {
            if let joined {
                Avatar(user: joined, size: 84, ring: true)
                Text("You and \(joined.firstName) are in each other’s circle.").font(.serif(24)).multilineTextAlignment(.center)
                Button("Done") { app.refreshToken &+= 1; dismiss() }.buttonStyle(PrimaryButton())
            } else if let error {
                EmptyState(title: "That didn’t work", message: error)
                Button("Close") { dismiss() }.buttonStyle(SecondaryButton())
            } else { ProgressRing(); Text("Adding…").foregroundStyle(Theme.muted) }
        }
        .padding(28).presentationDetents([.medium]).paperBackground()
        .task {
            do { joined = try await API.shared.joinCircle(token: token); Haptics.success() }
            catch { self.error = error.localizedDescription; Haptics.warn() }
        }
    }
}

/// Camera scanner for circle codes.
struct ScannerSheet: View {
    @Environment(\.dismiss) private var dismiss
    let onToken: (String) -> Void
    @State private var denied = false
    @State private var bad = false
    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if denied {
                VStack(spacing: 12) {
                    Text("Finite can’t use the camera.").font(.headline).foregroundStyle(.white)
                    Text("Turn it on in Settings → Finite → Camera, or scan their code with the Camera app.").foregroundStyle(.white.opacity(0.7)).multilineTextAlignment(.center)
                }.padding(30)
            } else {
                QRScanner { text in
                    if let t = Imaging.circleToken(from: text) { Haptics.success(); onToken(t) } else { bad = true }
                }.ignoresSafeArea()
                RoundedRectangle(cornerRadius: 30).strokeBorder(.white.opacity(0.9), lineWidth: 3).frame(width: 250, height: 250)
                VStack { Spacer(); Text(bad ? "That isn’t a Finite circle code." : "Point at their circle code").font(.headline).foregroundStyle(.white).padding(.bottom, 60) }
            }
            VStack { HStack { Spacer(); Button { dismiss() } label: { Image(systemName: "xmark").font(.headline).foregroundStyle(.white).frame(width: 44, height: 44).background(.ultraThinMaterial, in: Circle()) }.accessibilityLabel("Close").padding() }; Spacer() }
        }
        .task {
            switch AVCaptureDevice.authorizationStatus(for: .video) {
            case .notDetermined: denied = !(await AVCaptureDevice.requestAccess(for: .video))
            case .authorized: denied = false
            default: denied = true
            }
        }
    }
}

struct QRScanner: UIViewControllerRepresentable {
    let onCode: (String) -> Void
    func makeUIViewController(context: Context) -> ScannerController { let c = ScannerController(); c.onCode = onCode; return c }
    func updateUIViewController(_ vc: ScannerController, context: Context) {}

    final class ScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
        var onCode: ((String) -> Void)?
        private let session = AVCaptureSession()
        private var preview: AVCaptureVideoPreviewLayer?
        private var last: String?

        override func viewDidLoad() {
            super.viewDidLoad()
            view.backgroundColor = .black
            guard let dev = AVCaptureDevice.default(for: .video), let input = try? AVCaptureDeviceInput(device: dev), session.canAddInput(input) else { return }
            session.addInput(input)
            let out = AVCaptureMetadataOutput()
            guard session.canAddOutput(out) else { return }
            session.addOutput(out)
            out.setMetadataObjectsDelegate(self, queue: .main)
            out.metadataObjectTypes = [.qr]
            let p = AVCaptureVideoPreviewLayer(session: session)
            p.videoGravity = .resizeAspectFill
            view.layer.addSublayer(p)
            preview = p
            let s = session
            DispatchQueue.global(qos: .userInitiated).async { s.startRunning() }
        }
        override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); preview?.frame = view.bounds }
        override func viewWillDisappear(_ animated: Bool) { super.viewWillDisappear(animated); let s = session; DispatchQueue.global().async { s.stopRunning() } }
        func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
            guard let s = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue, s != last else { return }
            last = s
            onCode?(s)
        }
    }
}
