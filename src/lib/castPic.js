import { DEFAULT_NEGATIVE_PROMPT, generateImage, resolveImageBackend } from "./imageGen.js";
import { startActivity } from "./activity.js";
import { asDataUrl } from "../components/phone/media.js";

/* Automatic pictures for side characters (Settings: autoCastPics). Kept
   cheap: one 256px square per person, a prompt of a single short line (the
   name and the first 160 characters of the description), a ~10 KB JPEG
   kept with the chat, and never a second try for the same person. */
const SIZE = 256;

export const castPicReady = (settings) => !!settings?.autoCastPics && !!settings?.imageGen?.provider && !!resolveImageBackend(settings);

/* the next person worth a picture: described, not one of your cards, no picture, not tried yet */
export const needsCastPic = (cast) => (cast || []).find((m) => m.description?.trim() && !m.characterId && !m.avatar && !m.picTried);

export const castPicPrompt = (m) =>
  `Head-and-shoulders portrait of ${m.name}, ${m.description.trim().replace(/\s+/g, " ").slice(0, 160)}. Face centred, plain soft background, no text.`;

function shrink(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = SIZE;
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      c.getContext("2d").drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, SIZE, SIZE);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

export async function makeCastPic(settings, member, chatId) {
  const cfg = settings.imageGen;
  const job = startActivity({ kind: "image", label: `Picture for ${member.name}`, owner: { chatId }, model: cfg.model || "", quiet: true });
  try {
    const url = await generateImage({
      activity: job, prompt: castPicPrompt(member), negativePrompt: cfg.negativePrompt ?? DEFAULT_NEGATIVE_PROMPT,
      ...resolveImageBackend(settings), width: SIZE, height: SIZE,
    });
    const pic = await shrink(await asDataUrl(url));
    job.done();
    return pic;
  } catch (e) { job.fail(e); return null; }
}
