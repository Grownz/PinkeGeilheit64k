@echo off
rem build.bat        -> demo.exe        (release)
rem build.bat debug  -> demo_debug.exe  (seek, pause, debug views, -shot)
setlocal
cd /d "%~dp0"
set "VSW=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
for /f "usebackq delims=" %%i in (`"%VSW%" -latest -products * -property installationPath`) do set "VS=%%i"
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
python pack.py || exit /b 1
if not exist build mkdir build
set OUT=demo
set DEF=
if /i "%1"=="debug" (set OUT=demo_debug& set DEF=/DDEBUG)
cl /nologo /c /O1 /Oi /fp:fast /GS- /Gy /GR- /W3 %DEF% /Fobuild\%OUT%.obj src\main_win.c || exit /b 1
link /nologo /NODEFAULTLIB /ENTRY:entry /SUBSYSTEM:WINDOWS /OPT:REF /OPT:ICF /MERGE:.pdata=.text /EMITTOOLVERSIONINFO:NO /EMITVOLATILEMETADATA:NO /MERGE:.rdata=.text /MANIFEST:NO /EMITPOGOPHASEINFO /DEBUG:NONE /NOEXP /NOIMPLIB /OUT:%OUT%.exe build\%OUT%.obj kernel32.lib user32.lib gdi32.lib opengl32.lib winmm.lib winhttp.lib bcrypt.lib || exit /b 1
for %%f in (%OUT%.exe) do echo %%f: %%~zf bytes (limit 65536)
