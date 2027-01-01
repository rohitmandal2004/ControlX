# Keep Capacitor and ControlX JS bridge classes intact during R8 minification
-keep class com.controlx.remote.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.getcapacitor.** { *; }
-keepattributes JavascriptInterface
-keepattributes *Annotation*
