@echo off
setlocal
cd /d "C:\Users\ghayt\Desktop\music\Reel" || exit /b 1
set "JAVA_HOME=C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot"
set "ANDROID_HOME=C:\Users\ghayt\AppData\Local\Android\Sdk"
set "PATH=%JAVA_HOME%\bin;%ANDROID_HOME%\platform-tools;%PATH%"
if not exist "%JAVA_HOME%\bin\java.exe" (echo JDK not found & exit /b 1)
if not exist "%ANDROID_HOME%\platform-tools\adb.exe" (echo Android SDK not found & exit /b 1)
if exist node_modules\.vite rmdir /s /q node_modules\.vite
call npm run build || exit /b 1
call npx cap sync android || exit /b 1
cd android || exit /b 1
call gradlew.bat assembleDebug || exit /b 1
copy /y "app\build\outputs\apk\debug\app-debug.apk" "..\Reel.apk" || exit /b 1
cd ..
"%ANDROID_HOME%\platform-tools\adb.exe" install -r Reel.apk
echo DONE: Reel.apk
endlocal
