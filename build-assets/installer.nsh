!macro customInstall
  ${if} $installMode == "all"
    WriteRegStr HKLM "Software\FluxPOSMODULAR" "InstallType" "clean"
    WriteRegStr HKCU "Software\FluxPOSMODULAR" "InstallType" "clean"
  ${else}
    WriteRegStr HKCU "Software\FluxPOSMODULAR" "InstallType" "demo"
  ${endif}
!macroend

!macro customUnInstall
  ; Datos de Electron/userData (Roaming y Local, distintos nombres por compatibilidad)
  RMDir /r "$APPDATA\Flux POS MODULAR"
  RMDir /r "$APPDATA\flux-pos-modular"
  RMDir /r "$LOCALAPPDATA\Flux POS MODULAR"
  RMDir /r "$LOCALAPPDATA\flux-pos-modular"

  ; Respaldos por defecto en Documentos y en la carpeta de instalación
  RMDir /r "$DOCUMENTS\FluxPOS_Backups"
  RMDir /r "$DOCUMENTS\Flux POS Backups"
  RMDir /r "$DOCUMENTS\FluxPOS Backups"

  ; Carpeta de backups dentro de la instalación (database/backups)
  RMDir /r "$INSTDIR\database\backups"

  ; Claves de registro del tipo de instalación
  DeleteRegKey HKCU "Software\FluxPOSMODULAR"
  DeleteRegKey HKLM "Software\FluxPOSMODULAR"
!macroend
