/** The chart shows cumulative counts. The adjacent comparison describes additions. */
export function formatStatsCardSparklineDescription(
  metricLabel: string,
  sparklineValues: number[],
): string {
  return 'Recent ' + sparklineValues.length + '-day trend for ' + metricLabel
    + ', cumulative records by day ' + sparklineValues.join(', ') + '.';
}
