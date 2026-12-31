# Room Studio

**See furniture in a photo of your own room, at its real size, before you buy it.**

Take a photo of your room, add a photo of the sofa, bed, TV or AC you like, and see it standing there. It works on a phone, with nothing to install and no sign-up.

**[Try it live](https://roomstudio-hylw.netlify.app)**

![Three phone screens: marking a door that is 7 ft high, choosing a place for a 7 ft sofa, and the finished picture](docs/images/app.jpg)

## Why this project exists

Buying a sofa online means guessing. Will it fit? Will it block the window? Will it suit the room?

AI picture tools can already put a sofa in a room, but they guess its size. In my test, a 7 ft sofa described only in words came out about 11% too small. That is enough to make someone buy the wrong one.

Room Studio measures first and uses AI second. You mark one thing whose height you know, such as a door. The app works out the scale of the whole floor from that, and the AI has to fill a box of the right size.

## What it does

- **Real size.** You type the width from the shop. The product gets bigger as it comes closer to you, as in real life.
- **Your room stays yours.** Only the product and its shadow are added. The rest is still your own photo.
- **Move what you own.** See an inverter or a TV in another spot with a simple before and after.
- **Links for shops.** A shop can share a link that opens with its own product ready, and get a WhatsApp message from an interested customer.
- **Private.** There is no account, and photos are kept on your device. A photo is sent to the AI only when you ask for a picture.

## Current status

The site is live and free to use. It is an early version.

These features are built and being tested on the [`paint-and-more`](../../tree/paint-and-more) branch. They are **not on the live site yet**:

- **Wall colours.** The AI finds the walls once. After that every colour is instant, and your own light and shadows stay.
- **A whole room, step by step.** Paint the walls, then add the bed, then the wall picture.

![Before and after: three rooms with new wall colours](docs/images/wall-colours.jpg)

![A bed in a repainted small room, a dining table in a large room, and a framed picture on a pink wall](docs/images/bed-dining-picture.jpg)

*The rooms and products in these two pictures were made with AI for testing. Room Studio added the paint and the furniture.*

**Known limits**

- AI pictures are close, not exact. Small details of a product can differ from the shop's photo, and the app tells people so. Always measure with a tape before buying.
- The free AI can make about 85 pictures a day for the whole site. After that, people get a simpler before and after.
- It has not been tested much yet with real homes and real shop photos.

## How it works

```mermaid
flowchart LR
  A[Room photo] --> B[Mark a door<br/>of known height]
  B --> C[Work out the scale<br/>of the floor]
  D[Product photo<br/>and its width] --> E[Cut out the product]
  C --> F[Box of the<br/>right size]
  E --> F
  F --> G[AI draws the product<br/>inside the box]
  G --> H[Keep only the product<br/>and its shadow]
  H --> I[Your photo<br/>with the product in it]
```

Everything except the AI step runs in the browser: measuring, cutting out the product, checking the AI's picture and putting it back into the photo.

| Part | Built with |
|---|---|
| App | Plain JavaScript, HTML and CSS, with no framework and no build step |
| Free AI pictures | FLUX.2 klein 4B on Cloudflare Workers AI |
| Optional paid AI | Google Nano Banana 3 |
| Hosting | Netlify |

## Run it on your computer

You need Node.js 22 or newer.

```
npm install
npm start
```

Open http://localhost:5180. The AI pictures are off when you run it this way, but the simple before and after works. Run the tests with `npm test`.

The [setup guide](docs/setup.md) covers putting it online, switching on the AI, costs, limits, privacy and adding a shop's products.

## Roadmap

- Put wall colours and step by step rooms on the live site
- Test with many real homes and real shop photos
- Carpets, curtains and wallpaper
- Work with the first furniture shops

Found a problem, or want to try it with your shop? [Open an issue](../../issues).

## License

© 2026 Zeeshan Ahmed. All rights reserved. You are welcome to read the code and learn from it. Please ask before you copy it or use it in a product.

## Made by

**Zeeshan Ahmed**, AI Creative Designer · [Portfolio](https://zeeshan-creative-portfolio.netlify.app)

Built with the help of Claude Code.
