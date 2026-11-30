import { getUncachableStripeClient } from './stripeClient';
import { PLAN_TIERS, PLAN_NAMES } from '../shared/plan-tiers';

const PLANS = [
  {
    name: PLAN_NAMES[PLAN_TIERS.CONFLUENCE],
    description:
      'For businesses tracking their own carbon footprint. Single-company workspace with the full GHG Protocol toolkit, unlimited entries, and up to 5 team seats.',
    tier: PLAN_TIERS.CONFLUENCE,
    monthlyAmount: 25000,  // $250.00
    yearlyAmount: 250000,  // $2,500.00
  },
  {
    name: PLAN_NAMES[PLAN_TIERS.TRIBUTARY],
    description:
      'For sustainability consultants managing up to 5 client accounts per year. Full audit trail, per-client GHG reporting, and team collaboration.',
    tier: PLAN_TIERS.TRIBUTARY,
    monthlyAmount: 35000,  // $350.00
    yearlyAmount: 400000,  // $4,000.00
    metadata: { client_cap: '5' },
  },
  {
    name: PLAN_NAMES[PLAN_TIERS.MAINSTREAM],
    description:
      'For larger consultancies — unlimited client accounts, custom emission factors, white-label report branding, unlimited team seats, and priority support.',
    tier: PLAN_TIERS.MAINSTREAM,
    monthlyAmount: 55000,  // $550.00
    yearlyAmount: 600000,  // $6,000.00
  },
];

const DESIRED_TIERS = new Set(PLANS.map((p) => p.tier));

async function seedProducts() {
  try {
    const stripe = await getUncachableStripeClient();
    console.log('Seeding Headwaters products and prices in Stripe...\n');

    // Use list (immediately consistent, unlike search) to find all active products.
    // Only archive products that carry a Headwaters tier marker but are no longer in
    // our desired set — avoid touching unrelated active products in the same account.
    let page = await stripe.products.list({ active: true, limit: 100 });
    const activeProducts = page.data;
    while (page.has_more) {
      page = await stripe.products.list({
        active: true, limit: 100,
        starting_after: page.data[page.data.length - 1].id,
      });
      activeProducts.push(...page.data);
    }

    // Map tier -> product id for products whose prices still match our targets.
    // If a product has the right tier but wrong prices, archive it so a fresh one
    // is created below.
    const existingByTier = new Map<string, string>(); // tier -> product id

    for (const p of activeProducts) {
      const tier = (p.metadata as Record<string, string>)?.tier;

      if (!tier) {
        // Not a Headwaters-managed product — leave it alone.
        continue;
      }

      if (!DESIRED_TIERS.has(tier)) {
        // Headwaters product from an old tier structure — archive it.
        await stripe.products.update(p.id, { active: false });
        console.log(`Archived obsolete product: ${p.name} (${p.id}, tier=${tier})`);
        continue;
      }

      // Desired tier — verify that the active prices match our expected amounts.
      const plan = PLANS.find((pl) => pl.tier === tier)!;
      const prices = await stripe.prices.list({ product: p.id, active: true, limit: 10 });
      const monthly = prices.data.find((pr) => pr.recurring?.interval === 'month');
      const yearly  = prices.data.find((pr) => pr.recurring?.interval === 'year');

      const pricesCorrect =
        monthly?.unit_amount === plan.monthlyAmount &&
        yearly?.unit_amount  === plan.yearlyAmount;

      if (pricesCorrect) {
        existingByTier.set(tier, p.id);
        console.log(`Found valid product: ${p.name} (${p.id}) — prices match, skipping.`);
      } else {
        // Prices are stale — archive and recreate.
        await stripe.products.update(p.id, { active: false });
        console.log(
          `Archived stale product: ${p.name} (${p.id}) — prices did not match expected ` +
          `$${(plan.monthlyAmount / 100).toFixed(2)}/mo, $${(plan.yearlyAmount / 100).toFixed(2)}/yr.`
        );
      }
    }

    // Create any missing or stale plans.
    for (const plan of PLANS) {
      if (existingByTier.has(plan.tier)) {
        console.log(`${plan.name} already exists with correct prices — skipping.`);
        continue;
      }

      const product = await stripe.products.create({
        name: plan.name,
        description: plan.description,
        metadata: { tier: plan.tier, ...(plan.metadata ?? {}) },
      });
      console.log(`\nCreated product: ${plan.name} (${product.id})`);

      const monthly = await stripe.prices.create({
        product: product.id,
        unit_amount: plan.monthlyAmount,
        currency: 'usd',
        recurring: { interval: 'month' },
      });
      console.log(`  Monthly : $${(plan.monthlyAmount / 100).toFixed(2)}/month  (${monthly.id})`);

      const yearly = await stripe.prices.create({
        product: product.id,
        unit_amount: plan.yearlyAmount,
        currency: 'usd',
        recurring: { interval: 'year' },
      });
      console.log(`  Yearly  : $${(plan.yearlyAmount / 100).toFixed(2)}/year   (${yearly.id})`);
    }

    console.log('\nStripe products seeded successfully!');
    console.log('Restart the server to trigger stripe-replit-sync backfill and update the local DB.');
  } catch (error: any) {
    console.error('Error seeding products:', error.message);
    process.exit(1);
  }
}

seedProducts();
