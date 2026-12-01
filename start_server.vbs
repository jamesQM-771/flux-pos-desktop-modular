Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "cmd /c cd /d C:\Users\james\Downloads\flux-pos-desktop-modular && node server/index.js", 0, False
