// يدير الحد اليومي لعدد التحليلات المسموحة لكل مستخدم — لحماية حصة Gemini/gold-api المجانية
// من الاستهلاك الزائد. الحد الافتراضي قابل للتعديل من لوحة التحكم (app_settings)، وكل مستخدم
// ممكن يكون عنده حد مخصص (daily_limit_override) يتجاوز الافتراضي.

const DEFAULT_LIMIT_FALLBACK = 5; // لو ما في أي إعداد محفوظ إطلاقاً

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function nextResetAt() {
  const now = new Date();
  return new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1
  )).toISOString();
}

async function sbFetch(path, opts = {}) {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return fetch(`${SUPABASE_URL}${path}`, {
    ...opts,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
}

export async function getDefaultDailyLimit() {
  try {
    const r = await sbFetch(`/rest/v1/app_settings?key=eq.default_daily_limit&select=value`);
    if (!r.ok) return DEFAULT_LIMIT_FALLBACK;
    const rows = await r.json();
    const v = rows?.[0]?.value;
    const n = typeof v === "object" ? v?.limit : v;
    return typeof n === "number" && n > 0 ? n : DEFAULT_LIMIT_FALLBACK;
  } catch (e) {
    return DEFAULT_LIMIT_FALLBACK;
  }
}

async function getUserOverride(userId) {
  const r = await sbFetch(`/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=daily_limit_override`);
  if (!r.ok) {
    throw new Error(`تعذر قراءة حد المستخدم (${r.status}).`);
  }
  const rows = await r.json();
  const n = rows?.[0]?.daily_limit_override;
  return typeof n === "number" && n > 0 ? n : null;
}

async function getTodayUsage(userId) {
  const r = await sbFetch(`/rest/v1/usage_daily?user_id=eq.${encodeURIComponent(userId)}&day=eq.${todayStr()}&select=count`);
  if (!r.ok) {
    throw new Error(`تعذر قراءة الاستخدام اليومي (${r.status}).`);
  }
  const rows = await r.json();
  return rows?.[0]?.count || 0;
}

async function incrementUsage(userId, currentCount) {
  const r = await sbFetch(`/rest/v1/usage_daily?on_conflict=user_id,day`, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ user_id: userId, day: todayStr(), count: currentCount + 1 }),
  });

  if (!r.ok) {
    const message = await r.text().catch(() => "");
    throw new Error(`تعذر حجز التحليل (${r.status})${message ? `: ${message}` : ""}`);
  }
}

/** يرجع الاستهلاك الحالي بدون احتساب تحليل جديد. */
export async function getUsageStatus(userId) {
  const [defaultLimit, override, used] = await Promise.all([
    getDefaultDailyLimit(),
    getUserOverride(userId),
    getTodayUsage(userId),
  ]);
  const limit = override ?? defaultLimit;

  return {
    allowed: used < limit,
    used,
    limit,
    resetsAt: nextResetAt(),
  };
}

/**
 * يعيد حجزاً واحداً عند فشل التحليل قبل إنتاج نتيجة صالحة، حتى لا يخسر المستخدم
 * محاولة بسبب عطل مؤقت في Gemini أو في أحد مزودي البيانات.
 */
export async function releaseUsage(userId) {
  const used = await getTodayUsage(userId);
  const nextCount = Math.max(0, used - 1);

  const r = await sbFetch(
    `/rest/v1/usage_daily?user_id=eq.${encodeURIComponent(userId)}&day=eq.${todayStr()}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ count: nextCount }),
    }
  );

  if (!r.ok) {
    const message = await r.text().catch(() => "");
    throw new Error(`تعذر إعادة المحاولة (${r.status})${message ? `: ${message}` : ""}`);
  }

  return { used: nextCount, resetsAt: nextResetAt() };
}

/**
 * يتحقق من الحد اليومي، وإذا لسا ما وصله يسجل استخدام جديد فوراً (عشان يمنع تسابق طلبات متزامنة).
 * يرجع: { allowed, used, limit }
 */
export async function checkAndIncrementUsage(userId) {
  const status = await getUsageStatus(userId);
  const { used, limit } = status;

  if (used >= limit) {
    return status;
  }

  await incrementUsage(userId, used);
  return { ...status, allowed: true, used: used + 1 };
}
