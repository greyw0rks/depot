import { readReports } from "../../../lib/reporting";
import { apiError } from "../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(await readReports());
  } catch (error) {
    return apiError(error, 503);
  }
}
