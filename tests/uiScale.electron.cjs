/* Real Chromium layout checks in an isolated, invisible Electron window.
   No user browser profile, account, media or existing Nova storage is used. */
const path = require("node:path");
const fs = require("node:fs");
if (!process.versions.electron) {
  const { spawnSync } = require("node:child_process");
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(require("electron"), [__filename], { env, stdio: "inherit", windowsHide: true });
  process.exit(result.status ?? 1);
} else {
  const { app, BrowserWindow } = require("electron");
  const http = require("node:http");
  const assert = require("node:assert/strict");
  app.commandLine.appendSwitch("disable-gpu");
  app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
  app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
  app.commandLine.appendSwitch("disable-renderer-backgrounding");
  app.commandLine.appendSwitch("disable-background-timer-throttling");
  app.whenReady().then(async () => {
    const dist = path.resolve(__dirname, process.env.NOVA_DIST || "../dist");
    const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".png": "image/png" };
    const server = http.createServer((request, response) => {
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      const file = path.resolve(dist, `.${pathname === "/" ? "/index.html" : pathname}`);
      if (!file.startsWith(dist + path.sep)) { response.writeHead(403).end(); return; }
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404).end(); return; }
      response.setHeader("Content-Type", mime[path.extname(file)] || "application/octet-stream");
      fs.createReadStream(file).pipe(response);
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const win = new BrowserWindow({ show: false, useContentSize: true, width: 390, height: 844,
      webPreferences: { offscreen: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, partition: "nova-layout-check" } });
    const js = code => win.webContents.executeJavaScript(code);
    // a phone: the touch rules (44px targets) apply to a coarse pointer only
    const phone = async on => {
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach("1.3");
      await win.webContents.debugger.sendCommand("Emulation.setTouchEmulationEnabled", { enabled: on, maxTouchPoints: 5 });
      await win.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", { features: on ? [{ name: "pointer", value: "coarse" }, { name: "hover", value: "none" }] : [] });
      assert.equal(await js('matchMedia("(pointer: coarse)").matches'), on);
    };
    const waitFor = expression => js(`new Promise((resolve,reject) => { let n=0; const check=()=> { if (${expression}) resolve(true); else if (++n>300) reject(new Error('Layout check timed out: '+${JSON.stringify(expression)})); else setTimeout(check,20); }; check(); })`);
    const settle = () => js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const seen = selector => `[...document.querySelectorAll(${JSON.stringify(selector)})].filter(el=>el.getClientRects().length)`;
    const click = async expression => { await waitFor(expression); await js(`(${expression}).click()`); };
    const setValue = (expression, proto, value, event) => js(`{ const el=${expression}; Object.getOwnPropertyDescriptor(${proto}.prototype,'value').set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('${event}',{bubbles:true})); }`);
    const tab = label => click(`${seen(".nv-nav-dock button")}.find(el=>el.textContent.trim()===${JSON.stringify(label)})`);
    const section = label => click(`${seen('[aria-label="Settings sections"] button, .nv-set-list button')}.find(el=>el.textContent.trim().startsWith(${JSON.stringify(label)}))`);
    const sizeSlider = `${seen('[role="slider"][aria-label="Size"], input[type="range"][aria-label="Size"]')}[0]`;
    // Nothing sticks out at the side, whatever the width.
    const noOverflow = async where => assert.equal(await js('document.documentElement.scrollWidth > document.documentElement.clientWidth + 2'), false, `${where} is wider than the window`);
    try {
      await win.loadURL(`http://127.0.0.1:${server.address().port}/`);
      await waitFor('document.querySelector(".nv-nav-dock") && !document.querySelector(".nv-splash")');
      await phone(true);
      assert.equal(await js('document.querySelector(".nv-root").dataset.theme'), "dark");

      // Create actual local content so the chat is checked, not only a viewport probe.
      await tab("Library");
      await click(`${seen("button")}.find(el=>el.textContent.trim()==="Skip and look around")`);
      const editorOpen = '.nv-screen input[placeholder="Character name"]';
      const newCharacter = async () => {
        if (!await js(`!!${seen(".nv-row, .nv-row button")}.find(el=>el.textContent.trim().startsWith("Write one"))`)) await click(`${seen('button[aria-label^="New character"], button[aria-label="New"]')}[0]`);
        await click(`${seen('[role="menuitem"], [role="menu"] button, button')}.find(el=>el.textContent.trim().startsWith("Write one"))`);
        await waitFor(`document.querySelector(${JSON.stringify(editorOpen)})`);
      };
      await newCharacter();
      await setValue(`document.querySelector(${JSON.stringify(editorOpen)})`, "HTMLInputElement", "Layout Check", "input");
      if (!await js(`[...document.querySelectorAll('.nv-screen textarea')].some(el=>el.placeholder.includes('She looks up'))`)) await click(`${seen(".nv-screen button[aria-expanded=false]")}.find(el=>/^(Openings|First message|Opening|Greeting|Story)/.test(el.textContent.trim()))`);
      await waitFor(`[...document.querySelectorAll('.nv-screen textarea')].some(el=>el.placeholder.includes('She looks up'))`);
      await setValue(`[...document.querySelectorAll('.nv-screen textarea')].find(el=>el.placeholder.includes('She looks up'))`, "HTMLTextAreaElement", "A long scene description fills the available width naturally. ".repeat(10), "input");
      await click(`${seen(".nv-screen button")}.find(el=>/^(Save|Create)/.test(el.textContent.trim()))`);
      await waitFor(`!document.querySelector(${JSON.stringify(editorOpen)}) && document.querySelector("[data-chat-card]")`);

      for (const scale of [.7, 1, 1.3]) {
        await tab("Settings"); await settle();
        if (!await js(`!!(${sizeSlider})`)) await section("Look");
        await waitFor(sizeSlider);
        await js(`${sizeSlider}.focus()`);
        for (let i = 0; i < 8 && await js("document.documentElement.dataset.uiScale") !== String(scale); i++) {
          const keyCode = i === 0 ? (scale === .7 ? "Home" : "End") : scale === 1 ? "Left" : "Right";
          for (const type of ["keyDown", "keyUp"]) win.webContents.sendInputEvent({ type, keyCode }); // the size applies as the key is let go
          await new Promise(resolve => setTimeout(resolve, 120));
        }
        assert.equal(await js("document.documentElement.dataset.uiScale"), String(scale));
        await setValue('document.querySelector(\'select[aria-label="Motion"]\')', "HTMLSelectElement", "off", "change");
        for (const width of [320, 390]) {
          win.setContentSize(width, 844); await settle(); await noOverflow(`Settings at ${width}px, ${scale}`);
          const dock = await js(`(()=>{const r=document.querySelector('.nv-nav-dock').getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,w:innerWidth,h:innerHeight,heights:${seen(".nv-nav-dock button")}.map(el=>el.getBoundingClientRect().height)};})()`);
          assert.ok(dock.left >= -1 && dock.right <= dock.w + 1 && Math.abs(dock.bottom - dock.h) < 2, JSON.stringify(dock));
          assert.ok(dock.heights.length === 3 && Math.min(...dock.heights) >= 44, JSON.stringify(dock));
        }
        await tab("Library"); await newCharacter();
        const editor = await js('(()=>{ const r=document.querySelector(".nv-screen").getBoundingClientRect(); return {width:r.width,height:r.height,w:innerWidth,h:innerHeight}; })()');
        assert.ok(Math.abs(editor.width - editor.w) < 2 && Math.abs(editor.height - editor.h) < 2, JSON.stringify(editor)); await noOverflow(`editor at ${scale}`);
        await click(`${seen('.nv-screen button[aria-label="Close"], .nv-screen button[aria-label="Back"], .nv-screen button[aria-label="Go back"]')}[0]`);
        await waitFor('!document.querySelector(".nv-screen")');
        console.log(`PASS: bottom bar, touch targets and full-screen editor at ${scale * 100}%`);

        await click('document.querySelector("[data-chat-card] button, button[data-chat-card]")');
        // no persona yet, so the chat asks what to call you first
        await waitFor(`${seen(".nv-chat-root .nv-msg")}.length || document.querySelector('input[placeholder="What characters call you"]')`);
        if (await js(`!!document.querySelector('input[placeholder="What characters call you"]')`)) await click(`${seen("button")}.find(el=>el.textContent.trim()==="Use")`);
        await waitFor(`${seen(".nv-chat-root .nv-msg")}.length`);
        for (const width of [320, 390]) {
          win.setContentSize(width, 844); await settle(); await noOverflow(`chat at ${width}px, ${scale}`);
          const chat = await js(`(() => {
            const box=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};
            const go=${seen(".nv-composer-go")}[0];
            return {frame:box(document.querySelector('.nv-composer')),w:innerWidth,h:innerHeight,go:box(go),
              chips:${seen(".nv-composer-chip")}.map(box), actions:${seen(".nv-composer-actions button")}.filter(el=>!el.closest('.nv-composer-chips')).map(box), text:box(${seen(".nv-composer textarea")}[0]),
              name:box(document.querySelector('.nv-chat-name')), head:box(document.querySelector('.nv-chat-header'))};
          })()`);
          assert.ok(chat.frame.left >= 0 && chat.frame.right <= chat.w && chat.frame.bottom <= chat.h, JSON.stringify(chat));
          assert.ok([...chat.actions, ...chat.chips].every(r => r.left >= chat.frame.left - 1 && r.right <= chat.frame.right + 1 && r.top >= chat.frame.top - 1 && r.bottom <= chat.frame.bottom + 1), `composer buttons stay inside the frame: ${JSON.stringify(chat)}`);
          assert.ok(chat.name.top >= 6 && chat.head.bottom <= 80, `the name sits inside the header: ${JSON.stringify(chat)}`);
          const centres = chat.actions.map(r => (r.top + r.bottom) / 2);
          assert.ok(Math.max(...centres) - Math.min(...centres) < 2, `composer actions are on one line, the pickers under them: ${JSON.stringify(chat)}`);
          assert.ok(chat.text.right - chat.text.left > 60, `room to write: ${JSON.stringify(chat)}`);
        }
        if (process.env.NOVA_LAYOUT_SCREENSHOT) fs.writeFileSync(process.env.NOVA_LAYOUT_SCREENSHOT.replace(/(\.png)?$/, `-${scale}.png`), (await win.webContents.capturePage()).toPNG());
        // Use a long transcript and a position away from the newest message.
        // The keyboard covers the chat's foot: nothing in the transcript moves
        // or resizes, the composer glides up on top of it, and it all comes
        // back the same on closing, text size and header untouched.
        const keyboardCheck = await js(`(async () => {
          const el=document.querySelector('.nv-chat-messages');
          const spacer=document.createElement('div'); spacer.style.cssText='height:3000px;flex:none'; el.firstElementChild.append(spacer);
          const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          await frame(); for (const type of ['touchstart','pointerdown','wheel']) el.dispatchEvent(new Event(type,{bubbles:true})); // the reader takes over
          el.scrollTop=500; await frame();
          const measure=()=>({top:el.scrollTop,height:el.clientHeight,bottom:el.scrollHeight-el.scrollTop-el.clientHeight,
            font:getComputedStyle(document.querySelector('.nv-msg')).fontSize,
            header:document.querySelector('.nv-chat-header').getBoundingClientRect().top,
            composer:document.querySelector('.nv-composer').getBoundingClientRect().bottom});
          const before=measure();
          document.documentElement.dataset.kb='1'; document.documentElement.style.setProperty('--kb','220px');
          await frame(); await new Promise(r=>setTimeout(r,450)); const open=measure();
          document.documentElement.style.removeProperty('--kb'); delete document.documentElement.dataset.kb;
          await frame(); await new Promise(r=>setTimeout(r,450)); const closed=measure(); spacer.remove();
          return {before,open,closed};
        })()`);
        assert.ok(Math.abs(keyboardCheck.open.top-keyboardCheck.before.top)<2 && Math.abs(keyboardCheck.open.height-keyboardCheck.before.height)<2,JSON.stringify(keyboardCheck));
        assert.ok(Math.abs(keyboardCheck.closed.top-keyboardCheck.before.top)<2,JSON.stringify(keyboardCheck));
        assert.ok(Math.abs(keyboardCheck.before.composer-keyboardCheck.open.composer-220)<2,JSON.stringify(keyboardCheck));
        assert.equal(keyboardCheck.open.font,keyboardCheck.before.font);
        assert.equal(keyboardCheck.open.header,keyboardCheck.before.header);
        console.log(`PASS: keyboard preserves reading position and text size at ${scale*100}%`);
        await click('document.querySelector(\'button[aria-label="Chat settings"]\')');
        await waitFor('document.querySelector(\'[role="dialog"] .nv-chat-panel\')');
        const panel = await js('(()=>{const r=document.querySelector(".nv-chat-panel").getBoundingClientRect();return {width:r.width,height:r.height,w:innerWidth,h:innerHeight};})()');
        assert.ok(panel.width > 250 && panel.width <= panel.w, JSON.stringify(panel)); await noOverflow(`Chat settings at ${scale}`);
        await click('document.querySelector(\'[role="dialog"] button[aria-label="Close"]\')');
        await waitFor('!document.querySelector(".nv-chat-panel")');
        await click('document.querySelector(\'button[aria-label="Go back"]\')');
        await waitFor(`!${seen(".nv-chat-root")}.length`);
        console.log(`PASS: chat, composer and Chat settings at 320 and 390px, ${scale * 100}%`);
      }
      // Fast tab changes at phone and desktop widths, in each motion mode,
      // leave one page on screen and nothing behind.
      await tab("Settings"); await waitFor(sizeSlider);
      for (const width of [390, 1280]) {
        win.setContentSize(width, 844);
        await phone(width === 390); await settle();
        await waitFor(width === 390 ? 'document.querySelector(".nv-nav-dock")' : `${seen(".nv-side-item")}.length`);
        const go = label => click(`${seen(".nv-nav-dock button, .nv-side-item")}.find(el=>el.textContent.trim().startsWith(${JSON.stringify(label)}))`);
        for (const mode of ["full", "calm", "off"]) {
          await waitFor('document.querySelector(\'select[aria-label="Motion"]\')');
          await setValue('document.querySelector(\'select[aria-label="Motion"]\')', "HTMLSelectElement", mode, "change");
          for (const label of ["Library", "Settings", "Library", "Settings"]) { await go(label); await settle(); }
          await new Promise(resolve => setTimeout(resolve, 750));
          const state = await js(`({motion:document.querySelector("[data-motion]")?.dataset.motion,shown:!!(${sizeSlider}),ghosts:[...document.querySelectorAll('[data-motion-ghost]:not(.nv-tip)')].map(e=>e.outerHTML.slice(0,300))})`);
          assert.equal(state.shown, true, JSON.stringify(state)); assert.deepEqual(state.ghosts, []); await noOverflow(`${width}px ${mode}`);
        }
        console.log(`PASS: ${width}px, fast tab changes in Full, Calm and Off`);
      }
      win.setContentSize(390, 844); await settle();
      const second = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, partition: "nova-layout-check" } });
      await second.loadURL(`http://127.0.0.1:${server.address().port}/`);
      await second.webContents.executeJavaScript('new Promise(resolve => setTimeout(resolve, 300))');
      assert.equal(await second.webContents.executeJavaScript('!!document.querySelector(".nv-root")'), false);
      assert.match(await second.webContents.executeJavaScript('document.body.textContent'), /another tab/);
      win.destroy();
      await second.webContents.executeJavaScript(`new Promise((resolve, reject) => {
        let attempts = 0;
        const check = () => {
          if (/Layout Check/.test(document.body.textContent)) return resolve();
          if (++attempts > 300) return reject(new Error('Writer lock did not transfer'));
          setTimeout(check, 20);
        };
        check();
      })`);
      assert.match(await second.webContents.executeJavaScript('document.body.textContent'), /Layout Check/);
      second.destroy();
      console.log("PASS: second tab cannot edit; ownership transfers and reloads saved data after first tab closes");
      console.log("Chromium mobile layout checks passed.");
      if (!win.isDestroyed()) win.destroy(); server.close(); app.exit(0);
    } catch (error) {
      console.error(error.stack || error); if (process.env.NOVA_LAYOUT_SCREENSHOT && !win.isDestroyed()) fs.writeFileSync(process.env.NOVA_LAYOUT_SCREENSHOT, (await win.webContents.capturePage()).toPNG()); if (!win.isDestroyed()) win.destroy(); server.close(); app.exit(1);
    }
  });
}
