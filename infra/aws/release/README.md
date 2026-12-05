# Shipping Releases 1–2 to AWS (Mumbai)

R1 **Product-True** and R2 **Bharat Voice**, on the AWS setup in `infra/aws/README.md`
(Amplify for the web app, self-hosted Supabase on EC2 `kathavi-supabase`, everything in `ap-south-1`).

## One command

```bash
cp infra/aws/release/release.env.example infra/aws/release/release.env   # fill in; git-ignored
AWS_REGION=ap-south-1 bash infra/aws/release/deploy.sh                    # after the PR is merged to main
```

`deploy.sh` runs, in order, and stops at the first failure:

1. **Preflight**: your AWS identity, the Amplify app for this repository, `release.env` present.
2. **Tests**: typecheck, unit, database and browser suites (`--skip-tests` to skip; CI runs them on every push anyway).
3. **Database**: `migrate.sh` takes a backup to S3 (`kathavi-backup`), then applies `004_r1_product_true.sql` and
   `005_r2_bharat_voice.sql` inside the `supabase-db` container through Systems Manager. Both are safe to re-run.
4. **Amplify environment**: merges `release.env` into the branch's variables. Nothing already set is removed or overwritten
   unless you give it a value.
5. **Release**: starts the Amplify build and waits for it.
6. **Smoke test**: `smoke.sh`, read-only checks against https://kathavi.com (pages, sign-in protection, fonts, Shopify
   signature rejection).

Needs: AWS CLI v2 signed in to the **ADU HUB** account with Amplify, EC2, SSM and S3 rights; Node 22; `python3`;
Chrome for the browser tests.

Rollback: Amplify console → branch → redeploy the previous build. The database changes only add tables, columns and
functions; the backup from step 3 is in the backup bucket under `db/`.

## Things only you can do (once)

| What | Where | Why |
|---|---|---|
| Create the Shopify app, copy its key and secret to `release.env` | Shopify Partner Dashboard → Apps → Create app | App Store listing (R2) |
| Put the key in `shopify.app.toml` (`client_id`), then `shopify app deploy` | Shopify CLI, from the repo root | Registers URLs, scopes and the mandatory compliance webhooks |
| Submit the listing (copy below) | Partner Dashboard → Distribution | Review takes days; start early |
| Request **catalog_management** | Meta App Dashboard → App Review | WhatsApp catalogue sync. Until approved, brands use “Download catalogue file”. Then set `META_EXTRA_SCOPES=catalog_management` |
| Confirm Eleven v3 is on your ElevenLabs plan | elevenlabs.io → Subscription | Voice in Marathi, Bengali, Odia, Telugu, Kannada and Gujarati needs v3 |
| Issue design-partner codes | SQL editor in Supabase Studio (port-forward per `infra/aws/README.md`) | R1 target: 20 design partners |

```sql
-- one single-use code per partner brand: 50% off for 12 months
insert into vx_partner_codes(code, discount_pct, months, max_uses, note)
values ('IRAAYA-DP01', 50, 12, 1, 'Iraaya (founder brand)'), ('DP-HANDLOOM-02', 50, 12, 1, 'partner 2');
```

## Is the release meeting its exit criteria?

In Supabase Studio's SQL editor (the function only answers the platform owner, so set the caller first):

```sql
select set_config('request.jwt.claim.sub', '9122ffcb-2717-4b7e-bdf4-99750e59b144', true), vx_release_metrics(30);
```

| Release | Exit criterion | Field |
|---|---|---|
| R1 | 20 active brands, 10 paying | `active_brands`, `paying_brands` |
| R1 | ≥ 70% of assets approved without edits | `approved_without_edits / approvals` |
| R2 | 60 paying | `paying_brands` |
| R2 | ≥ 30% of output non-English | `non_english_share` |

Also watch `fidelity_pass_rate` (images that pass the product check first time) and `overrides` (owners approving
over a failed check: if this climbs, the threshold is too strict for that category).

## Shopify App Store listing (draft)

**Name:** Kathavi: product-true social content
**Tagline (≤ 62):** Reels and posts in 9 Indian languages, true to your product
**Description:** Kathavi turns your Shopify catalogue into a month of on-brand Instagram and WhatsApp content. Every AI
image is checked against your real product photo for colour, weave and pattern before you can approve it, and “Lock
product” puts your exact product back into any scene. Write once and publish in Hindi, Hinglish, Marathi, Tamil,
Telugu, Bengali, Odia, Kannada and Gujarati. A festive calendar plans Diwali, Durga Puja, Onam, Nuakhai, wedding season
and more, with last-order dates for your delivery time.
**Permissions:** read and write products (import the catalogue; send back SEO copy only when you approve it). No customer data.
**Pricing:** Starter $29, Growth $79, Scale $199, Agency $499 a month; 14-day free trial.

## Costs to expect

No new AWS services. The product check runs on the web app (sharp); the vision judge is one small Claude call per
AI image, and pattern lock adds two fal.ai calls (cut-out and scene clean-up). Transcreation is one Claude call per
language. Watch the AI Gateway/provider dashboards for the first two weeks against the credit prices in
`lib/credits.ts → RELEASE_RATES`.
