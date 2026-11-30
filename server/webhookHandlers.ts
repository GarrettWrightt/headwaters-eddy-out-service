import type Stripe from 'stripe';
import { getStripeWebhookSecret, getUncachableStripeClient } from './stripeClient';
import { storage } from './storage';
import { PLAN_TIERS } from '@shared/plan-tiers';

type StripeIdRef = string | { id: string } | null | undefined;

function refToId(ref: StripeIdRef): string | null {
  if (!ref) return null;
  return typeof ref === 'string' ? ref : ref.id;
}

export class WebhookHandlers {
  static async processWebhook(payload: Buffer, signature: string): Promise<void> {
    if (!Buffer.isBuffer(payload)) {
      throw new Error(
        'STRIPE WEBHOOK ERROR: Payload must be a Buffer. ' +
        'Received type: ' + typeof payload + '. ' +
        'This means express.json() parsed the body before reaching this handler. ' +
        'FIX: Ensure webhook route is registered BEFORE app.use(express.json()).'
      );
    }

    // Verify the signature first; a bad signature throws and the route returns 400.
    const stripe = await getUncachableStripeClient();
    const event = stripe.webhooks.constructEvent(payload, signature, getStripeWebhookSecret());

    try {
      await WebhookHandlers.handleEvent(event);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[Webhook] Post-sync org update error:', message);
    }
  }

  static async handleEvent(event: Stripe.Event): Promise<void> {
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const customerId = refToId(session.customer);
      const subscriptionId = refToId(session.subscription);
      if (customerId && subscriptionId) {
        const org = await storage.getOrganizationByStripeCustomerId(customerId);
        if (org) {
          // Retrieve the real subscription status from Stripe so trial subscriptions
          // get 'trialing' (not a hardcoded 'active').
          let subscriptionStatus: string = 'active';
          try {
            const stripe = await getUncachableStripeClient();
            const sub = await stripe.subscriptions.retrieve(subscriptionId);
            subscriptionStatus = sub.status;
          } catch {
            // Non-fatal — fall back to 'active'
          }
          await storage.updateOrganizationStripe(org.id, {
            stripeSubscriptionId: subscriptionId,
            subscriptionStatus,
          });
          await WebhookHandlers.syncOrgPlanTier(org.id, subscriptionId);
          console.log(`[Webhook] Checkout complete for org ${org.id}: status=${subscriptionStatus}`);
        }
      }
    } else if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.created') {
      const sub = event.data.object as Stripe.Subscription;
      const customerId = refToId(sub.customer);
      const subscriptionId = sub.id;
      const status = sub.status;
      if (customerId) {
        const org = await storage.getOrganizationByStripeCustomerId(customerId);
        if (org) {
          await storage.updateOrganizationStripe(org.id, {
            stripeSubscriptionId: subscriptionId,
            subscriptionStatus: status,
          });
          await WebhookHandlers.syncOrgPlanTier(org.id, subscriptionId);
          console.log(`[Webhook] Updated subscription status for org ${org.id}: ${status}`);
        }
      }
    } else if (event.type === 'customer.subscription.deleted') {
      const sub = event.data.object as Stripe.Subscription;
      const customerId = refToId(sub.customer);
      if (customerId) {
        const org = await storage.getOrganizationByStripeCustomerId(customerId);
        if (org) {
          await storage.updateOrganizationStripe(org.id, {
            subscriptionStatus: 'canceled',
            planTier: PLAN_TIERS.FREE,
          });
          console.log(`[Webhook] Canceled subscription for org ${org.id}`);
        }
      }
    } else if (event.type === 'invoice.payment_failed') {
      const invoice = event.data.object as Stripe.Invoice;
      const customerId = refToId(invoice.customer);
      if (customerId) {
        const org = await storage.getOrganizationByStripeCustomerId(customerId);
        if (org) {
          await storage.updateOrganizationStripe(org.id, { subscriptionStatus: 'past_due' });
          console.log(`[Webhook] Payment failed for org ${org.id}`);
        }
      }
    }
  }

  static async syncOrgPlanTier(orgId: string, subscriptionId: string): Promise<void> {
    try {
      const stripe = await getUncachableStripeClient();
      const sub = await stripe.subscriptions.retrieve(subscriptionId, {
        expand: ['items.data.price.product'],
      });
      const product = sub.items?.data?.[0]?.price?.product;
      const metadata =
        product && typeof product === 'object' && !('deleted' in product && product.deleted)
          ? ((product as Stripe.Product).metadata as { tier?: string })
          : undefined;
      if (metadata?.tier) {
        await storage.updateOrganizationStripe(orgId, { planTier: metadata.tier });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[Webhook] syncOrgPlanTier failed for ${subscriptionId}:`, message);
    }
  }
}
