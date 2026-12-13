import { expect, it } from "vitest";
import { parseStartMenuInternet } from "../bridge/app/browsers.cjs";

/* The Bridge window's "Open sign-ins in" list, from Windows' registered browsers */
it("reads each registered browser's name and program, in any Windows language", () => {
  const out = [
    "HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet",
    "    (Default)    REG_SZ    IEXPLORE.EXE",
    "",
    "HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Brave",
    "    (Padrão)    REG_SZ    Brave",
    "",
    "HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Brave\\Capabilities",
    "    ApplicationName    REG_SZ    Brave",
    "",
    "HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Brave\\shell\\open\\command",
    "    (Padrão)    REG_SZ    \"C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe\"",
    "",
    "HKEY_CURRENT_USER\\SOFTWARE\\Clients\\StartMenuInternet\\Firefox-308046B0AF4A39CB",
    "    (Default)    REG_SZ    Firefox",
    "HKEY_CURRENT_USER\\SOFTWARE\\Clients\\StartMenuInternet\\Firefox-308046B0AF4A39CB\\shell\\open\\command",
    "    (Default)    REG_EXPAND_SZ    C:\\Program Files\\Mozilla Firefox\\firefox.exe -osint",
    "HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\IEXPLORE.EXE",
    "    (Default)    REG_SZ    Internet Explorer",
    "HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\IEXPLORE.EXE\\shell\\open\\command",
    "    (Default)    REG_SZ    \"C:\\Program Files\\Internet Explorer\\iexplore.exe\"",
  ].join("\r\n");
  expect(parseStartMenuInternet(out)).toEqual([
    { name: "Brave", exe: "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe" },
    { name: "Firefox", exe: "C:\\Program Files\\Mozilla Firefox\\firefox.exe" },
  ]);
});
