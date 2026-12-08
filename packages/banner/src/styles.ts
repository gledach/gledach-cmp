import type { CmpConfig } from "./types";

// Theme values come from (validated) config, but are injected into CSS → whitelist again client-side.
const COLOR = /^(#[\da-f]{3,8}|rgba?\([\d\s.,]+\))$/i;
const ok = (v: string | undefined, re: RegExp, d: string) => (v && re.test(v) ? v : d);

export function css(theme: CmpConfig["theme"] = {}): string {
  const v = {
    primary: ok(theme.primary, COLOR, "#1f3a5f"),
    primaryText: ok(theme.primaryText, COLOR, "#ffffff"),
    bg: ok(theme.background, COLOR, "#ffffff"),
    text: ok(theme.text, COLOR, "#1a1a1a"),
    radius: ok(theme.radius, /^\d{1,2}(px|rem|em)$/, "10px"),
    font: ok(theme.font, /^[\w\s,'"-]{1,120}$/, "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif"),
  };
  return `:host{all:initial;--p:${v.primary};--pt:${v.primaryText};--bg:${v.bg};--t:${v.text};--r:${v.radius};font-family:${v.font};color:var(--t)}
*{box-sizing:border-box}
.wrap{position:fixed;inset:0;z-index:2147483646;display:flex;align-items:flex-end;justify-content:center;padding:16px;background:rgba(0,0,0,.35)}
.wrap[hidden],[hidden]{display:none!important}
.dlg{background:var(--bg);color:var(--t);width:100%;max-width:640px;max-height:calc(100vh - 32px);overflow:auto;border-radius:var(--r);box-shadow:0 10px 40px rgba(0,0,0,.3);padding:22px;font-size:15px;line-height:1.5;animation:in .18s ease-out}
@keyframes in{from{transform:translateY(12px);opacity:0}to{transform:none;opacity:1}}
@media (prefers-reduced-motion:reduce){.dlg{animation:none}*{transition:none!important}}
h2{font-size:19px;margin:0 0 8px;line-height:1.3}
p{margin:0 0 10px}
ul.purposes{margin:0 0 10px;padding-left:20px}
.note{font-size:13.5px;opacity:.9}
.gpc{border-left:4px solid var(--p);padding:6px 10px;background:rgba(0,0,0,.04);font-size:13.5px}
.btns{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
.btn{flex:1 1 160px;min-height:44px;font:inherit;font-weight:600;padding:10px 16px;border-radius:8px;border:2px solid var(--p);background:var(--p);color:var(--pt);cursor:pointer}
.btn:hover{filter:brightness(1.1)}
button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #ffbf47;outline-offset:2px}
.links{margin-top:12px;font-size:13.5px;display:flex;gap:16px}
a{color:inherit;text-decoration:underline}
.cat{border-top:1px solid rgba(0,0,0,.12);padding:12px 0}
.row{display:flex;align-items:center;justify-content:space-between;gap:12px}
.row label{font-weight:600;cursor:pointer}
.sw{appearance:none;-webkit-appearance:none;width:46px;height:26px;border-radius:13px;background:#8a8a8a;position:relative;cursor:pointer;flex:none;margin:0}
.sw::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:left .15s}
.sw:checked{background:var(--p)}.sw:checked::after{left:23px}
.sw:disabled{opacity:.6;cursor:not-allowed}
.svc{font-size:13.5px;margin:6px 0 0;padding-left:18px}
.fab{position:fixed;left:16px;bottom:16px;z-index:2147483645;width:48px;height:48px;border-radius:50%;border:2px solid var(--pt);background:var(--p);color:var(--pt);cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;padding:0}
.fab svg{width:24px;height:24px}
@media (max-width:480px){.dlg{padding:16px}.btn{flex-basis:100%}}`;
}
