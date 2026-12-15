import { randomBytes } from "node:crypto";
import { LANGUAGES, type LangCode } from "@/lib/lang";
import { clickToChat, waNumber } from "@/lib/whatsapp";

/* Real customer interviews without an interviewer: the founder sends a private link on WhatsApp; the respondent answers
   each question by voice note (up to 30 seconds, Sarvam's synchronous limit) or by text, in their own language.
   Audio is transcribed and discarded; only the sealed transcript is kept. */

export const MAX_VOICE_SECONDS = 30;
export const MAX_AUDIO_BYTES = 2_500_000; // 30 s of opus/aac is well under 1 MB; anything larger is not a voice note
export const AUDIO_TYPES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/aac", "audio/wav", "audio/x-m4a"];
export const MAX_TEXT_ANSWER = 1500;

export const newToken = () => randomBytes(24).toString("base64url");
export const validToken = (t: any) => typeof t === "string" && /^[A-Za-z0-9_-]{24,64}$/.test(t);

/** Kathavi language → Sarvam speech code (Odia is od-IN there). Hinglish is spoken Hindi. */
export const SARVAM_CODE: Record<LangCode, string> = { en: "en-IN", "hi-Latn": "hi-IN", hi: "hi-IN", mr: "mr-IN", ta: "ta-IN", te: "te-IN", bn: "bn-IN", or: "od-IN", kn: "kn-IN", gu: "gu-IN" };

/** The WhatsApp message the founder sends, in the respondent's language. No sales pitch: it asks for help. */
const INVITE: Record<LangCode, (name: string, link: string) => string> = {
  en: (n, l) => `Hi! I'm working on ${n} and would really value 5 minutes of your experience. No right or wrong answers, just voice notes in your own words: ${l}`,
  "hi-Latn": (n, l) => `Namaste! Main ${n} par kaam kar raha/rahi hoon. Aapke 5 minute aur aapka anubhav bahut kaam aayega. Koi sahi-galat jawab nahi, bas apne shabdon mein voice note: ${l}`,
  hi: (n, l) => `नमस्ते! मैं ${n} पर काम कर रहा/रही हूँ। आपके 5 मिनट और आपका अनुभव बहुत काम आएगा। कोई सही-गलत जवाब नहीं, बस अपने शब्दों में वॉइस नोट: ${l}`,
  mr: (n, l) => `नमस्कार! मी ${n} वर काम करत आहे. तुमची 5 मिनिटं आणि तुमचा अनुभव खूप मोलाचा ठरेल. बरोबर-चूक असं काही नाही, फक्त तुमच्या शब्दांत व्हॉइस नोट: ${l}`,
  ta: (n, l) => `வணக்கம்! நான் ${n} பற்றி வேலை செய்கிறேன். உங்கள் 5 நிமிடங்களும் அனுபவமும் மிகவும் உதவும். சரி தவறு என்று எதுவும் இல்லை, உங்கள் வார்த்தைகளில் குரல் குறிப்பு போதும்: ${l}`,
  te: (n, l) => `నమస్తే! నేను ${n} మీద పని చేస్తున్నాను. మీ 5 నిమిషాలు, మీ అనుభవం చాలా సహాయపడతాయి. సరైన లేదా తప్పు జవాబులు లేవు, మీ మాటల్లో వాయిస్ నోట్ చాలు: ${l}`,
  bn: (n, l) => `নমস্কার! আমি ${n} নিয়ে কাজ করছি। আপনার ৫ মিনিট আর আপনার অভিজ্ঞতা খুব কাজে লাগবে। ঠিক-ভুল কোনো উত্তর নেই, শুধু নিজের ভাষায় ভয়েস নোট: ${l}`,
  or: (n, l) => `ନମସ୍କାର! ମୁଁ ${n} ଉପରେ କାମ କରୁଛି। ଆପଣଙ୍କ 5 ମିନିଟ୍ ଓ ଅଭିଜ୍ଞତା ବହୁତ କାମରେ ଆସିବ। ଠିକ୍-ଭୁଲ ଉତ୍ତର ନାହିଁ, କେବଳ ନିଜ ଭାଷାରେ ଭଏସ୍ ନୋଟ୍: ${l}`,
  kn: (n, l) => `ನಮಸ್ಕಾರ! ನಾನು ${n} ಬಗ್ಗೆ ಕೆಲಸ ಮಾಡುತ್ತಿದ್ದೇನೆ. ನಿಮ್ಮ 5 ನಿಮಿಷ ಮತ್ತು ಅನುಭವ ತುಂಬಾ ಉಪಯೋಗವಾಗುತ್ತದೆ. ಸರಿ-ತಪ್ಪು ಉತ್ತರಗಳಿಲ್ಲ, ನಿಮ್ಮ ಮಾತಿನಲ್ಲೇ ವಾಯ್ಸ್ ನೋಟ್ ಸಾಕು: ${l}`,
  gu: (n, l) => `નમસ્તે! હું ${n} પર કામ કરી રહ્યો/રહી છું. તમારી 5 મિનિટ અને તમારો અનુભવ બહુ કામ લાગશે. સાચું-ખોટું કંઈ નથી, બસ તમારા શબ્દોમાં વૉઇસ નોટ: ${l}`,
};
export function inviteText(lang: LangCode, ventureName: string, link: string) { return (INVITE[lang] || INVITE.en)(ventureName, link); }
export function inviteLink(lang: LangCode, ventureName: string, link: string, phone?: string) {
  const text = inviteText(lang, ventureName, link);
  return phone ? clickToChat(waNumber(phone), text) : `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Respondent page labels in each language (consent, record, send). Short on purpose: this is read on a phone. */
export const RESPONDENT_UI: Record<LangCode, { consent: string; agree: string; record: string; stop: string; send: string; type: string; next: string; done: string; thanks: string; privacy: string }> = {
  en: { consent: "Your answers help a founder understand people like you. We keep the words you say, not your voice recording, and never show your name.", agree: "I agree, start", record: "Hold to record", stop: "Release to stop", send: "Send answer", type: "Or type your answer", next: "Next question", done: "Finish", thanks: "Thank you! Your answers have been sent.", privacy: "Voice is turned into text and then deleted." },
  "hi-Latn": { consent: "Aapke jawab ek founder ko aap jaise logon ko samajhne mein madad karenge. Hum aapke shabd rakhte hain, aapki awaaz ki recording nahi, aur aapka naam kabhi nahi dikhate.", agree: "Main sahmat hoon, shuru karein", record: "Record karne ke liye dabaye rakhein", stop: "Rokne ke liye chhodein", send: "Jawab bhejein", type: "Ya apna jawab likhein", next: "Agla sawaal", done: "Khatam", thanks: "Dhanyavaad! Aapke jawab bhej diye gaye.", privacy: "Awaaz ko text mein badal kar delete kar diya jaata hai." },
  hi: { consent: "आपके जवाब एक फ़ाउंडर को आप जैसे लोगों को समझने में मदद करेंगे। हम आपके शब्द रखते हैं, आपकी आवाज़ की रिकॉर्डिंग नहीं, और आपका नाम कभी नहीं दिखाते।", agree: "मैं सहमत हूँ, शुरू करें", record: "रिकॉर्ड करने के लिए दबाए रखें", stop: "रोकने के लिए छोड़ें", send: "जवाब भेजें", type: "या अपना जवाब लिखें", next: "अगला सवाल", done: "खत्म", thanks: "धन्यवाद! आपके जवाब भेज दिए गए।", privacy: "आवाज़ को टेक्स्ट में बदलकर हटा दिया जाता है।" },
  mr: { consent: "तुमची उत्तरं एका फाउंडरला तुमच्यासारख्या लोकांना समजून घ्यायला मदत करतील. आम्ही तुमचे शब्द ठेवतो, आवाजाचं रेकॉर्डिंग नाही, आणि तुमचं नाव कधीच दाखवत नाही.", agree: "मला मान्य आहे, सुरू करा", record: "रेकॉर्ड करण्यासाठी दाबून ठेवा", stop: "थांबवण्यासाठी सोडा", send: "उत्तर पाठवा", type: "किंवा उत्तर लिहा", next: "पुढचा प्रश्न", done: "पूर्ण", thanks: "धन्यवाद! तुमची उत्तरं पाठवली आहेत.", privacy: "आवाज मजकुरात बदलून काढून टाकला जातो." },
  ta: { consent: "உங்கள் பதில்கள் உங்களைப் போன்றவர்களைப் புரிந்துகொள்ள ஒரு நிறுவனருக்கு உதவும். உங்கள் வார்த்தைகளை மட்டும் வைத்திருப்போம், குரல் பதிவை அல்ல; உங்கள் பெயரைக் காட்ட மாட்டோம்.", agree: "சம்மதம், தொடங்கு", record: "பதிவு செய்ய அழுத்திப் பிடிக்கவும்", stop: "நிறுத்த விடவும்", send: "பதிலை அனுப்பு", type: "அல்லது பதிலை எழுதவும்", next: "அடுத்த கேள்வி", done: "முடி", thanks: "நன்றி! உங்கள் பதில்கள் அனுப்பப்பட்டன.", privacy: "குரல் உரையாக மாற்றப்பட்டு நீக்கப்படும்." },
  te: { consent: "మీ జవాబులు మీలాంటి వారిని అర్థం చేసుకోవడానికి ఒక వ్యవస్థాపకుడికి సహాయపడతాయి. మీ మాటలు మాత్రమే ఉంచుతాం, మీ గొంతు రికార్డింగ్ కాదు; మీ పేరు ఎప్పుడూ చూపించం.", agree: "అంగీకరిస్తున్నాను, మొదలుపెట్టండి", record: "రికార్డ్ చేయడానికి నొక్కి పట్టుకోండి", stop: "ఆపడానికి వదలండి", send: "జవాబు పంపండి", type: "లేదా జవాబు రాయండి", next: "తదుపరి ప్రశ్న", done: "ముగించు", thanks: "ధన్యవాదాలు! మీ జవాబులు పంపబడ్డాయి.", privacy: "గొంతును వచనంగా మార్చి తొలగిస్తాం." },
  bn: { consent: "আপনার উত্তর একজন প্রতিষ্ঠাতাকে আপনার মতো মানুষদের বুঝতে সাহায্য করবে। আমরা আপনার কথাগুলো রাখি, কণ্ঠের রেকর্ডিং নয়, আর আপনার নাম কখনও দেখাই না।", agree: "আমি রাজি, শুরু করুন", record: "রেকর্ড করতে চেপে ধরুন", stop: "থামাতে ছেড়ে দিন", send: "উত্তর পাঠান", type: "অথবা উত্তর লিখুন", next: "পরের প্রশ্ন", done: "শেষ", thanks: "ধন্যবাদ! আপনার উত্তর পাঠানো হয়েছে।", privacy: "কণ্ঠস্বর লেখায় বদলে মুছে ফেলা হয়।" },
  or: { consent: "ଆପଣଙ୍କ ଉତ୍ତର ଜଣେ ପ୍ରତିଷ୍ଠାତାଙ୍କୁ ଆପଣଙ୍କ ଭଳି ଲୋକଙ୍କୁ ବୁଝିବାରେ ସାହାଯ୍ୟ କରିବ। ଆମେ ଆପଣଙ୍କ କଥା ରଖୁ, ସ୍ୱରର ରେକର୍ଡିଂ ନୁହେଁ, ଆଉ ଆପଣଙ୍କ ନାମ କେବେ ଦେଖାଉନାହୁଁ।", agree: "ମୁଁ ରାଜି, ଆରମ୍ଭ କରନ୍ତୁ", record: "ରେକର୍ଡ କରିବାକୁ ଦବାଇ ରଖନ୍ତୁ", stop: "ବନ୍ଦ କରିବାକୁ ଛାଡ଼ନ୍ତୁ", send: "ଉତ୍ତର ପଠାନ୍ତୁ", type: "କିମ୍ବା ଉତ୍ତର ଲେଖନ୍ତୁ", next: "ପରବର୍ତ୍ତୀ ପ୍ରଶ୍ନ", done: "ଶେଷ", thanks: "ଧନ୍ୟବାଦ! ଆପଣଙ୍କ ଉତ୍ତର ପଠାଯାଇଛି।", privacy: "ସ୍ୱରକୁ ଲେଖାରେ ବଦଳାଇ ବିଲୋପ କରାଯାଏ।" },
  kn: { consent: "ನಿಮ್ಮ ಉತ್ತರಗಳು ನಿಮ್ಮಂತಹ ಜನರನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳಲು ಒಬ್ಬ ಸಂಸ್ಥಾಪಕರಿಗೆ ನೆರವಾಗುತ್ತವೆ. ನಿಮ್ಮ ಮಾತುಗಳನ್ನು ಮಾತ್ರ ಇಡುತ್ತೇವೆ, ಧ್ವನಿ ರೆಕಾರ್ಡಿಂಗ್ ಅಲ್ಲ; ನಿಮ್ಮ ಹೆಸರನ್ನು ಎಂದಿಗೂ ತೋರಿಸುವುದಿಲ್ಲ.", agree: "ಒಪ್ಪುತ್ತೇನೆ, ಪ್ರಾರಂಭಿಸಿ", record: "ರೆಕಾರ್ಡ್ ಮಾಡಲು ಒತ್ತಿ ಹಿಡಿಯಿರಿ", stop: "ನಿಲ್ಲಿಸಲು ಬಿಡಿ", send: "ಉತ್ತರ ಕಳುಹಿಸಿ", type: "ಅಥವಾ ಉತ್ತರ ಬರೆಯಿರಿ", next: "ಮುಂದಿನ ಪ್ರಶ್ನೆ", done: "ಮುಗಿಸಿ", thanks: "ಧನ್ಯವಾದಗಳು! ನಿಮ್ಮ ಉತ್ತರಗಳನ್ನು ಕಳುಹಿಸಲಾಗಿದೆ.", privacy: "ಧ್ವನಿಯನ್ನು ಪಠ್ಯವಾಗಿ ಬದಲಿಸಿ ಅಳಿಸಲಾಗುತ್ತದೆ." },
  gu: { consent: "તમારા જવાબો એક સ્થાપકને તમારા જેવા લોકોને સમજવામાં મદદ કરશે. અમે તમારા શબ્દો રાખીએ છીએ, અવાજનું રેકોર્ડિંગ નહીં, અને તમારું નામ ક્યારેય બતાવતા નથી.", agree: "હું સંમત છું, શરૂ કરો", record: "રેકોર્ડ કરવા દબાવી રાખો", stop: "રોકવા છોડો", send: "જવાબ મોકલો", type: "અથવા જવાબ લખો", next: "આગળનો પ્રશ્ન", done: "પૂર્ણ", thanks: "આભાર! તમારા જવાબો મોકલાઈ ગયા છે.", privacy: "અવાજને લખાણમાં ફેરવીને કાઢી નાખવામાં આવે છે." },
};
export const languageName = (l: LangCode) => LANGUAGES[l].name;

/** Checks an uploaded answer before any money is spent on transcription. */
export function checkAudio(type: string, bytes: number, seconds: number) {
  const base = (type || "").split(";")[0].trim().toLowerCase();
  if (!AUDIO_TYPES.includes(base)) return "That recording format is not supported. Try again from WhatsApp's browser or Chrome.";
  if (bytes < 800) return "The recording is empty. Hold the button while you speak.";
  if (bytes > MAX_AUDIO_BYTES) return "The recording is too large. Keep each answer under 30 seconds.";
  if (!(seconds > 0.5) || seconds > MAX_VOICE_SECONDS + 1) return "Keep each answer between 1 and 30 seconds. You can send several answers to one question.";
  return null;
}
