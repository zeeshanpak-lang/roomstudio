# Room Studio

See a product in your own room, at its real size, before you buy it. Or see something you own in a different place.

## Put it online (about 15 minutes)

You need a GitHub account, a Netlify account and a Google AI key.

1. **Get the Google key.** Open https://aistudio.google.com/apikey, create a key, and turn on billing for its project. The picture model has no free version, and on a billed project Google does not use customers' photos to improve its products. Set a budget alert in Google Cloud Billing.
2. **Put this folder on GitHub.** Create a new **private** repository and upload everything in this folder except `node_modules` and `.env`.
3. **Connect Netlify.** Choose *Add new project > Import an existing project > GitHub*, pick the repository and press *Deploy*. The settings are already in `netlify.toml`.
4. **Add the key.** In Netlify open *Project configuration > Environment variables*, add `GOOGLE_AI_KEY` with your key, then *Deploys > Trigger deploy*. Never put the key in any file you upload.
5. Open your Netlify link on your phone, take a photo, and press **Make it look real**.

If you skip steps 1 and 4 the app still works and costs nothing. Customers get a free before and after: a neat cut-out at close to its real size, and a simple clean-up of the old spot when something is moved.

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

## AI pictures without a Google key

Netlify has its own AI service that includes the same picture model. To use it, set `USE_NETLIFY_AI` to `yes` in Netlify's environment variables and redeploy. No Google key is needed.

It uses your Netlify credits: about 9 for each 2K picture. The free plan has 300 credits a month, a production deploy uses 15, and **when they run out Netlify pauses every site on your account until the next month**. So in this mode the limits start low: 3 per person a day, 5 a day and 10 a month for the whole site.

AI stays off unless you set `GOOGLE_AI_KEY` or `USE_NETLIFY_AI`.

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

- Photos stay in the customer's browser. Our server passes them to Google and does not save or log them.
- Requests ask Google not to store the conversation (`store: false`). Google still keeps short-term safety logs.
- Location data inside photos is removed before anything is sent.
- Google's terms do not allow this API in apps aimed at people under 18.

## Files

- `public/` is the app people see. `js/geometry.js` does the measuring, `js/verify.js` checks each AI picture.
- `netlify/functions/` and `lib/` are the server: the key, the limits and the call to Google.
- `npm test` runs 28 checks. No key needed.
