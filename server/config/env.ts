import dotenv from 'dotenv';

dotenv.config();

export const serverEnv = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  demoMode: process.env.DEMO_MODE !== 'false' && process.env.NODE_ENV !== 'production',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiChatModel: process.env.GEMINI_CHAT_MODEL || 'gemini-4-hydrogen',
  geminiLiveModel: process.env.GEMINI_LIVE_MODEL || 'gemini-4-live',
  geminiEmbeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2',
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0992758110',
  googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '',
  smsWebhookUrl: process.env.SMS_WEBHOOK_URL || '',
  pushVapidPublicKey: process.env.PUSH_VAPID_PUBLIC_KEY || '',
  medicalVisionApiUrl: process.env.MEDICAL_VISION_API_URL || '',
  medicalVisionApiKey: process.env.MEDICAL_VISION_API_KEY || '',
  emailProviderApiKey: process.env.EMAIL_PROVIDER_API_KEY || '',
  aiDailyBudget: Number(process.env.AI_DAILY_BUDGET || 500000),
  maxFileSizeMb: Number(process.env.MAX_FILE_SIZE_MB || 10),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:3000').split(',').map((s) => s.trim()),
};
