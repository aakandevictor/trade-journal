import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
};

const unavailable = () => json({ error: "not_available" }, 404);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function periodBounds(share: Record<string, unknown>): { start: string; end: string } | null | undefined {
  if (share.period_type === "month" && typeof share.period_month === "string") {
    const [yearText, monthText] = share.period_month.split("-");
    const year = Number(yearText);
    const month = Number(monthText);
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    return {
      start: `${yearText}-${monthText}-01`,
      end: `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`,
    };
  }

  if (
    share.period_type === "quarter" &&
    typeof share.period_year === "number" &&
    typeof share.period_quarter === "number"
  ) {
    const firstMonth = (share.period_quarter - 1) * 3 + 1;
    const nextMonth = firstMonth + 3;
    const endYear = nextMonth > 12 ? share.period_year + 1 : share.period_year;
    const endMonth = nextMonth > 12 ? nextMonth - 12 : nextMonth;
    return {
      start: `${share.period_year}-${String(firstMonth).padStart(2, "0")}-01`,
      end: `${endYear}-${String(endMonth).padStart(2, "0")}-01`,
    };
  }

  return share.period_type === "all" ? null : undefined;
}

async function signPath(
  client: SupabaseClient,
  path: unknown,
  ownerId: string,
  tradeId: string,
  slot: "before" | "after",
): Promise<string | null> {
  if (typeof path !== "string" || !path) return null;
  const expectedPath = `${ownerId}/${tradeId}-${slot}.jpg`;
  if (path !== expectedPath) {
    throw new Error("Shared screenshot path does not match its trade.");
  }
  const { data, error } = await client.storage.from("shots").createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error("Could not sign shared screenshot.");
  return data.signedUrl;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return unavailable();
  }
  if (!isRecord(body) || typeof body.token !== "string" || !/^[0-9a-f]{64}$/.test(body.token)) {
    return unavailable();
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("TRADE_SHARE_SERVICE_KEY");
  if (!supabaseUrl || !serviceKey) {
    console.error("view-share is missing server environment configuration.");
    return json({ error: "share_service_unavailable" }, 500);
  }

  try {
    const client = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: share, error: shareError } = await client
      .from("share_links")
      .select("owner_id,period_type,period_month,period_year,period_quarter,include_results,include_screenshots,include_notes,expires_at,revoked")
      .eq("token", body.token)
      .maybeSingle();

    if (shareError) throw shareError;
    if (!share || share.revoked) return unavailable();
    if (share.expires_at && Date.parse(share.expires_at) <= Date.now()) return unavailable();

    const columns = ["id", "date", "created_at", "direction", "market_condition"];
    if (share.include_results) columns.push("status", "r");
    if (share.include_screenshots) columns.push("before_path", "after_path");
    if (share.include_notes) columns.push("note");
    const bounds = periodBounds(share);
    if (bounds === undefined) return unavailable();

    const allTrades: Record<string, unknown>[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      let query = client
        .from("trades")
        .select(columns.join(","))
        .eq("user_id", share.owner_id);
      if (bounds) query = query.gte("date", bounds.start).lt("date", bounds.end);

      const { data, error } = await query
        .order("date", { ascending: true })
        .order("created_at", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      const page = (data || []) as Record<string, unknown>[];
      allTrades.push(...page);
      if (page.length < pageSize) break;
    }

    const trades = await Promise.all(allTrades.map(async trade => {
      if (typeof trade.id !== "string") {
        throw new Error("Shared trade is missing its identifier.");
      }
      const tradeId = trade.id;
      const safeTrade: Record<string, unknown> = {
        id: tradeId,
        date: trade.date,
        created_at: trade.created_at,
        direction: trade.direction,
        market_condition: trade.market_condition,
      };
      if (share.include_results) {
        safeTrade.status = trade.status;
        safeTrade.r = trade.r;
      }
      if (share.include_notes) safeTrade.note = trade.note;
      if (share.include_screenshots) {
        const [beforeUrl, afterUrl] = await Promise.all([
          signPath(client, trade.before_path, share.owner_id, tradeId, "before"),
          signPath(client, trade.after_path, share.owner_id, tradeId, "after"),
        ]);
        safeTrade.before_url = beforeUrl;
        safeTrade.after_url = afterUrl;
      }
      return safeTrade;
    }));

    return json({
      period: {
        type: share.period_type,
        month: share.period_month,
        year: share.period_year,
        quarter: share.period_quarter,
      },
      permissions: {
        results: share.include_results,
        screenshots: share.include_screenshots,
        notes: share.include_notes,
      },
      trades,
    });
  } catch (error) {
    console.error("view-share request failed.", error);
    return json({ error: "share_service_unavailable" }, 500);
  }
});
