import { readMarketHistories, readReports } from "../../../lib/reporting";
import { apiError } from "../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    return Response.json(params.get("all") === "true" ? await readMarketHistories() : await readReports(params.get("market")));
  } catch (error) {
    return apiError(error, 503);
  }
}
