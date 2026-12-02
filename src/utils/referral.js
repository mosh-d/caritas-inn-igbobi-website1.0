// Affiliates' links and codes (owner, 2026-12-02; backend phase-110). A link
// like https://<this site>/?ref=TOMI10 is remembered in this browser for the
// days Head Office set, counted once as a visit, and put in the booking
// form's code box for the guest. Nothing about the guest is sent or kept.
// All of it is off while Head Office has Affiliates switched off.
import axios from "axios";
import { SERVER_BASE_URL } from "./server-config";
import { BRANCH_ID } from "./branch";

const KEY = "fc_referral";
const base = () => SERVER_BASE_URL.replace(/\/+$/, "");

/** A code as the server keeps it: capitals, 4 to 20 letters and digits. Null when it isn't one. */
export function normaliseCode(value) {
  const code = String(value ?? "").trim().toUpperCase();
  return /^[A-Z0-9]{4,20}$/.test(code) ? code : null;
}

let settingsPromise = null;
/** Whether Affiliates are on, and how long a link is remembered. Asked once per page load. */
export function fetchReferralSettings() {
  if (!settingsPromise) {
    settingsPromise = axios
      .get(`${base()}/api/affiliates/public/settings`)
      .then((r) => r.data)
      .catch(() => ({ enabled: false, link_days: 30 }));
  }
  return settingsPromise;
}

/** Called once as the site opens: remembers a ?ref= code and counts the visit. */
export function captureReferral() {
  let code = null;
  try {
    code = normaliseCode(new URLSearchParams(window.location.search).get("ref"));
  } catch {
    return;
  }
  if (!code) return;
  fetchReferralSettings().then((s) => {
    if (!s?.enabled) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ code, until: Date.now() + Number(s.link_days || 30) * 86400000 }));
    } catch {
      // Private browsing: the code is still counted, just not remembered.
    }
    axios.post(`${base()}/api/affiliates/public/visit`, { code, site: String(BRANCH_ID) }).catch(() => {});
  });
}

/** The code a link left in this browser, while it is still remembered. */
export function rememberedReferral() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && saved.until > Date.now() && normaliseCode(saved.code)) return saved.code;
    if (saved) localStorage.removeItem(KEY);
  } catch {
    // Nothing remembered.
  }
  return null;
}

/** Whether a code works at this hotel, and what it takes off (never the commission). */
export function checkReferralCode(code) {
  return axios.get(`${base()}/api/affiliates/public/check`, { params: { code, branch_id: BRANCH_ID } }).then((r) => r.data);
}

/**
 * What a checked code takes off one room-night, in whole naira - the
 * server's own sum: a percent of the room price, never breakfast, capped a
 * night. The server works out the real price; this is the preview.
 */
export function codeDiscountPerNight(result, roomRate) {
  const pct = Number(result?.discount_percent) || 0;
  const rate = Number(roomRate) || 0;
  if (!result?.valid || !(pct > 0) || !(rate > 0)) return 0;
  let value = (rate * pct) / 100;
  if (Number(result.discount_cap) > 0) value = Math.min(value, Number(result.discount_cap));
  return Math.max(0, Math.min(Math.round(value), Math.round(rate)));
}
