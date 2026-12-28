# Room Studio

See a product in your own room, at its real size, before you buy it. Or see something you own in a different place.

## How the live site works today

Adding a product uses Cloudflare's **free** AI. No Google key, no card, no cost. See *Free AI pictures* below. Moving something you own uses a simple before and after without AI, because the free AI is not good enough at moving things.

The steps below are only for the paid Google version, which gives the best pictures and can also move things.

## Put it online with Google's AI (about 15 minutes)

You need a GitHub account, a Netlify account and a Google AI key.

1. **Get the Google key.** Open https://aistudio.google.com/apikey, create a key, and turn on billing for its project. The picture model has no free version, and on a billed project Google does not use customers' photos to improve its products. Set a budget alert in Google Cloud Billing.
2. **Put this folder on GitHub.** Create a new **private** repository and upload everything in this folder except `node_modules` and `.env`.
3. **Connect Netlify.** Choose *Add new project > Import an existing project > GitHub*, pick the repository and press *Deploy*. The settings are already in `netlify.toml`.
4. **Add the key.** In Netlify open *Project configuration > Environment variables*, add `GOOGLE_AI_KEY` with your key, then *Deploys > Trigger deploy*. Never put the key in any file you upload.
5. Open your Netlify link on your phone, take a photo, and press **Make it look real**.

If you skip steps 1 and 4 the app uses the free AI. If that is not set up either, customers get a free before and after: a neat cut-out at close to its real size, and a simple clean-up of the old spot when something is moved.

For your own use, add `?hand` to the address to see the steps for making the realistic picture by hand in the Gemini app.

## Run it on your own computer

Install Node.js 22 or newer, open a terminal in this folder, then:

```
npm install
npm start
```

Open http://localhost:5180 and leave the terminal open. To switch on AI pictures, copy `.env.example` to `.env` and paste your key after `GOOGLE_AI_KEY=`.

## What it costs

Google's price for a 2K picture is about 5 US cents (checked 24 Dec 2026). A picture that fails the app's own check is made once more, so a bad one can cost you two. These settings cap the spending. Change them in Netlify, then redeploy:

| Name | Starts at | What it does |
|---|---|---|
| `FREE_PER_DAY` | 5 | Pictures one person can make in a day |
| `IP_PER_DAY` | 40 | Pictures from one internet address (mobile networks share addresses) |
| `MAX_PER_DAY` | 60 | Pictures for the whole site in a day, about 3 US dollars. **Your daily spending ceiling.** |
| `MAX_PER_MONTH` | 1500 | Pictures for the whole site in a month |
| `IMAGE_SIZE` | 2K | `1K` costs about 3.4 cents and looks softer |
| `IMAGE_MODEL` | gemini-nano-banana-3 | The picture model |
| `LOOK_MODEL` | gemini-3.5-flash-lite | Finds the door and suggests places (a fraction of a cent) |

## Free AI pictures (Cloudflare)

The program is `cloudflare/worker.js`. It runs in Cloudflare as **roomstudio-ai**, with two bindings: `AI` (Workers AI) and `LIMITS` (the KV store roomstudio-limits). `netlify.toml` passes `/ai/*` on your site to it.

- Cloudflare gives 10,000 free units a day. One picture uses about 117 (104 for the picture and 13 for the three photos sent), so about **85 pictures a day for the whole site**. A picture that fails the app's own check is made once more and uses twice as much. Cloudflare's price page says the units come back at 00:00 UTC (5 in the morning in Pakistan). In our test on 28 December it still refused when the last 24 hours were over 10,000, so expect about 85 pictures in any 24 hours.
- When they are used up, nothing is charged. Customers see a short message and get the simple before and after.
- One person can make 10 a day (`FREE_A_DAY` in `public/js/app.js`). One internet address can make 40 (`PER_ADDRESS` in the worker), because mobile networks share addresses.
- The worker only answers your own site. If the site's address changes, change `SITE` in the worker and paste the file into Cloudflare again.
- The picture is made from one square part of the room, and only the product and its shadow are put back into the customer's photo. Small details of the product can differ from the shop's photo, and the app says so.
- If `GOOGLE_AI_KEY` is set, Google is used instead.

## Wall colours

- The free AI marks the walls once for each photo. That uses one free picture (about 108 units). The marks are kept with the room on the customer's device.
- Every colour after that is made on the customer's device: instant, exact and free. The code is `public/js/paint.js`. The ready colours are the list `COLOURS` at its end.
- If the free AI is used up, the customer taps the walls instead.
- `public/img/room-walls.png` holds the marks for the example room.

## Several things in one room

"Add something else to this room" carries on from the picture on screen. Each AI item uses one free picture. Painting does not.

## Netlify's own AI

Netlify has its own AI service that includes the same picture model. To use it, set `USE_NETLIFY_AI` to `yes` in Netlify's environment variables and redeploy. No Google key is needed.

It uses your Netlify credits: about 9 for each 2K picture. The free plan has 300 credits a month, a production deploy uses 15, and **when they run out Netlify pauses every site on your account until the next month**. So in this mode the limits start low: 3 per person a day, 5 a day and 10 a month for the whole site.

Paid AI stays off unless you set `GOOGLE_AI_KEY` or `USE_NETLIFY_AI`.

## Add a shop's products

Put the product photo in `public/img` and add an entry to `public/products.json`:

```json
{ "slug": "royal-sofa", "name": "Royal 3-seater sofa", "kind": "sofa", "mount": "floor", "widthIn": 84, "heightIn": 36, "image": "img/royal-sofa.jpg", "shop": "Shop name", "price": "Rs 95,000", "whatsapp": "923001234567" }
```

The shop's link is then `https://your-site.netlify.app/?p=royal-sofa`. They can send it on WhatsApp or print it as a QR code. With a `whatsapp` number filled in, the finished picture shows an "Ask the shop on WhatsApp" button. Everything in this file is public.

`kind` is one of: sofa, tv, ac, fridge, bed, table, inverter, dispenser, other. `mount` is `floor` or `wall`.

## How it gets the size right

AI picture tools guess sizes. In our test, a 7 ft sofa described only in words came out about 11% too small. So the customer marks a door, the app works out the scale for every spot on the floor, and it draws a measured box that the AI has to fill. The AI never decides whether something fits. That is simple arithmetic from tape-measure numbers the customer types.

## Privacy

- Photos stay in the customer's browser. When someone asks for a picture, part of the room photo and the product photo pass through our server to Cloudflare's AI (or Google's, if you use a key). We do not save or log them.
- With the free AI, a scrambled form of the internet address is kept for two days to count pictures.
- With a Google key, requests ask Google not to store the conversation (`store: false`). Google still keeps short-term safety logs.
- Location data inside photos is removed before anything is sent.
- Google's terms do not allow this API in apps aimed at people under 18.

## Files

- `public/` is the app people see. `js/geometry.js` does the measuring, `js/verify.js` checks each AI picture.
- `netlify/functions/` and `lib/` are the server: the key, the limits and the call to Google.
- `cloudflare/worker.js` is the free AI service.
- `npm test` runs 53 checks. No key needed.
