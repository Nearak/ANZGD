// Candle extremes prove a touch, not the order of ticks within the candle.
function tradeStep(rule, prior, bar) {
  const {open, high, low, close} = bar;
  if (![open, high, low, close].every(v => Number.isFinite(v) && v > 0) ||
      high < Math.max(open, close, low) || low > Math.min(open, close)) return "missing";
  const above = rule.trigger === "at_or_above";
  const atOpen = above ? open >= rule.entry : open <= rule.entry;
  if (prior !== "open" && !(above ? high >= rule.entry : low <= rule.entry)) return "pending";
  const long = rule.side === "buy";
  const target = long ? high >= rule.target : low <= rule.target;
  const stop = long ? low <= rule.stop : high >= rule.stop;
  if (prior === "open" || atOpen) {
    if (long ? open >= rule.target : open <= rule.target) return "target";
    if (long ? open <= rule.stop : open >= rule.stop) return "stop";
    return target && stop ? "ambiguous" : target ? "target" : stop ? "stop" : "open";
  }
  if (target && stop) return "ambiguous";
  if (!target && !stop) return "open";
  if (target && (above === long || (long ? close >= rule.target : close <= rule.target))) return "target";
  if (stop && (above !== long || (long ? close <= rule.stop : close >= rule.stop))) return "stop";
  return "ambiguous";
}
