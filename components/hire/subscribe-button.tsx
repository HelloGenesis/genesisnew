"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useCart } from "@/components/genesis/cart";
import { hireEvent } from "@/lib/hire/events";
import { rupee, subscriptionProductId, type Subscription } from "@/lib/hire/subscriptions";
import { cn } from "@/lib/utils";

/**
 * SUBSCRIBE — puts the one subscription in the cart and opens the existing
 * checkout (/cart → /api/checkout → Razorpay), where the price, capacity and
 * terms are checked again on the server. A full month shows the waitlist.
 */
export function SubscribeButton({ product, open = true, className }: { product: Pick<Subscription, "slug" | "name" | "monthly">; open?: boolean; className?: string }) {
  const router = useRouter();
  const { add, clear } = useCart();
  const [busy, setBusy] = useState(false);
  const base = "inline-flex min-h-12 items-center justify-center rounded-full px-7 text-body font-medium transition";

  if (!open) {
    return (
      <a href="#waitlist" className={cn(base, "border border-bone/25 text-bone hover:border-brand", className)}>
        Full this month · Join the waitlist
      </a>
    );
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        hireEvent("subscription_checkout_start", { product: product.slug });
        clear();
        add(subscriptionProductId(product.slug), { billing: "monthly", open: false });
        router.push("/cart");
      }}
      className={cn(base, "bg-brand text-on-brand hover:bg-brand-soft disabled:opacity-60", className)}
    >
      Subscribe · {rupee(product.monthly)}/month
    </button>
  );
}
