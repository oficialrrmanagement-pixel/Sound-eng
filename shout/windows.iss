[Setup]
AppId=pt.rosas.shout.win
AppName=Team Duck SHOUT
AppVersion=13.0.1
AppPublisher=Team Duck
DefaultDirName={localappdata}\Programs\Team Duck SHOUT
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
WizardStyle=modern
SetupIconFile=duck.ico
UninstallDisplayIcon={app}\Team Duck SHOUT.exe
OutputBaseFilename=Team-Duck-SHOUT-Windows-x64-1
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=yes
[Languages]
Name: "portuguese"; MessagesFile: "compiler:Languages\Portuguese.isl"
[Files]
Source: "dist\Team Duck SHOUT\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{userprograms}\Team Duck SHOUT"; Filename: "{app}\Team Duck SHOUT.exe"
Name: "{userdesktop}\Team Duck SHOUT"; Filename: "{app}\Team Duck SHOUT.exe"
[Run]
Filename: "{app}\Team Duck SHOUT.exe"; Description: "Abrir Team Duck SHOUT"; Flags: postinstall nowait skipifsilent
