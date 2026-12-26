// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { displayHtml, displaySource, scopeCss } from "../src/lib/html.js";
import { tavernRegex } from "../src/lib/tavern.js";

const rules = tavernRegex([
  { scriptName: "Color", findRegex: "/<(pink|teal)>([\"“][^\"”]+[\"”])<\\/\\1>/gi", replaceString: "<span style=\"color:$1;\">$2</span>", placement: [2], markdownOnly: true },
  { scriptName: "Bars", findRegex: "/BOND: (\\d+)/g", replaceString: "<div style=\"width:$1%;background:#0f0;position:fixed;top:0\">$1</div>", placement: [2], markdownOnly: true, minDepth: 0, maxDepth: 1 },
  { scriptName: "Prompt only", findRegex: "/x/g", replaceString: "y", placement: [2], promptOnly: true },
  { scriptName: "Off", findRegex: "/a/g", replaceString: "b", placement: [2], markdownOnly: true, disabled: true },
], "display");

describe("display regex", () => {
  it("keeps display-only scripts, and never runs a switched-off one", () => {
    expect(rules.map((r) => [r.name, !!r.disabled])).toEqual([["Color", false], ["Bars", false], ["Off", true]]);
    expect(displaySource("a cat", rules, "assistant", 0)).toBe("a cat");
  });

  it("colours dialogue and keeps Nova's action styling", () => {
    const html = displayHtml('*She waves.* <pink>"Hi!"</pink>', rules, "assistant", 0);
    expect(html).toBe('<em class="opacity-75">She waves.</em> <span style="color:pink;">"Hi!"</span>');
  });

  it("renders the model's own HTML, without gaps between blocks", () => {
    const html = displayHtml("Text.\n\n<details>\n<summary>BONDS</summary>\n- <b>A</b>\n</details>", rules, "assistant", 0);
    expect(html).toBe("Text.<details><summary>BONDS</summary>- <b>A</b></details>");
  });

  it("only reaches the depths and roles it names", () => {
    expect(displaySource("BOND: 5", rules, "assistant", 3)).toBe("BOND: 5");
    expect(displaySource("BOND: 5", rules, "user", 0)).toBe("BOND: 5");
    expect(displaySource("BOND: 5", rules, "assistant", 1)).toContain("width:5%");
  });

  it("hides notes after the scripts have seen them", () => {
    const anchored = tavernRegex([{ findRegex: "/X(?=<!-- END -->)/g", replaceString: "Y", placement: [2], markdownOnly: true }], "display");
    expect(displaySource("X<!-- END -->", anchored, "assistant", 0)).toBe("Y");
  });

  it("keeps a preset's own styles, classes and icons, fenced in", () => {
    const html = displayHtml(
      "<style>.chip{color:red;position:fixed}.chip:hover .tip{display:block;position:absolute;z-index:9999}body{display:none}@import url(https://x.example/a.css);</style>" +
      "<span class='chip' id='a'>hi<svg width='10' height='10' viewBox='0 0 24 24'><path d='M9 6l6 6'/></svg><span class='tip'>t</span></span>",
      rules, "assistant", 0,
    );
    expect(html).toContain("<style>.nv-pv .pv-chip{color:red}.nv-pv .pv-chip:hover .pv-tip{display:block;position:absolute;z-index:20}</style>");
    expect(html).toContain('class="pv-chip"');
    expect(html).toContain('id="pv-a"');
    expect(html).toContain("<svg");
    expect(html).not.toMatch(/body|@import|fixed/);
  });

  it("keeps a hover card's stylesheet whole when its selectors use *= (Shiro-Mixtape)", () => {
    const html = displayHtml(
      "<div class='p'><style>.tip{display:none}[style*='a'] .x,[style*='b'] .x{opacity:1}</style>\n\nShe <span class='t'>smiled<span class='tip'>hidden</span></span>.\n\n</div>",
      rules, "assistant", 0,
    );
    expect(html).toContain("<style>.nv-pv .pv-tip{display:none}.nv-pv [style*='a'] .pv-x,.nv-pv [style*='b'] .pv-x{opacity:1}</style>She");
    expect(html).not.toContain("<em");
  });

  it("limits what a scoped stylesheet can reach", () => {
    expect(scopeCss("@media (max-width:600px){.a{top:0}}@keyframes k{from{opacity:0}to{opacity:1}}@font-face{src:url(x)}")).toBe("@media (max-width:600px){.nv-pv .pv-a{top:0}}@keyframes k{from{opacity:0}to{opacity:1}}");
    expect(scopeCss("html{color:red}:root{--x:1}.a,.b{color:blue}")).toBe(".nv-pv .pv-a,.nv-pv .pv-b{color:blue}");
    expect(scopeCss('.a{background:url("https://x")}')).toBe("");
  });

  it("reads a stylesheet as a browser does, so nothing hides from it", () => {
    /* an escaped or unusual way to load a file, or to leave the bubble */
    expect(scopeCss('.a{background:\\75rl(https://x);color:red}')).toBe(".nv-pv .pv-a{color:red}");
    expect(scopeCss('.a{background:image-set("https://x" 1x);p\\6fsition:fixed;position:var(--p);--p:fixed}')).toBe(".nv-pv .pv-a{--p:fixed}");
    expect(scopeCss(".a{x:1;position:fixed;y:)}")).toBe("");
    /* text a browser would take out of its rule, and with it out of the bubble */
    expect(scopeCss('.a{color:red;content:"x}.b[t="}html{display:none}"]{color:red}')).not.toMatch(/html|display/);
    expect(scopeCss('.a, html button, q[t=")"]{display:none}')).toBe('.nv-pv .pv-a,.nv-pv button,.nv-pv q[t=")"]{display:none}');
    expect(scopeCss('@media "{.a{color:red}}.b{color:red}')).toBe(".nv-pv .pv-b{color:red}");
    expect(scopeCss('.a{color:red;html:not(&) .x{display:none}top:0}.b{color:blue')).toBe(".nv-pv .pv-a{color:red;top:0}.nv-pv .pv-b{color:blu}");
    /* what real stylesheets hold is kept */
    expect(scopeCss('.a::after{content:"\\201C ; {}";width:calc(100% - (2px * 3))}.md\\:x:is(.b,:not(.c)){--Big:1px;top:var(--Big)}')).toBe('.nv-pv .pv-a::after{content:"\\201C ; {}";width:calc(100% - (2px * 3))}.nv-pv .pv-md\\:x:is(.pv-b,:not(.pv-c)){--Big:1px;top:var(--Big)}');
  });

  it("holds style and SVG attributes to the same rules", () => {
    const show = (html) => displayHtml(html, rules, "assistant", 0);
    expect(show('<div style="--u:\\75rl(https://x);background:url(https://x) var(--n,);color:red">a</div>')).toBe('<div style="color: red;">a</div>');
    expect(show('<svg><rect mask="url(https://x/#a)" filter="\\75rl(https://x/#a)" fill="url(#g)" stroke="red"></rect></svg>')).toBe('<svg><rect fill="url(#pv-g)" stroke="red"></rect></svg>');
    expect(show('<svg><filter id="f"><feImage href="https://x/a.png"></feImage></filter></svg>')).not.toMatch(/feimage|https/i);
    expect(show('<details open=""><summary title="C:\\x">s</summary>a</details>')).toBe('<details open=""><summary title="C:\\x">s</summary>a</details>');
    expect(show('<style>.a{content:"</st/**/yle><img src=x onerror=alert(1)>"}</style>x')).not.toMatch(/<img/);
  });

  it("sanitises: no scripts, handlers, network loads or positioning that escapes the bubble", () => {
    const html = displayHtml(
      '<img src="https://t.example/p.gif"><script>alert(1)</script><b onclick="x()" class="fixed inset-0" id="a">ok</b>' +
      '<a href="javascript:alert(1)">l</a><a href="https://example.com">m</a><style>body{display:none}</style>' +
      '<div style="background:url(https://t.example/a.png);color:red">c</div><iframe src="https://x"></iframe>BOND: 7',
      rules, "assistant", 0,
    );
    expect(html).not.toMatch(/<img|<script|onclick|javascript:|<style|url\(|<iframe|[ ;"]position:/i);
    expect(html).toContain('class="pv-fixed pv-inset-0"');
    expect(html).toContain(">ok</b>");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toMatch(/style="[^"]*color: red;"/);
    expect(html).toMatch(/width: 7%/);
  });
});
