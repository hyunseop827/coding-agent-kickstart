import { env } from "cloudflare:workers";
import { handleWorkflowApi } from "@/lib/workflow-store.mjs";

export const dynamic = "force-dynamic";
type Context = {params: Promise<{path: string[]}>};
export async function GET(request: Request, context: Context) {
  return handleWorkflowApi(request, env.DB, (await context.params).path);
}
export async function POST(request: Request, context: Context) {
  return handleWorkflowApi(request, env.DB, (await context.params).path);
}
