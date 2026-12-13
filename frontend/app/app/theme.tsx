"use client";

import { useEffect, useState } from "react";

const themes = [
  ["aurora", "Aurora"], ["arctic", "Arctic"], ["eclipse", "Eclipse"], ["terminal", "Terminal"],
] as const;
type Theme = typeof themes[number][0];
const key = "depot-workspace-theme";

function isTheme(value: string | null): value is Theme {
  return themes.some(([id]) => value === id);
}

export function useWorkspaceTheme() {
  const [theme, setTheme] = useState<Theme>("aurora");
  useEffect(() => {
    const query = new URLSearchParams(window.location.search).get("theme");
    const preference = window.localStorage.getItem(key);
    setTheme(isTheme(query) ? query : isTheme(preference) ? preference : "aurora");
  }, []);
  return [theme, function change(next: Theme) {
    setTheme(next);
    window.localStorage.setItem(key, next);
    const url = new URL(window.location.href);
    url.searchParams.delete("theme");
    window.history.replaceState(null, "", url);
  }] as const;
}

export function ThemePicker({ theme, change }: { theme: Theme; change: (theme: Theme) => void }) {
  return <select className="theme-picker" aria-label="Workspace theme" value={theme}
    onChange={event => { if (isTheme(event.target.value)) change(event.target.value); }}>
    {themes.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
  </select>;
}
