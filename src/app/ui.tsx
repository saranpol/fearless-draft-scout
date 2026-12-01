// Small presentational building blocks.

import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { iconUrl, onDDragon } from './ddragon.ts';
import type { Rate } from '../core/stats.ts';
import type { Role } from '../core/types.ts';

export function Card(props: { title: string; sub?: ComponentChildren; children: ComponentChildren; class?: string; help?: string }) {
  return (
    <section class={`card ${props.class ?? ''}`}>
      <header class="card-h">
        <h3 title={props.help}>{props.title}{props.help && <span class="help" aria-label={props.help}>?</span>}</h3>
        {props.sub && <div class="card-sub">{props.sub}</div>}
      </header>
      {props.children}
    </section>
  );
}

function useDDragonTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => onDDragon(() => setTick((t) => t + 1)), []);
  return tick;
}

export function Champ({ name, size = 22, label = true, dim = false }: { name: string; size?: number; label?: boolean; dim?: boolean }) {
  useDDragonTick();
  const url = iconUrl(name);
  const initials = name.replace(/[^A-Za-z ]/g, '').split(' ').map((w) => w[0]).join('').slice(0, 2);
  return (
    <span class={`champ ${dim ? 'dim' : ''}`} title={name}>
      {url
        ? <img src={url} width={size} height={size} alt="" loading="lazy" />
        : <span class="champ-fallback" style={{ width: size, height: size, fontSize: size * 0.42 }}>{initials}</span>}
      {label && <span class="champ-name">{name}</span>}
    </span>
  );
}

export function pct(x: number, d = 0): string {
  return `${(x * 100).toFixed(d)}%`;
}

/** k/n with a Wilson interval on hover. */
export function RateText({ r, showPct = true }: { r: Rate; showPct?: boolean }) {
  if (!r.n) return <span class="muted">–</span>;
  return (
    <span class="rate" title={`${r.k} of ${r.n}. 95% interval ${pct(r.lo)}–${pct(r.hi)}`}>
      {showPct && <b>{pct(r.rate)}</b>} <span class="muted">{r.k}/{r.n}</span>
    </span>
  );
}

export function Bar({ value, max = 1, tone = 'accent', lo, hi }: { value: number; max?: number; tone?: 'accent' | 'win' | 'loss' | 'warn' | 'muted'; lo?: number; hi?: number }) {
  const w = Math.max(0, Math.min(1, value / max)) * 100;
  return (
    <span class="bar">
      <span class={`bar-fill ${tone}`} style={{ width: `${w}%` }} />
      {lo !== undefined && hi !== undefined && <span class="bar-ci" style={{ left: `${(lo / max) * 100}%`, width: `${((hi - lo) / max) * 100}%` }} />}
    </span>
  );
}

export function SampleTag({ n }: { n: number }) {
  const label = n >= 15 ? 'solid' : n >= 6 ? 'moderate' : 'thin';
  return <span class={`tag tag-${label}`} title={`Sample size: ${n} games`}>n={n} · {label}</span>;
}

export const ROLE_LABEL: Record<Role, string> = { TOP: 'Top', JNG: 'Jungle', MID: 'Mid', BOT: 'Bot', SUP: 'Support' };

export function RoleBadge({ role }: { role: Role | null | undefined }) {
  if (!role) return null;
  return <span class={`role role-${role}`}>{role}</span>;
}

export function Empty({ children }: { children: ComponentChildren }) {
  return <p class="empty">{children}</p>;
}

/** Inline sparkline of a 0..1 series with a 50% guide. */
export function Spark({ values, width = 260, height = 56 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return <svg width={width} height={height} />;
  const x = (i: number) => (i / (values.length - 1)) * (width - 8) + 4;
  const y = (v: number) => height - 4 - v * (height - 8);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg width={width} height={height} class="spark" role="img" aria-label="Win likelihood through the draft">
      <line x1="4" x2={width - 4} y1={y(0.5)} y2={y(0.5)} class="spark-mid" />
      <path d={d} class="spark-line" />
      {values.map((v, i) => <circle cx={x(i)} cy={y(v)} r={i === values.length - 1 ? 3.5 : 1.8} class="spark-dot" />)}
    </svg>
  );
}
