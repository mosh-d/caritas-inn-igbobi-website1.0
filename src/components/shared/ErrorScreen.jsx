import { Link } from "react-router-dom";
import { FiAlertTriangle, FiCompass, FiRefreshCw, FiWifiOff } from "react-icons/fi";
import { MotionDiv, EASE_OUT } from "./motion";

// The one look for every "this page can't be shown" moment (owner,
// 2026-12-03: "better error messages ... nice and modern"): a page that
// doesn't exist, a page that broke, no internet, or an old copy of the site
// after an update. Plain words for the guest, a clear next step, and the
// site's own colours (design-system.css), so it reads as part of the hotel.

const KINDS = {
  notFound: {
    Icon: FiCompass,
    eyebrow: "Page not found",
    title: "We couldn't find that page",
    message:
      "The link may be old, or the address may have a typo. Everything you need is a tap away below.",
  },
  offline: {
    Icon: FiWifiOff,
    eyebrow: "No connection",
    title: "You seem to be offline",
    message: "Check your mobile data or Wi-Fi, then try again.",
  },
  updated: {
    Icon: FiRefreshCw,
    eyebrow: "Site updated",
    title: "A newer version is ready",
    message: "We've just updated this site. Reload to carry on where you were.",
  },
  broken: {
    Icon: FiAlertTriangle,
    eyebrow: "Something went wrong",
    title: "This page didn't load properly",
    message:
      "It's not something you did. Please try again. If it keeps happening, call or message us and we'll help you book.",
  },
};

// Your picks are kept across reloads (utils/stored-state). If one of them is
// what broke the page, a plain reload would break it again - so "Try again"
// on a broken page starts from a clean slate.
function forgetSavedPicks() {
  try {
    const s = window.localStorage;
    for (let i = s.length - 1; i >= 0; i -= 1) {
      const key = s.key(i);
      if (key && key.startsWith("fc_keep:")) s.removeItem(key);
    }
  } catch {
    // Storage blocked: nothing was kept.
  }
}

const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-lg font-medium transition-all duration-200 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--emphasis)] cursor-pointer";

export default function ErrorScreen({ kind = "broken" }) {
  const { Icon, eyebrow, title, message } = KINDS[kind] || KINDS.broken;
  const retry = () => {
    if (kind === "broken") forgetSavedPicks();
    window.location.reload();
  };

  return (
    <main className="relative flex min-h-[70vh] items-center justify-center overflow-hidden px-4 py-16">
      {/* Soft glow behind the card, in the site's own accent colour. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-[28rem] w-[28rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color:var(--emphasis)]/15 blur-3xl"
      />
      <MotionDiv
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: EASE_OUT }}
        className="relative w-full max-w-xl rounded-[1.75rem] border border-[color:var(--text-color)]/10 bg-white/70 p-8 text-center shadow-xl shadow-black/5 backdrop-blur-md md:p-12"
        role="alert"
      >
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-[color:var(--emphasis)]/12 text-[color:var(--emphasis)]">
          <Icon size={30} aria-hidden="true" />
        </div>
        <p className="mb-2 text-sm font-semibold uppercase tracking-[0.2em] text-[color:var(--emphasis)]">
          {eyebrow}
        </p>
        <h1 className="font-secondary mb-4 text-4xl font-medium text-[color:var(--text-color)] md:text-5xl">
          {title}
        </h1>
        <p className="mx-auto mb-8 max-w-md text-lg text-[color:var(--text-color)]/75">{message}</p>

        <div className="flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          {kind === "notFound" ? (
            <Link
              to="/"
              className={`${buttonBase} bg-[color:var(--emphasis)] text-white shadow-lg shadow-[color:var(--emphasis)]/30 hover:brightness-110`}
            >
              Go to the home page
            </Link>
          ) : (
            <button
              type="button"
              onClick={retry}
              className={`${buttonBase} bg-[color:var(--emphasis)] text-white shadow-lg shadow-[color:var(--emphasis)]/30 hover:brightness-110`}
            >
              <FiRefreshCw aria-hidden="true" />
              {kind === "updated" ? "Reload" : "Try again"}
            </button>
          )}
          {kind === "notFound" ? (
            <Link
              to="/contact"
              className={`${buttonBase} border border-[color:var(--text-color)]/20 text-[color:var(--text-color)] hover:bg-[color:var(--text-color)]/5`}
            >
              Contact us
            </Link>
          ) : (
            // A full page load on purpose: the app itself may be what broke.
            <a
              href="/"
              className={`${buttonBase} border border-[color:var(--text-color)]/20 text-[color:var(--text-color)] hover:bg-[color:var(--text-color)]/5`}
            >
              Go to the home page
            </a>
          )}
        </div>
      </MotionDiv>
    </main>
  );
}
