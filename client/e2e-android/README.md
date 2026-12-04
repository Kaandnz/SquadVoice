# Android end-to-end test

Runs the real Android app on an emulator against the Firebase emulators — never the real
project; the script refuses to run unless the bundle points at `demo-squadvoice`. It uses
the `e2e` build type, which may reach `127.0.0.1` over plain HTTP (`app/src/e2e`); the
debug build that is distributed and the release build are unchanged.

1. Frontend for the emulators, into the app: `npx vite build --mode emulator && npx cap sync android`
2. `cd android && ./gradlew :app:assembleE2e`
3. Start an emulator with a phone (API 26+; tested on API 34 x86_64), then (needs Java 21):
   `ADB=<path to adb> npx firebase emulators:exec --only auth,database --project demo-squadvoice "node e2e-android/android.e2e.mjs android/app/build/outputs/apk/e2e/app-e2e.apk"`

It checks the opt-in "Telefon araması gibi davran" mode: off by default (no Telecom call),
when on the call is registered with Telecom, a real emulated GSM call answered on the phone
holds SquadVoice and the app says so, nothing takes the line back by itself, "Görüşmeye
dön" resumes it, and leaving the room ends it.

The Telecom code itself also has JVM tests (`./gradlew :app:testDebugUnitTest`) and
instrumented tests (`./gradlew :app:connectedDebugAndroidTest`).
