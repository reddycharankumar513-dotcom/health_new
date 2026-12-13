export type SupportedLanguage = 'English' | 'Hindi' | 'Telugu' | 'Tamil' | 'Kannada' | 'Malayalam';

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  'English',
  'Hindi',
  'Telugu',
  'Tamil',
  'Kannada',
  'Malayalam',
];

export const UI_LABELS: Record<SupportedLanguage, {
  tagline: string;
  heroTitle: string;
  heroSubtitle: string;
  openPlatform: string;
  emergencySos: string;
  searchPlaceholder: string;
}> = {
  English: {
    tagline: 'One Nation. One Connected Healthcare Ecosystem.',
    heroTitle: 'Connected Clinical Care Across Hospitals, Pharmacies, Labs & Emergency Networks.',
    heroSubtitle: 'Book verified specialists, track live OPD queues, inspect ward beds in 3D, verify pharmacy batches by QR, and coordinate care with a 26-agent Gemini clinical assistant.',
    openPlatform: 'Open Platform',
    emergencySos: 'Emergency SOS (108 / 112)',
    searchPlaceholder: 'Search doctors, hospitals, medicines, or diagnostic tests...',
  },
  Hindi: {
    tagline: 'एक राष्ट्र। एक जुड़ा हुआ स्वास्थ्य तंत्र।',
    heroTitle: 'अस्पतालों, फ़ार्मेसी, लैब और आपातकालीन सेवाओं का एकीकृत डिजिटल नेटवर्क।',
    heroSubtitle: 'सत्यापित डॉक्टरों से अपॉइंटमेंट बुक करें, लाइव OPD कतार देखें, 3D बेड मैप जांचें और बहुभाषी AI स्वास्थ्य सहायक से मार्गदर्शन प्राप्त करें।',
    openPlatform: 'प्लेटफ़ॉर्म खोलें',
    emergencySos: 'आपातकालीन SOS (108 / 112)',
    searchPlaceholder: 'डॉक्टर, अस्पताल, दवाइयाँ या जांच खोजें...',
  },
  Telugu: {
    tagline: 'ఒకే దేశం. ఒకే అనుసంధాన ఆరోగ్య వ్యవస్థ.',
    heroTitle: 'ఆసుపత్రులు, ఫార్మసీలు, ల్యాబ్‌లు మరియు అత్యవసర సేవల ఏకీకృత నెట్‌వర్క్.',
    heroSubtitle: 'నిపుణులైన వైద్యులతో అపాయింట్‌మెంట్ బుక్ చేయండి, లైవ్ OPD క్యూను ట్రాక్ చేయండి మరియు AI ఆరోగ్య సహాయకుడిని ఉపయోగించండి.',
    openPlatform: 'ప్లాట్‌ఫారమ్ తెరవండి',
    emergencySos: 'అత్యవసర SOS (108 / 112)',
    searchPlaceholder: 'వైద్యులు, ఆసుపత్రులు, మందులు లేదా పరీక్షలు వెతకండి...',
  },
  Tamil: {
    tagline: 'ஒரே தேசம். ஒரே இணைந்த சுகாதார அமைப்பு.',
    heroTitle: 'மருத்துவமனைகள், மருந்தகங்கள், ஆய்வகங்கள் மற்றும் அவசர சேவைகளின் ஒருங்கிணைந்த தளம்.',
    heroSubtitle: 'மருத்துவர்களிடம் முன்பதிவு செய்யுங்கள், நேரடி வரிசையைப் பாருங்கள், மற்றும் AI சுகாதார உதவியாளரைப் பயன்படுத்துங்கள்.',
    openPlatform: 'தளத்தைத் திற',
    emergencySos: 'அவசர SOS (108 / 112)',
    searchPlaceholder: 'மருத்துவர்கள், மருத்துவமனைகள், மருந்துகள் தேடுங்கள்...',
  },
  Kannada: {
    tagline: 'ಒಂದು ರಾಷ್ಟ್ರ. ಒಂದು ಸಂಪರ್ಕಿತ ಆರೋಗ್ಯ ವ್ಯವಸ್ಥೆ.',
    heroTitle: 'ಆಸ್ಪತ್ರೆಗಳು, ಔಷಧಾಲಯಗಳು, ಲ್ಯಾಬ್‌ಗಳು ಮತ್ತು ತುರ್ತು ಸೇವೆಗಳ ಏಕೀಕೃತ ಜಾಲ.',
    heroSubtitle: 'ವೈದ್ಯರ ಭೇಟಿ ಕಾಯ್ದಿರಿಸಿ, ಲೈವ್ OPD ಸರದಿಯನ್ನು ಟ್ರ್ಯಾಕ್ ಮಾಡಿ ಮತ್ತು AI ಆರೋಗ್ಯ ಸಹಾಯಕರ ಮಾರ್ಗದರ್ಶನ ಪಡೆಯಿರಿ.',
    openPlatform: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತೆರೆಯಿರಿ',
    emergencySos: 'ತುರ್ತು SOS (108 / 112)',
    searchPlaceholder: 'ವೈದ್ಯರು, ಆಸ್ಪತ್ರೆಗಳು, ಔಷಧಿಗಳನ್ನು ಹುಡುಕಿ...',
  },
  Malayalam: {
    tagline: 'ഒരു രാഷ്ട്രം. ഒരു സംയോജിത ആരോഗ്യ ശൃംഖല.',
    heroTitle: 'ആശുപത്രികൾ, ഫാർമസികൾ, ലാബുകൾ, അടിയന്തര സേവനങ്ങൾ എന്നിവയുടെ ഏകീകൃത പ്ലാറ്റ്‌ഫോം.',
    heroSubtitle: 'ഡോക്ടർമാരെ ബുക്ക് ചെയ്യുക, തത്സമയ ക്യൂ കാണുക, AI ആരോഗ്യ സഹായിയുമായി സംവദിക്കുക.',
    openPlatform: 'പ്ലാറ്റ്ഫോം തുറക്കുക',
    emergencySos: 'അടിയന്തര SOS (108 / 112)',
    searchPlaceholder: 'ഡോക്ടർമാർ, ആശുപത്രികൾ, മരുന്നുകൾ തിരയുക...',
  },
};
