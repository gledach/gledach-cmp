/**
 * gledach's own curated list of common third-party hosts (not derived from any NC-licensed list).
 * category = what consent the request needs under TDDDG §25 / GDPR when it is loaded on page view.
 */
export type Category = "necessary" | "preferences" | "statistics" | "marketing";

export interface HostInfo {
  service: string;
  provider: string;
  category: Category;
  thirdCountry?: boolean;
  note?: string;
}

const G = "Google Ireland Ltd. / Google LLC (USA)";
export const HOSTS: Record<string, HostInfo> = {
  "google-analytics.com": { service: "Google Analytics", provider: G, category: "statistics", thirdCountry: true },
  "analytics.google.com": { service: "Google Analytics", provider: G, category: "statistics", thirdCountry: true },
  "googletagmanager.com": { service: "Google Tag Manager", provider: G, category: "statistics", thirdCountry: true, note: "Loading GTM transmits the IP address to Google – load only after consent (DSK OH Digitale Dienste)." },
  "doubleclick.net": { service: "Google Ads / DoubleClick", provider: G, category: "marketing", thirdCountry: true },
  "googleadservices.com": { service: "Google Ads", provider: G, category: "marketing", thirdCountry: true },
  "googlesyndication.com": { service: "Google AdSense", provider: G, category: "marketing", thirdCountry: true },
  "fonts.googleapis.com": { service: "Google Fonts", provider: G, category: "preferences", thirdCountry: true, note: "LG München I, 20.01.2022 – 3 O 17493/20: dynamically loaded Google Fonts disclose the IP without consent. Self-host the fonts." },
  "fonts.gstatic.com": { service: "Google Fonts", provider: G, category: "preferences", thirdCountry: true, note: "Self-host the fonts instead (LG München I, 3 O 17493/20)." },
  "maps.googleapis.com": { service: "Google Maps", provider: G, category: "preferences", thirdCountry: true },
  "maps.google.com": { service: "Google Maps", provider: G, category: "preferences", thirdCountry: true },
  "youtube.com": { service: "YouTube", provider: G, category: "marketing", thirdCountry: true },
  "youtube-nocookie.com": { service: "YouTube (privacy-enhanced mode)", provider: G, category: "marketing", thirdCountry: true, note: "No-cookie mode still sets local storage and transmits the IP – needs consent." },
  "ytimg.com": { service: "YouTube", provider: G, category: "marketing", thirdCountry: true },
  "vimeo.com": { service: "Vimeo", provider: "Vimeo.com, Inc. (USA)", category: "marketing", thirdCountry: true },
  "vimeocdn.com": { service: "Vimeo", provider: "Vimeo.com, Inc. (USA)", category: "marketing", thirdCountry: true },
  "facebook.com": { service: "Meta Pixel", provider: "Meta Platforms Ireland Ltd.", category: "marketing", thirdCountry: true },
  "facebook.net": { service: "Meta Pixel", provider: "Meta Platforms Ireland Ltd.", category: "marketing", thirdCountry: true },
  "instagram.com": { service: "Instagram embed", provider: "Meta Platforms Ireland Ltd.", category: "marketing", thirdCountry: true },
  "linkedin.com": { service: "LinkedIn Insight Tag", provider: "LinkedIn Ireland Unlimited Company", category: "marketing", thirdCountry: true },
  "licdn.com": { service: "LinkedIn Insight Tag", provider: "LinkedIn Ireland Unlimited Company", category: "marketing", thirdCountry: true },
  "ads-twitter.com": { service: "X (Twitter) Ads", provider: "X Corp.", category: "marketing", thirdCountry: true },
  "tiktok.com": { service: "TikTok Pixel", provider: "TikTok Technology Ltd.", category: "marketing", thirdCountry: true },
  "bing.com": { service: "Microsoft Advertising (UET)", provider: "Microsoft Ireland Operations Ltd.", category: "marketing", thirdCountry: true },
  "clarity.ms": { service: "Microsoft Clarity", provider: "Microsoft Ireland Operations Ltd.", category: "statistics", thirdCountry: true },
  "hotjar.com": { service: "Hotjar", provider: "Hotjar Ltd. (Malta)", category: "statistics" },
  "hotjar.io": { service: "Hotjar", provider: "Hotjar Ltd. (Malta)", category: "statistics" },
  "pinterest.com": { service: "Pinterest Tag", provider: "Pinterest Europe Ltd.", category: "marketing", thirdCountry: true },
  "snapchat.com": { service: "Snap Pixel", provider: "Snap Inc.", category: "marketing", thirdCountry: true },
  "criteo.com": { service: "Criteo", provider: "Criteo SA", category: "marketing" },
  "criteo.net": { service: "Criteo", provider: "Criteo SA", category: "marketing" },
  "taboola.com": { service: "Taboola", provider: "Taboola Inc.", category: "marketing", thirdCountry: true },
  "outbrain.com": { service: "Outbrain", provider: "Outbrain Inc.", category: "marketing", thirdCountry: true },
  "matomo.cloud": { service: "Matomo Cloud", provider: "InnoCraft Ltd. (NZ)", category: "statistics" },
  "plausible.io": { service: "Plausible Analytics", provider: "Plausible Insights OÜ (EU)", category: "statistics", note: "Cookieless, but still a third-party request – check your legal basis." },
  "hubspot.com": { service: "HubSpot", provider: "HubSpot Ireland Ltd.", category: "marketing", thirdCountry: true },
  "hs-scripts.com": { service: "HubSpot", provider: "HubSpot Ireland Ltd.", category: "marketing", thirdCountry: true },
  "hs-analytics.net": { service: "HubSpot Analytics", provider: "HubSpot Ireland Ltd.", category: "statistics", thirdCountry: true },
  "js.stripe.com": { service: "Stripe", provider: "Stripe Payments Europe Ltd.", category: "necessary", note: "Necessary on checkout pages for payment and fraud prevention." },
  "paypal.com": { service: "PayPal", provider: "PayPal (Europe) S.à r.l.", category: "necessary", note: "Necessary on checkout pages only." },
  "challenges.cloudflare.com": { service: "Cloudflare Turnstile", provider: "Cloudflare, Inc.", category: "necessary" },
};

/** Exact host or any parent domain present in HOSTS. */
export function lookupHost(host: string): (HostInfo & { matched: string }) | null {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const d = parts.slice(i).join(".");
    const h = HOSTS[d];
    if (h) return { ...h, matched: d };
  }
  return null;
}
