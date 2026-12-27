// The instructions sent with the pictures. Used by the server, and by the "do it by hand" helper.
const clean = (s, max = 100) => String(s || '').replace(/[^\p{L}\p{N} .,'"&/()+-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function buildPrompt({ mode, name, wCm, hCm, mount }) {
  const what = clean(name) || 'product';
  if (mode === 'move') {
    return `Image 1 is a real photo of a customer's room. Image 2 is the same photo with two outlines: the thin blue outline marks an object the customer owns (${what}), and the solid magenta rectangle marks where they want to move it. Produce image 1 as it would look after the move. Rules: 1) Nothing remains inside the blue outline except the plain wall, skirting and floor that would be behind the object. Keep switches, sockets and other things that belong to the wall. 2) The same object, same design and colours, now fills the magenta rectangle, seen in the correct perspective for that place. If it has a part that stands on the floor, that part stands on the floor at the bottom of the rectangle. No blue or magenta may remain. 3) Match the photo's light, softness and grain, with soft contact shadows. 4) Everything else stays exactly as in image 1, including framing and crop. Add no text.`;
  }
  const size = `${Math.round(wCm)} x ${Math.round(hCm)} cm`;
  const where = mount === 'wall'
    ? 'mounted on the wall there, seen in the perspective of that wall, with its cables hidden and a soft natural shadow on the wall'
    : 'standing on the floor there, turned only slightly so its perspective agrees with the wall behind it, with soft contact shadows on the floor and wall';
  return `Image 1 is a real photo of a customer's room. Image 2 is the same photo with a magenta rectangle: the measured outline of the product, its position and size are correct and final. Image 3 is the shop photo of the product (${what}, ${size}). Produce image 1 as it would look if the product were really ${where}. Rules: 1) The product fills the rectangle: same left edge, right edge, top edge and bottom edge. Never make it smaller or bigger, even if the space looks tight. No magenta may remain. 2) Copy its design from image 3 exactly: shape, colour, material, trims and details. Ignore any background, price or writing in image 3. 3) Light it from the light in the room and match the photo's softness, grain and white balance. 4) Everything else stays exactly as in image 1: walls, marks, doors, windows, curtains, other objects, floor, framing and crop. Add no text.`;
}

export const LOOK_PROMPT = `This is a photo of a customer's room. Answer only from what is visible.
1) door: a full-height door whose bottom touches the floor. Give the point at the middle of its top edge and the point directly below it where it meets the floor. If there is no such door, set found to false and use zeros.
2) spots: three different sensible places for the item described below, best first. Avoid blocking doors, windows and walkways, and avoid covering things on the wall. For an item that stands on the floor, x and y are the middle of its FRONT bottom edge on the floor. For an item that hangs on the wall, x and y are its centre on the wall, and floor_y is where that wall meets the floor directly below. Give each a label of two to four plain words, such as "Under the window".
All coordinates are numbers from 0 to 1000: x from the left edge, y from the top edge.`;

export const LOOK_SCHEMA = {
  type: 'object',
  properties: {
    door: { type: 'object', properties: { found: { type: 'boolean' }, x: { type: 'number' }, top_y: { type: 'number' }, bottom_y: { type: 'number' } }, required: ['found', 'x', 'top_y', 'bottom_y'] },
    spots: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, floor_y: { type: 'number' } }, required: ['label', 'x', 'y', 'floor_y'] } },
  },
  required: ['door', 'spots'],
};
export const itemLine = ({ name, wCm, hCm, mount }) => `The item: ${clean(name) || 'product'}, ${Math.round(wCm)} cm wide and ${Math.round(hCm)} cm high. It ${mount === 'wall' ? 'hangs on the wall' : 'stands on the floor'}.`;
