# Desktop end-to-end test

Drives the real Tauri app (WebView2) against the Firebase emulators — never the real
project; the script refuses to run unless the bundle points at `demo-squadvoice`.

1. Build the frontend for the emulators: `npx vite build --mode emulator`
2. Build the app with that frontend embedded: `npm run tauri build -- --debug --no-bundle`
3. Run (starts the emulators, needs Java 21):
   `npx firebase emulators:exec --only auth,database --project demo-squadvoice "node e2e-desktop/desktop.e2e.mjs src-tauri/target/debug/squadvoice-app.exe"`

It checks: a running `cs2.exe` shows as "Counter-Strike 2 oynuyor" and clears when it
closes; the overlay window shows the call, stays on top and is transparent; closing the
main window quits the app.
