; The bundler's CEF file list asks for v8_context_snapshot.bin, which this CEF build does not have (it starts from
; snapshot_blob.bin, shipped beside the exe as a resource). CI gives the bundler an empty stand-in; it must not be installed.
!macro NSIS_HOOK_POSTINSTALL
  Delete "$INSTDIR\v8_context_snapshot.bin"
!macroend
