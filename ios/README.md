# Finite for iPhone and iPad

A native SwiftUI app (universal: iPhone and iPad) for the same Finite server the web app uses. It logs in with
a username and password (no email), keeps the login as a cookie, and talks to the existing JSON API.

**What's in it**
- **Home:** your circle, the Today card, the delivery (newest first), then a quote and "I'm done". Bedtime, "waiting
  for the next delivery" and Phone down all close the feed, just like the web app.
- **Posts:** photos in full screen (pinch or double-tap to zoom, drag down to close). Liking is a tap on the heart,
  never a double-tap. Comments and answers for your circle; Keep; Report and block.
- **Post:** the photo picker, crop (4:5, 1:1, 1.91:1, original, drag and pinch to frame), alt text, audience,
  "Ask your circle", tagging people in your circle. Photos are re-encoded on the phone, which drops their location.
- **You, profiles, Circle:** your rotating QR code (changes every 30 seconds) and a camera scanner to add someone
  you're with. Search opens only with a delivery and never suggests anyone.
- **Free today** (tell your circle when you’re free; they tap “I’m in”), **Instead, Phone down, Settings**, and **Block other apps** with Screen Time.
- **iPad:** a sidebar, a wider delivery with your day and your circle beside it when there's room, and keyboard
  shortcuts (⌘1 Home, ⌘N New post, ⌘F Search, ⌘R Refresh, ⌘, Settings).

**Build and test** (Xcode 27, nothing to download):

```sh
cd ios
xcodegen generate        # only needed after adding files; Finite.xcodeproj is checked in
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcodebuild -scheme Finite \
  -destination 'platform=iOS Simulator,name=iPhone 18 Pro' test
```

The app starts pointed at the Codespace server; change it under "Server" on the log-in screen. A local server
on `http://127.0.0.1:<port>` works in the simulator.

**Screen Time blocking** works in development builds on your own device. App Store builds need Apple to approve
the Family Controls (Distribution) entitlement for `app.finite.ios`; request it before submitting.
