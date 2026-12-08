// Which build this is: the nightly (built from dev, at /notex/nightly/ and in the nightly
// release), the release (built from main), or '' for one built by hand (`pnpm dev`, a local
// `tauri build`), which never looks for updates. Set by the build (VITE_CHANNEL, see the
// workflows in .github).

export type Channel = 'nightly' | 'release' | '';

export const CHANNEL: Channel = ((v) => (v === 'nightly' || v === 'release' ? v : ''))(import.meta.env.VITE_CHANNEL as string | undefined);

/** The app's name as this build shows it: “notex nightly” for the nightly, “notex local” for the one tools/local-app.mjs builds. */
export const APP_NAME = CHANNEL === 'nightly' ? 'notex nightly' : import.meta.env.VITE_LOCAL ? 'notex local' : 'notex';
