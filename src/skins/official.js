/* ---------- the skins Nova accepts ----------

   Only published skins can be added: each is known by the SHA-256 of the
   .zip as it is sold. A file whose hash is not listed here is turned away,
   whether it is picked by hand, comes in a backup or arrives through Sync.
   Publishing a new skin, or a new version of one, means adding its hash. */
export const OFFICIAL_SKINS = {
  aero: [
    "e5a00a0c455a8b55af8a7e0ec9a19b9d60f555e5d25c02f888e8d4fe397bda23", // Nova-Aero-skin-1.2.0.zip: sheets are centred pop-ups (bundled up to Nova 1.5)
    "02dad90a0fc6d4cbd964d2eb3c689e0d4423d3011eba2602f366ef2dd3c4e473", // Nova-Aero-skin-1.2.0.zip: the scenes at 4K
    "0d2bb93ed3b95792d5ba620e21a65048c380f458aded93dd3d35ec9120f149d6", // Nova-Aero-skin-1.1.0.zip: the layered scenes
    "b5b60fcb1e2319add2fdb24a4884bc88b9974412b1dad501d791b99545678718", // Nova-Aero-skin-1.0.0.zip
    "e778bb7bab2fc93bbe971b1d50139480fa3126417dd6ff23c82ba2a27a2ad449", // Nova-Aero-skin-2.0.0.zip: the skin for the Nova 2.0 screens (bundled with the app)
  ],
  holo: [
    "88c8292d21344242772c1b1b8112758aa28e17ce701548c9ae9666979266097e", // Nova-Holo-skin-1.0.0.zip
    "9fee46df4392b1c953258ab22f9e6105b71f5cc3a0d4d8e9df645caf1bbc7006", // Nova-Holo-skin-1.0.0.zip as built from skins/holo
    "d48bca3b4737c175ecf1e4cf6bdf62766faf2267884f24c2ec2bc7aad0506130", // Nova-Holo-skin-1.0.0.zip: live Prism Fold, Cobalt Current in both modes (the 1.3.1 release build)
    "947c22d5ec3f67dd5c2f4bda53f2269d2ac22129cc15c07ddb502861f3a56599", // Nova-Holo-skin-1.1.0.zip: Cobalt Current light animated, glass re-matted for silver (bundled with Nova 1.3.2)
    "526995322e8ca5062ae76cbb9d435b71811f046fa881bc7bb78572d644bc28f0", // Nova-Holo-skin-1.2.0.zip: lighter on weak phones, Cobalt Current light fixed
    "9481b9e251a535ef309b5dfc929a6f4e040bd6d50741bb2b73596be7ad74061a", // Nova-Holo-skin-1.2.0.zip: sheets are centred pop-ups (bundled up to Nova 1.5)
    "9eacfda21b047fb7258762bae2694fa42aaadb6c930d302558e1534423ed4718", // Nova-Holo-skin-2.0.0.zip: the skin for the Nova 2.0 screens (bundled with the app)
  ],
};

/* Aero and Holo are part of the app now (skins.js, BUNDLED_SKINS). Their
   files stay listed above so a copy that arrives anyway (an old backup,
   Sync from an older Nova, a file picked by hand) is known and left alone
   instead of being refused, and copies stored by older versions are
   cleared (store.js). Paid skins get their own entries above. */
export const BUNDLED_IDS = ["aero", "holo"];

const known = new Map(Object.entries(OFFICIAL_SKINS).flatMap(([id, hashes]) => hashes.map((h) => [h, id])));
let trustAll = false;

export async function sha256Hex(bytes) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* The skin a file is, by its hash, or null for any other file. */
export async function officialSkinOf(bytes) {
  if (trustAll) return "*";
  return known.get(await sha256Hex(bytes)) || null;
}

/* for tests, which build packs of their own */
export function trustAllSkinsForTests(on = true) { trustAll = on; }
