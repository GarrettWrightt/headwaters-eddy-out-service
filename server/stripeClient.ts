import Stripe from 'stripe';

// Stripe credentials come from environment variables:
//   STRIPE_SECRET_KEY       sk_test_... / sk_live_...
//   STRIPE_PUBLISHABLE_KEY  pk_test_... / pk_live_...
//   STRIPE_WEBHOOK_SECRET   whsec_...  (from the webhook endpoint in the Stripe dashboard)
// Billing is disabled while BETA_MODE is on, so none of these are needed for the beta.

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

let cachedClient: { key: string; client: Stripe } | null = null;

export async function getUncachableStripeClient(): Promise<Stripe> {
  const secretKey = requireEnv('STRIPE_SECRET_KEY');
  if (!cachedClient || cachedClient.key !== secretKey) {
    cachedClient = {
      key: secretKey,
      client: new Stripe(secretKey, {
        // Stripe.API_VERSION is the pinned SDK version string.
        apiVersion: Stripe.API_VERSION as any,
      }),
    };
  }
  return cachedClient.client;
}

export async function getStripePublishableKey(): Promise<string> {
  return requireEnv('STRIPE_PUBLISHABLE_KEY');
}

export async function getStripeSecretKey(): Promise<string> {
  return requireEnv('STRIPE_SECRET_KEY');
}

export function getStripeWebhookSecret(): string {
  return requireEnv('STRIPE_WEBHOOK_SECRET');
}
