import { readReports } from "../../../lib/reporting";
import { apiError } from "../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    return Response.json(await readReports(new URL(request.url).searchParams.get("market")));
  } catch (error) {
    return apiError(error, 503);
  }
}
