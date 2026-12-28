import { NextResponse } from "next/server";
import { getCurrentUser } from "@/infra/session";
import { stripe, STRIPE_ENABLED, PRICE_STORAGE_SUBSCRIPTION } from "@/infra/stripe";
import { apiHandler } from "@/infra/apiHandler";

/**
 * Creates a Stripe Checkout session for extended cloud storage subscription:
 *  - `type: "storage_subscription"` — recurring fee for extended cloud storage
 *
 * Word export is free for all authorized plan users; billing only governs
 * data retention, never export unlock.
 */
export const POST = apiHandler(async (req: Request) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

  if (!STRIPE_ENABLED || !stripe) {
    return NextResponse.json(
      {
        error:
          "此环境中未配置 Stripe 存储订阅计费。请在 .env 中设置 STRIPE_SECRET_KEY（及存储订阅价格 ID）以启用。",
      },
      { status: 501 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const origin = req.headers.get("origin") ?? process.env.NEXTAUTH_URL ?? "http://localhost:3000";

  if (body.type === "storage_subscription") {
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer_email: user.email,
      line_items: [{ price: PRICE_STORAGE_SUBSCRIPTION, quantity: 1 }],
      success_url: `${origin}/dashboard?subscribed=1`,
      cancel_url: `${origin}/pricing`,
      metadata: { userId: user.id, kind: "storage_subscription" },
    });
    return NextResponse.json({ url: session.url });
  }

  return NextResponse.json({ error: "未知的结账类型" }, { status: 400 });
});
