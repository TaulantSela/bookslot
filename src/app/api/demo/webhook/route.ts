import { getDemoIntegration } from "@/lib/demo-integration";
import { verifySignature } from "@/lib/webhooks";

// Stands in for the demo clinic's own server: accepts BookSlot webhooks for
// the demo clinic and checks their signature, as the docs tell receivers to.
export async function POST(request: Request) {
  const body = await request.text();
  const demo = await getDemoIntegration();
  if (!demo) return Response.json({ error: "The demo isn't set up." }, { status: 404 });

  const signature = request.headers.get("bookslot-signature") ?? "";
  if (!verifySignature(demo.endpoint.secret, body, signature)) {
    return Response.json({ received: false, error: "Bad signature" }, { status: 401 });
  }
  return Response.json({ received: true, verified: true });
}
