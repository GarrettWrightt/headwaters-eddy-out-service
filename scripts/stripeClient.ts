// Scripts share the server's env-based Stripe client (STRIPE_SECRET_KEY).
import "../server/load-env";
export { getUncachableStripeClient, getStripePublishableKey, getStripeSecretKey } from "../server/stripeClient";
