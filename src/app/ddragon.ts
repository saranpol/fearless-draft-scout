// Champion portraits from Riot's public Data Dragon CDN (Riot "Legal Jibber Jabber"
// fan-project terms; notice in the footer and README). Only public champion
// metadata is fetched; nothing about the user or their data is sent.

const KEY = 'fds-ddragon-v2';

export interface DDragon {
  version: string;
  /** display name -> Data Dragon id, e.g. "Wukong" -> "MonkeyKing" */
  ids: Record<string, string>;
  names: string[];
}

let current: DDragon | null = null;
const listeners = new Set<() => void>();

export function norm(name: string): string {
  return name.toLowerCase().replace(/[^a-z]/g, '');
}

export function onDDragon(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function ddragon(): DDragon | null {
  return current;
}

export async function loadDDragon(): Promise<void> {
  try {
    const cached = localStorage.getItem(KEY);
    if (cached) {
      const c = JSON.parse(cached) as DDragon & { at: number };
      if (Date.now() - c.at < 7 * 86_400_000) { current = c; listeners.forEach((f) => f()); return; }
    }
    const versions = (await (await fetch('https://ddragon.leagueoflegends.com/api/versions.json')).json()) as string[];
    const version = versions[0];
    const champs = (await (await fetch(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`)).json()) as { data: Record<string, { id: string; name: string }> };
    const ids: Record<string, string> = {};
    for (const c of Object.values(champs.data)) { ids[norm(c.name)] = c.id; ids[norm(c.id)] = c.id; }
    current = { version, ids, names: Object.values(champs.data).map((c) => c.name) };
    localStorage.setItem(KEY, JSON.stringify({ ...current, at: Date.now() }));
    listeners.forEach((f) => f());
  } catch {
    // Offline or blocked: the UI falls back to initials.
  }
}

export function iconUrl(name: string): string | null {
  if (!current) return null;
  const id = current.ids[norm(name)];
  return id ? `https://ddragon.leagueoflegends.com/cdn/${current.version}/img/champion/${id}.png` : null;
}

/** Every current champion name (to offer champions never played in the data). */
export function ddragonNames(): string[] {
  return current?.names ?? [];
}

export const RIOT_NOTICE =
  "Fearless Draft Scout isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.";
