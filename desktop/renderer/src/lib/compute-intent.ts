/** Onboarding links choose a form. They never opt this computer into sharing. */
export function computeIntent() {
  if (typeof window === "undefined") return;
  if (window.location.hash === "#compute-use") return "use";
  if (window.location.hash === "#compute-donate") return "donate";
  if (window.location.hash === "#compute-sell") return "sell";
  return;
}
