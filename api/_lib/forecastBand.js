// Each origin sees only its preceding 56 daily observations plus its reference price.
export function forecastBand(series) {
  const horizon = 7;
  const window = 56;
  if (series.length <= window || !series.every(p => Number.isFinite(p) && p > 0)) return null;

  function bandAt(origin) {
    const moves = [];
    for (let end = origin - window + horizon; end <= origin; end++) {
      moves.push(Math.abs(Math.log(series[end] / series[end - horizon])));
    }
    moves.sort((a, b) => a - b);
    const width = moves[Math.ceil(0.8 * moves.length) - 1];
    return { lower: series[origin] * Math.exp(-width), upper: series[origin] * Math.exp(width) };
  }

  const last = series.length - 1;
  let tested = 0;
  let covered = 0;
  let naiveError = 0;
  let driftError = 0;
  const driftAt = origin => series[origin] + horizon * (series[origin] - series[origin - window]) / window;
  for (let origin = last - horizon; origin >= window; origin -= horizon) {
    const { lower, upper } = bandAt(origin);
    const observed = series[origin + horizon];
    tested++;
    naiveError += Math.abs(observed - series[origin]);
    driftError += Math.abs(observed - driftAt(origin));
    if (observed >= lower && observed <= upper) covered++;
  }
  return { ...bandAt(last), reference: series[last], covered, tested,
    benchmark: tested ? { naiveMAE: naiveError/tested, driftMAE: driftError/tested,
      driftProjection: driftAt(last), horizonObservations: horizon } : null };
}
