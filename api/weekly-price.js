import { verifyActiveUser } from "./_lib/auth.js";
export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).end();
  const auth = await verifyActiveUser(req);
  if (!auth.ok) return res.status(auth.status).json({error:auth.error});
  if (req.query.from !== undefined) {
    const from = Number(req.query.from), to = Number(req.query.to);
    if (![from,to].every(Number.isSafeInteger) || from <= 0 || to <= from || to-from > 7*86400 || to > Date.now()/1000) return res.status(400).end();
    try {
      const response = await fetch("https://api.gold-api.com/ohlc/XAU?startTimestamp="+from+"&endTimestamp="+to,
        {headers:{"x-api-key":process.env.GOLD_API_KEY},signal:AbortSignal.timeout(8000)});
      if (!response.ok) return res.status(503).json({error:"provider"});
      const {open,high,low,close,startTimestamp,endTimestamp} = await response.json();
      if (Number(startTimestamp)!==from || Number(endTimestamp)!==to) return res.status(503).json({error:"range"});
      return res.json({open,high,low,close});
    } catch { return res.status(503).json({error:"provider"}); }
  }
  const day = req.query.day;
  const start = Date.parse(day + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(start) ||
      new Date(start).toISOString().slice(0,10) !== day || start + 86400000 > Date.now()) return res.status(400).end();
  try {
    const params = new URLSearchParams({symbol:"XAU", groupBy:"day", aggregation:"avg", orderBy:"asc",
      startTimestamp:String(start/1000), endTimestamp:String(start/1000+86399)});
    const response = await fetch("https://api.gold-api.com/history?" + params, {
      headers:{"x-api-key":process.env.GOLD_API_KEY}, signal:AbortSignal.timeout(8000)
    });
    if (!response.ok) return res.status(503).json({error:"provider"});
    const rows = await response.json();
    const price = Array.isArray(rows) && rows.length === 1 ? Number(rows[0].avg_price) : null;
    return res.json({day, price:Number.isFinite(price) && price > 0 ? price : null});
  } catch { return res.status(503).json({error:"provider"}); }
}
