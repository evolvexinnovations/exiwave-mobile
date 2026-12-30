@echo off
setlocal
title ExiWave APK build
set "SRC=C:\Users\gowth\IdeaProjects\exiwave-mobile"
set "DST=C:\ew2"
set "LOG=%SRC%\build-apk.log"
set CI=1
set EXPO_NO_TELEMETRY=1
rem 11 Dec: every build gets the next build number (app version 1.1.N). Saved only when the build succeeds.
set "BUILDNO=0"
if exist "%SRC%\build-number.txt" set /p BUILDNO=<"%SRC%\build-number.txt"
set /a EXIWAVE_BUILD_NUMBER=%BUILDNO%+1
echo [%date% %time%] STEP robocopy > "%LOG%"
echo ExiWave APK build started. Progress is written to build-apk.log - please leave this window open.
robocopy "%SRC%" "%DST%" /MIR /XD "%SRC%\node_modules" "%SRC%\android" "%DST%\android" "%DST%\node_modules" "%SRC%\.git" "%SRC%\.expo" "%SRC%\ios" /XF build-apk.log build-apk.bat ExiWave-release.apk ExiWave-release-32bit.apk ExiWave-release.aab build-number.txt /NFL /NDL /NJH /NP >> "%LOG%" 2>&1
if %ERRORLEVEL% GEQ 8 goto :fail
cd /d "%DST%" || goto :fail
echo [%date% %time%] STEP npm install >> "%LOG%"
call npm install --no-audit --no-fund >> "%LOG%" 2>&1
if errorlevel 1 goto :fail
echo [%date% %time%] STEP unlock android >> "%LOG%"
rem Stop Gradle daemons that keep C:\ew\android locked (EBUSY on prebuild --clean), then remove the folder ourselves.
if exist "%DST%\android\gradlew.bat" ( pushd "%DST%\android" & call gradlew.bat --stop >> "%LOG%" 2>&1 & popd )
rem (java.exe no longer killed: building in a fresh folder, so your IDE is safe)
taskkill /F /IM adb.exe /T >> "%LOG%" 2>&1
if exist "%DST%\android" rd /s /q "%DST%\android" >> "%LOG%" 2>&1
if exist "%DST%\android" ( timeout /t 3 /nobreak > nul & rd /s /q "%DST%\android" >> "%LOG%" 2>&1 )
if exist "%DST%\android" ( move "%DST%\android" "%DST%\android_stale_%RANDOM%" >> "%LOG%" 2>&1 )
if exist "%DST%\android" ( echo Could not remove %DST%\android - close any window using it >> "%LOG%" & goto :fail )
echo [%date% %time%] STEP prebuild >> "%LOG%"
call npx expo prebuild --platform android --clean --no-install >> "%LOG%" 2>&1
if errorlevel 1 goto :fail
echo [%date% %time%] STEP gradle assembleRelease >> "%LOG%"
cd /d "%DST%\android" || goto :fail
rem Native C++ compile ran out of memory with 4 ABIs in parallel: build arm64 only, limit workers.
call gradlew.bat assembleRelease --console=plain --max-workers=2 -PreactNativeArchitectures=arm64-v8a,armeabi-v7a -Dorg.gradle.jvmargs="-Xmx3g -XX:MaxMetaspaceSize=768m" >> "%LOG%" 2>&1
if errorlevel 1 goto :fail
rem 15 Dec: one APK per CPU type (plugins/withReleaseOptimizations.js). ExiWave-release.apk = 64-bit phones (almost all),
rem ExiWave-release-32bit.apk = older 32-bit phones. EXIWAVE_ABI_SPLITS=0 builds the single APK as before.
set "OUT=app\build\outputs\apk\release"
if exist "%OUT%\app-arm64-v8a-release.apk" (
  copy /Y "%OUT%\app-arm64-v8a-release.apk" "%SRC%\ExiWave-release.apk" >> "%LOG%" 2>&1
  if errorlevel 1 goto :fail
  copy /Y "%OUT%\app-armeabi-v7a-release.apk" "%SRC%\ExiWave-release-32bit.apk" >> "%LOG%" 2>&1
  if errorlevel 1 goto :fail
) else (
  copy /Y "%OUT%\app-release.apk" "%SRC%\ExiWave-release.apk" >> "%LOG%" 2>&1
  if errorlevel 1 goto :fail
)
rem Play Store bundle (AAB) only when asked: set EXIWAVE_AAB=1 before running this file.
if "%EXIWAVE_AAB%"=="1" (
  echo [%date% %time%] STEP gradle bundleRelease >> "%LOG%"
  call gradlew.bat bundleRelease --console=plain --max-workers=2 -PreactNativeArchitectures=arm64-v8a,armeabi-v7a -Dorg.gradle.jvmargs="-Xmx3g -XX:MaxMetaspaceSize=768m" >> "%LOG%" 2>&1
  if errorlevel 1 goto :fail
  copy /Y "app\build\outputs\bundle\release\app-release.aab" "%SRC%\ExiWave-release.aab" >> "%LOG%" 2>&1
  if errorlevel 1 goto :fail
)
> "%SRC%\build-number.txt" echo %EXIWAVE_BUILD_NUMBER%
echo [%date% %time%] BUILD-SUCCESS - app version 1.1.%EXIWAVE_BUILD_NUMBER% >> "%LOG%"
echo.
echo BUILD SUCCESS - ExiWave 1.1.%EXIWAVE_BUILD_NUMBER% - APK copied to %SRC%\ExiWave-release.apk
timeout /t 15
exit /b 0
:fail
echo [%date% %time%] BUILD-FAILED >> "%LOG%"
echo.
echo BUILD FAILED - see build-apk.log
pause
exit /b 1
