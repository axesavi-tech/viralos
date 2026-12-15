# Kathavi

Kathavi is an AI content and marketing studio: brand profile, campaigns, reels, posts, carousels, stories, ads and product copy. It publishes to Instagram, creates paused Meta ads and syncs with your online store.

## Stack
- Next.js 15 (App Router) on Vercel
- Supabase: auth, Postgres with row-level security, storage bucket `viralos`. Shares the Swara project; every object is prefixed `vx_`.
- Claude (text, live web research), fal.ai (images and video), ElevenLabs (voice cloning and TTS)
- AI footage in the Creative Studio: Seedance 2.5, Kling 4.0, Wan 3.0, Veo 3.1, MiniMax H3 (all via `FAL_KEY`), Runway Gen-4.5 (`RUNWAYML_API_SECRET`) and Gemini Omni Flash (`GEMINI_API_KEY`). A model without its key shows as "not connected". Prices per second are in `lib/credits.ts` (`VIDEO_RATES`, ≈3× provider cost) and can be overridden in `vx_settings.rates`; set `providers.kling_model` / `providers.omni_model` to switch model versions.
- Razorpay (INR) and Stripe (USD) for credits and plans
- Meta Graph API (Instagram publishing; ads are always created **paused**)
- Store plug-ins: Shopify, WooCommerce, BigCommerce and Wix (two-way), plus any other platform through a product feed, CSV or JSON link (read-only, with CSV export)

The studio UI is in `public/studio/` and is served at `/app`. The API routes are in `app/api/`.

## The brand journey (studio home)

Kathavi is organised as a guided journey from idea to a learning brand, for physical, digital and service brands:

1. **Discover**: idea brief, market snapshot, audience, competition
2. **Define**: positioning, personality, name and tagline, voice, brand story
3. **Design**: creative direction, visual identity, motion and sound
4. **Create**: content pillars, first content
5. **Experience**: storefront and profile, customer journey
6. **Launch**: go-to-market plan, community and creators
7. **Learn**: experiments, brand review

Nine AI specialists (Market & Audience Analyst, Brand Strategist, Verbal Identity Strategist, Creative Director, Visual Designer, Story & Content Strategist, Film & Motion Director, Growth Marketer, Quality & Governance Lead), coordinated by a Chief Brand Architect, recommend every field with a reason and alternatives. The owner accepts, edits, rejects (and asks for another) or writes their own. Accepted decisions form the **Brand Genome** (ten DNA sections), which syncs into the brand profile and is added to every studio prompt, so campaigns, copy, ads and reels follow it. Code: `public/studio/journey.js`; studio tools stay available under "Studio tools".

## Reel Studio
The reel engine lives in `reels/` (Remotion, React, TypeScript, its own `package.json`, kept out of the Next.js build). It has 13 motion themes (three of them 3D), a deterministic planner that turns a brief into a timed storyboard, and automated QA for text fit, colour contrast, blank frames and exact durations. Inside Kathavi it appears as **Reel Studio** in the studio menu: it reads the active brand's name, colours, handle, Brand Vault photos and first catalogue product, uploads new photos to the Brand Vault and saves reels to the workspace (`vx_docs`, type `reel`). Five demo brands (Iraaya, Kaapiyo, Ojasri, Dhaavo, Mittiko) let customers try it before setting up their own brand. MP4 export needs the render service planned for AWS. See `reels/docs/README.md`.

```
cd reels && npm ci
npm test               # types, exact durations, colour contrast
npm run studio:build   # rebuilds public/studio/reels/
```

## Database
Apply in order in the Supabase SQL editor (already applied to project `ilahbbmwdqvbugjtwcyj`):
1. `supabase/migrations/001_viralos_core.sql`: replace `__VX_SERVER_SECRET_SHA256__` with `sha256(VX_SERVER_SECRET)` in hex. Only the hash is stored.
2. `supabase/migrations/002_viralos_grants.sql`

To make someone a platform admin: `insert into vx_admins(user_id) values('<auth user id>');`

## Environment
Copy `.env.example` and fill it in. `VX_SERVER_SECRET` must match the hash in the database, and `VX_ENCRYPTION_KEY` is 64 hex characters. Never commit either.

## Webhooks
- Razorpay: `https://<domain>/api/billing/razorpay/webhook` (events `payment.captured`, `order.paid`)
- Stripe: `https://<domain>/api/billing/stripe/webhook` (event `checkout.session.completed`)
- Meta OAuth redirect: `https://<domain>/api/meta/callback`
- Supabase Auth redirect URL: `https://<domain>/auth/callback`

## Store plug-ins
Product Catalogue → Your stores. Each platform has its own adapter in `lib/commerce.ts` (`connect`, `list`, `update`). To add another platform, add one adapter and its key to `PROVIDERS`, and allow it in the `vx_connections.provider` check constraint. Keys are encrypted with AES-256-GCM before they are stored, and nothing is written to a store without the user's approval.

## Releases 1–2 (2027 rebuild)
- **R1 Product-True** (`lib/fidelity/`): every AI image made from a product photo is checked against it (CIEDE2000 colour,
  weave texture, pattern direction, plus a Claude vision judge); failed images cannot be approved or published without an
  owner's written override; **Lock product** composites the real product into the scene. Brand memory
  (`lib/brandMemory.ts`) learns from approvals, edits and rules. 100 curated templates (`scripts/curate-templates.mjs`).
  Design-partner codes and product analytics (`vx_release_metrics`).
- **R2 Bharat Voice** (`lib/lang.ts`, `lib/transcreate.ts`): Hinglish, Hindi, Marathi, Tamil, Telugu, Bengali, Odia, Kannada,
  Gujarati for copy (transcreated, script-checked), voice (Eleven v3) and rendered reels/posts (Noto fonts).
  Festive & wedding planner (`lib/festive.ts`, sourced dates to Jun 2028). WhatsApp Status, click-to-chat and catalogue
  (`lib/whatsapp.ts`). Shopify App Store app (`lib/shopifyApp.ts`, `app/api/shopify/*`, `shopify.app.toml`).
- Studio: `public/studio/release.js`, `bharat-fonts.js`, `curated.js`. Deploy: `infra/aws/release/README.md`.

## Idea-to-market OS, Release 1 "Idea to story" (Jan–Mar 2027)
Kathavi now starts upstream of content: a founder takes an idea through **Spark → Empathise → Define → Ideate → Story** in
the **Venture Room** (`/venture`). Each stage applies a named design-thinking or storytelling method, ends in an artifact
the founder approves, and closes only when its exit test passes. The content studio remains as the output step.
- **Method** (`lib/venture/method.ts`): prompts, validators (no invented quotes, Mom Test questions, right script) and
  exit tests. **Evidence Ledger** (`lib/venture/core.ts`): six evidence levels; synthetic answers never prove demand.
- **Critic**: every big decision (idea card, problem statement, chosen concept, brand story) is argued against before
  it locks; the decision log keeps the critic's case and the founder's reason (`vx_decisions`, append-only).
- **Real interviews** (`lib/venture/interviews.ts`, `/i/[token]`): a private WhatsApp link per respondent, answers by
  voice note (≤30 s, Sarvam speech to text, audio discarded) or text, in ten languages; consent first.
- **Model router** (`lib/models/router.ts`): best model per task (Claude Opus at decisions, Sonnet for drafting, Haiku
  for cheap steps, Sarvam for Indian languages, OpenAI as fallback), a 26-second budget per request, a rupee price on
  every call (`vx_model_calls`) and a per-venture AI cap per plan that holds the 3x margin. Admins re-point tasks in
  `vx_settings.router`.
- **Sealed at rest** (`lib/venture/seal.ts`): ideas, claims, transcripts and decisions are AES-256-GCM sealed with a
  per-venture key derived from `VX_ENCRYPTION_KEY`. The server can read them (it must send them to the AI models).
- **Idea Pass** (₹1,999, one idea, 45 days) and **Founder** plan (₹2,499 a month): migration `006_r1_idea_to_story.sql`.
- **Venture Canvas**: `/api/ventures/[id]/canvas`, a printable one-page record of approved decisions.
- **Evaluation**: `npm run eval` runs 40 ventures (8 categories × 5 languages) on the real models and scores them
  (release bar 85% rubric, zero safety failures). Needs `ANTHROPIC_API_KEY`; costs roughly ₹150–300 a run.

## Tests
```
npm run test:unit      # fidelity, languages, festive, channels, memory, payments, stores, venture method, router
npm run test:db        # every migration on a real Postgres + row-level security checks
npm run test:browser   # canvas font pixel test, studio, Venture Room + respondent end to end (needs Chrome and `next build`)
npm run eval           # Release 1 model evaluation on 40 ventures (needs API keys)
cd reels && npm test && npx tsx scripts/indic-qa.mts   # reel engine + nine-language render QA
```
```
npm ci
node --conditions=react-server --import tsx tests/unit.test.mts
npx next build
```
