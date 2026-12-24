Unicode True
Icon "MyOwnResto.ico"
UninstallIcon "MyOwnResto.ico"
Caption "MyOwnResto Setup"
UninstallCaption "Uninstall MyOwnResto"
VIAddVersionKey "CompanyName" "MyOwnResto"
VIAddVersionKey "ProductVersion" "1.0.2"
Name "MyOwnResto"
VIProductVersion "1.0.2.0"
VIAddVersionKey "ProductName" "MyOwnResto"
VIAddVersionKey "FileDescription" "MyOwnResto POS Setup"
VIAddVersionKey "FileVersion" "1.0.2"
VIAddVersionKey "LegalCopyright" "MyOwnResto"
OutFile "MyOwnResto-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\MyOwnResto"
RequestExecutionLevel user
SetCompressor /FINAL zlib
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
Section
 SetOutPath "$INSTDIR"
 File /r "win\*"
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MyOwnResto" "DisplayIcon" "$INSTDIR\MyOwnResto.exe,0"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MyOwnResto" "Publisher" "MyOwnResto"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MyOwnResto" "DisplayVersion" "1.0.2"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MyOwnResto" "DisplayName" "MyOwnResto"
 WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MyOwnResto" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 CreateShortcut "$SMPROGRAMS\MyOwnResto.lnk" "$INSTDIR\MyOwnResto.exe" "" "$INSTDIR\MyOwnResto.exe" 0
 CreateShortcut "$DESKTOP\MyOwnResto.lnk" "$INSTDIR\MyOwnResto.exe" "" "$INSTDIR\MyOwnResto.exe" 0
SectionEnd
Section "Uninstall"
 Delete "$SMPROGRAMS\MyOwnResto.lnk"
 Delete "$DESKTOP\MyOwnResto.lnk"
 DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\MyOwnResto"
 !include "delete-files.nsh"
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR"
SectionEnd
