# Apex OS Workday: phone home-screen widget (Android and iPhone)

A home-screen widget that shows the person's workday time: running, on a break,
or the day's status. It only shows the time; starting, pausing and ending the
day stay in Apex OS.

Each phone app is small: one screen that opens the Apex OS page
`/mobile-widget?platform=android|ios` for sign-in, and the widget itself. After
signing in, the person taps **Connect the widget**; the page hands the app their
Apex sign-in and the API address, and the widget then asks
`<api>/workday/today` for the day.

This code has not been built yet: building needs Android Studio (Android) and a
Mac with Xcode (iPhone), which this repository's machines do not have.

## Which Apex OS it opens

Both apps default to staging (`https://apex-os-frontend-staging.vercel.app`).
The frontend must be deployed with the `/mobile-widget` page first.

- Android: build with `-PapexUrl=https://<production frontend>`.
- iPhone: set `APEX_URL` in the app target's Info.plist.

## Android (`android/`)

Needs Android Studio (recent, with JDK 17+). Package
`com.technoedge.apexos.workday`, Android 8.0 (API 26) and newer.

1. Open the `android` folder in Android Studio. It offers to create the Gradle
   wrapper; accept (or run `gradle wrapper` once).
2. Run the `app` configuration on a phone or emulator, sign in, tap **Connect the
   widget**.
3. Long-press the home screen, open **Widgets**, add **Apex workday**.
4. Release: **Build > Generate Signed App Bundle**, with a new upload key kept
   safe, then upload to Google Play (or share the APK inside the company).

Refresh: the running timer counts every second on the phone. The day itself is
fetched every 30 minutes (the Android minimum) and when the widget is tapped.
Tapping it while signed out opens sign-in.

## iPhone (`ios/`)

Needs a Mac with Xcode 16+ and an Apple Developer account. iOS 17+.

1. In Xcode, create a new **App** project named `ApexWorkday` (SwiftUI), bundle id
   `com.technoedge.apexos.workday`. Replace its app file with
   `ApexWorkday/ApexWorkdayApp.swift`.
2. **File > New > Target > Widget Extension**, named `ApexWorkdayWidget`. Replace
   its Swift file with `ApexWorkdayWidget/WorkdayWidget.swift`.
3. Add `Shared/Workday.swift` to both targets.
4. In **Signing & Capabilities**, add **App Groups** to both targets with the
   group `group.com.technoedge.apexos.workday`.
5. Add `APEX_URL` (String) to the app target's Info.plist.
6. Run on an iPhone, sign in, tap **Connect the widget**, then add the widget from
   the home screen.
7. Release through TestFlight / the App Store, or Apple Business Manager for
   company-only distribution.

Refresh: the timer counts every second on the phone. iOS decides when widgets
refresh; the widget asks for roughly every 15 minutes, and connecting again in the app
refreshes it at once.

## Signing in and out

The sign-in is kept only in the app's private storage (Android) or its App Group
(iPhone), and is sent only to the configured Apex API. When it ends, the widget
asks the person to sign in, and tapping it opens the app.
