import { useEffect, useState } from "preact/hooks";

export const go = (path: string) => {
  location.hash = "#" + path;
};

export function useRoute(): string[] {
  const read = () => (location.hash.replace(/^#/, "") || "/").split("/").filter(Boolean).map(decodeURIComponent);
  const [r, setR] = useState(read);
  useEffect(() => {
    const on = () => setR(read());
    addEventListener("hashchange", on);
    // The hash may have changed between the first render and this effect
    // (e.g. a link opened while the app was still loading): re-read it once.
    on();
    return () => removeEventListener("hashchange", on);
  }, []);
  return r;
}
