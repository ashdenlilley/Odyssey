; Build from the repo root with makensis -NOCD and STAGE, VER, OUTPUT and FILES defined.
Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor zlib
Name "Odyssey ${VER}"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Odyssey"
VIProductVersion "${NUMVER}"
VIAddVersionKey "ProductName" "Odyssey"
VIAddVersionKey "FileDescription" "Odyssey Setup"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "LegalCopyright" "Odyssey contributors"

!include "MUI2.nsh"
!include "x64.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "WinVer.nsh"
!include "${FILES}"
!define MUI_ICON "assets/odyssey.ico"
!define MUI_UNICON "assets/odyssey.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "Install Odyssey for this Windows account. Close any running copy before continuing.$\r$\n$\r$\nEdge Direct is an optional beta for the Xeneon Edge. The USB driver requires internet access and administrator approval. Keep a mouse available for setup."
!define MUI_FINISHPAGE_TEXT "Your ship library and settings live separately from the app.$\r$\n$\r$\nFor direct touch, close Odyssey and open Set up Edge Direct (Beta) from Start. Then pin the display in Odyssey. In Settings > Touch input, test and keep the connection. Tap the grid again to see Edge Direct active."
!define MUI_FINISHPAGE_RUN "$INSTDIR\odyssey.exe"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!define MUI_FINISHPAGE_RUN_TEXT "Launch Odyssey"
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Close Odyssey first. If you shared an Edge, use Set up Edge Direct (Beta) in the Start menu to undo sharing before uninstalling.$\r$\n$\r$\nYour models, profile and separately installed usbipd-win service will remain."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
Page custom LibraryPage LibraryLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!define MENU "$SMPROGRAMS\Odyssey"
!define LIB "$LOCALAPPDATA\Odyssey\SCmodels"
!define ENTRY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Odyssey"
!define PS "WindowsPowerShell\v1.0\powershell.exe"
Var ImportFrom
Var SourceField

Function .onInit
    ${IfNot} ${IsNativeAMD64}
    ${OrIfNot} ${AtLeastWin10}
        MessageBox MB_OK|MB_ICONSTOP "Odyssey requires Windows 10 or later on x64."
        Abort
    ${EndIf}
    ; Keep the per-user installation separate from all user data even with /D.
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Odyssey"
    StrCpy $ImportFrom ""
FunctionEnd

Function LibraryPage
    !insertmacro MUI_HEADER_TEXT "Ship models" "Keep one library across installs and updates."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
        Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 12u "Your permanent library"
    Pop $0
    ${NSD_CreateLabel} 0 15u 100% 26u "${LIB}"
    Pop $0
    ${NSD_CreateLabel} 0 49u 100% 28u "Optional import from a previous SCmodels folder. Only missing .glb files will be copied. The originals stay in place."
    Pop $0
    ${NSD_CreateDirRequest} 0 82u 76% 14u "$ImportFrom"
    Pop $SourceField
    ${NSD_CreateBrowseButton} 78% 81u 22% 16u "Browse..."
    Pop $0
    ${NSD_OnClick} $0 BrowseLibrary
!ifdef MODELS
    ${NSD_CreateLabel} 0 111u 100% 32u "The private package adds missing ships after your import. Your existing models take priority."
!else
    ${NSD_CreateLabel} 0 111u 100% 32u "You can add files later using Ship models in the Odyssey Start menu folder. This setup includes no ship models."
!endif
    Pop $0
    nsDialogs::Show
FunctionEnd

Function BrowseLibrary
    ${NSD_GetText} $SourceField $0
    nsDialogs::SelectFolderDialog "Select an existing SCmodels folder" "$0"
    Pop $0
    ${If} $0 != error
        ${NSD_SetText} $SourceField "$0"
    ${EndIf}
FunctionEnd

Function LibraryLeave
    ${NSD_GetText} $SourceField $ImportFrom
    ${If} $ImportFrom != ""
    ${AndIfNot} ${FileExists} "$ImportFrom\*.glb"
        MessageBox MB_OK|MB_ICONEXCLAMATION "Select a folder containing .glb files or leave this field empty."
        Abort
    ${EndIf}
FunctionEnd

Section "Odyssey flight displays" App
    SectionIn RO
    SetRegView 64
    !insertmacro InstallFiles
    CreateDirectory "${LIB}"
    SetOutPath "$INSTDIR"
    WriteUninstaller "$INSTDIR\Uninstall.exe"
    CreateDirectory "${MENU}"
    CreateShortcut "${MENU}\Odyssey.lnk" "$INSTDIR\odyssey.exe"
    CreateShortcut "${MENU}\Odyssey (windowed recovery).lnk" "$INSTDIR\odyssey.exe" "--windowed"
    CreateShortcut "${MENU}\Ship models.lnk" "${LIB}"
    CreateShortcut "${MENU}\Set up Edge Direct (Beta).lnk" "$WINDIR\System32\${PS}" '-NoProfile -ExecutionPolicy RemoteSigned -File "$INSTDIR\Edge-Direct.ps1" -Configure' "$INSTDIR\odyssey.ico"
    WriteRegStr HKCU "${ENTRY}" "DisplayName" "Odyssey (Beta)"
    WriteRegStr HKCU "${ENTRY}" "DisplayIcon" "$INSTDIR\odyssey.exe"
    WriteRegStr HKCU "${ENTRY}" "DisplayVersion" "${VER}"
    WriteRegStr HKCU "${ENTRY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${ENTRY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegDWORD HKCU "${ENTRY}" "NoModify" 1
    WriteRegDWORD HKCU "${ENTRY}" "NoRepair" 1
    ${If} $ImportFrom != ""
        StrCpy $4 0
        FindFirst $0 $1 "$ImportFrom\*.glb"
        ${DoWhile} $1 != ""
            ${IfNot} ${FileExists} "${LIB}\$1"
                StrCpy $2 "$ImportFrom\$1"
                StrCpy $3 "${LIB}\$1"
                System::Call 'kernel32::CopyFileW(w r2, w r3, i 1) i.r5'
                ${If} $5 == 0
                    DetailPrint "Could not import $1"
                    IntOp $4 $4 + 1
                ${EndIf}
            ${EndIf}
            FindNext $0 $1
        ${Loop}
        FindClose $0
        ${If} $4 != 0
            MessageBox MB_ICONEXCLAMATION|MB_OK "$4 model files could not be imported. Check available space and copy them manually to ${LIB}."
        ${EndIf}
    ${EndIf}
!ifdef MODELS
    SetOutPath "${LIB}"
    SetOverwrite off
    File "${MODELS}/*.glb"
    SetOverwrite on
    SetOutPath "$INSTDIR"
!endif
SectionEnd

Section /o "Download and install Edge Direct (Beta)" Driver
    DetailPrint "Verifying the usbipd-win installer. Complete the Windows prompts to continue."
    ClearErrors
    ExecWait '"$WINDIR\Sysnative\${PS}" -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "$INSTDIR\Edge-Direct.ps1" -DownloadInstall' $0
    ${If} ${Errors}
        StrCpy $0 "PowerShell unavailable"
    ${EndIf}
    ${If} $0 == 3010
        MessageBox MB_ICONINFORMATION|MB_OK "Restart Windows before setting up Edge Direct."
    ${ElseIf} $0 != 0
        MessageBox MB_ICONEXCLAMATION|MB_OK "Odyssey was installed. Driver setup did not finish ($0). Windows touch remains available. Retry from Setup or see docs\edge-direct.md."
    ${EndIf}
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
    !insertmacro MUI_DESCRIPTION_TEXT ${App} "Odyssey, Start menu shortcuts and documentation. Settings and ship models survive removal."
    !insertmacro MUI_DESCRIPTION_TEXT ${Driver} "Downloads the official usbipd-win 5.3.0 x64 driver and service. Requires administrator approval. It adds a firewall exception. You choose which device to share later."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
    SetRegView 64
    Delete "${MENU}\Odyssey.lnk"
    Delete "${MENU}\Odyssey (windowed recovery).lnk"
    Delete "${MENU}\Ship models.lnk"
    Delete "${MENU}\Set up Edge Direct (Beta).lnk"
    RMDir "${MENU}"
    !insertmacro RemoveFiles
    Delete "$INSTDIR\Uninstall.exe"
    RMDir "$INSTDIR"
    DeleteRegKey HKCU "${ENTRY}"
SectionEnd
