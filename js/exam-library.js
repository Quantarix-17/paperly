// ========================================================================
// EXAM LIBRARY — MCQ + OMR (Compact / Classic / Grid 2×2 / Auto)
// ------------------------------------------------------------------------
// v1.9.0:
//   • ★ Clarify উত্তর মনে থাকে: planner-এর AI প্রশ্নের উত্তর (ক্লাস/সংখ্যা/কাঠিন্য/OMR) option
//     লেখা থেকেও পার্স হয় (বাংলা সংখ্যাসহ), outline অনুমোদনের পর আর জিজ্ঞেস করা হয় না।
//     এক রাউন্ডের বেশি clarify নয় — বাকিটা sensible default (২৫ প্রশ্ন, মিশ্র, OMR auto)।
//     ক্লাসের option-এ প্রশ্নসংখ্যা বান্ডল করা যাবে না (sanitizeExamClarify)।
// v1.8.1:
//   • ★ OMR: চাওয়া সবগুলো ঘর অবশ্যই পেজে বসে (fitOmrBlock — আসল রেন্ডারে মেপে কলাম/বাবল ঠিক করে;
//     আগের মতো ঘরের সংখ্যা কমে না, নিচের সারি কেটেও যায় না)। শুধু-OMR সীমা ৬০০।
// v1.8.0:
//   • ★ OMR বাবল এখন ফন্ট দিয়ে আঁকা (fonts/NazrulOMR-Regular.ttf): বৃত্ত আঁকার CSS/কোডিং বাদ,
//     শুধু অক্ষরটা Nazrul OMR ফন্টে লেখা হয় (omrBubbleHtml). ফন্ট না পেলে পুরনো CSS-বৃত্ত ফলব্যাক।
// v1.7.0:
//   • ★ নতুন "grid" (২×২ অপশন) OMR টেমপ্লেট — ১০ কলাম/সারি, ২ সারি অপশন
//   • ★ "auto" মোড: জায়গা থাকলে grid (সুন্দর), না হলে compact
//   • Clarify-এ নতুন অপশন: না / চাই (auto) / চাই (গ্রিড) / চাই (কমপ্যাক্ট)
//   • সব স্টাইল exact count দেয় (dynamic bubble sizing)
// ========================================================================
(function () {
  'use strict';
  const root = (typeof window !== 'undefined') ? window : globalThis;

  const EXAM_LIBRARY = {
    version: '1.9.0',
    enabled: true,

    detect: {
      patterns: [
        'প্রশ্নপত্র', 'question\\s*paper', 'exam\\s*paper', 'এমসিকিউ', '\\bmcqs?\\b',
        'বহুনির্বাচন[িী]', 'বহুপদী', 'মডেল\\s*টেস্ট', 'model\\s*test',
        '(?:পরীক্ষ[াএ]\\S*|exam|test)[^\\n]{0,25}(?:প্রশ্ন|questions?)',
        '(?:প্রশ্ন|questions?)[^\\n]{0,25}(?:পরীক্ষ[াএ]\\S*|exam\\b)',
        'কুইজ', '\\bquiz\\b', 'টিক\\s*প্রশ্ন', '\\btick\\b',
        'ওএমআর', '\\bomr\\b', 'উত্তরপত্র', 'answer\\s*sheet',
        'পরীক্ষা\\s*(?:তৈরি|তৈরী|বানাও|বানান|করো|করুন)',
        '\\b(?:create|make|build|generate|give)\\s+(?:an?\\s+)?(?:exam|test|paper|mcq)'
      ],
      omrOnlyPatterns: [
        'শুধু\\s*(?:একটি\\s*|একটা\\s*)?(?:ওএমআর|ওমআর|omr)',
        '(?:ওএমআর|ওমআর|omr)\\s*শিট\\s*(?:শুধু|মাত্র)',
        '(?:শুধু|মাত্র|একটি|একটা)\\s*(?:ওএমআর|ওমআর|omr)\\s*(?:শিট)?\\s*(?:তৈরি|বানাও|বানিয়ে|বানাতে|দাও|দিন|চাই|করো|করুন)',
        '(?:ওএমআর|ওমআর|omr)\\s*(?:শিট)?\\s*(?:তৈরি\\s*করো|বানাও|বানিয়ে\\s*দাও|দাও|দিন|চাই)',
        '(?:ওএমআর|ওমআর|omr)\\s*(?:শিট)?\\s*(?:তৈরি|বানাও|বানান|বানিয়ে|দাও|দিন|করো|করুন|চাই)',
        '(?:^|[\\s।,.;])(?:only|just)\\s+(?:the\\s+)?(?:an?\\s+)?(?:omr|ওএমআর|ওমআর)',
        '(?:omr|ওএমআর|ওমআর)\\s+(?:only|just)',
        '\\b(?:create|make|generate|build|give|need|want|produce|render)\\s+(?:me\\s+)?(?:an?\\s+)?(?:omr|ওএমআর|ওমআর)(?:\\s+(?:sheet|answer\\s*sheet))?\\b',
        '\\b(?:omr|ওএমআর|ওমআর)\\s+(?:sheet|answer\\s*sheet)\\s*(?:only|just|please|now)?\\s*[.!?]?$',
        '^(?:please\\s+)?(?:create|make|generate|build|give|need|want)\\s+(?:me\\s+)?(?:an?\\s+)?(?:omr|ওএমআর|ওমআর)(?:\\s+(?:sheet|answer\\s*sheet))?\\s*[.!?]?$',
        '^\\s*(?:omr|ওএমআর|ওমআর)\\s*(?:sheet|শিট)?\\s*[.!?]?$'
      ],
      omrNotOnlyPatterns: [
        'প্রশ্ন\\s*(?:সহ|সহকারে|আর|এবং|ও|দিয়ে|সহযোগে)',
        'questions?\\s*(?:with|and|along|plus)',
        '\\d+\\s*(?:টি|টা)?\\s*প্রশ্ন',
        '\\d+\\s*questions?',
        'প্রশ্নপত্র', 'question\\s*paper',
        '\\bquiz\\b', 'কুইজ', '\\btick\\b', 'টিক\\s*প্রশ্ন',
        '\\bmcqs?\\b', 'এমসিকিউ', 'বহুনির্বাচন[িী]'
      ],
      topicFillerWords: [
        'পরীক্ষা','পরীক্ষার','পরীক্ষায়','প্রশ্নপত্র','প্রশ্ন','প্রশ্নের','তৈরি','তৈরী','বানাও','বানিয়ে',
        'বানান','দাও','দিন','করো','কর','করুন','চাই','জন্য','একটি','একটা','ওএমআর','সহ','ছাড়া',
        'পেজ','পৃষ্ঠা','মডেল','টেস্ট','এমসিকিউ','বহুনির্বাচনি','বহুনির্বাচনী','বহুপদী','নির্বাচনী',
        'মানের','মান','টি','টা','নিয়ে','আমাকে','আমার','সহজ','মাঝারি','কঠিন','মিশ্র','যুক্ত','লাগবে',
        'omr','mcq','mcqs','exam','test','model','question','questions','paper','create','make','generate',
        'for','a','an','the','of','with','without','page','pages','easy','medium','hard','mixed',
        'please','need','want','me','on','about','and','quiz','tick','কুইজ','টিক','টিক্চিহ্ন','উত্তরপত্র',
        'শুধু','only','just','sheet','শিট','answer','build','give','produce','render','grid','গ্রিড'
      ]
    },

    defaults: {
      optionsPerQuestion: 4,
      minutesPerQuestion: 1,
      marksPerQuestion: 1,
      showPerQuestionMark: true,
      maxQuestions: 200,        // AI-র লেখা প্রশ্ন
      maxOmrBubbles: 600,       // শুধু OMR শিট — যত চাইবে তত দেবে (এই সীমা পর্যন্ত)
      batchSize: 20,
      shuffleOptions: true,
      includeAnswerKey: false,   // শুধু উত্তর চাইলে default ON (parseExamAnswers); 'উত্তরমালা আলাদা পেজে' option
      minFontPt: 9,              // এর নিচে shrink নয় — বরং আরো পেজ (paginate)
      minBubblePx: 9,            // OMR বাবল এর নিচে গেলে সতর্কবার্তা + পেজ ভাগ
      questionsPerPageEstimate: { first: 20, other: 26 },
      countOptionFractions: [0.5, 0.75, 1, 1.25],
      defaultCount: 25,          // এক রাউন্ড clarify-এর পরও সংখ্যা অজানা থাকলে (BD MCQ স্ট্যান্ডার্ড)
      defaultOmrOnlyCount: 50,   // শুধু-OMR-এ সংখ্যা অজানা থাকলে
      defaultDifficulty: 'mixed',
      omrOnlyPerPage: { compact: 100, full: 50, grid: 100 }
    },

    layout: {
      pageContentWidthPx: 678,
      pageContentHeightPx: 985,
      columnGapPx: 20,
      columnRule: '1px solid #444',
      fontSizesPt: [10, 9.5, 9, 8.5, 8],
      lineHeight: 1.38,
      questionGapPx: 7,
      optionWideChars: 22,
      titlePt: 15, subtitlePt: 10.5, metaPt: 10.5,
      color: '#111',
      fontStack: "'Times New Roman','Tinos','Liberation Serif',Times,'Kalpurush',serif",

      // কমপ্যাক্ট: ১০ কলাম, স্ট্যাক করা ছোট বৃত্ত
      omrCompact: {
        questionsPerRow: 10, bubblePx: 11, numFontPt: 9,
        gapPx: 2, rowGapPx: 6,
        headerBg: '#dcdcdc', rowShade: '#ededed',
        optionBorderRadius: '3px', optionBorderColor: '#000'
      },

      // ক্লাসিক: দুই কলাম, আড়াআড়ি বড় বৃত্ত
      omrClassic: {
        columns: 2, bubblePx: 26, bubbleFontPt: 13, numFontPt: 16,
        rowGapPx: 10, optionGapPx: 10, numberWidthPx: 32, columnGapPx: 30,
        rowBorder: '1px dotted #ccc', rowPadding: '4px 8px'
      },

      // ★★★ NEW: গ্রিড ২×২ — ১০ কলাম, ২ সারি অপশন (সবচেয়ে সুন্দর) ★★★
      omrGrid: {
        questionsPerRow: 10,
        bubblePx: 26,
        bubbleFontPx: 15,
        numFontPx: 12,
        gapPx: 5,
        rowGapPx: 12,
        cellPaddingPx: 4,
        headerPadPx: 4,
        optionGapPx: 4,
        headerBg: '#dcdcdc',
        rowShade: '#ededed',
        optionBorderColor: '#000'
      },

      omr: { gapBelowQuestionsPx: 8 }
    },

    labels: {
      bn: {
        time: 'সময়', minutes: 'মিনিট', fullMarks: 'পূর্ণমান', perQuestion: 'প্রতিটি প্রশ্নের মান',
        omrTitle: 'OMR উত্তরপত্র', name: 'নাম', roll: 'রোল', cls: 'শ্রেণি', date: 'তারিখ',
        omrNote: 'সঠিক উত্তরের বৃত্তটি কালো কলমে সম্পূর্ণ ভরাট করো। একটি প্রশ্নে একটির বেশি বৃত্ত ভরাট করো না।',
        answerKey: 'উত্তরমালা', options: ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'], digits: '০১২৩৪৫৬৭৮৯'
      },
      en: {
        time: 'Time', minutes: 'minutes', fullMarks: 'Full Marks', perQuestion: 'Marks per question',
        omrTitle: 'OMR Answer Sheet', name: 'Name', roll: 'Roll', cls: 'Class', date: 'Date',
        omrNote: 'Fill the correct bubble completely with a black pen. Do not mark more than one bubble per question.',
        answerKey: 'Answer Key', options: ['A', 'B', 'C', 'D', 'E', 'F'], digits: '0123456789'
      }
    },

    clarify: {
      order: ['pages', 'omr', 'difficulty', 'count'],
      topic: {
        bn: 'কোন বিষয় বা অধ্যায়ের ওপর পরীক্ষার প্রশ্ন তৈরি করব? বিষয়টি লিখে পাঠাও।',
        en: 'কোন বিষয় বা অধ্যায়ের ওপর পরীক্ষার প্রশ্ন তৈরি করব? বিষয়টি লিখে পাঠাও।'
      },
      createWhat: {
        bn: 'কী তৈরি করব? নিচের অপশন থেকে বেছে নাও।',
        en: 'কী তৈরি করব? নিচের অপশন থেকে বেছে নাও।'
      },
      createWhatOptions: {
        omrOnly:          { bn: 'শুধু OMR শিট',            en: 'শুধু OMR শিট' },
        questionsOnly:    { bn: 'প্রশ্নপত্র (OMR ছাড়া)',    en: 'প্রশ্নপত্র (OMR ছাড়া)' },
        questionsPlusOmr: { bn: 'প্রশ্ন + OMR',             en: 'প্রশ্ন + OMR' }
      },
      pages: {
        bn: 'প্রশ্নপত্র কত পেজ জুড়ে তৈরি করব?',
        en: 'প্রশ্নপত্র কত পেজ জুড়ে তৈরি করব?',
        options: [
          { value: 1, bn: '১ পেজ', en: '১ পেজ' },
          { value: 2, bn: '২ পেজ', en: '২ পেজ' },
          { value: 3, bn: '৩ পেজ', en: '৩ পেজ' },
          { value: 4, bn: '৪ পেজ', en: '৪ পেজ' }
        ], max: 12
      },
      // ★★★ OMR — auto + grid যোগ ★★★
      omr: {
        bn: 'OMR উত্তরপত্র যুক্ত করতে চাও?',
        en: 'OMR উত্তরপত্র যুক্ত করতে চাও?',
        options: [
          { value: 'none',    bn: 'না',                en: 'না' },
          { value: 'auto',    bn: 'চাই',               en: 'চাই' },
          { value: 'grid',    bn: 'চাই (গ্রিড)',       en: 'চাই (গ্রিড)' },
          { value: 'compact', bn: 'চাই (কমপ্যাক্ট)',   en: 'চাই (কমপ্যাক্ট)' },
          { value: 'full',    bn: 'চাই (ক্লাসিক)',     en: 'চাই (ক্লাসিক)' }
        ]
      },
      difficulty: {
        bn: 'প্রশ্নের কাঠিন্য মান কেমন হবে?',
        en: 'প্রশ্নের কাঠিন্য মান কেমন হবে?',
        options: [
          { value: 'easy',   bn: 'সহজ',                        en: 'সহজ' },
          { value: 'medium', bn: 'মাঝারি',                     en: 'মাঝারি' },
          { value: 'hard',   bn: 'কঠিন',                       en: 'কঠিন' },
          { value: 'mixed',  bn: 'মিশ্র (সহজ + মাঝারি + কঠিন)', en: 'মিশ্র (সহজ + মাঝারি + কঠিন)' }
        ]
      },
      count: {
        bn: 'মোট কতটি প্রশ্ন তৈরি করব?',
        en: 'মোট কতটি প্রশ্ন তৈরি করব?'
      },
      answerKey: {
        bn: 'উত্তরমালা আলাদা পেজে দেব?',
        en: 'উত্তরমালা আলাদা পেজে দেব?',
        options: [
          { value: true,  bn: 'উত্তরমালা আলাদা পেজে', en: 'উত্তরমালা আলাদা পেজে' },
          { value: false, bn: 'উত্তরমালা লাগবে না',    en: 'উত্তরমালা লাগবে না' }
        ]
      },
      countOmrOnly: {
        bn: 'OMR-এ কতটি প্রশ্নের ঘর থাকবে?',
        en: 'OMR-এ কতটি প্রশ্নের ঘর থাকবে?'
      },
      pagesOmrOnly: {
        bn: 'OMR কত পেজ জুড়ে তৈরি করব?',
        en: 'OMR কত পেজ জুড়ে তৈরি করব?',
        options: [
          { value: 1, bn: '১ পেজ', en: '১ পেজ' },
          { value: 2, bn: '২ পেজ', en: '২ পেজ' },
          { value: 3, bn: '৩ পেজ', en: '৩ পেজ' },
          { value: 4, bn: '৪ পেজ', en: '৪ পেজ' },
          { value: 5, bn: '৫ পেজ', en: '৫ পেজ' }
        ], max: 20
      }
    },

    difficulty: {
      easy:   { label: { bn: 'সহজ', en: 'সহজ' },
        guidance: 'EASY: direct recall and basic definitions, single-step, commonly known facts. Distractors clearly different from the answer.' },
      medium: { label: { bn: 'মাঝারি', en: 'মাঝারি' },
        guidance: 'MEDIUM: understanding and simple application, one or two reasoning steps. Distractors plausible but distinguishable.' },
      hard:   { label: { bn: 'কঠিন', en: 'কঠিন' },
        guidance: 'HARD: competitive/admission level — multi-step reasoning, subtle distinctions, analytical or tricky application. Distractors very plausible (close values, common misconceptions).' },
      mixed:  { label: { bn: 'মিশ্র', en: 'মিশ্র' }, ratio: { easy: 30, medium: 40, hard: 30 },
        guidance: 'MIXED: spread the questions across easy, medium and hard in the given ratio, shuffled (do not group by difficulty).' }
    },

    subjects: [
      { id: 'bangla', match: ['বাংলা', 'bangla', 'bengali'],
        guidance: 'Bangla language/literature: cover grammar (সন্ধি, সমাস, কারক-বিভক্তি, বাগধারা), literature (author-work, characters, poetry lines) and spelling. Use standard Bangla spelling.' },
      { id: 'english', match: ['ইংরেজি', 'english'],
        guidance: 'English: write the question and options in English (grammar, vocabulary, synonyms/antonyms, fill in the blanks, right form of verbs, prepositions, sentence correction).' },
      { id: 'math', match: ['গণিত', 'math', 'mathematics'],
        guidance: 'Mathematics: keep numbers clean, exactly one correct value, wrong options from typical calculation slips. Write formulas in LaTeX inside $...$ (double-escape backslashes in JSON).' },
      { id: 'physics', match: ['পদার্থ', 'physics'],
        guidance: 'Physics: include units in options, mix conceptual and numerical items, use LaTeX $...$ for formulas.' },
      { id: 'chemistry', match: ['রসায়ন', 'chemistry'],
        guidance: 'Chemistry: use correct symbols/formulas (LaTeX $\\mathrm{H_2O}$ style), balance concept and numerical items.' },
      { id: 'biology', match: ['জীববিজ্ঞান', 'biology'],
        guidance: 'Biology: use standard terminology, include diagram-free conceptual items only.' },
      { id: 'ict', match: ['আইসিটি', 'ict', 'তথ্য ও যোগাযোগ', 'কম্পিউটার', 'computer'],
        guidance: 'ICT: number systems, logic gates, networking, HTML/programming basics, internet — avoid questions that need a figure.' },
      { id: 'gk', match: ['সাধারণ জ্ঞান', 'general knowledge', 'gk', 'বিসিএস', 'bcs', 'নিয়োগ'],
        guidance: 'General knowledge / job-recruitment style: Bangladesh affairs, international affairs, current-affairs-neutral facts, science & tech, mental ability. Use only facts that are stable and verifiable.' },
      { id: 'bd_studies', match: ['বাংলাদেশ ও বিশ্বপরিচয়', 'ইতিহাস', 'history', 'ভূগোল', 'geography', 'পৌরনীতি'],
        guidance: 'History/geography/civics: dates, places, personalities, causes-effects; use only well-established facts.' }
    ],

    promptRules: [
      'You are a professional exam-paper setter for Bangladeshi and international exams. You write ONLY multiple-choice questions (MCQ / বহুনির্বাচনি প্রশ্ন / টিক-প্রশ্ন / কুইজ).',
      'Every question has exactly {OPTIONS} options and exactly ONE correct answer. Never write "none/all of the above" more than once per 20 questions. Options that refer to other options (e.g. "ক ও খ") are allowed only when they are genuinely needed.',
      'Questions must be factually correct, unambiguous and answerable without any figure, image or diagram. Never write a question that needs a picture.',
      'Keep each question stem SHORT (ideally one line, two at most) and each option SHORT (a word, a number, a short phrase) — the paper is printed in a compact two-column format.',
      'Do NOT put numbering in the question text and do NOT put labels like (ক), (A), a), 1. in front of options — the layout adds them automatically.',
      'Do not repeat or paraphrase a question, and spread topics across the whole requested scope.',
      'Distractors must be plausible; do not make the correct option systematically longest or always in the same position.',
      'SIMPLE LANGUAGE (MANDATORY): word every question, option and any explanation in সহজ, clear, everyday language — short sentences, common words, no কঠিন/bookish wording or tangled phrasing, so the wording never hides what is being asked. BALANCE: সহজ করা মানে মান নামানো নয় — keep the exact academic standard, difficulty level, correct standard terminology, formulas and precision of a real exam paper; simplify only the wording, never the content or the level. Keep necessary technical terms (do not replace them with vague everyday words); in explanations, explain each technical term in সহজ ভাষায় with a short plain meaning/example. TERMINOLOGY ACCURACY: use the established Bangla term only when sure of it (photosynthesis = সালোকসংশ্লেষণ); when unsure keep the English term exactly (Photosynthesis) — never invent a Bangla translation or guess a transliteration, never ফটোসিনেসিস or আলোকরসায়ন. In Bangla address the reader as তুমি, never আপনি.',
      'Write in the language of the user request (Bangla request → Bangla questions, except English-language subjects which are written in English). Use standard spelling.',
      'Math/science formulas go inside $...$ as LaTeX; in the JSON string, escape every backslash (\\\\frac). Plain text otherwise; no HTML, no markdown.',
      'If an attached SOURCE MATERIAL is provided, build the questions from that material only.'
    ],

    sampleQuestions: [
      { q: 'বাংলাদেশের জাতীয় ফুল কোনটি?', options: ['গোলাপ', 'শাপলা', 'কৃষ্ণচূড়া', 'রজনীগন্ধা'], answer: 1 },
      { q: 'কোনটি সন্ধির উদাহরণ?', options: ['সুধাকর', 'হাতঘড়ি', 'নমস্কার', 'পাঠশালা'], answer: 2 },
      { q: 'পানির রাসায়নিক সংকেত কোনটি?', options: ['$\\mathrm{CO_2}$', '$\\mathrm{NaCl}$', '$\\mathrm{O_2}$', '$\\mathrm{H_2O}$'], answer: 3 }
    ],

    templates: {
      // কমপ্যাক্ট (১০ কলাম, স্ট্যাক)
      compactHorizontal: [
        '<div class="omr-grid" style="display:flex;gap:2px;justify-content:space-between;width:100%;">',
        '  <div class="q-col" style="border:1px solid #000;border-radius:3px;overflow:hidden;display:flex;flex-direction:column;flex:1;min-width:0;background:#fff;">',
        '    <div class="q-number" style="background:#dcdcdc;text-align:center;font-weight:bold;font-size:9px;padding:2px 0;border-bottom:1px solid #000;line-height:1.1;">১</div>',
        '    <div class="options" style="display:flex;flex-direction:column;padding:2px 1px;gap:1.5px;">',
        '      <div class="opt-row" style="background:#ededed;"><span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:17.66px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.35px #000;">ক</span></div>',
        '      <div class="opt-row"><span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:17.66px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.35px #000;">খ</span></div>',
        '      <div class="opt-row" style="background:#ededed;"><span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:17.66px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.35px #000;">গ</span></div>',
        '      <div class="opt-row"><span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:17.66px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.35px #000;">ঘ</span></div>',
        '    </div>', '  </div>', '  <!-- এভাবে ১০টি q-col পাশাপাশি -->', '</div>'
      ].join('\n'),

      // ★★★ NEW: গ্রিড ২×২ (১০ কলাম × ২ সারি অপশন) ★★★
      compactGrid2x2: [
        '<div class="omr-grid" style="display:flex;gap:5px;justify-content:space-between;width:100%;margin-bottom:12px;">',
        '  <div class="q-col" style="border:1.5px solid #000;border-radius:5px;overflow:hidden;display:flex;flex-direction:column;flex:1;min-width:0;background:#fff;">',
        '    <div class="q-number" style="background:#dcdcdc;text-align:center;font-weight:bold;font-size:12px;padding:4px 0;border-bottom:1.5px solid #000;line-height:1.1;">১</div>',
        '    <div class="options" style="display:grid;grid-template-columns:1fr 1fr;padding:4px;row-gap:4px;column-gap:4px;">',
        '      <div class="opt-row-top" style="display:flex;align-items:center;justify-content:center;padding:4px 0;border-radius:4px;background:#ededed;"><span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:41.73px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.15px #000;">ক</span></div>',
        '      <div class="opt-row-top" style="display:flex;align-items:center;justify-content:center;padding:4px 0;border-radius:4px;background:#ededed;"><span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:41.73px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.15px #000;">খ</span></div>',
        '      <div class="opt-row-bottom" style="display:flex;align-items:center;justify-content:center;padding:4px 0;border-radius:4px;background:#fff;"><span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:41.73px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.15px #000;">গ</span></div>',
        '      <div class="opt-row-bottom" style="display:flex;align-items:center;justify-content:center;padding:4px 0;border-radius:4px;background:#fff;"><span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:41.73px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.15px #000;">ঘ</span></div>',
        '    </div>', '  </div>',
        '  <!-- এভাবে ১০টি q-col পাশাপাশি, প্রতিটি সারিতে ১০টি প্রশ্ন -->', '</div>',
        '<div class="omr-grid" style="display:flex;gap:5px;justify-content:space-between;width:100%;">',
        '  <!-- সারি ২: প্রশ্ন ১১-২০ একই কাঠামোয় -->',
        '</div>'
      ].join('\n'),

      // ক্লাসিক (দুই কলাম, আড়াআড়ি)
      classicVertical: [
        '<div class="omr-grid" style="display:flex;justify-content:space-between;gap:30px;">',
        '  <div class="column" style="width:48%;">',
        '    <div class="q-row" style="display:flex;align-items:center;justify-content:flex-start;gap:15px;margin-bottom:10px;padding:4px 8px;border-bottom:1px dotted #ccc;">',
        '      <span class="q-number" style="font-weight:bold;font-size:16px;width:32px;text-align:right;">১.</span>',
        '      <div class="options" style="display:flex;gap:10px;">',
        '        <span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:41.73px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.15px #000;">ক</span>',
        '        <span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:41.73px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.15px #000;">খ</span>',
        '        <span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:41.73px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.15px #000;">গ</span>',
        '        <span class="omr-glyph" style="display:inline-block;width:0.623em;height:0.623em;line-height:0.623em;font-family:Nazrul OMR,serif;font-size:41.73px;font-weight:400;border-radius:50%;background:#fff;color:#000;-webkit-text-stroke:0.15px #000;">ঘ</span>',
        '      </div>', '    </div>', '    <!-- এভাবে ১০টি q-row -->', '  </div>',
        '  <div class="column" style="width:48%;">', '    <!-- পরের ১০টি একই কাঠামোয় -->', '  </div>',
        '</div>'
      ].join('\n')
    }
  };

  // ======================================================================
  // ২. সহায়ক
  // ======================================================================
  const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
  const BN_WORD_NUMS = { 'এক': 1, 'দুই': 2, 'দু': 2, 'তিন': 3, 'চার': 4, 'পাঁচ': 5, 'ছয়': 6, 'সাত': 7, 'আট': 8, 'নয়': 9, 'দশ': 10 };

  function toAsciiDigits(s) { return String(s == null ? '' : s).replace(/[০-৯]/g, d => String(BN_DIGITS.indexOf(d))); }
  function fmtNum(n, lang) { const digits = (EXAM_LIBRARY.labels[lang] || EXAM_LIBRARY.labels.en).digits; return String(n).replace(/\d/g, d => digits[+d]); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  // ---------- OMR বাবল = ফন্টের একটি অক্ষর (Nazrul OMR) ----------
  // fonts/NazrulOMR-Regular.ttf এর প্রতিটি অক্ষর/সংখ্যা (ক খ গ ঘ ঙ চ, A–F, ০–৯, 0–9 ...) আগে থেকেই
  // বৃত্তের ভেতরে আঁকা। তাই এখন বৃত্ত আঁকার জন্য border / border-radius / width-height / flex-centering
  // লাগে না — শুধু অক্ষরটা এই ফন্টে লিখলেই (ক) হয়ে যায়।
  // বৃত্তের ব্যাস = ফন্ট-সাইজের 0.623 গুণ; ফন্ট-সাইজ = bubblePx / 0.623, তাই আগের মাপই থাকে।
  // সব স্টাইল inline (!important) — যেন পেজ-থিম, প্রিন্ট ও এক্সপোর্টে বদলে না যায়।
  const OMR_FONT_FAMILY = 'Nazrul OMR';
  const OMR_CIRCLE_EM = 0.623;
  function omrFontLoaded() {
    try {
      return !!(root.document && root.document.fonts &&
        Array.from(root.document.fonts).some(f => /nazrul\s*omr/i.test(String(f.family).replace(/["']/g, '')) && f.status === 'loaded'));
    } catch (_) { return false; }
  }
  async function ensureOmrFont() {
    try {
      if (omrFontLoaded()) return true;
      if (root.document && root.document.fonts && root.document.fonts.load) {
        await Promise.race([
          root.document.fonts.load('20px "' + OMR_FONT_FAMILY + '"', 'কখগঘঙচABCD0১'),
          new Promise(r => setTimeout(r, 2500))
        ]);
      }
    } catch (_) { /* fall back to the plain CSS circle below */ }
    return omrFontLoaded();
  }
  // opts.fbBorder / opts.fbFontPx = শুধু ফন্ট না পাওয়া গেলে ব্যবহৃত পুরনো CSS-বৃত্তের মাপ (বাবল যেন কখনো ফাঁকা না হয়)
  let _omrLite = false;   // true only while measuring: same geometry, short markup
  function omrBubbleHtml(ch, px, opts) {
    opts = opts || {};
    const t = esc(ch);
    if (!omrFontLoaded()) {
      return `<div class="circle" style="box-sizing:border-box;width:${px}px;height:${px}px;border:${opts.fbBorder || '1px'} solid #000;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:${(opts.fbFontPx || px * 0.55).toFixed(1)}px;font-weight:bold;background:#fff;line-height:1;">${t}</div>`;
    }
    const fs = px / OMR_CIRCLE_EM;
    if (_omrLite) {
      return `<span class="omr-glyph" style="display:inline-block;flex:none;width:${OMR_CIRCLE_EM}em;height:${OMR_CIRCLE_EM}em;line-height:${OMR_CIRCLE_EM}em;font-size:${fs.toFixed(2)}px;white-space:nowrap;">${t}</span>`;
    }
    const stroke = px < 14 ? 0.35 : 0.15;      // ছোট বৃত্তে রেখা একটু মোটা, যেন স্ক্যানার/প্রিন্টারে স্পষ্ট থাকে
    return `<span class="omr-glyph" style="display:inline-block !important;flex:none;box-sizing:content-box !important;` +
      `width:${OMR_CIRCLE_EM}em !important;height:${OMR_CIRCLE_EM}em !important;line-height:${OMR_CIRCLE_EM}em !important;` +
      `font-family:'${OMR_FONT_FAMILY}',serif !important;font-size:${fs.toFixed(2)}px !important;font-weight:400 !important;font-style:normal !important;font-synthesis:none;` +
      `letter-spacing:0 !important;text-align:left !important;text-indent:0 !important;white-space:nowrap !important;overflow:visible !important;` +
      `padding:0 !important;margin:0 !important;border:0 !important;border-radius:50% !important;background:#fff !important;color:#000 !important;` +
      `-webkit-text-stroke:${stroke}px #000 !important;-webkit-print-color-adjust:exact;print-color-adjust:exact;">${t}</span>`;
  }
  function hasBengali(s) { return /[\u0980-\u09FF]/.test(String(s || '')); }
  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function isCancelled() { try { return typeof isCancellationRequested !== 'undefined' && !!isCancellationRequested; } catch (_) { return false; } }
  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
  function hasOmr(spec) { return !!spec && (spec.omr === 'full' || spec.omr === 'compact' || spec.omr === 'grid' || spec.omr === 'auto'); }

  // ★★★ auto রিজলভার: জায়গা থাকলে grid (সবচেয়ে সুন্দর), না হলে compact ★★★
  function resolveOmrStyle(style, count) {
    if (style !== 'auto') return style;
    if (count <= 100) return 'grid';   // ≤১০০ → গ্রিড ২×২ (সবচেয়ে সুন্দর)
    return 'compact';                  // >১০০ → কমপ্যাক্ট
  }

  function isOmrOnlyRequest(text) {
    const t = String(text || '');
    const only = EXAM_LIBRARY.detect.omrOnlyPatterns || [];
    const notOnly = EXAM_LIBRARY.detect.omrNotOnlyPatterns || [];
    const hasOnly = only.some(p => { try { return new RegExp(p, 'i').test(t); } catch (_) { return false; } });
    if (!hasOnly) return false;
    const hasQuestions = notOnly.some(p => { try { return new RegExp(p, 'i').test(t); } catch (_) { return false; } });
    return !hasQuestions;
  }

  function isGenericExamCreate(text) {
    const t = String(text || '').trim();
    if (!t || t.length > 60) return false;
    const examKw = /পরীক্ষ[াএ]|exam|test|paper|প্রশ্নপত্র|\bomr\b|ওএমআর|mcq|এমসিকিউ|quiz|কুইজ/i;
    if (!examKw.test(t)) return false;
    const createVerb = /(?:তৈরি|তৈরী|বানাও|বানান|বানিয়ে|দাও|দিন|করো|করুন|create|make|build|generate|give|need|want)/i;
    return createVerb.test(t);
  }

  function countOmrOptions(lang) {
    const nums = [20, 50, 100, 150, 200];
    return nums.map(n => `${fmtNum(n, 'bn')}টি প্রশ্ন`);
  }

  // ======================================================================
  // ৩. শনাক্ত ও পার্সিং
  // ======================================================================
  function isExamRequest(text) {
    if (!EXAM_LIBRARY.enabled) return false;
    const t = String(text || '');
    if (isOmrOnlyRequest(t)) return true;
    return EXAM_LIBRARY.detect.patterns.some(p => { try { return new RegExp(p, 'i').test(t); } catch (_) { return false; } });
  }

  // সব [Clarification already given ...] ব্লক থেকে Q/A জোড়া তোলে (একাধিক ব্লক থাকলেও)।
  // আগের সংস্করণ শুধু প্রথম ব্লক দেখত, আর planner-এর AI-লেখা প্রশ্ন (যেমন
  // "কোন ক্লাসের জন্য এবং কতটি MCQ?") কোনো known key-তে মিলত না বলে উত্তরটা
  // ("একাদশ-দ্বাদশ ২০টি") পুরোপুরি হারিয়ে যেত — তারপর outline অনুমোদনের পর
  // আবার "মোট কতটি প্রশ্ন তৈরি করব?" জিজ্ঞেস হতো। এখন প্রতিটি উত্তর generic-ভাবে
  // পার্স হয় (parseExamAnswers), key মিলুক বা না মিলুক।
  function splitClarification(promptText) {
    const text = String(promptText || '');
    const marker = '[Clarification already given';
    const idx = text.indexOf(marker);
    if (idx < 0) return { original: text.trim(), pairs: [] };
    const original = text.slice(0, idx).trim();
    const pairs = [];
    let rest = text.slice(idx);
    while (rest) {
      const head = rest.match(/^\[Clarification already given[^\]]*\]\s*/);
      if (!head) break;
      rest = rest.slice(head[0].length);
      const nextIdx = rest.indexOf(marker);
      let block = nextIdx >= 0 ? rest.slice(0, nextIdx) : rest;
      // ব্লকের পরে আসা system অংশ ([APPROVED OUTLINE], [SCOPE], standing instruction)
      // শেষ উত্তরের অংশ নয় — কেটে ফেলো।
      const cut = block.search(/\n\s*(?:\[(?:APPROVED|SCOPE|CONVERSATION|RESOLVED)|=== STANDING INSTRUCTION)/);
      if (cut >= 0) block = block.slice(0, cut);
      const re = /Q:\s*([\s\S]*?)\nA:\s*([\s\S]*?)(?=\nQ:|$)/g;
      let m;
      while ((m = re.exec(block))) {
        const q = m[1].trim(), a = m[2].trim();
        if (q || a) pairs.push({ q, a });
      }
      rest = nextIdx >= 0 ? rest.slice(nextIdx) : '';
    }
    return { original, pairs };
  }

  // System ব্লক ([APPROVED ... OUTLINE], [SCOPE ...], standing instruction ইত্যাদি)
  // বাদ দিয়ে শুধু ব্যবহারকারীর আসল অনুরোধের লেখা — যাতে ওই ব্লকের সংখ্যা/শব্দ
  // ভুল করে প্রশ্নসংখ্যা বা ক্লাস হিসেবে পার্স না হয়।
  function stripSystemBlocks(text) {
    let t = String(text || '');
    const cut = t.search(/\n\s*(?:\[(?:APPROVED|SCOPE|CONVERSATION|RESOLVED|Clarification)|=== STANDING INSTRUCTION)/);
    if (cut >= 0) t = t.slice(0, cut);
    return t.trim();
  }

  function approvedOutlineText(text) {
    const t = String(text || '');
    const m = t.match(/\[APPROVED[^\]]*OUTLINE[^\]]*\]([\s\S]*?)(?=\n\s*(?:\[(?:SCOPE|CONVERSATION|RESOLVED|Clarification)|=== STANDING INSTRUCTION)|$)/);
    return m ? m[1].trim() : '';
  }

  function clarifyKeyOfQuestion(q) {
    const C = EXAM_LIBRARY.clarify;
    const nq = norm(q);
    const keys = ['createWhat', 'topic', 'pages', 'pagesOmrOnly', 'omr', 'difficulty', 'count', 'countOmrOnly', 'answerKey'];
    for (const key of keys) {
      const def = C[key];
      if (!def) continue;
      for (const lang of ['bn', 'en']) {
        const ref = norm(def[lang]);
        if (ref && (nq === ref || nq.includes(ref.slice(0, 14)))) return key;
      }
    }
    return null;
  }

  function firstInt(s) { const m = toAsciiDigits(s).match(/\d+/); return m ? parseInt(m[0], 10) : null; }
  function wordNumber(s) { for (const w of Object.keys(BN_WORD_NUMS)) if (new RegExp(w).test(s)) return BN_WORD_NUMS[w]; return null; }

  function parseDifficulty(text) {
    const t = String(text || '');
    const hit = {
      mixed:  /মিশ্র|mixed|সব\s*ধরনের|all\s*levels?/i.test(t),
      hard:   /কঠিন|hard|difficult|challenging|প্রতিযোগিতামূলক/i.test(t),
      medium: /মাঝারি|মধ্যম|medium|moderate/i.test(t),
      easy:   /সহজ|easy|beginner/i.test(t)
    };
    if (hit.mixed) return 'mixed';
    const found = ['easy', 'medium', 'hard'].filter(k => hit[k]);
    if (found.length >= 2) return 'mixed';
    return found[0] || undefined;
  }

  // ★★★ OMR পার্স — none | auto | grid | compact | full ★★★
  function parseOmrChoice(text, strictStart) {
    const t = String(text || '').trim();
    // গ্রিড আগে
    if (/গ্রিড|grid|২\s*[x×]\s*২|2\s*[x×]\s*2|2x2/i.test(t)) return 'grid';
    if (/কমপ্যাক্ট|compact|ছোট\s*আকার|সংক্ষিপ্ত/i.test(t)) return 'compact';
    if (/ক্লাসিক|classic|উলম্ব|vertical|বড়/i.test(t)) return 'full';
    if (/অটো|\bauto\b|স্বয়ংক্রিয়/i.test(t)) return 'auto';
    // পরিষ্কার অস্বীকার
    if (/(?:ওএমআর|ওমআর|omr)\s*(?:ছাড়া|ছাড়াই|লাগবে\s*না|লাগবেনা|দরকার\s*নেই|বাতিল|নয়)|\b(?:without|no)\s*omr\b|ছাড়া\s*(?:ওএমআর|omr)/i.test(t)) return 'none';
    if (strictStart) {
      if (/^(?:না(?=$|[\s,।.!])|no\b|n\b|ছাড়া|লাগবে\s*না)/i.test(t)) return 'none';
      if (/^(?:হ্যাঁ|হ্যা|হাঁ|yes|y\b|যুক্ত|চাই)/i.test(t)) return 'auto';
    }
    if (/ওএমআর|ওমআর|\bomr\b/i.test(t)) return 'auto';
    return undefined;
  }

  function parseCreateWhat(a) {
    const s = String(a || '').trim().toLowerCase();
    if (/(?:omr|ওএমআর|ওমআর)\s*(?:শিট|sheet|only|ছাড়া\s*প্রশ্ন)|শুধু\s*(?:omr|ওএমআর|ওমআর)|only\s+omr|omr\s+only|just\s+omr/i.test(s)) return 'omrOnly';
    if (/(?:প্রশ্ন|question)[^\n]{0,20}(?:omr|ওএমআর|ওমআর)|(?:omr|ওএমআর|ওমআর)[^\n]{0,20}(?:প্রশ্ন|question)|both|questions?\s*\+\s*omr|omr\s*\+\s*questions?/i.test(s)) return 'questionsPlusOmr';
    if (/প্রশ্নপত্র|question\s*paper|no\s*omr|omr\s*বিহীন|omr\s*ছাড়া|without\s*omr|questions?\s*only/i.test(s)) return 'questionsOnly';
    return null;
  }

  // ---------- ক্লাস/স্তর পার্স (অনুরোধ, option লেখা, উত্তর — সব জায়গা থেকে) ----------
  const BN_ORDINALS = { 'ষষ্ঠ': 6, 'সপ্তম': 7, 'অষ্টম': 8, 'নবম': 9, 'দশম': 10, 'একাদশ': 11, 'দ্বাদশ': 12 };
  function parseClassLevel(text) {
    const t = String(text || '');
    if (!t.trim()) return undefined;
    if (/একাদশ\s*[-–—ওএবং,]\s*দ্বাদশ|দ্বাদশ\s*[-–—ওএবং,]\s*একাদশ|\bhsc\b|এইচএসসি|উচ্চ\s*মাধ্যমিক/i.test(t)) return 'একাদশ-দ্বাদশ (HSC)';
    if (/নবম\s*[-–—ওএবং,]\s*দশম|দশম\s*[-–—ওএবং,]\s*নবম|\bssc\b|এসএসসি|মাধ্যমিক(?!\s*ও\s*উচ্চ)/i.test(t)) return 'নবম-দশম (SSC)';
    if (/ভর্তি\s*পরীক্ষা|admission/i.test(t)) return 'ভর্তি পরীক্ষা';
    if (/বিসিএস|\bbcs\b/i.test(t)) return 'বিসিএস';
    if (/জেএসসি|\bjsc\b/i.test(t)) return 'জেএসসি';
    if (/প্রাইমারি|primary/i.test(t)) return 'প্রাইমারি';
    if (/বিশ্ববিদ্যালয়|university/i.test(t)) return 'বিশ্ববিদ্যালয়';
    const ascii = toAsciiDigits(t);
    let m = ascii.match(/\bclass\s*[-:]?\s*(\d{1,2})\b/i) || ascii.match(/(\d{1,2})\s*(?:ম|র্থ|তম)?\s*শ্রেণি/);
    if (m) { const n = parseInt(m[1], 10); if (n >= 1 && n <= 12) return `${fmtNum(n, 'bn')}ম শ্রেণি`; }
    m = t.match(/(ষষ্ঠ|সপ্তম|অষ্টম|নবম|দশম|একাদশ|দ্বাদশ)\s*শ্রেণি/);
    if (m) return `${m[1]} শ্রেণি`;
    // Digit ranges from option labels: "৯-১০", "11-12"
    m = ascii.match(/\b9\s*[-–—]\s*10\b/); if (m) return 'নবম-দশম (SSC)';
    m = ascii.match(/\b11\s*[-–—]\s*12\b/); if (m) return 'একাদশ-দ্বাদশ (HSC)';
    // "ক্লাস ৯" / "grade 9" / "class nine" / "ক্লাস নাইন"
    m = ascii.match(/(?:ক্লাস|class|grade)\s*[-:]?\s*(\d{1,2})\b/i);
    if (m) { const n = parseInt(m[1], 10); if (n >= 1 && n <= 12) return `${fmtNum(n, 'bn')}ম শ্রেণি`; }
    const CLASS_WORDS = { 'one':1,'two':2,'three':3,'four':4,'five':5,'six':6,'seven':7,'eight':8,'nine':9,'ten':10,'eleven':11,'twelve':12,
      'ওয়ান':1,'টু':2,'থ্রি':3,'ফোর':4,'ফাইভ':5,'সিক্স':6,'সেভেন':7,'এইট':8,'নাইন':9,'টেন':10,'ইলেভেন':11,'টুয়েলভ':12,
      'এক':1,'দুই':2,'তিন':3,'চার':4,'পাঁচ':5 };
    m = t.match(/(?:ক্লাস|class|grade)\s*[-:]?\s*(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|ওয়ান|টু|থ্রি|ফোর|ফাইভ|সিক্স|সেভেন|এইট|নাইন|টেন|ইলেভেন|টুয়েলভ|এক|দুই|তিন|চার|পাঁচ)(?![\u0980-\u09FFa-z])/i);
    if (m && CLASS_WORDS[m[1].toLowerCase()]) return `${fmtNum(CLASS_WORDS[m[1].toLowerCase()], 'bn')}ম শ্রেণি`;
    // Lower ordinals need শ্রেণি context ("প্রথম শ্রেণি", not "প্রথম অধ্যায়")
    m = t.match(/(প্রথম|দ্বিতীয়|তৃতীয়|চতুর্থ|পঞ্চম)\s*শ্রেণি/);
    if (m) return `${m[1]} শ্রেণি`;
    // Bare ordinal number "৯ম" (not chapter/page)
    m = ascii.match(/(\d{1,2})\s*(?:ম|র্থ|তম)(?!\s*(?:অধ্যায়|chapter|পেজ|পৃষ্ঠা))/);
    if (m) { const n = parseInt(m[1], 10); if (n >= 1 && n <= 12) return `${fmtNum(n, 'bn')}ম শ্রেণি`; }
    // একক ক্রমবাচক শব্দ ("দশম") — শুধু অধ্যায়ের প্রসঙ্গ না থাকলে ক্লাস ধরা হয়
    // (option/উত্তরে "দশম" মানেই ক্লাস; "দশম অধ্যায়" মানে chapter)।
    if (!/অধ্যায়|chapter/i.test(t)) {
      m = t.match(/(ষষ্ঠ|সপ্তম|অষ্টম|নবম|দশম|একাদশ|দ্বাদশ)(?![\u0980-\u09FF])/);
      if (m) return `${m[1]} শ্রেণি`;
    }
    return undefined;
  }

  // ---------- প্রশ্নসংখ্যা পার্স (বাংলা সংখ্যা + শব্দ-সংখ্যা) ----------
  const BN_COUNT_WORDS = { 'দশ': 10, 'পনেরো': 15, 'পনের': 15, 'বিশ': 20, 'পঁচিশ': 25, 'পচিশ': 25, 'ত্রিশ': 30, 'পঁয়ত্রিশ': 35, 'চল্লিশ': 40, 'পঞ্চাশ': 50, 'ষাট': 60, 'সত্তর': 70, 'আশি': 80, 'নব্বই': 90, 'একশো': 100, 'একশ': 100 };
  // opts.bareTi: option/উত্তরের লেখায় শুধু "২০টি" থাকলেও সংখ্যা ধরা হয়
  // ("একাদশ-দ্বাদশ ২০টি")। আসল অনুরোধে bare "৩টি অধ্যায়" যেন ভুল না হয়,
  // সেখানে প্রশ্ন/MCQ শব্দের পাশে থাকা বাধ্যতামূলক।
  function parseCountFromText(text, opts) {
    const bareTi = !!(opts && opts.bareTi);
    const t = toAsciiDigits(String(text || ''));
    if (!t.trim()) return undefined;
    // নোট: বাংলা শব্দের পরে \b মেলে না (JS-এ বাংলা \w নয়) — তাই \b নয়
    // Typed counts: "৫টি সৃজনশীল প্রশ্ন", "সৃজনশীল ৫টি", "5 creative questions",
    // "MCQ ২৫টি" — the type word may sit either side of the number.
    let m = t.match(/(\d+)\s*(?:টি|টা)?\s*(?:সৃজনশীল|বহুনির্বাচনি|এমসিকিউ|mcqs?|creative|সংক্ষিপ্ত|short)?\s*(?:প্রশ্ন|questions?)(?![a-z])/i)
      || t.match(/(?:সৃজনশীল|বহুনির্বাচনি|এমসিকিউ|mcqs?|creative|প্রশ্ন(?:\s*সংখ্যা)?|questions?|মোট|total)\s*[:：\-=]?\s*(\d+)\s*(?:টি|টা)?/i);
    if (!m && bareTi) m = t.match(/(\d+)\s*(?:টি|টা)(?!\s*(?:পেজ|পৃষ্ঠা|পাতা|অধ্যায়|বিষয়|সেকশন|অংশ|ঘণ্টা|মিনিট|মার্ক|নম্বর))/);
    if (m) { const n = parseInt(m[1], 10); if (n >= 1 && n <= 600) return n; }
    const words = Object.keys(BN_COUNT_WORDS).sort((a, b) => b.length - a.length).join('|');
    m = t.match(new RegExp(`(${words})\\s*(?:টি|টা)?\\s*(?:সৃজনশীল|বহুনির্বাচনি|এমসিকিউ|mcqs?|creative)?\\s*(?:প্রশ্ন|questions?)`, 'i'))
      || t.match(new RegExp(`(?:সৃজনশীল|creative)\\s*(${words})\\s*(?:টি|টা)?`, 'i'));
    if (!m && bareTi) m = t.match(new RegExp(`(${words})\\s*(?:টি|টা)(?!\\s*(?:পেজ|পৃষ্ঠা|অধ্যায়|বিষয়))`, 'i'));
    if (m) return BN_COUNT_WORDS[m[1]];
    return undefined;
  }

  function parsePagesFromText(text) {
    const t = toAsciiDigits(String(text || ''));
    const m = t.match(/(\d+)\s*(?:পেজ|পৃষ্ঠা|পাতা|pages?|pgs?\b)/i);
    if (m) return parseInt(m[1], 10);
    const w = String(text || '').match(/(এক|দুই|তিন|চার|পাঁচ|ছয়|সাত|আট)\s*(?:পেজ|পৃষ্ঠা|পাতা)/);
    return w ? BN_WORD_NUMS[w[1]] : undefined;
  }

  // যেকোনো লেখা (অনুরোধ / বেছে নেওয়া option / clarify উত্তর / outline revision)
  // থেকে exam-এর জানা উত্তরগুলো তোলে। শুধু পাওয়া ক্ষেত্রগুলোই থাকে — তাই
  // merge করলে আগের জানা উত্তর কখনো মুছে যায় না, নতুনটা পুরোনোটাকে বদলায়।
  function parseExamAnswers(text, opts) {
    const o = opts || {};
    const t = String(text || '');
    const out = {};
    const cls = parseClassLevel(t); if (cls) out.classLevel = cls;
    const count = parseCountFromText(t, { bareTi: !!o.bareTi }); if (count) out.count = count;
    // "MCQ ২৫টি, সৃজনশীল ৫টি" = ৩০ total, with the split remembered.
    const _typed = (re) => { const mm = toAsciiDigits(t).match(re); return mm ? parseInt(mm[1], 10) : null; };
    const mcqN = _typed(/(\d+)\s*(?:টি|টা)?\s*(?:এমসিকিউ|বহুনির্বাচনি|mcqs?)(?![a-z])/i) || _typed(/(?:এমসিকিউ|বহুনির্বাচনি|mcqs?)\s*[:：\-=]?\s*(\d+)\s*(?:টি|টা)?/i);
    const creN = _typed(/(\d+)\s*(?:টি|টা)?\s*(?:সৃজনশীল|creative)/i) || _typed(/(?:সৃজনশীল|creative)(?:\s*প্রশ্ন)?\s*[:：\-=]?\s*(\d+)\s*(?:টি|টা)?/i);
    if (mcqN) out.mcqCount = mcqN;
    if (creN) out.creativeCount = creN;
    if (mcqN && creN) out.count = mcqN + creN;
    const diff = parseDifficulty(t); if (diff) out.difficulty = diff;
    const omr = parseOmrChoice(t, !!o.strictOmr); if (omr !== undefined) out.omr = omr;
    const pages = parsePagesFromText(t); if (pages) out.pages = pages;
    const cw = parseCreateWhat(t); if (cw) out.createWhat = cw;
    // উত্তরমালা: উত্তর চাইলে default ON (আলাদা পেজে); স্পষ্ট না বললে OFF।
    if (/উত্তরমালা\s*(?:লাগবে\s*না|দিও\s*না|ছাড়া|না\b)|উত্তর\s*ছাড়া|without\s+(?:the\s+)?answers?|no\s+answer\s*key/i.test(t)) out.includeAnswerKey = false;
    else if (/উত্তরমালা|উত্তরসহ|উত্তর\s*(?:সহ|দাও|দিও|চাই)|answer\s*key|with\s+(?:the\s+)?answers?|answers?\s*(?:সহ|included)/i.test(t)) out.includeAnswerKey = true;
    const inst = t.match(/(?:প্রতিষ্ঠান|institution|school|college|স্কুল|কলেজ)\s*[:：]\s*([^\n,;]+)/i);
    if (inst) out.institution = inst[1].trim();
    const dt = t.match(/(?:তারিখ|date)\s*[:：]\s*([^\n,;]+)/i);
    if (dt) out.examDate = dt[1].trim();
    const st = t.match(/(?:সেট|set)\s*[:：\-]?\s*([কখগঘA-Da-d0-9০-৯]{1,3})/i);
    if (st) out.examSet = st[1].trim();
    return out;
  }

  function mergeExamAnswers() {
    const out = {};
    for (const part of arguments) {
      if (!part || typeof part !== 'object') continue;
      for (const k of ['classLevel', 'count', 'mcqCount', 'creativeCount', 'difficulty', 'omr', 'pages', 'createWhat', 'includeAnswerKey', 'institution', 'examDate', 'examSet']) {
        if (part[k] !== undefined && part[k] !== null && part[k] !== '') out[k] = part[k];
      }
    }
    return out;
  }

  // Planner-এর AI clarify-কে নিরাপদ করে:
  //  • ক্লাসের option-এ প্রশ্নসংখ্যা বান্ডল থাকলে সংখ্যাটা ছেঁটে শুধু ক্লাস রাখে
  //  • ক্লাস+সংখ্যা একসাথে জিজ্ঞেস করলে শুধু ক্লাস জিজ্ঞেস করে (সংখ্যা পরে একবার,
  //    অজানা থাকলে; জানা থাকলে আর জিজ্ঞেসই করে না)
  //  • জানা জিনিস আবার জিজ্ঞেস করলে null ফেরত দেয় = proceed (default দিয়ে এগোও)
  function sanitizeExamClarify(question, options, known) {
    const k = known || {};
    const q = String(question || '').trim();
    let opts = (Array.isArray(options) ? options : []).filter(o => typeof o === 'string' && o.trim()).map(o => o.trim());
    if (!q) return null;
    const asksClass = /ক্লাস|শ্রেণি|class|level|স্তর/i.test(q);
    const asksCount = /কতটি|কয়টি|কতগুলো|কত\s*প্রশ্ন|how\s*many|সংখ্যা/i.test(q);
    if (asksClass && asksCount) {
      if (k.classLevel && k.count) return null;
      if (k.classLevel) {
        return { question: 'মোট কতটি প্রশ্ন তৈরি করব?', options: ['২০টি প্রশ্ন', '২৫টি প্রশ্ন', '৩০টি প্রশ্ন', '৫০টি প্রশ্ন'] };
      }
      opts = opts.map(o => o
        .replace(/[,،\-–—]?\s*[০-৯\d]+\s*(?:টি|টা)?\s*(?:প্রশ্ন|এমসিকিউ|mcqs?|questions?)?/gi, '')
        .replace(/\s+/g, ' ').replace(/[\s,،\-–—]+$/, '').trim())
        .filter(Boolean);
      opts = [...new Set(opts)];
      if (opts.length < 2) opts = ['নবম-দশম (SSC)', 'একাদশ-দ্বাদশ (HSC)', 'ভর্তি পরীক্ষা', 'বিসিএস'];
      return { question: 'কোন ক্লাসের জন্য পরীক্ষাটা তৈরি করব?', options: opts.slice(0, 5) };
    }
    if (asksClass) {
      if (k.classLevel) return null;
      opts = opts.map(o => o
        .replace(/[,،\-–—]?\s*[০-৯\d]+\s*(?:টি|টা)\s*(?:প্রশ্ন|এমসিকিউ|mcqs?|questions?)?/gi, '')
        .replace(/\s+/g, ' ').replace(/[\s,،\-–—]+$/, '').trim())
        .filter(Boolean);
      return { question: q, options: [...new Set(opts)].slice(0, 5) };
    }
    if (asksCount) {
      if (k.count) return null;
      const counts = [...new Set(opts.map(o => parseCountFromText(o, { bareTi: true })).filter(Boolean))];
      if (counts.length >= 2) opts = counts.map(n => `${fmtNum(n, 'bn')}টি প্রশ্ন`);
      return { question: q, options: opts.slice(0, 5) };
    }
    return { question: q, options: opts.slice(0, 5) };
  }

  function parseTopicWords(text) {
    let t = ' ' + toAsciiDigits(String(text || '')).toLowerCase() + ' ';
    const fillers = EXAM_LIBRARY.detect.topicFillerWords.slice().sort((a, b) => b.length - a.length);
    fillers.forEach(w => { t = t.split(w.toLowerCase()).join(' '); });
    t = t.replace(/[\d\s.,;:!?()"'“”‘’\-–—_/\\|+*=<>@#$%^&\[\]{}~`]+/g, ' ').trim();
    return t;
  }

  function parseExamRequest(promptText, opts) {
    const o = opts || {};
    const { original, pairs } = splitClarification(promptText);
    // আসল অনুরোধ = system ব্লক ছাড়া অংশ; outline আলাদা করে fallback হিসেবে।
    const requestText = stripSystemBlocks(original);
    const outlineText = approvedOutlineText(promptText);
    const spec = {
      promptText: String(promptText || ''),
      original: requestText,
      lang: hasBengali(requestText) ? 'bn' : 'en',
      isEmptyCanvas: !!o.isEmptyCanvas,
      isReplace: !!o.isReplace,
      hasAttachment: !!o.hasAttachment,
      topicAnswer: '',
      // কত রাউন্ড clarify ইতিমধ্যে উত্তর পেয়েছে + outline অনুমোদিত কি না —
      // এক রাউন্ডের পর আর প্রশ্ন নয়, default দিয়ে এগোনো হয় (nextClarification)।
      clarifyRounds: Math.max(pairs.length, o.clarifyRounds || 0),
      outlineApproved: !!o.outlineApproved || !!outlineText
    };
    const orig = toAsciiDigits(requestText);

    spec.omrOnly = o.examScope === 'omr' ? true
      : (o.examScope === 'questions' || o.examScope === 'exam') ? false
      : isOmrOnlyRequest(requestText);
    if (o.examScope === 'questions') spec.createWhat = 'questionsOnly';
    if (o.examScope === 'exam') spec.createWhat = 'questionsPlusOmr';

    // ১) আসল অনুরোধ থেকে
    let answers = parseExamAnswers(requestText);
    // ২) app-এর structured state (pendingClarify/pendingExamOutline থেকে বহন করা)
    answers = mergeExamAnswers(answers, o.examAnswers);
    // ৩) প্রতিটি clarify উত্তর — key মিলুক বা না মিলুক, option লেখা থেকেও
    //    ("একাদশ-দ্বাদশ ২০টি" → ক্লাস + ২০)। পরের উত্তর আগেরটাকে বদলায়।
    pairs.forEach(({ q, a }) => {
      const key = clarifyKeyOfQuestion(q);
      const fromAnswer = parseExamAnswers(a, {
        bareTi: true,
        strictOmr: key === 'omr' || /omr|ওএমআর/i.test(q)
      });
      if (key === 'count' || key === 'countOmrOnly') { const n = firstInt(a); if (n) fromAnswer.count = n; }
      if (key === 'pages' || key === 'pagesOmrOnly') { const n = firstInt(a) || wordNumber(a); if (n) fromAnswer.pages = n; }
      if (key === 'topic') spec.topicAnswer = (spec.topicAnswer + ' ' + a).trim();
      answers = mergeExamAnswers(answers, fromAnswer);
    });
    // ৪) অনুমোদিত outline-এ লেখা থাকলে সেটা fallback (ব্যবহারকারী দেখে অনুমোদন দিয়েছে)
    if (outlineText) {
      const fromOutline = parseExamAnswers(outlineText);
      for (const k of Object.keys(fromOutline)) if (answers[k] === undefined) answers[k] = fromOutline[k];
    }

    spec.mcqCount = answers.mcqCount; spec.creativeCount = answers.creativeCount;
    spec.creativeOnly = /সৃজনশীল|creative\s+question/i.test(requestText) &&
      !/এমসিকিউ|বহুনির্বাচনি|\bmcqs?\b/i.test(requestText);
    if (spec.creativeOnly && spec.omr === undefined) spec.omr = 'none';
    spec.classLevel = answers.classLevel;
    spec.count = answers.count;
    spec.pages = answers.pages;
    spec.difficulty = answers.difficulty;
    spec.omr = spec.creativeOnly ? 'none' : answers.omr;
    spec.includeAnswerKey = answers.includeAnswerKey;
    spec.institution = answers.institution || '';
    spec.examDate = answers.examDate || '';
    spec.examSet = answers.examSet || '';
    if (answers.createWhat && !o.examScope) spec.createWhat = answers.createWhat; // decision examScope wins over keyword parse

    const hours = orig.match(/(\d+(?:\.\d+)?)\s*(?:ঘণ্টা|ঘন্টা|hours?|hrs?)/i);
    const mins  = orig.match(/(\d+)\s*(?:মিনিট|minutes?|mins?)/i);
    if (hours || mins) spec.minutes = Math.round((hours ? parseFloat(hours[1]) * 60 : 0) + (mins ? parseInt(mins[1], 10) : 0));

    const fm = orig.match(/(?:পূর্ণমান|পূর্ণ\s*মান|full\s*marks?|total\s*marks?|marks)\s*[:：\-=]?\s*(\d+)/i);
    if (fm) spec.fullMarks = parseInt(fm[1], 10);

    if (spec.createWhat === 'omrOnly') { spec.omrOnly = true; if (!spec.omr) spec.omr = 'auto'; }
    else if (spec.createWhat === 'questionsOnly') { spec.omrOnly = false; if (!answers.omr || answers.omr === 'none') spec.omr = 'none'; }  // explicit OMR chip জেতে
    else if (spec.createWhat === 'questionsPlusOmr') { spec.omrOnly = false; if (!spec.omr) spec.omr = 'auto'; }
    if (spec.omrOnly && !spec.omr) spec.omr = 'auto';

    if (spec.pages) spec.pages = Math.min(spec.pages, 20);
    if (spec.count) spec.count = Math.min(spec.count, spec.omrOnly ? EXAM_LIBRARY.defaults.maxOmrBubbles : EXAM_LIBRARY.defaults.maxQuestions);

    const topicText = parseTopicWords(requestText) || parseTopicWords(spec.topicAnswer);
    spec.hasTopic = spec.hasAttachment || spec.outlineApproved
      || topicText.length >= 3 || parseTopicWords(spec.topicAnswer).length >= 2;

    if (!spec.omrOnly && spec.omr === undefined && !spec.hasTopic && !spec.count
        && !spec.createWhat && spec.clarifyRounds === 0 && isGenericExamCreate(requestText)) {
      spec.needsCreateWhat = true;
    }
    spec.answers = mergeExamAnswers(answers, {
      classLevel: spec.classLevel, count: spec.count, difficulty: spec.difficulty,
      omr: spec.omr, pages: spec.pages, createWhat: spec.createWhat,
      includeAnswerKey: spec.includeAnswerKey, institution: spec.institution,
      examDate: spec.examDate, examSet: spec.examSet
    });
    return spec;
  }

  // এক রাউন্ড clarify হয়ে গেলে / outline অনুমোদিত হলে বাকি অজানা জিনিসের
  // sensible default — আর প্রশ্ন করা হয় না। pages অজানা থাকলে undefined-ই
  // থাকে (লেআউট যত পেজ লাগে তত নেয়), জোর করে পেজসংখ্যা বসানো হয় না।
  // Default-গুলো এক লাইনে — clarify-তে দেখানো হয়, যাতে তুমি চাইলে বদলাতে পারো।
  function examDefaultsSummary(spec) {
    const omrTxt = (!spec.omr || spec.omr === 'none') ? 'OMR ছাড়া'
      : spec.omr === 'auto' ? 'OMR (auto)' : spec.omr === 'grid' ? 'OMR গ্রিড'
      : spec.omr === 'compact' ? 'OMR কমপ্যাক্ট' : 'OMR ক্লাসিক';
    const diffTxt = { easy: 'সহজ', medium: 'মাঝারি', hard: 'কঠিন', mixed: 'মিশ্র' }[spec.difficulty || 'mixed'] || 'মিশ্র';
    const keyTxt = spec.includeAnswerKey ? 'উত্তরমালা আলাদা পেজে' : 'উত্তরমালা ছাড়া';
    return `${spec.count ? fmtNum(spec.count, 'bn') + 'টি প্রশ্ন, ' : ''}${omrTxt}, ${diffTxt} কাঠিন্য, ${keyTxt}`;
  }
  function applyExamDefaults(spec) {
    const D = EXAM_LIBRARY.defaults;
    if (spec.count === undefined || spec.count === null) {
      spec.count = spec.omrOnly ? D.defaultOmrOnlyCount : spec.creativeOnly ? 5 : D.defaultCount;
      spec.countDefaulted = true;
    }
    if (!spec.difficulty) spec.difficulty = D.defaultDifficulty;
    if (spec.omr === undefined || spec.omr === null) {
      spec.omr = (spec.createWhat === 'questionsOnly' || spec.creativeOnly) ? 'none' : 'auto';
      spec.omrDefaulted = true;
    }
    if (spec.includeAnswerKey === undefined || spec.includeAnswerKey === null) {
      spec.includeAnswerKey = !!D.includeAnswerKey;
    }
    spec.defaultsSummary = examDefaultsSummary(spec);
    return spec;
  }

  // সর্বোচ্চ এক রাউন্ড clarify। প্রথমবার শুধু সবচেয়ে জরুরি একটা জিনিসই
  // জিজ্ঞেস করা হয় (বিষয় → কী তৈরি করব → প্রশ্নসংখ্যা); pages/OMR/কাঠিন্য
  // কখনো আলাদা রাউন্ডে জিজ্ঞেস হয় না — সেগুলোর default আছে। উত্তর পাওয়া
  // জিনিস (spec-এ থাকা মান) কখনো আবার জিজ্ঞেস হয় না।
  function nextClarification(spec) {
    const C = EXAM_LIBRARY.clarify;
    const L = spec.lang;

    if (spec.clarifyRounds >= 1 || spec.outlineApproved) {
      applyExamDefaults(spec);
      return null;
    }
    if (spec.needsCreateWhat && !spec.createWhat) {
      const opt = C.createWhatOptions;
      return {
        question: C.createWhat[L] || C.createWhat.en,
        options: [opt.omrOnly[L], opt.questionsOnly[L], opt.questionsPlusOmr[L]]
      };
    }
    if (spec.omrOnly) {
      if (spec.count === undefined) {
        const q = C.countOmrOnly ? (C.countOmrOnly[L] || C.countOmrOnly.en) : 'OMR-এ কতটি প্রশ্নের ঘর থাকবে?';
        return { question: q, options: countOmrOptions(L) };
      }
      applyExamDefaults(spec);
      return null;
    }
    if (!spec.hasTopic) return { question: C.topic[L] || C.topic.en, options: [] };
    if (!spec.classLevel || spec.count === undefined) {
      // ONE multi-part clarify: class (single-select, only if unknown) +
      // count (single-select, only if unknown) + optional toggles (OMR
      // style / difficulty / answer key). Confirm sends them together;
      // untouched optional chips keep the defaults named in the question.
      const preview = Object.assign({}, spec, { count: spec.count || (spec.creativeOnly ? 5 : EXAM_LIBRARY.defaults.defaultCount) });
      if (!preview.difficulty) preview.difficulty = EXAM_LIBRARY.defaults.defaultDifficulty;
      if (preview.omr === undefined || preview.omr === null) preview.omr = spec.creativeOnly ? 'none' : 'auto';
      if (preview.includeAnswerKey === undefined || preview.includeAnswerKey === null) preview.includeAnswerKey = !!EXAM_LIBRARY.defaults.includeAnswerKey;
      const optional = [];
      if (spec.creativeOnly) { /* CQ paper: no OMR chips */ }
      else if (spec.omr === undefined || spec.omr === null || spec.omr === 'none') optional.push('OMR: গ্রিড', 'OMR: কমপ্যাক্ট');
      else optional.push('OMR ছাড়া');
      if (!spec.difficulty) optional.push('কাঠিন্য: মিশ্র', 'কাঠিন্য: কঠিন');
      if (spec.includeAnswerKey === undefined || spec.includeAnswerKey === null) optional.push('উত্তরমালা আলাদা পেজে');
      const groups = [];
      if (!spec.classLevel) groups.push({
        key: 'classLevel', label: 'কোন ক্লাসের জন্য?', required: true,
        options: ['নবম-দশম (SSC)', 'একাদশ-দ্বাদশ (HSC)', 'ভর্তি পরীক্ষা', 'বিশ্ববিদ্যালয়', 'ক্লাস নির্দিষ্ট নয়']
      });
      if (spec.count === undefined) groups.push({
        key: 'count', label: 'মোট কতটি প্রশ্ন?', required: true,
        options: countOptions(spec.pages || 1, L),
        preselect: `${fmtNum(spec.creativeOnly ? 5 : EXAM_LIBRARY.defaults.defaultCount, 'bn')}টি প্রশ্ন`
      });
      if (optional.length) groups.push({
        key: 'optional', label: 'চাইলে বদলাও (না বদলালে default)', multi: true, options: optional
      });
      const flat = groups.flatMap(g => g.options);
      return {
        question: `পরীক্ষাটা ঠিকমতো বানাতে এগুলো বেছে নাও। না বদলালে এভাবেই হবে: ${examDefaultsSummary(preview)}।`,
        options: flat,
        groups
      };
    }
    applyExamDefaults(spec);
    return null;
  }

  function countOptions(pages, lang) {
    const est = EXAM_LIBRARY.defaults.questionsPerPageEstimate;
    const cap = est.first + Math.max(0, pages - 1) * est.other;
    const set = new Set();
    EXAM_LIBRARY.defaults.countOptionFractions.forEach(f => set.add(Math.max(5, Math.round((cap * f) / 5) * 5)));
    return Array.from(set).sort((a, b) => a - b).map(n => `${fmtNum(n, 'bn')}টি প্রশ্ন`);
  }

  // ======================================================================
  // ৪. AI প্রম্পট
  // ======================================================================
  function matchSubjects(text) { const t = norm(text); return EXAM_LIBRARY.subjects.filter(s => (s.match || []).some(k => t.includes(norm(k)))).slice(0, 2); }
  function difficultyBlock(spec) {
    const D = EXAM_LIBRARY.difficulty;
    const key = D[spec.difficulty] ? spec.difficulty : 'medium';
    let s = D[key].guidance;
    if (key === 'mixed' && D.mixed.ratio) { const r = D.mixed.ratio; s += ` Ratio: easy ${r.easy}%, medium ${r.medium}%, hard ${r.hard}%.`; }
    return s;
  }

  function getExamRulesForPrompt(spec, batchCount, isFirstBatch) {
    const opts = EXAM_LIBRARY.defaults.optionsPerQuestion;
    const rules = EXAM_LIBRARY.promptRules.map((r, i) => `${i + 1}. ${r.replace(/\{OPTIONS\}/g, String(opts))}`).join('\n');
    const subj = matchSubjects(spec.promptText).map(s => `- ${s.guidance}`).join('\n');
    const samples = JSON.stringify(EXAM_LIBRARY.sampleQuestions.map(q => ({ q: q.q, options: q.options, answer: q.answer })));

    const tplRef = [
      'OMR TEMPLATE REFERENCE — the OMR answer sheet MUST be rendered using EXACTLY one of these HTML structures. Do NOT invent your own layout. Do NOT write "Roll Number 0 1 2 3 ..." as a plain text list:',
      '--- OPTION A — GRID 2×2 (10 cols/row, 2 rows of bubbles per question, grey header, top row shaded) — MOST BEAUTIFUL, use when space allows:',
      EXAM_LIBRARY.templates.compactGrid2x2,
      '--- OPTION B — COMPACT (10 cols/row, tiny stacked bubbles, grey header + zebra rows):',
      EXAM_LIBRARY.templates.compactHorizontal,
      '--- OPTION C — CLASSIC (two-column, number then 4 large bubbles side by side, dotted bottom border):',
      EXAM_LIBRARY.templates.classicVertical
    ].join('\n');

    return [
      'EXAM LIBRARY RULES:', rules,
      subj ? `SUBJECT GUIDANCE:\n${subj}` : '',
      `DIFFICULTY: ${difficultyBlock(spec)}`,
      spec.classLevel ? `CLASS/LEVEL (already decided by the user — match the syllabus and standard of this level, never ask again): ${spec.classLevel}` : '',
      `FORMAT EXAMPLE (style only): ${samples}`,
      tplRef,
      `Write exactly ${batchCount} NEW questions in this response.`,
      'OUTPUT: return ONLY one JSON object, no markdown fences, no commentary:',
      `{"action":"exam","title":"exam/paper title","subtitle":"short line","questions":[{"q":"question text","options":[${Array.from({ length: opts }, (_, i) => `"option ${i + 1}"`).join(',')}],"answer":0}]}`,
      '"answer" is the 0-based index of the single correct option.',
      isFirstBatch
        ? '"title" must be a short, proper paper title derived from the request (e.g. subject + "মডেল টেস্ট").'
        : '"title" and "subtitle" may be empty strings in this response.',
      'NEVER include any HTML, CSS, OMR markup, headers, footers, roll-number columns inside "q", "options", "title" or "subtitle".',
      'If the request has NO identifiable subject/topic at all and no source material, return exactly {"action":"need_topic"} instead.'
    ].filter(Boolean).join('\n');
  }

  function getExamCatalogForPrompt() {
    const D = EXAM_LIBRARY.defaults;
    return `Exam paper / OMR generation is handled by the dedicated Exam Library (v${EXAM_LIBRARY.version}): ${D.optionsPerQuestion} options per question, compact two-column layout, optional OMR sheet with four styles:
 • grid    — 2×2 option grid, 10 columns/row, most beautiful when space allows
 • compact — tiny stacked bubbles, 10 columns/row
 • classic — two-column vertical, large horizontal bubbles
 • auto    — let the engine pick the best fit for the current count

IMPORTANT — when suggesting a follow-up action button related to exams, use these EXACT Bangla phrases as button labels:
 • OMR only         →  "OMR তৈরি করো"
 • Full question    →  "প্রশ্নপত্র তৈরি করো"
 • Never use the generic label "পরীক্ষা তৈরি করো".`;
  }

  // ======================================================================
  // ৫. প্রশ্ন সংগ্রহ
  // ======================================================================
  const POSITIONAL_REF = /উপরের|সবগুলো|সকল|সবই|কোনটিই|none of|all of the above|both|\b[কখগঘ]\s*(?:ও|এবং|ও\s*[কখগঘ])|\([কখঘA-D]\)/i;

  function cleanOption(o) {
    let s = (o && typeof o === 'object') ? (o.text || o.label || o.value || '') : o;
    s = String(s == null ? '' : s).trim();
    s = s.replace(/^\s*[\(\[]?(?:[কখগঘঙচ]|[A-Fa-f]|[1-6১-৬])[\)\]\.:]\s+/, '').replace(/^\s*\((?:[কখগঘঙচ]|[A-Fa-f])\)\s*/, '');
    return s.trim();
  }
  function cleanStem(q) { return String(q == null ? '' : q).trim().replace(/^\s*(?:প্রশ্ন\s*)?[\(\[]?[\d০-৯]+[\)\]\.:]\s*/, '').trim(); }
  function answerIndex(a, n) {
    if (typeof a === 'number' && a >= 0 && a < n) return a;
    const s = toAsciiDigits(String(a == null ? '' : a)).trim();
    if (/^\d+$/.test(s)) { const v = parseInt(s, 10); return v >= 0 && v < n ? v : (v >= 1 && v <= n ? v - 1 : -1); }
    const bn = EXAM_LIBRARY.labels.bn.options.indexOf(s.replace(/[()\s]/g, '')); if (bn >= 0 && bn < n) return bn;
    const en = 'abcdef'.indexOf(s.replace(/[()\s]/g, '').toLowerCase()); if (s.length <= 3 && en >= 0 && en < n) return en;
    return -1;
  }
  function normalizeQuestions(arr, seen) {
    const need = EXAM_LIBRARY.defaults.optionsPerQuestion;
    const out = [];
    (Array.isArray(arr) ? arr : []).forEach(item => {
      if (!item) return;
      const q = cleanStem(item.q || item.question || item.stem);
      let options = (Array.isArray(item.options) ? item.options : (Array.isArray(item.choices) ? item.choices : [])).map(cleanOption).filter(Boolean);
      if (!q || options.length < need) return;
      options = options.slice(0, need);
      if (new Set(options.map(norm)).size < need) return;
      const key = norm(q).slice(0, 400); if (seen.has(key)) return; seen.add(key);
      let ans = answerIndex(item.answer != null ? item.answer : item.correct, need);
      if (ans < 0) return; // invalid answer: drop question, never ship broken key
      const q2 = { q, options, answer: ans };
      if (EXAM_LIBRARY.defaults.shuffleOptions && ans >= 0 && !options.some(o => POSITIONAL_REF.test(o))) {
        const idx = options.map((_, i) => i);
        for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
        q2.options = idx.map(i => options[i]); q2.answer = idx.indexOf(ans);
      }
      out.push(q2);
    });
    return out;
  }

  async function callExamBatch(spec, n, isFirst, prevStems, fileContextString, modelsUsedSet) {
    const system = getExamRulesForPrompt(spec, n, isFirst);
    let user = `USER REQUEST:\n${spec.promptText}\n\n`;
    if (fileContextString) user += `SOURCE MATERIAL:\n${String(fileContextString).slice(0, 24000)}\n\n`;
    if (prevStems.length) user += `ALREADY WRITTEN — do NOT repeat:\n${prevStems.slice(-60).map(s => '- ' + s.slice(0, 70)).join('\n')}\n\n`;
    user += `Return the JSON for ${n} new questions now.`;
    const res = await callAIAPI([{ role: 'system', content: system }, { role: 'user', content: user }], { forceJson: true, modelsUsedSet });
    const raw = String(res && res.content || '');
    let parsedExam = safeParseAIJson(raw, null) || attemptRepairAndParse(raw) || null;
    // Nested action envelope: inner content holds the questions JSON.
    if (parsedExam && typeof parsedExam === 'object' && !Array.isArray(parsedExam) &&
        typeof parsedExam.content === 'string' && !parsedExam.questions) {
      const inner = safeParseAIJson(parsedExam.content, null) || attemptRepairAndParse(parsedExam.content);
      if (inner && typeof inner === 'object') parsedExam = inner;
    }
    return parsedExam;
  }

  // ======================================================================
  // ৬. HTML রেন্ডারিং
  // ======================================================================
  function fmtText(s) {
    let html = esc(s);
    if (/\$|\\\(|\\\[/.test(html) && typeof processMathEquationsToHTML === 'function') {
      try { html = processMathEquationsToHTML(html); } catch (_) {}
    }
    return html;
  }
  function baseStyle(pt) {
    const L = EXAM_LIBRARY.layout;
    return `font-family:${L.fontStack};font-size:${pt}pt;line-height:${L.lineHeight};color:${L.color};text-align:left;`;
  }

  function questionHtml(q, idx, ctx) {
    const L = ctx.labels, LY = EXAM_LIBRARY.layout;
    const wide = q.options.some(o => o.replace(/\s+/g, '').length > LY.optionWideChars);
    const opts = q.options.map((o, i) =>
      `<div style="flex:0 0 ${wide ? 100 : 50}%;box-sizing:border-box;padding-right:4px;display:flex;">` +
      `<span style="flex:0 0 auto;margin-right:3px;">(${esc(L.options[i])})</span>` +
      `<span style="flex:1 1 auto;min-width:0;overflow-wrap:anywhere;">${fmtText(o)}</span></div>`).join('');
    return `<div class="exam-q" style="box-sizing:border-box;padding-bottom:${LY.questionGapPx}px;break-inside:avoid;page-break-inside:avoid;">` +
      `<div style="display:flex;"><span style="flex:0 0 auto;font-weight:700;margin-right:3px;">${fmtNum(idx + 1, ctx.lang)}.</span>` +
      `<span style="flex:1 1 auto;min-width:0;overflow-wrap:anywhere;">${fmtText(q.q)}</span></div>` +
      `<div style="display:flex;flex-wrap:wrap;">${opts}</div></div>`;
  }
  function headerHtml(hd, ctx) {
    const LY = EXAM_LIBRARY.layout, L = ctx.labels;
    const mid = EXAM_LIBRARY.defaults.showPerQuestionMark ? `<span>${esc(L.perQuestion)} ${fmtNum(hd.marksPerQuestion, ctx.lang)}</span>` : '<span></span>';
    const editable = (field, value, placeholder) =>
      `<span data-exam-field="${field}" contenteditable="true" spellcheck="false" title="চাপ দিয়ে বদলাও" style="border-bottom:1px dotted #888;padding:0 4px;min-width:40px;display:inline-block;">${esc(value || placeholder)}</span>`;
    return `<div class="exam-header" style="box-sizing:border-box;padding-bottom:6px;">` +
      `<div style="text-align:center;font-weight:700;font-size:${LY.subtitlePt}pt;">${editable('institution', hd.institution, 'প্রতিষ্ঠানের নাম')}</div>` +
      `<div style="display:flex;justify-content:space-between;font-size:${LY.subtitlePt}pt;margin-top:1px;"><span>${esc(L.date)}: ${editable('date', hd.examDate, '')}</span><span>সেট: ${editable('set', hd.examSet, 'ক')}</span></div>` +
      `<div style="text-align:center;font-weight:800;font-size:${LY.titlePt}pt;line-height:1.25;">${fmtText(hd.title)}</div>` +
      (hd.subtitle ? `<div style="text-align:center;font-size:${LY.subtitlePt}pt;margin-top:1px;">${fmtText(hd.subtitle)}</div>` : '') +
      `<div style="display:flex;justify-content:space-between;align-items:baseline;font-weight:700;font-size:${LY.metaPt}pt;margin-top:5px;padding:3px 0;border-top:1px solid #111;border-bottom:1.5px solid #111;">` +
      `<span>${esc(L.time)}: ${fmtNum(hd.minutes, ctx.lang)} ${esc(L.minutes)}</span>${mid}<span>${esc(L.fullMarks)}: ${fmtNum(hd.fullMarks, ctx.lang)}</span></div></div>`;
  }

  // ---------- OMR কমপ্যাক্ট (১০ কলাম, স্ট্যাক) ----------
  function omrCompactHtml(startNum, count, ctx, fit) {
    const O = EXAM_LIBRARY.layout.omrCompact, L = ctx.labels;
    const opts = L.options.slice(0, EXAM_LIBRARY.defaults.optionsPerQuestion);
    const cols = (fit && fit.cols) || O.questionsPerRow;
    const bubblePx = (fit && fit.bubblePx) || O.bubblePx;
    const rowGap = (fit && fit.rowGapPx) || O.rowGapPx;
    const colGap = (fit && fit.gapPx) || O.gapPx;
    const numFontPx = Math.max(6, Math.min(9, bubblePx * 0.8));
    const totalRows = Math.ceil(count / cols);
    let html = '';
    for (let r = 0; r < totalRows; r++) {
      const rowStart = r * cols, rowEnd = Math.min(count, rowStart + cols);
      const cellHtmls = [];
      for (let i = rowStart; i < rowEnd; i++) {
        const qn = startNum + i;
        const optRows = opts.map((ch, oi) => {
          const bg = (oi % 2 === 0) ? O.rowShade : '#fff';
          return `<div class="opt-row" style="display:flex;justify-content:center;background:${bg};">` +
            omrBubbleHtml(ch, bubblePx, { fbBorder: '1px', fbFontPx: bubblePx * 0.55 }) +
            `</div>`;
        }).join('');
        cellHtmls.push(
          `<div class="q-col" style="border:1px solid ${O.optionBorderColor};border-radius:2px;overflow:hidden;display:flex;flex-direction:column;flex:1 1 0;min-width:0;background:#fff;">` +
            `<div class="q-number" style="background:${O.headerBg};text-align:center;font-weight:bold;font-size:${numFontPx}px;padding:1px 0;border-bottom:1px solid #000;line-height:1.05;">${fmtNum(qn, ctx.lang)}</div>` +
            `<div class="options" style="display:flex;flex-direction:column;padding:0 1px;">${optRows}</div>` +
          `</div>`);
      }
      while (cellHtmls.length < cols) cellHtmls.push(`<div style="flex:1 1 0;min-width:0;"></div>`);
      html += `<div class="omr-grid" style="display:flex;gap:${colGap}px;justify-content:space-between;width:100%;${r < totalRows - 1 ? 'margin-bottom:' + rowGap + 'px;' : ''}">${cellHtmls.join('')}</div>`;
    }
    return html;
  }

  // ---------- OMR ক্লাসিক (দুই কলাম, আড়াআড়ি) ----------
  function omrClassicHtml(startNum, count, ctx, fit) {
    const O = EXAM_LIBRARY.layout.omrClassic, L = ctx.labels;
    const opts = L.options.slice(0, EXAM_LIBRARY.defaults.optionsPerQuestion);
    const columns = (fit && fit.cols) || O.columns;
    const bubblePx = (fit && fit.bubblePx) || O.bubblePx;
    const rowGap = (fit && fit.rowGapPx) || O.rowGapPx;
    const optGap = Math.max(4, Math.round(bubblePx * 0.35));
    const numFontPx = Math.max(9, Math.min(14, bubblePx * 0.6));
    const numWidth = Math.max(20, Math.round(bubblePx * 1.2));
    const half = Math.ceil(count / columns);

    const renderCol = (from, to) => {
      let s = '';
      for (let i = from; i < to; i++) {
        const qn = startNum + i;
        const bubbles = opts.map(ch =>
          omrBubbleHtml(ch, bubblePx, { fbBorder: '1.3px', fbFontPx: bubblePx * 0.5 })
        ).join('');
        s += `<div class="q-row" style="display:flex;align-items:center;justify-content:flex-start;margin-bottom:${rowGap}px;padding:0 4px;border-bottom:${O.rowBorder};">` +
          `<span class="q-number" style="font-weight:bold;font-size:${numFontPx}px;width:${numWidth}px;text-align:right;margin-right:8px;">${fmtNum(qn, ctx.lang)}.</span>` +
          `<div class="options" style="display:flex;gap:${optGap}px;">${bubbles}</div>` +
          `</div>`;
      }
      return s;
    };

    const colGap = Math.max(10, Math.round(O.columnGapPx * 0.6));
    const colWidth = `calc(${(100 / columns).toFixed(2)}% - ${colGap / 2}px)`;
    let colsHtml = '';
    for (let c = 0; c < columns; c++) {
      const from = c * half, to = Math.min(count, (c + 1) * half);
      colsHtml += `<div class="column" style="width:${colWidth};min-width:0;">${renderCol(from, to)}</div>`;
    }
    return `<div class="omr-grid" style="display:flex;justify-content:space-between;gap:${colGap}px;">${colsHtml}</div>`;
  }

  // ---------- ★★★ NEW: OMR গ্রিড ২×২ (১০ কলাম) ★★★ ----------
  function omrGridHtml(startNum, count, ctx, fit) {
    const G = EXAM_LIBRARY.layout.omrGrid, L = ctx.labels;
    const opts = L.options.slice(0, EXAM_LIBRARY.defaults.optionsPerQuestion);
    const cols = (fit && fit.cols) || G.questionsPerRow;
    const bubblePx = (fit && fit.bubblePx) || G.bubblePx;
    const rowGapPx = (fit && fit.rowGapPx) || G.rowGapPx;
    const colGapPx = (fit && fit.gapPx) || G.gapPx;
    const numFontPx = Math.max(8, Math.min(G.numFontPx, bubblePx * 0.5));
    const bubbleFontPx = Math.max(8, Math.min(G.bubbleFontPx, bubblePx * 0.62));
    const cellPad = Math.max(2, Math.min(G.cellPaddingPx, Math.floor(bubblePx * 0.2)));
    const optGap = Math.max(2, Math.min(G.optionGapPx, Math.floor(bubblePx * 0.15)));
    const headerPad = Math.max(2, Math.min(G.headerPadPx, Math.floor(bubblePx * 0.2)));

    const topCount = Math.ceil(opts.length / 2);
    const gridCols = topCount;
    const totalRows = Math.ceil(count / cols);
    let html = '';
    for (let r = 0; r < totalRows; r++) {
      const rowStart = r * cols, rowEnd = Math.min(count, rowStart + cols);
      const cellHtmls = [];
      for (let i = rowStart; i < rowEnd; i++) {
        const qn = startNum + i;
        // অপশন বৃত্ত — উপরের সারি শেডেড, নিচের সারি সাদা
        const cellsHtml = opts.map((ch, oi) => {
          const shaded = oi < topCount;
          const bg = shaded ? G.rowShade : '#fff';
          return `<div class="opt-row-${shaded ? 'top' : 'bottom'}" style="display:flex;align-items:center;justify-content:center;padding:${Math.max(1, Math.round(cellPad * 0.6))}px 0;border-radius:3px;background:${bg};">` +
            omrBubbleHtml(ch, bubblePx, { fbBorder: '1.3px', fbFontPx: bubbleFontPx }) +
          `</div>`;
        }).join('');

        cellHtmls.push(
          `<div class="q-col" style="border:1.4px solid ${G.optionBorderColor};border-radius:4px;overflow:hidden;display:flex;flex-direction:column;flex:1 1 0;min-width:0;background:#fff;">` +
            `<div class="q-number" style="background:${G.headerBg};text-align:center;font-weight:bold;font-size:${numFontPx.toFixed(1)}px;padding:${headerPad}px 0;border-bottom:1.4px solid #000;line-height:1.1;">${fmtNum(qn, ctx.lang)}</div>` +
            `<div class="options" style="display:grid;grid-template-columns:repeat(${gridCols},1fr);padding:${cellPad}px;row-gap:${optGap}px;column-gap:${optGap}px;">${cellsHtml}</div>` +
          `</div>`);
      }
      while (cellHtmls.length < cols) cellHtmls.push(`<div style="flex:1 1 0;min-width:0;"></div>`);
      html += `<div class="omr-grid" style="display:flex;gap:${colGapPx}px;justify-content:space-between;width:100%;${r < totalRows - 1 ? 'margin-bottom:' + rowGapPx + 'px;' : ''}">${cellHtmls.join('')}</div>`;
    }
    return html;
  }

  // ---------- fit ক্যালকুলেশন ----------
  function computeOmrFit(style, perPage, availH) {
    const PAD = 6;
    const H = Math.max(80, availH - PAD);

    if (style === 'compact') {
      const O = EXAM_LIBRARY.layout.omrCompact;
      const colChoices = [O.questionsPerRow, 12, 15, 20, 25];
      let best = null;
      for (const cols of colChoices) {
        const rows = Math.ceil(perPage / cols);
        const cellH = H / rows;
        const headerH = 11;
        const inner = cellH - headerH - 3;
        let bubble = Math.floor(inner / 4);
        if (bubble < 5) continue;
        bubble = Math.min(O.bubblePx, bubble);
        const gapPx = Math.max(1, Math.min(O.gapPx, Math.floor(bubble / 7)));
        const rowGapPx = Math.max(1, Math.min(O.rowGapPx, Math.floor(cellH * 0.08)));
        best = { cols, bubblePx: bubble, gapPx, rowGapPx, rows };
        break;
      }
      if (!best) {
        const cols = 20;
        const rows = Math.ceil(perPage / cols);
        const cellH = H / rows;
        const bubble = Math.max(4, Math.floor((cellH - 11 - 3) / 4));
        best = { cols, bubblePx: bubble, gapPx: 1, rowGapPx: 1, rows };
      }
      return best;
    }

    if (style === 'grid') {
      const G = EXAM_LIBRARY.layout.omrGrid;
      const colChoices = [G.questionsPerRow, 8, 6, 5];
      let best = null;
      for (const cols of colChoices) {
        const rows = Math.ceil(perPage / cols);
        const cellH = H / rows;
        // cell: header + 2 rows of bubbles with padding
        const headerH = Math.max(10, G.headerPadPx * 2 + 12);
        const inner = cellH - headerH - G.rowGapPx - 2;
        // 2 rows of bubbles: bubble + pad, plus 1 gap
        let bubble = Math.floor((inner - G.cellPaddingPx * 2 - G.optionGapPx) / 2);
        if (bubble < 9) continue;
        bubble = Math.min(G.bubblePx, bubble);
        const gapPx = Math.max(2, Math.min(G.gapPx, Math.floor(bubble / 5)));
        const rowGapPx = Math.max(2, Math.min(G.rowGapPx, Math.floor(cellH * 0.06)));
        best = { cols, bubblePx: bubble, gapPx, rowGapPx, rows };
        break;
      }
      if (!best) {
        const cols = 10;
        const rows = Math.ceil(perPage / cols);
        const cellH = H / rows;
        const bubble = Math.max(6, Math.floor((cellH - 20 - 8) / 2));
        best = { cols, bubblePx: bubble, gapPx: 2, rowGapPx: 2, rows };
      }
      return best;
    }

    // classic
    const O = EXAM_LIBRARY.layout.omrClassic;
    const colChoices = [O.columns, 3, 4];
    let best = null;
    for (const cols of colChoices) {
      const rowsPerCol = Math.ceil(perPage / cols);
      const rowH = H / rowsPerCol;
      if (rowH < 14) continue;
      let bubble = Math.floor(rowH - 5);
      bubble = Math.min(O.bubblePx, Math.max(9, bubble));
      const rowGapPx = Math.max(0, Math.min(O.rowGapPx, Math.floor(rowH - bubble - 2)));
      best = { cols, bubblePx: bubble, rowGapPx, rowsPerCol };
      break;
    }
    if (!best) {
      const cols = 4;
      const rowsPerCol = Math.ceil(perPage / cols);
      const rowH = H / rowsPerCol;
      const bubble = Math.max(8, Math.floor(rowH - 3));
      best = { cols, bubblePx: bubble, rowGapPx: 0, rowsPerCol };
    }
    return best;
  }

  // ======================================================================
  // ★ OMR: চাওয়া সবগুলো ঘর অবশ্যই পেজে বসবে — মেপে ফিট করা ★
  // ----------------------------------------------------------------------
  // আগে: হিসাব করা মাপে না ধরলে ঘরের সংখ্যা কমিয়ে ফেলা হতো (বা নিচের সারি কেটে যেত)।
  // এখন: প্রকৃত DOM-এ মেপে দেখা হয় (উচ্চতা + পাশে উপচে পড়া)। ঘরের সংখ্যা কখনো কমে না;
  // কলাম-সংখ্যা বদলে, বাবল/ফাঁক ছোট করে সবচেয়ে বড় যে মাপে সব ধরে সেটা নেওয়া হয়।
  // তবুও না ধরলে (অস্বাভাবিক বেশি) পুরো ব্লক সমানুপাতে ছোট (scale) করে পেজে বসানো হয়।
  // ======================================================================
  const OMR_MIN_BUBBLE = 5;

  function omrCandidateCols(style) {
    const LY = EXAM_LIBRARY.layout;
    const uniq = (a) => a.filter((v, i) => a.indexOf(v) === i);
    if (style === 'compact') return uniq([LY.omrCompact.questionsPerRow, 8, 12, 15, 20, 25, 30]);
    if (style === 'grid') return uniq([LY.omrGrid.questionsPerRow, 8, 6, 5, 12, 15, 20]);
    return uniq([LY.omrClassic.columns, 3, 4, 5, 6, 8, 10]);
  }
  function omrMaxBubble(style) {
    const LY = EXAM_LIBRARY.layout;
    return style === 'compact' ? LY.omrCompact.bubblePx : (style === 'grid' ? LY.omrGrid.bubblePx : LY.omrClassic.bubblePx);
  }
  function omrFitFor(style, cols, b) {
    const LY = EXAM_LIBRARY.layout;
    if (style === 'compact') return { cols, bubblePx: b, gapPx: Math.max(1, Math.min(LY.omrCompact.gapPx, Math.floor(b / 7))), rowGapPx: Math.max(1, Math.min(LY.omrCompact.rowGapPx, Math.round(b * 0.55))) };
    if (style === 'grid') return { cols, bubblePx: b, gapPx: Math.max(2, Math.min(LY.omrGrid.gapPx, Math.floor(b / 5))), rowGapPx: Math.max(2, Math.min(LY.omrGrid.rowGapPx, Math.round(b * 0.45))) };
    return { cols, bubblePx: b, rowGapPx: Math.max(1, Math.min(LY.omrClassic.rowGapPx, Math.round(b * 0.4))) };
  }
  // উচ্চতা + পাশে উপচে পড়েছে কি না — আসল রেন্ডারে মেপে
  function omrMeasure(host, html, pt) {
    const LY = EXAM_LIBRARY.layout;
    const wrap = document.createElement('div');
    wrap.style.cssText = `width:${LY.pageContentWidthPx}px;box-sizing:border-box;${baseStyle(pt)}`;
    wrap.innerHTML = html;
    host.appendChild(wrap);
    let h = wrap.getBoundingClientRect().height, overflowX = false;
    if (wrap.scrollWidth > wrap.clientWidth + 1) overflowX = true;
    if (!overflowX) {
      const nodes = wrap.querySelectorAll('.q-row, .options, .q-col, .column, .omr-grid');
      for (let i = 0; i < nodes.length; i++) {
        if (nodes[i].scrollWidth > nodes[i].clientWidth + 1) { overflowX = true; break; }
      }
    }
    host.removeChild(wrap);
    return { h, overflowX };
  }

  // -> { html, fit, scaled }  (html সবসময় availH-এর ভেতরে, ঘর সবগুলো)
  function fitOmrBlock(startNum, count, ctx, style, availH) {
    const resolved = resolveOmrStyle(style, count);
    const build = (fit) => omrHtml(startNum, count, ctx, resolved, fit);
    if (typeof document === 'undefined' || !document.body) return { html: build(null), fit: null, scaled: 1 };
    const pt = EXAM_LIBRARY.layout.fontSizesPt[0];
    const host = makeHost();
    try {
      const buildLite = (fit) => { _omrLite = true; try { return build(fit); } finally { _omrLite = false; } };
      const measure = (fit) => omrMeasure(host, buildLite(fit), pt);
      const fits = (fit) => { const m = measure(fit); return !m.overflowX && m.h <= availH; };
      const bMax = omrMaxBubble(resolved);
      let best = null;                     // { fit, order }
      const colsList = omrCandidateCols(resolved);
      // একই বাবল-মাপে যেটা আগে (ডিফল্ট কলাম) সেটাই পছন্দ
      colsList.forEach((cols, order) => {
        const at = (b) => omrFitFor(resolved, cols, b);
        if (best && best.fit.bubblePx >= bMax) return;           // এর চেয়ে ভালো আর হয় না
        let found = 0;
        const mHi = measure(at(bMax));
        if (!mHi.overflowX && mHi.h <= availH) found = bMax;
        else {
          const mLo = measure(at(OMR_MIN_BUBBLE));
          if (!mLo.overflowX && mLo.h <= availH) {
            // উচ্চতা বাবল-মাপের সাথে প্রায় রৈখিক → ২টা মাপ থেকে অনুমান, তারপর যাচাই
            let b = OMR_MIN_BUBBLE;
            if (!mHi.overflowX && mHi.h > mLo.h) {
              b = Math.floor(OMR_MIN_BUBBLE + (availH - mLo.h) / (mHi.h - mLo.h) * (bMax - OMR_MIN_BUBBLE));
            } else b = Math.floor((OMR_MIN_BUBBLE + bMax) / 2);
            b = Math.max(OMR_MIN_BUBBLE, Math.min(bMax - 1, b));
            let lo = OMR_MIN_BUBBLE, hi = bMax;                  // lo = ধরে, hi = ধরে না
            if (fits(at(b))) { lo = b; if (b + 1 < bMax && fits(at(b + 1))) lo = b + 1; else hi = b + 1; }
            else hi = b;
            while (hi - lo > 1) {                                // সাধারণত ০–২ ধাপ
              const mid = (lo + hi) >> 1;
              if (fits(at(mid))) lo = mid; else hi = mid;
            }
            found = lo;
          }
        }
        if (found && (!best || found > best.fit.bubblePx)) best = { fit: at(found), order };
      });
      if (best) {
        const minB = EXAM_LIBRARY.defaults.minBubblePx || 9;
        const warn = best.fit.bubblePx < minB
          ? `OMR বাবল ছোট (${fmtNum(best.fit.bubblePx, 'bn')}px) — ভরাট করতে কষ্ট হতে পারে। কম ঘর বা বেশি পেজ নিলে বাবল বড় হবে।` : '';
        return { html: build(best.fit), fit: best.fit, scaled: 1, warning: warn };
      }

      // ---- শেষ উপায়: সবচেয়ে ছোট মাপেও ধরে না (অস্বাভাবিক বেশি ঘর) → সমানুপাতে ছোট করে ধরানো ----
      let tight = null;
      colsList.forEach(cols => {
        const fit = omrFitFor(resolved, cols, OMR_MIN_BUBBLE);
        const m = omrMeasure(host, buildLite(fit), pt);
        if (!m.overflowX && (!tight || m.h < tight.h)) tight = { fit, h: m.h };
      });
      if (!tight) { const fit = omrFitFor(resolved, colsList[colsList.length - 1], OMR_MIN_BUBBLE); tight = { fit, h: omrMeasure(host, buildLite(fit), pt).h }; }
      const s = Math.max(0.35, Math.min(1, (availH - 2) / Math.max(1, tight.h)));
      const inner = build(tight.fit);
      const html = `<div style="height:${Math.floor(availH)}px;overflow:hidden;"><div style="width:${(100 / s).toFixed(3)}%;transform:scale(${s.toFixed(4)});transform-origin:0 0;">${inner}</div></div>`;
      return { html, fit: tight.fit, scaled: s, warning: 'OMR ঘর অনেক বেশি বলে বাবল খুব ছোট হয়ে গেছে — বেশি পেজে ভাগ করলে বাবল বড় ও সহজ হবে।' };
    } finally { if (host.parentNode) host.parentNode.removeChild(host); }
  }

  // ---------- omrHtml ডিসপ্যাচার (auto রিজলভ করে) ----------
  function omrHtml(startNum, count, ctx, style, fit) {
    const L = ctx.labels;
    const resolved = resolveOmrStyle(style, count);
    const body = (resolved === 'grid')
      ? omrGridHtml(startNum, count, ctx, fit)
      : (resolved === 'compact')
        ? omrCompactHtml(startNum, count, ctx, fit)
        : omrClassicHtml(startNum, count, ctx, fit);

    const field = (label, flex) =>
      `<span style="display:flex;align-items:baseline;flex:${flex};min-width:0;">` +
      `<span>${esc(label)}:</span><span style="flex:1;border-bottom:1px solid #111;margin:0 6px 0 3px;">&nbsp;</span></span>`;

    return `<div class="exam-omr" style="box-sizing:border-box;border:1.2px solid #111;padding:4px 6px 5px;font-size:8pt;line-height:1.2;">` +
      `<div style="display:flex;align-items:baseline;gap:8px;">` +
      `<b style="font-size:10pt;white-space:nowrap;">${esc(L.omrTitle)}</b>` +
      field(L.name, 3) + field(L.roll, 1.2) + field(L.cls, 1.2) +
      `<span style="display:flex;align-items:baseline;flex:1.4;min-width:0;"><span>${esc(L.date)}:</span><span data-exam-field="date" contenteditable="true" spellcheck="false" title="চাপ দিয়ে বদলাও" style="flex:1;border-bottom:1px solid #111;margin:0 6px 0 3px;">${esc((ctx && ctx.examDate) || '')}&nbsp;</span></span>` +
      `</div>` +
      `<div style="font-size:7pt;margin-top:2px;">${esc(L.omrNote)}</div>` +
      `<div style="margin-top:3px;">${body}</div>` +
      `</div>`;
  }

  // ---------- শুধু OMR — exact count per page ----------
  function renderOmrOnlyPages(count, ctx, style, requestedPages) {
    const LY = EXAM_LIBRARY.layout;
    const PAGE_H = LY.pageContentHeightPx;
    const availH = PAGE_H - LY.omr.gapBelowQuestionsPx - 4;     // পেজের ভেতরে OMR ব্লকের জন্য পুরো উচ্চতা
    const resolved = resolveOmrStyle(style, count);

    // কত পেজ / পেজপ্রতি কয়টা — ব্যবহারকারী যা চেয়েছে তা-ই (কখনো কমানো হয় না)
    let perPage, totalPages;
    if (requestedPages && requestedPages > 0) {
      perPage = Math.ceil(count / requestedPages);
      totalPages = Math.ceil(count / perPage);
    } else {
      const D = EXAM_LIBRARY.defaults.omrOnlyPerPage || { compact: 100, full: 50, grid: 100 };
      perPage = (resolved === 'compact') ? D.compact : (resolved === 'grid' ? D.grid : D.full);
      totalPages = Math.max(1, Math.ceil(count / perPage));
    }

    const out = [];
    let startNum = 1;
    const warnings = [];
    for (let p = 0; p < totalPages; p++) {
      let take = Math.min(perPage, count - startNum + 1);
      if (take <= 0) break;
      let fitted = fitOmrBlock(startNum, take, ctx, resolved, availH);
      // বাবল min-এর নিচে গেলে shrink না করে এই পেজে কম ঘর নিয়ে পরের পেজে যাও।
      const minB = EXAM_LIBRARY.defaults.minBubblePx || 9;
      while (take > 10 && fitted.fit && fitted.fit.bubblePx < minB) {
        take = Math.max(10, Math.floor(take * 0.75));
        fitted = fitOmrBlock(startNum, take, ctx, resolved, availH);
      }
      if (fitted.warning) warnings.push(fitted.warning);
      out.push(pageHtml({ pt: LY.fontSizesPt[0], omr: fitted.html }));
      startNum += take;
      if (startNum <= count && p === totalPages - 1) totalPages++;   // paginate, shrink নয়
    }
    out.warnings = warnings;
    return out;
  }

  function answerKeyHtml(questions, ctx) {
    const L = ctx.labels;
    const items = questions.map((q, i) => q.answer >= 0
      ? `<span style="flex:0 0 12.5%;box-sizing:border-box;padding:2px 0;">${fmtNum(i + 1, ctx.lang)} – <b>${esc(L.options[q.answer])}</b></span>` : '').join('');
    return `<div class="exam-key"><div style="text-align:center;font-weight:800;font-size:12pt;padding-bottom:4px;border-bottom:1px solid #111;margin-bottom:6px;">${esc(L.answerKey)}</div>` +
      `<div style="display:flex;flex-wrap:wrap;font-size:10pt;">${items}</div></div>`;
  }

  function pageHtml(parts) {
    const LY = EXAM_LIBRARY.layout;
    let cols = '';
    if (parts.left) {
      const gap = LY.columnGapPx / 2;
      cols = `<div class="block-exam-cols" style="display:flex;flex:0 0 auto;height:${Math.floor(parts.colsH)}px;overflow:hidden;">` +
        `<div style="flex:1 1 0;min-width:0;box-sizing:border-box;padding-right:${gap}px;">${parts.left}</div>` +
        `<div style="flex:1 1 0;min-width:0;box-sizing:border-box;padding-left:${gap}px;border-left:${LY.columnRule};">${parts.right || ''}</div></div>`;
    }
    return `<div class="block-exam-page" style="box-sizing:border-box;width:100%;height:${LY.pageContentHeightPx}px;overflow:hidden;${baseStyle(parts.pt)}">` +
      `${parts.header || ''}${cols}` +
      (parts.omr ? `<div style="margin-top:${LY.omr.gapBelowQuestionsPx}px;">${parts.omr}</div>` : '') +
      `${parts.extra || ''}</div>`;
  }

  // ======================================================================
  // ৭. মাপ
  // ======================================================================
  function makeHost() {
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;z-index:-1;';
    document.body.appendChild(host);
    return host;
  }
  function estimateHeight(html, widthPx, pt) {
    const text = html.replace(/<[^>]*>/g, '');
    const perLine = Math.max(8, Math.floor(widthPx / (pt * 0.62)));
    const lines = Math.max(2, Math.ceil(text.length / perLine) + 1);
    return lines * pt * 1.333 * EXAM_LIBRARY.layout.lineHeight + EXAM_LIBRARY.layout.questionGapPx;
  }
  function measureBlocks(host, htmlList, widthPx, pt) {
    const wrap = document.createElement('div');
    wrap.style.cssText = `width:${widthPx}px;box-sizing:border-box;${baseStyle(pt)}`;
    wrap.innerHTML = htmlList.join('');
    host.appendChild(wrap);
    const hs = Array.from(wrap.children).map((el, i) => {
      const h = el.getBoundingClientRect().height;
      return h > 0 ? h : estimateHeight(htmlList[i], widthPx, pt);
    });
    host.removeChild(wrap);
    return hs;
  }
  function packColumns(heights, firstH, otherH) {
    const pages = []; let cur = { l: [], r: [] }, side = 'l', used = 0, H = firstH;
    heights.forEach((h, i) => {
      if (used + h > H && used > 0) {
        if (side === 'l') { side = 'r'; used = 0; }
        else { pages.push(cur); cur = { l: [], r: [] }; side = 'l'; used = 0; H = otherH; }
      }
      cur[side].push(i); used += h;
    });
    pages.push(cur);
    return pages;
  }
  function sumH(idxs, heights) { return idxs.reduce((a, i) => a + heights[i], 0); }
  function balanceSplit(items, heights) {
    let best = { k: items.length, h: sumH(items, heights) };
    for (let k = 0; k <= items.length; k++) {
      const h = Math.max(sumH(items.slice(0, k), heights), sumH(items.slice(k), heights));
      if (h < best.h) best = { k, h };
    }
    return best;
  }

  function layoutAtSize(questions, spec, hd, ctx, pt) {
    const LY = EXAM_LIBRARY.layout;
    const host = makeHost();
    try {
      const colInner = Math.floor((LY.pageContentWidthPx - LY.columnGapPx - 1) / 2);
      const qHtml = questions.map((q, i) => questionHtml(q, i, ctx));
      const heights = measureBlocks(host, qHtml, colInner, pt);
      const header = headerHtml(hd, ctx);
      const headerH = measureBlocks(host, [header], LY.pageContentWidthPx, pt)[0];

      const omrStyle = hasOmr(spec) ? spec.omr : null;
      let omr = omrStyle ? omrHtml(1, questions.length, ctx, omrStyle) : '';
      const omrH = omrStyle ? measureBlocks(host, [omr], LY.pageContentWidthPx, pt)[0] : 0;

      const H = LY.pageContentHeightPx;
      const firstColH = Math.max(120, H - headerH);
      const pages = packColumns(heights, firstColH, H);
      const last = pages[pages.length - 1];
      const lastColH = pages.length === 1 ? firstColH : H;
      let omrOwnPage = false, omrOnLast = false;

      if (omrStyle) {
        const items = last.l.concat(last.r);
        const bal = balanceSplit(items, heights);
        if (bal.h + LY.omr.gapBelowQuestionsPx + omrH <= lastColH) {
          last.l = items.slice(0, bal.k); last.r = items.slice(bal.k); last.forcedColsH = bal.h + 2; omrOnLast = true;
        } else {
          omrOwnPage = true;
          // নিজের পেজে: সবগুলো ঘর যেন অবশ্যই ধরে — মেপে ফিট (বাবল/কলাম অ্যাডজাস্ট)
          const _fittedOmr = fitOmrBlock(1, questions.length, ctx, omrStyle, H - LY.omr.gapBelowQuestionsPx - 4);
          omr = _fittedOmr.html;
          if (_fittedOmr.warning) (spec._warnings = spec._warnings || []).push(_fittedOmr.warning);
        }
      }

      const out = pages.map((p, pi) => {
        const isLast = pi === pages.length - 1;
        return pageHtml({
          pt,
          header: pi === 0 ? header : '',
          left: p.l.map(i => qHtml[i]).join('') || '&nbsp;',
          right: p.r.map(i => qHtml[i]).join(''),
          colsH: p.forcedColsH || (pi === 0 ? firstColH : H),
          omr: (isLast && omrOnLast) ? omr : ''
        });
      });
      if (omrOwnPage) out.push(pageHtml({ pt, omr }));
      if (spec.includeAnswerKey) out.push(pageHtml({ pt, extra: answerKeyHtml(questions, ctx) }));
      return { pagesHtml: out, questionPages: pages.length, fontPt: pt, answerKey: !!spec.includeAnswerKey, warnings: (spec._warnings || []).slice() };
    } finally { if (host.parentNode) host.parentNode.removeChild(host); }
  }

  async function buildExamPages(questions, spec, hd, ctx) {
    try { if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, sleep(1500)]); } catch (_) {}
    const minPt = EXAM_LIBRARY.defaults.minFontPt || 9;
    const sizes = EXAM_LIBRARY.layout.fontSizesPt.filter(pt => pt >= minPt);
    let result = null;
    for (const pt of sizes) {
      result = layoutAtSize(questions, spec, hd, ctx, pt);
      if (!spec.pages || result.questionPages <= spec.pages) break;
    }
    // min font-এর নিচে shrink নয়: দরকার হলে বেশি পেজ, আর সেটা জানিয়ে দেওয়া হয়।
    if (result && spec.pages && result.questionPages > spec.pages) {
      (spec._warnings = spec._warnings || []).push(
        `লেখা পড়ার মতো রাখতে font ${fmtNum(minPt, 'bn')}pt-এর নিচে ছোট করা হয়নি — তাই ${fmtNum(spec.pages, 'bn')} পেজের বদলে ${fmtNum(result.questionPages, 'bn')} পেজ হয়েছে।`);
      result.warnings = spec._warnings.slice();
    }
    return result;
  }

  // ======================================================================
  // ৮. মূল এন্ট্রি
  // ======================================================================
  async function generateExamPaper(promptText, fileContextString, modelsUsedSet, intentPayload, options) {
    await ensureOmrFont();   // Nazrul OMR must be ready before the bubbles are written
    const o = options || {};
    const spec = parseExamRequest(promptText, {
      isEmptyCanvas: o.isEmptyCanvas, isReplace: o.isReplace,
      hasAttachment: !!(fileContextString && String(fileContextString).trim()),
      // outline/clarify ধাপ থেকে বহন করা জানা উত্তর — এগুলো থাকলে আর জিজ্ঞেস হয় না
      examAnswers: o.examAnswers || (intentPayload && intentPayload.examAnswers),
      examScope: o.examScope || (intentPayload && intentPayload.examScope),
      outlineApproved: !!o.outlineApproved || !!(intentPayload && intentPayload.examOutlineApproved),
      clarifyRounds: o.clarifyRounds || (intentPayload && intentPayload._clarifyRounds) || 0
    });
    const sessionId = (typeof APP_STATE !== 'undefined') ? APP_STATE.activeSessionId : null;

    const ask = nextClarification(spec);
    if (ask) return { clarify: ask };

    if (spec.omrOnly) return await generateOmrOnlyPaper(spec, options);

    const D = EXAM_LIBRARY.defaults;
    const target = spec.count;
    const labels = EXAM_LIBRARY.labels[spec.lang] || EXAM_LIBRARY.labels.en;
    const ctx = { lang: spec.lang, labels, examDate: spec.examDate || '' };

    try {
      if (typeof ProgressUI !== 'undefined' && ProgressUI.show) {
        ProgressUI.show('প্রশ্নপত্র তৈরি হচ্ছে…', `${fmtNum(target, 'bn')}টি প্রশ্ন`);
      }
      const all = [], seen = new Set();
      let title = '', subtitle = '', attempts = 0;
      const maxAttempts = Math.ceil(target / D.batchSize) + 3;
      while (all.length < target && attempts < maxAttempts) {
        if (isCancelled()) return { ok: false, aborted: true };
        if (sessionId !== null && APP_STATE.activeSessionId !== sessionId) return { ok: false, aborted: true };
        attempts++;
        const n = Math.min(D.batchSize, target - all.length);
        if (typeof ProgressUI !== 'undefined' && ProgressUI.setStage) {
          const a = 6 + Math.round((all.length / target) * 74);
          ProgressUI.setStage(
            `প্রশ্ন লেখা হচ্ছে (${fmtNum(all.length, 'bn')}/${fmtNum(target, 'bn')})…`,
            a, Math.min(88, a + Math.round(74 / Math.ceil(target / D.batchSize)))
          );
        }
        const parsed = await callExamBatch(spec, n, all.length === 0, all.map(q => q.q), fileContextString, modelsUsedSet);
        if (parsed && parsed.action === 'need_topic' && all.length === 0) {
          if (typeof ProgressUI !== 'undefined' && ProgressUI.hide) ProgressUI.hide();
          return { clarify: { question: EXAM_LIBRARY.clarify.topic[spec.lang] || EXAM_LIBRARY.clarify.topic.en, options: [], resumeGeneration: true } };
        }
        if (!parsed) continue;
        if (!title && parsed.title) title = String(parsed.title).trim();
        if (!subtitle && parsed.subtitle) subtitle = String(parsed.subtitle).trim();
        normalizeQuestions(parsed.questions, seen).forEach(q => { if (all.length < target) all.push(q); });
      }
      if (!all.length) {
        return { ok: false, message: 'AI কোনো প্রশ্ন তৈরি করতে পারেনি। আবার চেষ্টা করো বা সেটিংসে API key দেখো।' };
      }
      if (typeof ProgressUI !== 'undefined' && ProgressUI.setStage) ProgressUI.setStage('পেজ সাজানো হচ্ছে…', 88, 96);
      const count = all.length;
      // সময়/মান hardcoded নয়: প্রশ্নসংখ্যা + কাঠিন্য থেকে derive; তুমি দিলে সেটাই।
      const minsPerQ = { easy: 0.8, medium: 1, hard: 1.5, mixed: 1.2 }[spec.difficulty] || D.minutesPerQuestion;
      const derivedMinutes = Math.max(5, Math.ceil((count * minsPerQ) / 5) * 5);
      const marksPerQuestion = spec.fullMarks && count ? Math.round((spec.fullMarks / count) * 100) / 100 : D.marksPerQuestion;
      const hd = {
        title: title || (spec.lang === 'bn' ? 'মডেল টেস্ট' : 'Model Test'),
        subtitle,
        institution: spec.institution || '',
        examDate: spec.examDate || new Date().toLocaleDateString(spec.lang === 'bn' ? 'bn-BD' : 'en-GB'),
        examSet: spec.examSet || 'ক',
        minutes: spec.minutes || derivedMinutes,
        fullMarks: spec.fullMarks || Math.round(count * marksPerQuestion),
        marksPerQuestion
      };
      const built = await buildExamPages(all, spec, hd, ctx);
      const examHtml = built.pagesHtml.join('<div class="manual-page-break"></div>');
      const existing = (!spec.isEmptyCanvas && !spec.isReplace && typeof getAllCanvasHTML === 'function') ? getAllCanvasHTML() : '';
      const appendedToExisting = !!(existing && existing.replace(/<[^>]*>/g, '').trim() && !/Start typing here|এখানে লেখা শুরু করো/.test(existing));
      if (appendedToExisting && typeof displayToastNotification === 'function') {
        displayToastNotification('⚠️ এখনকার ডকুমেন্টের শেষে প্রশ্নপত্র যোগ হচ্ছে — আগের লেখা মুছবে না।');
      }
      const finalHtml = existing ? `${existing}<div class="manual-page-break"></div>${examHtml}` : examHtml;
      if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
      if (typeof setDocumentHTMLAndPaginate === 'function') await setDocumentHTMLAndPaginate(finalHtml, false);
      if (typeof ProgressUI !== 'undefined') {
        if (ProgressUI.finish) ProgressUI.finish();
        setTimeout(() => { if (ProgressUI.hide) ProgressUI.hide(); }, 400);
      }
      const resolvedOmr = hasOmr(spec) ? resolveOmrStyle(spec.omr, count) : false;
      return {
        ok: true, questionCount: count, requestedCount: target,
        questionPages: built.questionPages, requestedPages: spec.pages || null,
        fontPt: built.fontPt, omr: resolvedOmr,
        minutes: hd.minutes, fullMarks: hd.fullMarks, lang: spec.lang,
        difficulty: spec.difficulty, includeAnswerKey: !!spec.includeAnswerKey,
        defaultsSummary: spec.defaultsSummary || examDefaultsSummary(spec),
        appendedToExisting, warnings: built.warnings || []
      };
    } catch (e) {
      console.error('[Exam Library] generation failed:', e);
      if (typeof ProgressUI !== 'undefined' && ProgressUI.hide) ProgressUI.hide();
      return { ok: false, message: (e && e.message) ? String(e.message) : 'অজানা সমস্যা হয়েছে।' };
    }
  }

  async function generateOmrOnlyPaper(spec, options) {
    await ensureOmrFont();   // Nazrul OMR must be ready before the bubbles are written
    const labels = EXAM_LIBRARY.labels[spec.lang] || EXAM_LIBRARY.labels.en;
    const ctx = { lang: spec.lang, labels, examDate: spec.examDate || '' };
    const count = spec.count;
    const style = spec.omr || 'auto';
    const resolved = resolveOmrStyle(style, count);
    const requestedPages = spec.pages || null;
    try {
      if (typeof ProgressUI !== 'undefined' && ProgressUI.show) {
        ProgressUI.show('OMR উত্তরপত্র তৈরি হচ্ছে…', `${fmtNum(count, 'bn')}টি ঘর`);
      }
      try { if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, sleep(1200)]); } catch (_) {}
      const pages = renderOmrOnlyPages(count, ctx, style, requestedPages);
      const omrHtmlJoined = pages.join('<div class="manual-page-break"></div>');
      const existing = (!spec.isEmptyCanvas && !spec.isReplace && typeof getAllCanvasHTML === 'function') ? getAllCanvasHTML() : '';
      const appendedToExisting = !!(existing && existing.replace(/<[^>]*>/g, '').trim() && !/Start typing here|এখানে লেখা শুরু করো/.test(existing));
      if (appendedToExisting && typeof displayToastNotification === 'function') {
        displayToastNotification('⚠️ এখনকার ডকুমেন্টের শেষে OMR যোগ হচ্ছে — আগের লেখা মুছবে না।');
      }
      const finalHtml = existing ? `${existing}<div class="manual-page-break"></div>${omrHtmlJoined}` : omrHtmlJoined;
      if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
      if (typeof setDocumentHTMLAndPaginate === 'function') await setDocumentHTMLAndPaginate(finalHtml, false);
      if (typeof ProgressUI !== 'undefined') {
        if (ProgressUI.finish) ProgressUI.finish();
        setTimeout(() => { if (ProgressUI.hide) ProgressUI.hide(); }, 400);
      }
      return { ok: true, omrOnly: true, omr: resolved, questionCount: 0, bubbleCount: count, questionPages: pages.length, requestedPages, lang: spec.lang, appendedToExisting, warnings: pages.warnings || [], defaultsSummary: spec.defaultsSummary || examDefaultsSummary(spec) };
    } catch (e) {
      console.error('[Exam Library] OMR-only failed:', e);
      if (typeof ProgressUI !== 'undefined' && ProgressUI.hide) ProgressUI.hide();
      return { ok: false, message: (e && e.message) ? String(e.message) : 'অজানা সমস্যা হয়েছে।' };
    }
  }

  function formatExamSummary(r) {
    if (!r || !r.ok) return '';
    const styleName = (s) => s === 'grid' ? 'গ্রিড' : (s === 'compact' ? 'কমপ্যাক্ট' : 'ক্লাসিক');
    if (r.omrOnly) {
      let t = `✅ OMR উত্তরপত্র তৈরি হয়েছে — ${fmtNum(r.bubbleCount, 'bn')}টি ঘর, ${styleName(r.omr)} স্টাইল, ${fmtNum(r.questionPages, 'bn')} পেজ।`;
      if (r.appendedToExisting) t += ' আগের ডকুমেন্টের শেষে যোগ হয়েছে।';
      (r.warnings || []).forEach(w => { t += ' ⚠️ ' + w; });
      return t;
    }
    const omrBn = r.omr ? `, ${styleName(r.omr)} OMR সহ` : '';
    let s = `✅ পরীক্ষার প্রশ্নপত্র তৈরি হয়েছে — ${fmtNum(r.questionCount, 'bn')}টি প্রশ্ন, সময় ${fmtNum(r.minutes, 'bn')} মিনিট, পূর্ণমান ${fmtNum(r.fullMarks, 'bn')}${omrBn}।`;
    if (r.questionCount < r.requestedCount) s += ` (চাওয়া ${fmtNum(r.requestedCount, 'bn')}টি; পাওয়া ${fmtNum(r.questionCount, 'bn')}টি।)`;
    if (r.requestedPages && r.questionPages > r.requestedPages) s += ` প্রশ্নসংখ্যা অনুযায়ী ${fmtNum(r.questionPages, 'bn')} পেজ লেগেছে।`;
    if (r.includeAnswerKey) s += ' উত্তরমালা আলাদা পেজে দেওয়া হয়েছে।';
    if (r.defaultsSummary) s += ` (${r.defaultsSummary})`;
    if (r.appendedToExisting) s += ' আগের ডকুমেন্টের শেষে যোগ হয়েছে।';
    (r.warnings || []).forEach(w => { s += ' ⚠️ ' + w; });
    return s;
  }

  try {
    if (typeof UNSPLITTABLE_BLOCK_CLASSES !== 'undefined' && Array.isArray(UNSPLITTABLE_BLOCK_CLASSES)) {
      ['block-exam-page', 'block-exam-cols'].forEach(c => { if (!UNSPLITTABLE_BLOCK_CLASSES.includes(c)) UNSPLITTABLE_BLOCK_CLASSES.push(c); });
    }
  } catch (_) {}

  // ======================================================================
  // ৯. এক্সপোর্ট
  // ======================================================================
  root.EXAM_LIBRARY = EXAM_LIBRARY;
  root.isExamRequest = isExamRequest;
  root.generateExamPaper = generateExamPaper;
  root.formatExamSummary = formatExamSummary;
  root.getExamCatalogForPrompt = getExamCatalogForPrompt;
  root.parseExamRequest = parseExamRequest;
  root.parseExamAnswers = parseExamAnswers;
  root.mergeExamAnswers = mergeExamAnswers;
  root.sanitizeExamClarify = sanitizeExamClarify;
  root.examNextClarification = nextClarification;
  root.__examLibraryInternals = {
    nextClarification, splitClarification, normalizeQuestions, packColumns, balanceSplit,
    omrHtml, omrCompactHtml, omrClassicHtml, omrGridHtml, questionHtml, headerHtml, countOptions,
    fmtNum, parseDifficulty, parseOmrChoice, hasOmr, resolveOmrStyle,
    isOmrOnlyRequest, countOmrOptions, renderOmrOnlyPages, generateOmrOnlyPaper,
    isGenericExamCreate, parseCreateWhat, computeOmrFit, fitOmrBlock, omrBubbleHtml, ensureOmrFont, omrFontLoaded,
    parseClassLevel, parseCountFromText, parseExamAnswers, mergeExamAnswers, sanitizeExamClarify,
    applyExamDefaults, stripSystemBlocks, approvedOutlineText, examDefaultsSummary, answerKeyHtml
  };
})();