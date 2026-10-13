import { env } from "cloudflare:workers";
import { handleWorkflowMcp } from "@/lib/workflow-store.mjs";

export const dynamic = "force-dynamic";
export async function POST(request: Request) { return handleWorkflowMcp(request, env.DB); }
export async function GET(request: Request) { return handleWorkflowMcp(request, env.DB); }
