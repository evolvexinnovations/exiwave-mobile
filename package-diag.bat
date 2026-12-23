@echo off
set "LOG=C:\Users\gowth\IdeaProjects\exiwave-mobile\package-diag.log"
echo [%date% %time%] free space > "%LOG%"
fsutil volume diskfree C: >> "%LOG%" 2>&1
cd /d C:\ew\android || goto :end
echo [%date% %time%] packageRelease --stacktrace >> "%LOG%"
call gradlew.bat :app:packageRelease --stacktrace --console=plain >> "%LOG%" 2>&1
if errorlevel 1 (echo PACKAGE FAILED - see package-diag.log) else (copy /Y "app\build\outputs\apk\release\app-release.apk" "C:\Users\gowth\IdeaProjects\exiwave-mobile\ExiWave-release.apk" >> "%LOG%" 2>&1 & echo PACKAGE OK - APK copied)
:end
pause
