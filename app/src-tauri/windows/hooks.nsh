; Runs inside the installer Tauri builds (installerHooks in tauri.installer.conf.json).
;
; Windows lets a file in use be renamed, not replaced or deleted. What others may have open is put
; aside under another name: the program, which an antivirus service may hold for good
; (tauri-apps/tauri#16809), and the assistant server and PROJ's libraries, which an AI assistant may
; be running. It is deleted at the end, or by the next installer if somebody still holds it.

; A file that cannot be written stops the installation (.onInstFailed below). By default a silent
; installer skips it and still says that all went well.
AllowSkipFiles off

Var SnowStamp  ; ends the names of the files this installer puts aside
Var SnowUpdate ; 1: the app itself started this installer

!macro SNOWMAPPY_ASIDE file
  ${If} ${FileExists} "${file}"
    Rename "${file}" "${file}.$SnowStamp.old"
  ${EndIf}
!macroend

; Give what was put aside in `folder` its name back, in place of what the installer wrote there.
!macro SNOWMAPPY_BACK folder
  StrLen $R7 ".$SnowStamp.old"
  FindFirst $R8 $R9 "${folder}\*.$SnowStamp.old"
  ${DoWhile} $R9 != ""
    StrCpy $R6 $R9 -$R7
    Delete "${folder}\$R6"
    Rename "${folder}\$R9" "${folder}\$R6"
    FindNext $R8 $R9
  ${Loop}
  FindClose $R8
!macroend

; Delete what was put aside, now or by an earlier installer, and nobody holds.
!macro SNOWMAPPY_CLEAR
  Delete "$INSTDIR\snowmappy-*.old"
  Delete "$INSTDIR\proj\bin\*.old"
!macroend

!macro SNOWMAPPY_STAMP
  System::Call 'kernel32::GetTickCount() i .s'
  Pop $SnowStamp
  !insertmacro SNOWMAPPY_CLEAR
!macroend

; Put the program `exe` aside once no copy of it runs. With its pages, the installer does not wait:
; Tauri's check asks.
!macro SNOWMAPPY_FREE exe
  StrCpy $R8 0
  ${Do}
    nsis_tauri_utils::FindProcessCurrentUser "${exe}"
    Pop $R9 ; 0: a copy runs
    ${If} $R9 <> 0
      !insertmacro SNOWMAPPY_ASIDE "$INSTDIR\${exe}"
      ${ExitDo}
    ${EndIf}
    ${If} $PassiveMode <> 1
    ${AndIfNot} ${Silent}
      ${ExitDo}
    ${EndIf}
    ${If} $UpdateMode <> 1
    ${OrIf} $R8 >= 40 ; the copy that started the update had 10 seconds to end by itself
      nsis_tauri_utils::KillProcessCurrentUser "${exe}"
      Pop $R9
    ${EndIf}
    Sleep 250
    IntOp $R8 $R8 + 1
  ${LoopUntil} $R8 >= 60
!macroend

!macro NSIS_HOOK_PREINSTALL
  StrCpy $SnowUpdate $UpdateMode
  !insertmacro SNOWMAPPY_STAMP
  !insertmacro SNOWMAPPY_FREE "${MAINBINARYNAME}.exe"
  ${If} $UpdateMode = 1
  ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe" ; neither moved nor deleted: nothing has changed yet
    MessageBox MB_OK|MB_ICONEXCLAMATION "Another program, an antivirus perhaps, is using SnowMapPy's files: the new version was not installed.$\n$\nTry again later, or restart Windows first. If it still says so, your Windows account may not write in $INSTDIR: run the setup file as administrator." /SD IDOK
    Exec '"$INSTDIR\${MAINBINARYNAME}.exe"'
    Quit
  ${EndIf}
  ; Tauri's check, here already: a copy still running stops the installation before anything moves
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  !insertmacro SNOWMAPPY_ASIDE "$INSTDIR\snowmappy-mcp.exe"
  FindFirst $R8 $R9 "$INSTDIR\proj\bin\*.dll"
  ${DoWhile} $R9 != ""
    !insertmacro SNOWMAPPY_ASIDE "$INSTDIR\proj\bin\$R9"
    FindNext $R8 $R9
  ${Loop}
  FindClose $R8
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro SNOWMAPPY_CLEAR
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro SNOWMAPPY_STAMP
  !insertmacro SNOWMAPPY_FREE "${MAINBINARYNAME}.exe"
  !insertmacro SNOWMAPPY_FREE "snowmappy-mcp.exe"
  !insertmacro CheckIfAppIsRunning "$INSTDIR\snowmappy-mcp.exe" "The SnowMapPy assistant server"
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  !insertmacro SNOWMAPPY_CLEAR
!macroend

; "Delete the application data" was ticked: the run records and the sign-in go as well, never a result.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    RMDir /r "$LOCALAPPDATA\SnowMapPy\jobs"
    RMDir "$LOCALAPPDATA\SnowMapPy"
    ; the names the app gives them in Windows Credential Manager (1: a generic credential)
    System::Call 'advapi32::CredDeleteW(w "refresh.SnowMapPy Earth Engine", i 1, i 0)'
    System::Call 'advapi32::CredDeleteW(w "account.SnowMapPy Earth Engine", i 1, i 0)'
    System::Call 'advapi32::CredDeleteW(w "client.SnowMapPy Earth Engine", i 1, i 0)'
    ; the window's own data, which Tauri has just deleted, but for what its browser still held: that
    ; ends a moment after the window
    ${For} $R8 1 40
      ${IfNot} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\*.*"
        ${ExitFor}
      ${EndIf}
      Sleep 250
      RMDir /r "$LOCALAPPDATA\${BUNDLEID}"
    ${Next}
  ${EndIf}
!macroend

; The installation stopped half way: the version that was there comes back, and after an update it
; opens again. (Tauri includes this file before it defines its own names, hence the name in full.)
Function .onInstFailed
  !insertmacro SNOWMAPPY_BACK "$INSTDIR"
  !insertmacro SNOWMAPPY_BACK "$INSTDIR\proj\bin"
  ${If} $SnowUpdate = 1
    Exec '"$INSTDIR\snowmappy-app.exe"'
  ${EndIf}
FunctionEnd

; The person cancelled the uninstallation when asked about an open copy: all stays as it was.
Function un.onUninstFailed
  !insertmacro SNOWMAPPY_BACK "$INSTDIR"
FunctionEnd
