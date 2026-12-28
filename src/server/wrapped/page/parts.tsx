import type { CSSProperties, ReactNode } from "react";

import type { FilmRef } from "../../../shared/wrapped";
import { IMG, STAR, STAR_VALUES, starLabel } from "./kit";

/** Inline CSS custom properties, which `CSSProperties` does not type. */
export const vars = (v: Record<`--${string}`, string | number> & CSSProperties): CSSProperties => v as CSSProperties;

export function Heading({ kicker, children }: { kicker?: string; children: ReactNode }) {
  return (
    <h2 className="disp heading">
      {kicker && <span className="kicker">{kicker}</span>}
      {children}
    </h2>
  );
}

const IMAGE_SIZES = { w154: [154, 231], w185: [185, 278], w342: [342, 513], w500: [500, 750], h632: [421, 632] } as const;
type ImageSize = keyof typeof IMAGE_SIZES;

export function Img({ src, size, className }: { src: string | null; size: ImageSize; className: string }) {
  if (!src) return <span className={`${className} noimg`} aria-hidden="true" />;
  const [w, h] = IMAGE_SIZES[size];
  return <img className={className} src={`${IMG}${size}${src}`} alt="" width={w} height={h} loading="lazy" decoding="async" />;
}

export function Poster({ film, size, className = "poster" }: { film: FilmRef; size: Exclude<ImageSize, "h632">; className?: string }) {
  return <Img src={film.poster} size={size} className={className} />;
}

/** A big number the page script counts up to, then its caption. */
export function BigCount({ to, children }: { to: number; children: ReactNode }) {
  return (
    <>
      <span className="disp big count" data-to={to} />
      <span>{children}</span>
    </>
  );
}

/** One dot per member rating in star columns; members between the two camps are hollow. */
export function Dots({ ratings, size, low, high }: { ratings: number[]; size: "lg" | "sm"; low: number; high: number }) {
  const counts = STAR_VALUES.map((v) => ratings.filter((r) => r === v).length);
  const starts = counts.map((_, i) => counts.slice(0, i).reduce((a, b) => a + b, 0));
  const desc = STAR_VALUES.flatMap((v, i) => (counts[i] ? [`${counts[i]} at ${starLabel(v)}`] : [])).join(", ");
  return (
    <div className={`dots ${size}`} role="img" aria-label={`Ratings: ${desc}`}>
      {STAR_VALUES.map((v, i) => (
        <span key={v} className="c">
          {Array.from({ length: counts[i]! }, (_, j) => (
            <i key={j} className={v > low && v < high ? "mid" : undefined} style={vars({ "--d": starts[i]! + j })} />
          ))}
        </span>
      ))}
    </div>
  );
}

export function StarRow({ value, k }: { value: number; k: number }) {
  return (
    <li style={vars({ "--k": k })}>
      <span className="sr-only">{starLabel(value)} stars</span>
      <span className="srow" aria-hidden="true">
        {Array.from({ length: 5 }, (_, s) => (
          <svg key={s} viewBox="0 0 24 24">
            <path className="o" d={STAR} />
            {value >= s + 1 ? <path d={STAR} /> : value > s ? <path d={STAR} clipPath="url(#hhalf)" /> : null}
          </svg>
        ))}
      </span>
    </li>
  );
}
