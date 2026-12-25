// Capacitor 原生打包設定檔（未來若需封裝為 Android .apk 或 iOS Xcode 專案時使用）
const config = {
  appId: 'tw.personal.checkcalendar',
  appName: '票曆 CheckCalendar',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  }
};

export default config;
