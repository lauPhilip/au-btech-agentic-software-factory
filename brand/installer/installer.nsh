; Factory Wizard installer pages, included by electron-builder (nsis.include in electron-builder.yml). It always installs for this user only,
; so the "for whom" page and the admin prompt never show, and it starts with a Welcome page whose button says Install. The side panel and
; header art come from npm run brand:art (src/brand/art.ts). A silent install (/S) skips every page.

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Factory Wizard ${VERSION}"
  !define MUI_WELCOMEPAGE_TEXT "This puts Factory Wizard on this computer, for you only. No admin rights are needed.$\r$\n$\r$\nIt runs and reviews coding agents in your factory repo, with the rules your team set.$\r$\n$\r$\nClick Install to start."
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW welcomeShow
  !insertmacro MUI_PAGE_WELCOME
!macroend

!ifndef BUILD_UNINSTALLER
  Function welcomeShow
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 0x000C 0 "STR:Install"
  FunctionEnd
!endif
