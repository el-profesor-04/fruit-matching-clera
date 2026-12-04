// Setup type definitions for built-in Supabase Runtime APIs
import "@supabase/functions-js/edge-runtime.d.ts";
import { processIncomingFruit } from "../_shared/pipeline.ts";

/**
 * Get Incoming Orange Edge Function
 *
 * Task Flow:
 * 1. Generate a new orange instance
 * 2. Capture the new orange's communication (attributes and preferences)
 * 3. Store the new orange in SurrealDB
 * 4. Match the new orange to existing apples (two-sided harmonic scoring)
 * 5. Communicate matching results to both parties via LLM & persist graph edges
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    let body: { topK?: number; customName?: string } = {};
    if (req.method === "POST") {
      try {
        body = await req.json();
      } catch {
        // Empty JSON body is fine
      }
    }

    const result = await processIncomingFruit("orange", {
      topK: body.topK ?? 3,
      customName: body.customName,
    });

    return new Response(
      JSON.stringify({
        message: "Orange matched and communicated",
        ...result,
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      },
    );
  } catch (error) {
    console.error("Error processing incoming orange:", error);
    return new Response(
      JSON.stringify({
        error: "Failed to process incoming orange",
        details: error instanceof Error ? error.message : "Unknown error",
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 500,
      },
    );
  }
});
