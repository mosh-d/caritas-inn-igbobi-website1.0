// The group's rewards programme on the website (owner, 2026-12-03; backend
// phase-112, docs/GUEST-SIGNUP-PLAN.md). No passwords and no accounts: the
// form makes a member keyed by the phone, confirmed by the desk at the
// guest's next check-out. Everything stays hidden while Head Office has
// website sign-ups switched off.
import axios from "axios";
import { useEffect, useState } from "react";
import { SERVER_BASE_URL } from "./server-config";

const base = () => SERVER_BASE_URL.replace(/\/+$/, "");
const CLOSED = { open: false, programme_name: "Five Clover Rewards", welcome_bonus: 0 };

let statusPromise = null;
/**
 * Whether sign-ups are open, the programme's name and its welcome bonus.
 * Asked once per page load and shared by the footer, the booking form and
 * the Rewards page (no polling). Closed when the server can't be reached.
 */
export function fetchRewardsStatus() {
  if (!statusPromise) {
    statusPromise = axios
      .get(`${base()}/api/loyalty/public`)
      .then((r) => ({ ...CLOSED, ...(r.data || {}) }))
      .catch(() => CLOSED);
  }
  return statusPromise;
}

/** Sends the Rewards form. The answer is the same whether the phone was new or already a member. */
export async function joinRewards(payload) {
  try {
    const response = await axios.post(`${base()}/api/loyalty/public/join`, payload, {
      headers: { "Content-Type": "application/json" },
    });
    return response.data;
  } catch (error) {
    // Status and server message only - the form carries the guest's name,
    // email, phone and birthday, which don't belong in a browser console.
    console.error("Rewards sign-up failed:", error.response?.status, error.response?.data?.message || error.message);
    throw error;
  }
}

/** The status as a React value: null until the one request answers. */
export function useRewardsStatus() {
  const [status, setStatus] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetchRewardsStatus().then((s) => {
      if (!cancelled) setStatus(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return status;
}
