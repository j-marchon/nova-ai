import { describe, expect, it } from "vitest";
import { picturesIn, splitPictures, withoutPictures } from "../src/lib/pictures.js";

const urls = (t) => picturesIn(t).map((p) => p.url);

describe("pictures a card links to", () => {
  it("finds every way cards write them", () => {
    expect(picturesIn("![Nadia](https://files.catbox.moe/a_b__c.png)")).toEqual([{ url: "https://files.catbox.moe/a_b__c.png", alt: "Nadia" }]);
    expect(urls('<img style="width:50%" src="http://i.imgur.com/x.gif">')).toEqual(["https://i.imgur.com/x.gif"]);
    expect(urls("[her look](https://i.imgur.com/x.png), and https://a.neocities.org/b.webp?v=2.")).toEqual(["https://i.imgur.com/x.png", "https://a.neocities.org/b.webp?v=2"]);
    expect(urls("[![art](https://x.io/raw)](https://artist.page)")).toEqual(["https://x.io/raw"]);
    expect(urls("https://imgur.com/AbCdE12")).toEqual(["https://i.imgur.com/AbCdE12.jpg"]);
  });

  it("leaves pages, albums, styles, notes and tags alone", () => {
    expect(urls('https://imgur.com/a/AbCdE1 https://chub.ai/users/x <div style="background:url(https://x.io/a.png)">hi</div> <!-- https://x.io/b.png --> <style>a{b:url(https://x.io/c.png)}</style>')).toEqual([]);
  });

  it("keeps the text around a picture, and any picture the card does not hold", () => {
    const text = "Hello.\n![a](https://x.io/a.png)\nBye. ![b](https://evil.io/?q=secret)";
    expect(splitPictures(text, new Set(["https://x.io/a.png"]))).toEqual(["Hello.\n", { url: "https://x.io/a.png", alt: "a" }, "\nBye. ![b](https://evil.io/?q=secret)"]);
    expect(withoutPictures("*She waves.*\n![a](https://x.io/a.png)")).toBe("*She waves.*");
  });

  it("reads a whole card, skipping stored pictures", () => {
    expect(urls({ avatar: "data:image/png;base64,AAAA", greetings: [{ text: "![](https://x.io/a.png)" }, { text: "![](https://x.io/a.png)" }], lorebook: { entries: [{ content: "https://x.io/b.jpg" }] } })).toEqual(["https://x.io/a.png", "https://x.io/b.jpg"]);
  });
});
