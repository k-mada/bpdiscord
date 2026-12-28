import { MONTHS, barWidth, num } from "./kit";
import { vars } from "./parts";

/** Logs per month as columns; a column takes keyboard focus to show its count, as hover does. */
export function MonthColumns({ months, top }: { months: number[]; top: number }) {
  const max = Math.max(...months);
  return (
    <ol className="cols" aria-label="Logs per month">
      {months.map((v, i) => {
        const name = MONTHS[i]!;
        return (
          <li key={name} className={i === top ? "top" : undefined} style={vars({ "--i": i, "--h": barWidth(v, max) })} tabIndex={0}>
            <span className="sr-only">
              {name}: {num(v)} logs
            </span>
            <span className="area">
              <span className="v" aria-hidden="true">
                {num(v)}
              </span>
              <span className="b" />
            </span>
            <span className="m" aria-hidden="true" data-s={name[0]}>
              {name.slice(0, 3)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
