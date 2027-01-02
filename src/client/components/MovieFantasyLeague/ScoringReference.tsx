import { Fragment, useMemo, useState } from "react";
import { MFLScoringMetric } from "../../types";
import { useMflScoringMetrics } from "../../hooks/useMflData";

const groupScoringMetrics = (
  metrics: MFLScoringMetric[]
): Record<string, MFLScoringMetric[]> => {
  return metrics.reduce((acc: Record<string, MFLScoringMetric[]>, metric) => {
    const metricName = metric.metricName;
    (acc[metricName] ??= []).push(metric);
    return acc;
  }, {});
};

/** Keeps only the checked conditions, dropping groups left empty; none checked keeps all. */
const applyFilters = (
  metrics: Record<string, MFLScoringMetric[]>,
  nominationsOnly: boolean,
  winsOnly: boolean
): Record<string, MFLScoringMetric[]> => {
  const allowed = [
    ...(nominationsOnly ? ["nomination"] : []),
    ...(winsOnly ? ["win"] : []),
  ];
  if (allowed.length === 0) return metrics;

  return Object.fromEntries(
    Object.entries(metrics)
      .map(([metricName, group]) => [
        metricName,
        group.filter((metric) => allowed.includes(metric.scoringCondition)),
      ] as const)
      .filter(([, group]) => group.length > 0)
  );
};

const ScoringReference = () => {
  const { scoringMetrics: rawMetrics } = useMflScoringMetrics();
  const [showNominationsOnly, setShowNominationsOnly] = useState(false);
  const [showWinsOnly, setShowWinsOnly] = useState(false);

  const allScoringMetrics = useMemo(
    () => groupScoringMetrics(rawMetrics),
    [rawMetrics],
  );

  const scoringMetrics = applyFilters(
    allScoringMetrics,
    showNominationsOnly,
    showWinsOnly,
  );

  const formatMetricName = (metricName: string) => {
    return metricName.toLowerCase().replace(/ /g, "-");
  };

  const handleMetricSelect = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const metricName = event.target.value;
    if (metricName) {
      const elementId = formatMetricName(metricName);
      // Use native browser hash navigation which respects user preferences
      window.location.hash = elementId;
    }
  };

  return (
    <div className="max-w-7xl mx-auto">
      <h1 className="text-center type-h1">Scoring Reference</h1>
      <div className="flex flex-col justify-center items-center mx-auto my-8">
        <label htmlFor="lstMetric" className="mr-8">
          Jump to a specific metric:
        </label>
        <select
          id="lstMetric"
          name="lstMetric"
          className="input-field w-fit"
          onChange={handleMetricSelect}
          defaultValue=""
        >
          <option value="" disabled>
            Select a metric...
          </option>
          {Object.entries(scoringMetrics).map(([metricName, metrics]) => {
            return (
              <option key={metricName} value={formatMetricName(metricName)}>
                {metricName}
              </option>
            );
          })}
        </select>
      </div>
      <div className="flex justify-center">
        <div className="flex items-center mx-4 pr-4 ps-4 bg-neutral-primary-soft border border-default rounded-lg  shadow-2xs">
          <input
            id="bordered-checkbox-1"
            type="checkbox"
            value="nominations"
            name="bordered-checkbox"
            checked={showNominationsOnly}
            className="w-4 h-4 rounded-xs border border-letterboxd-border-light bg-letterboxd-bg-secondary"
            onChange={(e) => setShowNominationsOnly(e.target.checked)}
          />
          <label
            htmlFor="bordered-checkbox-1"
            className="select-none w-full py-4 ms-2 type-body-strong text-heading"
          >
            Show nominations only
          </label>
        </div>
        <div className="flex items-center mx-4 pr-4 ps-4 bg-neutral-primary-soft border border-default rounded-lg  shadow-2xs">
          <input
            id="bordered-checkbox-2"
            type="checkbox"
            value="wins"
            name="bordered-checkbox"
            checked={showWinsOnly}
            className="w-4 h-4 rounded-xs border border-letterboxd-border-light bg-letterboxd-bg-secondary"
            onChange={(e) => setShowWinsOnly(e.target.checked)}
          />
          <label
            htmlFor="bordered-checkbox-2"
            className="select-none w-full py-4 ms-2 type-body-strong text-heading"
          >
            Show wins only
          </label>
        </div>
      </div>
      <table className="table-auto mt-10 mx-auto">
        <thead>
          <tr>
            <th className="text-left">Scoring Metric</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(scoringMetrics).map(
            ([metricName, metrics]: [string, MFLScoringMetric[]]) => {
              const categories = metrics.map((metric) => {
                const categoryName =
                  metric.scoringCondition === "nomination" ||
                  metric.scoringCondition === "win" ||
                  metric.metricName === "metascore"
                    ? `${metric.category} (${metric.scoringCondition})`
                    : metric.category;
                return (
                  <tr key={metric.metricId} className="last:pt-20">
                    <td className="px-4 py-1">{categoryName}</td>
                    <td className="text-right">{metric.pointValue}</td>
                  </tr>
                );
              });

              return (
                <Fragment key={metricName}>
                  <tr
                    id={formatMetricName(metricName)}
                    className="bg-letterboxd-bg-tertiary type-h2 scroll-mt-20"
                  >
                    <td colSpan={2} className="py-4 px-2">
                      {metricName}
                    </td>
                  </tr>
                  {categories}
                </Fragment>
              );
            }
          )}
        </tbody>
      </table>
    </div>
  );
};

export default ScoringReference;
