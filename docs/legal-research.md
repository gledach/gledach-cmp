# Legal research – gledach CMP

> **Not legal advice.** This document summarises primary sources and regulator guidance so that the
> software can be designed to *enable* compliance. It is written by an engineer, not a lawyer.
> Before relying on gledach CMP commercially (or offering it to clients), have a German lawyer
> (IT/Datenschutzrecht) or a data protection officer review the final configuration, the cookie
> declaration and the site's privacy policy.

Research date: **8 December 2026**. Every statement below links to the source it is based on.
Legal positions change; re-check before each major release (see "Watch list" at the end).

---

## 1. Statutory framework

### 1.1 GDPR (Regulation (EU) 2016/679) – <https://eur-lex.europa.eu/eli/reg/2016/679/oj>

| Article | What it says (paraphrased) | Design consequence |
|---|---|---|
| **Art. 4(11)** | Consent = *freely given, specific, informed and unambiguous* indication of wishes, by a statement or **clear affirmative action**. | Only an explicit click on "Accept"/"Save selection" counts. Scrolling, closing (X), continuing to browse or silence are never consent. |
| **Art. 6(1)(a)** | Consent is one of six legal bases. | Consent is required for statistics/marketing processing that follows cookie access; strictly necessary processing uses Art. 6(1)(b)/(f) and is not toggled. |
| **Art. 7(1)** | Controller must be able to **demonstrate** consent. | Consent log (consent ID, timestamp, banner/config version, policy version, choices, GPC flag) stored server-side in D1 (EU jurisdiction). |
| **Art. 7(2)** | Consent request must be clearly distinguishable, intelligible, easily accessible, clear and plain language. | Separate dialog, plain DE/EN texts, purposes per category. |
| **Art. 7(3)** | Right to withdraw at any time; **withdrawal as easy as giving** consent; data subject informed of this before consenting. | Persistent floating re-open button + `gledachCMP.open()`; one click "Reject all" also withdraws; banner text mentions withdrawal. |
| **Art. 7(4)** / Recital 43 | Consent not free if bundled or if service is conditional on unnecessary consent. | Granular categories; no consent wall by default. |
| **Art. 21(5)** | In information-society services, objection may be exercised **by automated means using technical specifications**. | Basis for honouring Global Privacy Control (see §6). |
| **Art. 25** | Data protection by design and by default. | Default state = everything optional denied; no raw IP stored. |
| **Art. 44 ff.** | Third-country transfers need adequacy/SCCs. | All CMP data in Cloudflare EU jurisdiction storage; see `cloudflare-eu-data.md`. |

### 1.2 ePrivacy Directive 2002/58/EC, Art. 5(3) – <https://eur-lex.europa.eu/eli/dir/2002/58/oj>

Storing information, or gaining access to information already stored, in the terminal equipment of a
user is only allowed with consent (GDPR standard), unless it is *strictly necessary* for a service
explicitly requested by the user or solely for carrying out the transmission of a communication.
It applies to **any** information, personal or not (cookies, localStorage, pixels, fingerprinting).
EDPB Guidelines 2/2023 on the technical scope of Art. 5(3) extend "access" to e.g. tracking pixels and
URL-based tracking: <https://edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-22023-technical-scope-art-53-eprivacy-directive_en>.

### 1.3 Germany: TDDDG § 25 (formerly TTDSG) – <https://www.gesetze-im-internet.de/ttdsg/__25.html>

- In force since 1 Dec 2021 as TTDSG, renamed **TDDDG** on 14 May 2024 when the Digitale-Dienste-Gesetz
  replaced the TMG; § 25 content unchanged ([datenschutzticker](https://datenschutzticker.de/2024/11/digitale-dienste-orientierungshilfe-der-dsk/), [TRUENDO overview](https://www.truendo.com/ratgeber/tdddg/)).
- § 25(1): storage/access only with consent "auf der Grundlage von klaren und umfassenden Informationen", consent per GDPR.
- § 25(2) exceptions: (1) solely transmission of a message; (2) **unbedingt erforderlich** to provide a digital
  service explicitly requested by the user. Interpreted narrowly (DSK OH, below).
- § 26 TDDDG + Einwilligungsverwaltungsverordnung (EinwV, applies since 1 April 2025): recognised consent
  management services (PIMS) – optional, recognition by BfDI. Out of scope for phase 1; noted on roadmap.
- OLG Frankfurt 6 U 81/23 (11 Dec 2025): § 25 binds *everyone* who sets cookies, including third-party
  cookie providers, who are liable as perpetrators even if their contract says the site owner must obtain consent
  ([Hessenrecht](https://www.rv.hessenrecht.hessen.de/bshe/document/LARE260000013)). **BGH I ZR 5/26 (appeal) judgment announced for 17 Dec 2026**
  ([netz-trends](https://www.netz-trends.de/cookie-drittanbieter-bgh-urteil-dezember-2026/)) – watch.

## 2. Regulator guidance

### 2.1 EDPB Guidelines 05/2020 on consent (v1.1) – <https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-052020-consent-under-regulation-2016679_en>

Key points used in the design:
- *Free*: real choice, no detriment for refusing; **cookie walls are not valid consent** (para. 39–41).
- *Specific*: granularity per purpose; no bundling (para. 55 ff.).
- *Informed*: identity of controller, each purpose, what data, right to withdraw, third-country transfers (section 3.3.1, minimum content).
- *Unambiguous*: **scrolling/swiping is not consent**; pre-ticked boxes are not consent (section 3.4, "unambiguous indication").
- *Withdrawal*: same interface, same ease (para. 113 ff.); demonstrate consent (para. 104 ff.) – keep records,
  do not retain them longer than necessary.
- Refresh consent at appropriate intervals; no fixed period mandated.

### 2.2 EDPB Cookie Banner Taskforce report (adopted 17 Jan 2023) – <https://www.edpb.europa.eu/our-work-tools/our-documents/other/report-work-undertaken-cookie-banner-taskforce_en>

(CNIL summary: <https://www.cnil.fr/en/edpb-adopts-final-report-outcome-cookie-banner-task-force>). Common
positions of 18 DPAs on noyb complaints. Not binding as such, but SAs use it:
- **Type A – no reject button on first layer**: vast majority of authorities consider the absence of a
  refuse/reject option on the layer that has an accept button an infringement.
- **Type B – pre-ticked boxes**: not valid consent.
- **Type C – reject via link embedded in text** / **Type D – deceptive link design**: reject must be visible, not hidden.
- **Type E/F – deceptive button colours/contrast**: no fixed standard, case-by-case; reject must not be made
  visually obscure.
- **Type G – legitimate interest** claimed for cookies requiring consent: not acceptable.
- **Type H – inaccurately classified "essential" cookies**: must be truly strictly necessary.
- **Type I – no withdrawal icon**: SAs expect an easily accessible way (e.g. floating icon or link on every page)
  to withdraw; a specific icon is not mandated.

### 2.3 CNIL (France) – guidelines + recommendation (17 Sep 2020, published 1 Oct 2020)

<https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/lignes-directrices-modificatives-et-recommandation>,
background: <https://www.cnil.fr/en/cookies-and-other-tracking-devices-cnil-publishes-new-guidelines>.
- Refusing must be **as easy as accepting**: "Tout refuser" next to "Tout accepter", same level, same format
  ([CNIL orders, Dec 2021](https://cnil.fr/en/refusing-cookies-should-be-easy-accepting-them-cnil-continues-its-action-and-issues-new-orders)).
- Closing the banner without choice = refusal (no tracking).
- Proof of consent required; CNIL recommends re-asking after ~**6 months** for a refusal / keeping consent for a
  limited time (13-month cookie lifetime is the CNIL reference for audience-measurement exemption).
- Large fines for unequal buttons (Google €150M, Facebook €60M in 2021; continued fines in 2025 per
  [easyRechtssicher](https://easyrechtssicher.de/blog/cookie-banner-abmahnung-2025)).

### 2.4 German DSK – "Orientierungshilfe der Aufsichtsbehörden für Anbieter:innen von digitalen Diensten" (OH Digitale Dienste), **Version 1.2, November 2024** – <https://www.datenschutzkonferenz-online.de/media/oh/OH_Digitale_Dienste.pdf>

Relevant margin numbers (Rn.), read directly from the PDF:
- **Rn. 44**: silence, pre-ticked boxes, inactivity are not consent.
- **Rn. 47–50**: "OK"-only banners invalid; an "Accept all" button next to a vague "Settings" button lacks an
  equivalent communicative effect → consent regularly invalid. Options must have **gleichwertiger Kommunikationseffekt**.
- **Rn. 52–53**: separate consent per purpose must be possible; if the first layer has an "accept" button,
  the first layer must already contain **concrete information on every purpose** (no "better experience" wording).
- **Rn. 61–62**: withdrawal as easy as consent; if given via website, must be possible via website without searching.
- **Rn. 118–120**: options must not be pre-activated; third-party services named individually; first layer
  should state purposes, profiling across sites, **processing outside the EEA**, and **number of recipients**.
- **Rn. 121–122**: **while the banner is shown, no consent-requiring scripts run and no content from third-party
  servers is loaded**; imprint and privacy policy must stay reachable.
- **Rn. 124–125**: reject on first layer required whenever users must interact with the banner to continue –
  which DSK says is "very often" the case with common designs.
- **Rn. 126**: withdrawal as easy as consent (Art. 7(3) sentence 4 GDPR).
- **Rn. 127–132**: nudging is unlawful when combined design elements undermine free choice; options must be
  recognisable at a glance on any screen size.
- **Rn. 114**: transfers to third countries need a valid transfer instrument (DPF / SCCs + TIA).

## 3. Case law

| Case | Holding | Source |
|---|---|---|
| **CJEU C-673/17 *Planet49*** (1 Oct 2019, Grand Chamber) | Pre-ticked checkbox is not valid consent; Art. 5(3) applies regardless of whether data is personal; user must be told cookie duration and whether third parties have access. | <https://curia.europa.eu/juris/liste.jsf?num=C-673/17> |
| **BGH I ZR 7/16 *Cookie-Einwilligung II*** (28 May 2020) | Implements Planet49 in Germany: pre-ticked consent for advertising/analytics cookies is invalid; active opt-in required. | [BGH press release](https://www.bundesgerichtshof.de/SharedDocs/Pressemitteilungen/DE/2020/2020067.html) |
| **LG Rostock 3 O 762/19** (15 Sep 2020) | Banner with all categories pre-selected and only "Cookies zulassen" highlighted → no valid consent. | [shopbetreiber-blog](https://shopbetreiber-blog.de/2020/11/27/lg-rostock-vorauswahl-von-tracking-cookies-im-cookie-banner-unzulaessig) |
| **LG München I 33 O 14776/19** (29 Nov 2022, focus.de) | Reject only on the second layer = more effort than accepting, no objective justification → consent not voluntary; first ruling on § 25 TTDSG. | [shopbetreiber-blog](https://shopbetreiber-blog.de/2023/01/03/lg-muenchen-cookie-banner-mit-ablehnen-button-erst-auf-zweiter-ebene-ist-unzulaessig), [MHL](https://mhl.de/de/wissen/cookie-banner-ablehn-button-auf-erster-ebene.php) |
| **OLG Köln 6 U 80/23** (19 Jan 2024, wetteronline.de; final) | Reject must be **equivalent** to accept; reject only on layer 2 invalid; an "X" labelled "Akzeptieren & Schließen" is not consent. | [Verbraucherzentrale NRW](https://www.verbraucherzentrale.nrw/urteile/olg-koeln-rechtswidriges-cookiebanner-auf-wetteronlinede-91476), [ra-plutte](https://www.ra-plutte.de/olg-koeln-cookie-banner-buttons-muessen-gleichwertig-sein/) |
| **VG Hannover 10 A 5385/22** (19 Mar 2025, NOZ) | Supervisory order upheld: missing "Alles ablehnen" on layer 1 unlawful; repeated banner display and "optimal experience" headline count as pressure; **Google Tag Manager itself needs consent**. | [Kanzlei Dr. Bahr](https://www.dr-bahr.com/news/datenschutzrecht/alles-ablehnen-option-bei-cookie-banner-pflicht-google-tag-manager-bedarf-einwilligung.html) |
| **OLG Frankfurt 6 U 81/23** (11 Dec 2025) | Third-party cookie setter liable under § 25 TDDDG; €100 non-material damages. BGH ruling (I ZR 5/26) due **17 Dec 2026**. | [Hessenrecht](https://www.rv.hessenrecht.hessen.de/bshe/document/LARE260000013) |
| **LG Berlin 16 O 420/19** (24 Aug 2023, vzbv v LinkedIn; not final) | Do-Not-Track signal can be an effective objection; telling users it has no effect is unlawful. | via [Veracly](https://veracly.app/blog/global-privacy-control-eu) |
| **CJEU C-311/18 *Schrems II*** (16 Jul 2020) | Privacy Shield invalidated; SCCs valid only with case-by-case assessment and supplementary measures. | <https://curia.europa.eu/juris/liste.jsf?num=C-311/18> |

## 4. Third-country transfers – EU-US Data Privacy Framework (DPF) status

- Commission adequacy decision of **10 July 2023** remains in force
  (<https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/eu-us-data-transfers_en>).
- General Court dismissed *Latombe v Commission* (T-553/23) on **3 Sep 2025** ([The Register](https://www.theregister.com/2025/09/03/eu_us_data_challenge/)).
- Appeal **C-703/25 P** lodged 31 Oct 2025, pending at the CJEU; no hearing/AG opinion announced as of mid-Nov 2026
  ([Captain Compliance](https://captaincompliance.com/education/eu-us-data-privacy-framework-litigation-status-2026/), [Digital Policy Alert](https://digitalpolicyalert.org/event/35459-latombe-filed-appeal-against-general-court-dismissal-of-challenge-to-european-unionunited-states-data-protection-framework-adequacy-decision-in-latombe-v-commission)).
  An appeal does not suspend the decision. noyb has signalled further challenges.
- **Design consequence**: do not *depend* on the DPF. Cloudflare, Inc. is a US company (DPF-certified, SCCs in its
  DPA) – so even EU-jurisdiction storage is a processor relationship with a US parent. We minimise what is
  stored (no IP, pseudonymous IDs) so that the remaining transfer risk is low; the operator must still sign Cloudflare's DPA
  and list Cloudflare in the privacy policy. Third-party tags (Google, Meta, YouTube) are blocked until consent and
  the banner must disclose processing outside the EEA (DSK Rn. 119).

## 5. Google Consent Mode v2

Source: <https://developers.google.com/tag-platform/security/guides/consent> (last updated 13 Oct 2026),
EU user consent policy: <https://support.google.com/google-ads/answer/10000067>.
- Four parameters: `ad_storage`, `analytics_storage`, `ad_user_data`, `ad_personalization` (the latter two added
  Nov 2023; required by Google for EEA traffic using ads/measurement features since March 2024).
  Optional: `functionality_storage`, `personalization_storage`, `security_storage`.
- `gtag('consent','default',{...})` must run **before** any Google tag loads; `wait_for_update` (ms) lets an async
  CMP update before tags fire; `gtag('consent','update',{...})` on every choice change, on the page where it occurs.
- Optional `ads_data_redaction` and `url_passthrough`.
- **June 15, 2026 change**: `ad_storage` became the single control over whether GA4 advertising data reaches Google
  Ads (Google Signals no longer a separate gate) ([Usercentrics](https://usercentrics.com/knowledge-hub/google-signals-consent-mode-changes-2026/), [Cookiebot](https://www.cookiebot.com/en/google-signals-ad-storage-consent-mode-june-2026/)).
- **Legal caveat**: *Advanced* Consent Mode lets Google tags load and send cookieless pings before consent. Under
  § 25 TDDDG / DSK Rn. 121 and VG Hannover (GTM needs consent), loading Google tags before consent is high-risk in
  Germany. gledach CMP therefore defaults to **Basic** mode: Google tags are type="text/plain" blocked until consent;
  Consent Mode signals are still set so that tags behave correctly when they do load.

## 6. Global Privacy Control (GPC) in the EU

Spec: <https://globalprivacycontrol.org/>. Status analysis: [Veracly, May 2026](https://veracly.app/blog/global-privacy-control-eu),
[ppc.land, May 2026](https://ppc.land/gpc-could-cut-eu-consent-banners-but-law-must-catch-up-first/).
- Not codified in EU law. Hook: **GDPR Art. 21(5)** (objection by automated means). No EDPB opinion endorses GPC.
- ePrivacy Regulation proposal (with its browser-setting Art. 10) withdrawn – OJ publication 6 Oct 2025.
- **Digital Omnibus** (COM(2025) 837, proposed 19 Nov 2025): Commission proposed Art. 88a (one-click refusal,
  6-month no-re-ask) and Art. 88b (mandatory browser signals). Council mandate of **21 Oct 2026** dropped 88b and moved
  the rules back into ePrivacy Art. 5(3) with a **4-month** no-re-ask after refusal; Parliament position pending
  (committee vote not before early 2027) ([Consentio](https://consentio.cz/en/blog/digital-omnibus-and-cookies-what-changes/)). Nothing applies yet.
- GPC is an **opt-out**; ePrivacy consent is **opt-in**. GPC can never be consent, and its absence is not consent.
- **Design consequence**: when `navigator.globalPrivacyControl === true`, gledach CMP pre-sets marketing (and other
  configurable "sale/share" categories) to denied, shows a visible notice in the banner, records `gpc: true` in the
  consent log, and does not let "Accept all" silently override it (the user must explicitly toggle marketing on in
  the preference center). Statistics/preferences are still asked normally.

## 7. Summary of hard requirements for the banner

1. Nothing requiring consent (scripts, iframes, pixels, third-party fonts, cookies, localStorage writes other than the
   consent record itself) before an affirmative choice. (Art. 5(3) ePD, § 25 TDDDG, DSK Rn. 121–122)
2. First layer: **Accept all** and **Reject all** with equivalent communicative effect, same size/colour/weight; plus
   "Settings". No "X = accept". (EDPB TF Type A/E/F, DSK Rn. 49–50, LG München I, OLG Köln, VG Hannover)
3. First layer names concrete purposes, number/names of recipients, processing outside EEA. (DSK Rn. 53, 119–120)
4. No pre-ticked boxes; granular categories. (Planet49, BGH, LG Rostock, EDPB TF Type B)
5. Imprint/privacy links reachable; no consent wall by default. (DSK Rn. 121, EDPB 05/2020 para. 39–41)
6. Withdrawal as easy as consent: persistent re-open control on every page. (Art. 7(3), DSK Rn. 61–62, 126, EDPB TF Type I)
7. Proof of consent with minimal data. (Art. 7(1), Art. 5(1)(c) GDPR)
8. Re-ask when purposes/policy change; limit consent lifetime (default 12 months; refusal re-ask no sooner than 6 months).
9. No legitimate-interest toggles for things that need consent. (EDPB TF Type G)
10. Strictly necessary is narrow and correctly classified. (EDPB TF Type H, DSK)

## Watch list

- BGH I ZR 5/26 judgment, 17 Dec 2026 (third-party cookie liability).
- CJEU C-703/25 P (*Latombe*) – DPF validity.
- Digital Omnibus trilogue (re-ask cooldown 4 vs 6 months, audience-measurement exemption, browser signals).
- DSK OH Digitale Dienste updates (currently v1.2, Nov 2024).
- Google Consent Mode changes.
