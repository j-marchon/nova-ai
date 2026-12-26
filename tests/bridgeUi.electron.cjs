/* Isolated renderer test: never loads the real Bridge main process or accounts. */
const path = require('node:path');
if (!process.versions.electron) {
 const {spawnSync}=require('node:child_process'); const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
 const result=spawnSync(require('electron'),[__filename],{env,stdio:'inherit',windowsHide:true}); process.exit(result.status??1);
} else {
 const {app,BrowserWindow}=require('electron'); const assert=require('node:assert/strict');
 app.commandLine.appendSwitch('disable-gpu');
 app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,width:440,height:720,webPreferences:{preload:path.join(__dirname,'fixtures/bridge-ui-preload.cjs'),contextIsolation:true,sandbox:true,backgroundThrottling:false,partition:'bridge-ui-check'}});
  const js=code=>win.webContents.executeJavaScript(code);
  const wait=expr=>js(`new Promise((resolve,reject)=>{let n=0; const check=()=>{if(${expr})resolve();else if(++n>150)reject(new Error(${JSON.stringify(expr)}));else setTimeout(check,20);};check();})`);
  try {
   await win.loadFile(path.join(__dirname,'../bridge/app/index.html'));
   await wait('document.querySelector("#subs .row")');
   /* the rounded, frameless window; Nova's own skin first */
   assert.equal(await js('getComputedStyle(document.querySelector(".frame")).borderTopLeftRadius'),'22px');
   assert.equal(await js('document.documentElement.dataset.skin'),'nova');
   /* nothing but what was asked for: no keys, addresses or models, and two
      switches: Start with this computer, off until turned on, and Keep running
      in the tray, on until turned off */
   assert.equal(await js('document.querySelectorAll("#copy-key, #origins, #addr, #list, input").length'),0);
   assert.equal(await js('document.querySelectorAll("[role=switch]").length'),2);
   await wait('document.querySelector("#tray").getAttribute("aria-checked") === "true"');
   await js('document.querySelector("#tray").click()');
   await wait('document.querySelector("#tray").getAttribute("aria-checked") === "false"');
   assert.equal(await js('(async()=>(await bridge.callsForTest()).some(c=>c[0]==="tray"&&c[1]===false))()'),true);
   /* Open sign-ins in: the default browser, or one installed here */
   await wait('!document.querySelector("#browser-row").hidden && document.querySelector("#browser").options.length === 3');
   assert.equal(await js('document.querySelector("#browser").value'),'');
   await js('(()=>{const s=document.querySelector("#browser"); s.value=s.options[2].value; s.dispatchEvent(new Event("change"));})()');
   await new Promise(r=>setTimeout(r,100));
   assert.equal(await js('(async()=>JSON.stringify((await bridge.callsForTest()).find(c=>c[0]==="browser")))()'),JSON.stringify(['browser','C:\\b\\brave.exe']));
   /* BRIDGE_UI_SHOT=<file.png>: a screenshot of the whole window, to look at */
   if (process.env.BRIDGE_UI_SHOT) { win.setSize(440,1500); await new Promise(r=>setTimeout(r,2500)); require("node:fs").writeFileSync(process.env.BRIDGE_UI_SHOT,(await win.webContents.capturePage()).toPNG()); win.setSize(440,720); }
   /* the address card sits under the subscriptions */
   assert.equal(await js('document.querySelector("#subs").closest(".card").nextElementSibling.id'),"wifi-card");
   await wait('document.querySelector("#autostart").getAttribute("aria-checked") === "false"');
   await js('document.querySelector("#autostart").click()');
   await wait('document.querySelector("#autostart").getAttribute("aria-checked") === "true"');
   assert.equal(await js('(async()=>(await bridge.callsForTest()).some(c=>c[0]==="autostart"&&c[1]===true))()'),true);
   await js('document.querySelector("#toggle").click()');
   await wait('document.querySelector("#state").textContent === "Running" && !document.querySelector("#toggle").disabled');
   /* a phone asks: its code, approve, then block and unblock it */
   await wait('!document.querySelector("#pending-card").hidden && document.querySelector("#pending .code").textContent === "123456"');
   /* a website that asks is named on its card, Nova's own app is not */
   assert.deepEqual(await js('[...document.querySelectorAll("#pending small")].map(e=>/Asked by the website evil\\.example/.test(e.textContent))'),[false,true]);
   await js('document.querySelector("[data-device=page][data-action=reject]").click()');
   await js('document.querySelector("[data-device][data-action=approve]").click()');
   await wait('document.querySelector("#pending-card").hidden && document.querySelector("#sessions [data-action=block]")');
   assert.equal(await js('document.querySelector("#n-dev").textContent'),'1');
   await js('document.querySelector("#sessions [data-action=block]").click()');
   await wait('document.querySelector("#blocked [data-action=unblock]")');
   await js('document.querySelector("#blocked [data-action=unblock]").click()');
   await wait('!document.querySelector("#blocked .row")');
   /* Claude: the red warning, its button held three seconds */
   await js('document.querySelector("[data-in=claude]").click()');
   await wait('document.querySelector("#risk-dialog").open');
   assert.equal(await js('document.querySelector("#risk-ok").disabled'),true);
   assert.match(await js('document.querySelector("#risk-text").textContent'),/ban/);
   assert.equal(await js('getComputedStyle(document.querySelector("#risk-text")).color === getComputedStyle(document.querySelector("#risk-ok")).backgroundColor'),true);
   assert.equal(await js('(async()=>(await bridge.callsForTest()).some(c=>c[0]==="signin"))()'),false);
   await new Promise(r=>setTimeout(r,3200));
   assert.equal(await js('document.querySelector("#risk-ok").disabled'),false);
   await js('document.querySelector("#risk-ok").click()');
   await wait('!document.querySelector("#risk-dialog").open');
   assert.equal(await js('(async()=>JSON.stringify((await bridge.callsForTest()).find(c=>c[0]==="signin")))()'),'["signin","claude"]');
   /* other subscriptions sign in straight away */
   await js('document.querySelector("[data-in=antigravity]").click()');
   await wait('(async()=>0)() && true');
   await js('document.querySelector("[data-out]").click()');
   await wait('!document.querySelector("[data-out]")');
   /* a reserve agy account: + by Disconnect, after a warning that agy's own session changes too */
   await js('bridge.connectForTest("antigravity")');
   await wait('document.querySelector("[data-add=antigravity]")');
   assert.equal(await js('document.querySelector("[data-add=test]")'),null);
   /* the row: the accounts button, Disconnect, then + at the end */
   assert.equal(await js('[...document.querySelector("[data-add=antigravity]").parentElement.querySelectorAll("button")].map(b=>b.dataset.accounts?"accounts":b.dataset.out?"out":b.dataset.add?"add":"?").join()'),'accounts,out,add');
   /* every account signed in, the one in use first, shown as text */
   await js('document.querySelector("[data-accounts=antigravity]").click()');
   await wait('document.querySelector("#accounts-dialog").open');
   assert.equal(await js('document.querySelector("#accounts-title").textContent'),'Google Antigravity accounts');
   assert.equal(await js('document.querySelectorAll("#accounts-list li").length'),2);
   assert.match(await js('document.querySelector("#accounts-list li").textContent'),/mara@example.coms*In use/);
   assert.equal(await js('document.querySelector("#accounts-list b")'),null);
   await js('document.querySelector("#accounts-close").click()');
   await wait('!document.querySelector("#accounts-dialog").open');
   await js('document.querySelector("[data-add=antigravity]").click()');
   await wait('document.querySelector("#risk-dialog").open');
   assert.match(await js('document.querySelector("#risk-title").textContent'),/another Antigravity account/);
   assert.match(await js('document.querySelector("#risk-text").textContent'),/session can change account/);
   assert.match(await js('document.querySelector("#risk-ok").textContent'),/^Add anyway/);
   await new Promise(r=>setTimeout(r,3200));
   await js('document.querySelector("#risk-ok").click()');
   await wait('!document.querySelector("#risk-dialog").open');
   assert.equal(await js('(async()=>JSON.stringify((await bridge.callsForTest()).find(c=>c[0]==="signin"&&c[2]?.reserve)))()'),'["signin","antigravity",{"reserve":true}]');
   await js('document.querySelector("[data-out=antigravity]").click()');
   await wait('!document.querySelector("[data-out=antigravity]")');
   /* a sign-in that needs the user opens a popup: consent to an install, then
      the approval page and its code, then it closes once connected */
   await js('document.querySelector("[data-in=hoplite]").click()');
   await wait('document.querySelector("#flow-dialog").open && document.querySelector("#flow-ok").textContent === "Install and sign in"');
   assert.match(await js('document.querySelector("#flow-text").textContent'),/install Hoplite/);
   assert.equal(await js('(async()=>(await bridge.callsForTest()).some(c=>c[0]==="signin"&&c[1]==="hoplite"&&c[2]?.consent))()'),false);
   await js('document.querySelector("#flow-ok").click()');
   await wait('document.querySelector("#flow-dialog").open && document.querySelector("#flow-code").textContent === "ABCD1234" && !document.querySelector("#flow-open").hidden');
   await js('bridge.connectForTest("hoplite")');
   await wait('/Hoplite is connected/.test(document.querySelector("#flow-title").textContent)');
   await wait('!document.querySelector("#flow-dialog").open');
   await js('document.querySelector("[data-out=hoplite]").click()');
   await wait('!document.querySelector("[data-out]")');
   /* the window follows the app's skin */
   await js('bridge.setSkinForTest("aero")');
   await wait('document.documentElement.dataset.skin === "aero"');
   assert.equal(await js('getComputedStyle(document.querySelector(".skyline")).display'),'block');
   /* Holo, in the app's mode */
   await js('bridge.setSkinForTest("holo","light")');
   await wait('document.documentElement.dataset.skin === "holo" && document.documentElement.dataset.theme === "light"');
   assert.equal(await js('getComputedStyle(document.querySelector(".fold")).display'),'block');
   assert.equal(await js('getComputedStyle(document.querySelector(".skyline")).display'),'none');
   await js('bridge.setSkinForTest("holo","dark")');
   await wait('document.documentElement.dataset.theme === "dark"');
   await js('document.querySelector("#minimize").click()');
   assert.ok(await js('(async()=>(await bridge.callsForTest()).some(c=>c[0]==="window"&&c[1]==="minimize"))()'));
   await js('bridge.confirmForTest()'); await wait('document.querySelector("#close-dialog").open');
   await js('document.querySelector("#keep-running").click()');
   await wait('!document.querySelector("#close-dialog").open');
   await js('document.querySelector("#toggle").click()'); await wait('document.querySelector("#state").textContent === "Stopped"');
   console.log('Bridge window: rounded frame, start/stop, device approve/block/unblock, Claude warning, subscriptions, reserve-account warning, account list, sign-in popup, skin switch, window controls, close dialog: PASS'); app.exit(0);
  } catch(error) { console.error(error); app.exit(1); }
 });
}
