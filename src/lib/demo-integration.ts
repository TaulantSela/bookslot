import { and, eq, like } from "drizzle-orm";
import { db } from "@/db";
import { shops, webhookEndpoints } from "@/db/schema";
import { DEMO_PRO_SLUG, DEMO_WEBHOOK_PATH } from "@/lib/demo";

/** The demo clinic and its demo webhook endpoint, or null when the demo isn't seeded. */
export async function getDemoIntegration() {
  const [row] = await db
    .select({ shop: shops, endpoint: webhookEndpoints })
    .from(webhookEndpoints)
    .innerJoin(shops, eq(webhookEndpoints.shopId, shops.id))
    .where(
      and(
        eq(shops.slug, DEMO_PRO_SLUG),
        eq(webhookEndpoints.active, true),
        like(webhookEndpoints.url, `%${DEMO_WEBHOOK_PATH}`),
      ),
    )
    .limit(1);
  return row ?? null;
}
