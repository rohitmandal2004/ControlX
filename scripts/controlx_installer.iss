; Inno Setup 6 script for single-file Click-It-Setup.exe Windows Installer (multi-user safe)
#define MyAppName "Click-It"
#ifndef MyAppVersion
#define MyAppVersion "1.2.5"
#endif
#define MyAppPublisher "Click-It"
#define MyAppExeName "ControlXAgent.exe"

[Setup]
AppId={{8E3D9A61-5B4C-4D2B-9A7F-1F2E3D4C5B6A}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\release
OutputBaseFilename=Click-It-Setup
SetupIconFile=..\apps\agent\controlx.ico
UninstallDisplayIcon={app}\controlx.ico
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
CloseApplications=force

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a Desktop shortcut"; GroupDescription: "Additional options:"
Name: "startup"; Description: "Start Click-It automatically when Windows starts"; GroupDescription: "Additional options:"
Name: "firewall"; Description: "Allow smartphone connections over home Wi-Fi (Windows Firewall)"; GroupDescription: "Additional options:"

[Files]
Source: "..\apps\agent\dist\ControlXAgent\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\apps\agent\controlx.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\release\ControlX.apk"; DestDir: "{app}\downloads"; Flags: ignoreversion
Source: "..\scripts\configure_firewall.ps1"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--tray --open-pair"; IconFilename: "{app}\controlx.ico"
Name: "{group}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--tray --open-pair"; IconFilename: "{app}\controlx.ico"; Tasks: desktopicon

[Registry]
Root: HKLM; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "ControlXAgent"; ValueData: """{app}\{#MyAppExeName}"" --tray"; Flags: uninsdeletevalue; Tasks: startup

[Run]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\configure_firewall.ps1"" -SwitchWifiToPrivate"; Flags: runhidden waituntilterminated; Tasks: firewall
Filename: "{app}\{#MyAppExeName}"; Parameters: "--tray --open-pair"; Description: "Launch Click-It and show QR code"; Flags: nowait postinstall skipifsilent runasoriginaluser
