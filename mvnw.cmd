@ECHO OFF
REM Minimal Maven wrapper for Windows: uses the distribution in .mvn\wrapper\maven-wrapper.properties
SETLOCAL
SET BASE=%~dp0
FOR /F "usebackq tokens=1,* delims==" %%A IN ("%BASE%.mvn\wrapper\maven-wrapper.properties") DO (IF "%%A"=="distributionUrl" SET URL=%%B)
FOR %%F IN ("%URL%") DO SET ZIP=%%~nxF
SET NAME=%ZIP:-bin.zip=%
IF "%MAVEN_USER_HOME%"=="" SET MAVEN_USER_HOME=%USERPROFILE%\.m2
SET DIST=%MAVEN_USER_HOME%\wrapper\dists\%NAME%
IF NOT EXIST "%DIST%\%NAME%\bin\mvn.cmd" (
  WHERE mvn >NUL 2>&1 && (mvn %* & EXIT /B %ERRORLEVEL%)
  MKDIR "%DIST%" 2>NUL
  ECHO Downloading %URL%
  powershell -NoProfile -Command "Invoke-WebRequest -Uri '%URL%' -OutFile '%DIST%\dist.zip'; Expand-Archive -Path '%DIST%\dist.zip' -DestinationPath '%DIST%' -Force; Remove-Item '%DIST%\dist.zip'"
)
"%DIST%\%NAME%\bin\mvn.cmd" %*
