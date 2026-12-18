// إعدادات Firebase — انسخها من:
// Firebase Console → ⚙️ Project settings → General → Your apps → Web app → SDK setup and configuration → Config
// (القيم دي مش سرية، الحماية الحقيقية في firestore.rules و storage.rules)
self.FIREBASE_CONFIG = {
  apiKey: "REPLACE_ME",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
};

// مفتاح الإشعارات — من: Project settings → Cloud Messaging → Web Push certificates → Generate key pair
self.VAPID_KEY = "REPLACE_ME";
