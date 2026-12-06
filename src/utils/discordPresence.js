// ── Discord Rich Presence (renderer side) ──────────────────────────────────
// Builds the small activity payload from whatever the user is currently
// looking at and forwards it to the main process (src/ipc/discordRpc.js).

import { storage, STORAGE_KEYS, isElectron } from "./storage";

// Art assets uploaded to the Vidra app on the Discord Developer Portal
// (Rich Presence → Art Assets): the app icon, and a small round badge shown
// next to the poster.
const APP_ICON = "vidra";
const APP_BADGE = "vidra_badge";
const GITHUB_URL = "https://github.com/SoloHandCoder/vidra-desktop";

export function readDiscordRpcSettings() {
  return {
    enabled: !!storage.get(STORAGE_KEYS.DISCORD_RPC_ENABLED),
    showCover: storage.get(STORAGE_KEYS.DISCORD_RPC_SHOW_COVER) !== false,
    showTimestamp:
      storage.get(STORAGE_KEYS.DISCORD_RPC_SHOW_TIMESTAMP) !== false,
    showButton: storage.get(STORAGE_KEYS.DISCORD_RPC_SHOW_BUTTON) !== false,
  };
}

/** Push the enabled/disabled state to the main process (connects/disconnects). */
export function applyDiscordRpcEnabled(enabled) {
  if (!isElectron || !window.electron?.discordRpcSetEnabled) return;
  window.electron.discordRpcSetEnabled(!!enabled);
}

function baseAssets(posterUrl, settings) {
  const assets = {};
  if (settings.showCover && posterUrl) {
    assets.large_image = posterUrl;
    assets.small_image = APP_BADGE;
    assets.small_text = "Vidra";
  } else {
    assets.large_image = APP_ICON;
  }
  return assets;
}

function buttons(settings) {
  return settings.showButton
    ? [{ label: "Get Vidra", url: GITHUB_URL }]
    : undefined;
}

// ── what's playing right now (from the player, about once a second) ─────────
// Discord gets the real position: while playing, start/end timestamps (Discord
// draws a progress bar and counts by itself); while paused, no timer at all and
// "Paused at 23:41". Re-sent only on play / pause / seek / a new title.
let current = null; // { info, settings } of the title on screen
let play = null; // { playing, t, d, at }
const fmt = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + ":" + String(x).padStart(2, "0");
};

function push() {
  if (!current || !isElectron || !window.electron?.discordRpcUpdateActivity) return;
  const { info, settings } = current;
  if (!settings.enabled) return;
  const base = info.subtitle || "Vidra";
  const activity = {
    type: 3, // "Watching"
    details: info.title?.slice(0, 128) || "Vidra",
    state: base.slice(0, 128),
    assets: {
      ...baseAssets(info.posterUrl, settings),
      large_text: info.title?.slice(0, 128) || "Vidra",
    },
  };
  if (play && play.d > 0) {
    if (play.playing) {
      if (settings.showTimestamp) {
        const now = Date.now();
        activity.timestamps = { start: Math.round(now - play.t * 1000), end: Math.round(now + Math.max(0, play.d - play.t) * 1000) };
      }
    } else {
      activity.state = `${base} · Paused at ${fmt(play.t)} / ${fmt(play.d)}`.slice(0, 128);
      if (activity.assets.small_image) activity.assets.small_text = `Paused at ${fmt(play.t)}`;
    }
  }
  const btns = buttons(settings);
  if (btns) activity.buttons = btns;
  window.electron.discordRpcUpdateActivity(activity);
}

/** the player reports { playing, t, d } (seconds) or null when nothing plays */
export function reportDiscordPlayback(st) {
  const prev = play;
  const now = Date.now();
  play = st && st.d > 0 ? { playing: !!st.playing, t: st.t, d: st.d, at: now } : null;
  if (!current) return;
  let changed = !!prev !== !!play;
  if (!changed && prev && play) {
    const expected = prev.t + (prev.playing ? (now - prev.at) / 1000 : 0);
    changed = prev.playing !== play.playing || Math.abs(play.t - expected) > 5 || Math.abs(prev.d - play.d) > 5;
  }
  if (changed) push();
}

/**
 * @param {object} info
 *   info.title        - movie/show title
 *   info.subtitle     - e.g. "Film" or "S2 · E5"
 *   info.posterUrl    - full https poster URL (imgUrl(...) result) or null
 *   info.startedAt    - ms epoch timestamp the item was opened
 */
export function sendWatchingActivity(info, settings) {
  if (!isElectron || !window.electron?.discordRpcUpdateActivity) return;
  if (!settings.enabled) return;
  // a different title: whatever was playing belongs to the old one
  if (current && (current.info.title !== info.title || current.info.subtitle !== info.subtitle)) play = null;
  current = { info, settings };
  push();
}

export function sendIdleActivity(settings) {
  current = null;
  play = null;
  if (!isElectron || !window.electron?.discordRpcUpdateActivity) return;
  if (!settings.enabled) return;

  const activity = {
    type: 3,
    details: "Idling",
    assets: { large_image: APP_ICON, large_text: "Vidra" },
  };
  const btns = buttons(settings);
  if (btns) activity.buttons = btns;

  window.electron.discordRpcUpdateActivity(activity);
}

export function clearActivity() {
  current = null;
  if (!isElectron || !window.electron?.discordRpcUpdateActivity) return;
  window.electron.discordRpcUpdateActivity(null);
}
