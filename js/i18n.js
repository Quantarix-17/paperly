// Paperly UI language: বাংলা (default) / English.
// Bangla is the hardcoded UI language, so 'bn' is a no-op EXCEPT the
// editor ribbon + slide toolbar, which are English in BOTH languages
// (ALWAYS_EN roots below are force-translated even in Bangla UI, so
// Bangla labels injected by other modules never show there).
// 'en' runs a scoped DOM translation layer over UI chrome only.
// NEVER translated: user document/editor pages, slide content, chat history
// messages, exam content, filenames/tab titles, history titles, pasted text,
// input/textarea values. Only text nodes + title/aria-label/placeholder
// attributes inside the chrome roots below are touched.
(function () {
  'use strict';
  var KEY = 'paperly_ui_language';

  // Bangla -> English. Exact (trimmed) match first; longer phrases also
  // match as substrings so composite/dynamic UI strings (toasts, statuses)
  // translate. Technical terms (PDF, API key, Download, Slide) stay as-is.
  var DICT = {
    // header / topbar / menus
    'সেটিংস': 'Settings', 'নতুন': 'New', 'থিম': 'Theme', 'চ্যাট': 'Chat',
    'লেখা': 'Document', 'স্লাইড': 'Slide', 'সাদা-কালো': 'Black & white',
    'রঙিন': 'Colour', 'আরো অপশন': 'More options',
    // dark mode label/title/aria (state label + action title)
    'ডার্ক মোড': 'Dark mode', 'ডার্ক মোড: চালু': 'Dark mode: On',
    'ডার্ক মোড: বন্ধ': 'Dark mode: Off',
    'ডার্ক মোড চালু করো': 'Turn dark mode on',
    'ডার্ক মোড বন্ধ করো': 'Turn dark mode off',
    'app-এর ডার্ক মোড চালু/বন্ধ করো': 'Toggle app dark mode',
    // header theme swatch aria/title (name only in aria/title, never visible)
    'পৃষ্ঠার থিম': 'Page theme', 'পৃষ্ঠার থিম বেছে নাও': 'Choose page theme',
    // monochrome current-state label
    'সাদা-কালো: চালু': 'Black & white: On',
    'সাদা-কালো: বন্ধ': 'Black & white: Off',
    // chat message actions (Edit / Copy / retry)
    'আবার চেষ্টা': 'Try again', 'Edit করো': 'Edit', 'Copy করো': 'Copy',
    'মেসেজ:': 'Message:',
    'মেসেজ Copy হয়েছে': 'Message copied',
    'মেসেজটা Copy করা যায়নি।': 'Could not copy the message.',
    // scroll-slide (wheel) toggle, substring-safe forms
    'Wheel দিয়ে স্লাইড বদল': 'Wheel slide change',
    'অটো ব্যাকগ্রাউন্ড': 'Auto background',
    '← পেছনে': '← Back', 'পেছনে': 'Back',
    'ফাইল নামাও': 'Download file', 'সেভ করো': 'Save', 'ফাইল খোলো': 'Open file',
    'আসল PDF': 'Real PDF', 'ছবির PDF': 'Image PDF', 'PDF (ধীরে)': 'PDF (slow)',
    'PDF (দ্রুত)': 'PDF (fast)', 'PDF / ডকুমেন্ট': 'PDF / Document',
    'নোট / PDF': 'Note / PDF', 'প্রশ্নপত্র': 'Question paper',
    'অ্যাকাউন্ট ও আগের কাজ': 'Account & previous work',
    'আগের কাজ ও অ্যাকাউন্ট': 'Previous work & account',
    '‘নতুন’ চাপলে কী তৈরি হবে, বেছে নাও': 'Choose what “New” creates',
    'নতুন চাপলে কী তৈরি হবে, বেছে নাও': 'Choose what “New” creates',
    'PDF নাকি স্লাইড': 'PDF or Slide',
    'রঙিন নাকি সাদা-কালো, বদলাও': 'Switch colour / black & white',
    'রঙিন / সাদা-কালো বদলাও': 'Switch colour / black & white',
    'PDF নামাও (ধীরে): browser-এই vector PDF তৈরি হবে, এক চাপেই, print-এর ঝামেলা নেই':
      'Download PDF (slow): vector PDF made in the browser, one tap, no print hassle',
    'PDF নামাও (দ্রুত): browser-এর print দিয়ে (Save as PDF)':
      'Download PDF (fast): via browser print (Save as PDF)',
    'স্লাইডগুলো PowerPoint ফাইল হিসেবে নামাও': 'Download the slides as a PowerPoint file',
    'স্লাইডগুলো আসল PDF হিসেবে নামাও, স্লাইডের নিজের মাপে (A4 নয়)':
      'Download the slides as a real PDF, at slide size (not A4)',
    'তৈরি স্লাইডগুলো দেখো': 'View the created slides',
    'Word ফাইল (.docx)': 'Word file (.docx)',
    'PDF (দ্রুত, print দিয়ে)': 'PDF (fast, via print)',
    'Project সেভ করো (.aipdf)': 'Save project (.aipdf)',
    'কোনো model যোগ করা হয়নি': 'No model added yet',
    'পেছনের রঙ': 'Background', 'রঙিন পৃষ্ঠা': 'Coloured page',
    'সাদা পৃষ্ঠা': 'White page', 'ডিফল্ট': 'Default',
    'রঙিন mode চালু হলো': 'Colour mode on',
    'সাদা-কালো mode চালু হলো': 'Black & white mode on',
    'রঙিন mode-এ যাও': 'Switch to colour mode',
    'সাদা-কালো mode-এ যাও': 'Switch to black & white mode',
    'সাদা-কালো বেছে রাখা হলো — PDF/document-এ হবে, স্লাইড রঙিনই থাকবে':
      'Black & white saved — it will apply to PDF/documents, slides stay in colour',
    'রঙিন বেছে রাখা হলো — PDF/document রঙিন হবে, স্লাইড রঙিনই থাকবে':
      'Colour saved — PDF/documents will be in colour, slides stay in colour',
    'সাদা-কালো বেছে রাখা হলো — তৈরি PDF এমনই হবে':
      'Black & white saved — your PDF will be made this way',
    'রঙিন বেছে রাখা হলো — তৈরি PDF রঙিন হবে':
      'Colour saved — your PDF will be made in colour',
    'সাদা-কালো PDF-এর জন্য বেছে রাখা আছে — স্লাইড রঙিনই থাকবে, রঙিন করতে চাপ দাও':
      'Black & white is saved for PDFs — slides stay in colour, tap for colour',
    'সাদা-কালো PDF-এর জন্য আগে থেকে বেছে রাখো — স্লাইড রঙিনই থাকবে':
      'Choose black & white for PDFs ahead of time — slides stay in colour',
    'সাদা-কালো বেছে রাখা আছে — তৈরি PDF এমনই হবে, রঙিন করতে চাপ দাও':
      'Black & white is saved — your PDF will be made this way, tap for colour',
    'আগে থেকে বেছে রাখো — তৈরি PDF সাদা-কালো হবে':
      'Choose ahead of time — your PDF will be black & white',
    'পড়ার mode — পুরো চওড়া করে সাজানো': 'Reading mode — full width',
    'লেখার জায়গায় ফিরে এলে': 'Back to the document',
    // chat input / empty state / starter chips
    'কী বানাতে চাও?': 'What do you want to make?',
    'একটা বেছে নাও, তারপর শুধু topic-টা লিখে পাঠাও। বাকিটা Paperly করে দেবে।':
      'Pick one, then just write the topic and send. Paperly does the rest.',
    'সহজ করে বোঝাও': 'Explain simply',
    'নোটের topic লেখো…': 'Write the note topic…',
    'স্লাইডের topic লেখো…': 'Write the slide topic…',
    'প্রশ্নপত্রের topic লেখো…': 'Write the question paper topic…',
    'MCQ প্রশ্নপত্রের topic লেখো…': 'Write the MCQ question paper topic…',
    'সৃজনশীল প্রশ্নপত্রের topic লেখো…': 'Write the creative question paper topic…',
    'মিশ্র প্রশ্নপত্রের topic লেখো…': 'Write the mixed question paper topic…',
    'কী বুঝতে চাও লেখো…': 'Write what you want explained…',
    'কোন ধরনের প্রশ্নপত্র?': 'What kind of question paper?',
    'নিজের মতো করেও নিচে লিখতে পারো।': 'Or just write it your way below.',
    'Paperly-কে জিজ্ঞেস করো…': 'Ask Paperly…',
    'Paperly-কে জিজ্ঞেস করো': 'Ask Paperly',
    'ফাইল যোগ করো': 'Add a file', 'যোগ করো': 'Add', 'পাঠাও': 'Send',
    'কী করতে চাও, বেছে নাও': 'Choose what to do',
    'মেনু বন্ধ করো': 'Close menu', 'বন্ধ করো': 'Close',
    'এখনো কোনো Slide ডেক নেই। উপরে স্লাইড বেছে নিয়ে চ্যাটে টপিক লেখো।':
      'No slide deck yet. Pick Slides above and write your topic in chat.',
    'এখনো কিছু নেই। বাঁয়ের চ্যাটে AI-কে বলো, নোট বানিয়ে দেবে।':
      'Nothing here yet. Ask the AI in the chat and it will make your note.',
    'File attach করো, বা লেখা paste করে পাঠাও': 'Attach a file, or paste text and send',
    'লেখা paste করে পাঠাও, হুবহু copy হবে': 'Paste text and send — it will be copied exactly',
    'Copy & Refine: file attach বা লেখা paste করো': 'Copy & Refine: attach a file or paste text',
    'Copy: লেখা paste করে পাঠাও': 'Copy: paste text and send',
    'এই topic-এর উপর সুন্দর করে নোট বানাও:': 'Make a nice note on this topic:',
    'এই topic-এর উপর স্লাইড বানাও:': 'Make slides on this topic:',
    'এই topic-এর উপর MCQ প্রশ্নপত্র বানাও, উত্তরসহ:':
      'Make an MCQ question paper on this topic, with answers:',
    'সহজ বাংলায় বুঝিয়ে দাও:': 'Explain in simple words:',
    // editor toolbar / preview tabs
    'আগের অবস্থায় ফেরো': 'Undo', 'আবার করো': 'Redo',
    'ফরম্যাট মুছো': 'Clear formatting', 'সাজাও': 'Tidy up',
    'আবার চাপ দিলে আরো ঘন করে সুন্দরভাবে সাজাবে': 'Tap again to pack it tighter, neatly',
    'সাধারণ ফাঁকে ফিরিয়ে নাও': 'Reset to normal spacing',
    'পৃষ্ঠা যোগ': 'Add page', 'পৃষ্ঠা বাদ': 'Remove page',
    'ছোট': 'Small', 'সাধারণ': 'General', 'বড়': 'Large',
    'শিরোনাম ১': 'Heading 1', 'শিরোনাম ২': 'Heading 2',
    'লেখা ছোট করো (বারবার চাপ দিলে আরো ছোট হবে)': 'Smaller text (tap again for even smaller)',
    'লেখা বড় করো (বারবার চাপ দিলে আরো বড় হবে)': 'Bigger text (tap again for even bigger)',
    'মোটা': 'Bold', 'বাঁকা': 'Italic', 'নিচে দাগ': 'Underline',
    'লেখার রঙ': 'Text colour', 'হাইলাইটের রঙ': 'Highlight colour',
    'বাঁয়ে সাজাও': 'Align left', 'মাঝখানে সাজাও': 'Align centre',
    'ডানে সাজাও': 'Align right', 'দুই পাশ মিলিয়ে সাজাও': 'Justify',
    '• তালিকা': '• List', '১. তালিকা': '1. List', '← চ্যাট': '← Chat',
    'PDF তৈরি হচ্ছে': 'Creating PDF', 'পৃষ্ঠা সাজানো হচ্ছে…': 'Arranging pages…',
    'স্বাভাবিক': 'Normal', 'আরো ▾': 'More ▾', 'কম ▴': 'Less ▴',
    // slide toolbar (Batch B: Bangla labels, English mode via this dict)
    'স্লাইড এডিটর': 'Slide editor', 'আগের স্লাইড': 'Previous slide',
    'পরের স্লাইড': 'Next slide', 'প্রেজেন্ট': 'Present',
    'পুরো স্ক্রিনে প্রেজেন্ট করো (বের হতে Esc)': 'Present full screen (Esc to exit)',
    'লেআউট': 'Layout', 'এই স্লাইডের লেআউট বেছে নাও': 'Choose this slide layout',
    '+ স্লাইড': '+ Slide', 'এর পরে নতুন স্লাইড যোগ করো': 'Add a new slide after this one',
    'এই স্লাইডটা মুছে ফেলো (ফিরিয়ে আনা যাবে)': 'Delete this slide (undo available)',
    '+ পয়েন্ট': '+ Point', 'নতুন পয়েন্ট যোগ করো': 'Add a bullet point',
    '+ ছবি': '+ Image',
    'এই স্লাইডে ছবি যোগ করো (PNG/JPG/SVG)': 'Add an image (PNG/JPG/SVG) to this slide',
    'লেখা সাজানো': 'Text alignment', 'ব্যাকগ্রাউন্ড': 'Background',
    'স্লাইডের ব্যাকগ্রাউন্ড বেছে নাও': 'Choose slide background',
    'ডেকের থিম বদলাও: রঙ, font, ব্যাকগ্রাউন্ড': 'Change deck theme: colour, font, background',
    'অটো ব্যাকগ্রাউন্ড: বন্ধ': 'Auto background: Off',
    'অটো ব্যাকগ্রাউন্ড: একটি': 'Auto background: Single',
    'অটো ব্যাকগ্রাউন্ড: বিভিন্ন': 'Auto background: Varied',
    'অটো ব্যাকগ্রাউন্ড: বন্ধ / একটি / বিভিন্ন (পরের ডেকের জন্য)':
      'Auto background: Off / Single / Varied (for the next deck)',
    'Wheel দিয়ে স্লাইড বদল: চালু': 'Wheel slide change: On',
    'Wheel দিয়ে স্লাইড বদল: বন্ধ': 'Wheel slide change: Off',
    'চালু থাকলে mouse wheel দিয়ে স্লাইড বদলাবে; বন্ধ থাকলে page স্বাভাবিকভাবে scroll হবে':
      'When on, mouse wheel changes slides; when off, page scrolls normally',
    'প্যানেল বন্ধ করো': 'Close panel',
    'এখন চলছে': 'Active now', 'Paperly-র model': 'Paperly model',
    'ধাপ ১ / ৩': 'Step 1 / 3', 'ধাপ ২ / ৩': 'Step 2 / 3', 'ধাপ ৩ / ৩': 'Step 3 / 3',
    'ধাপ ১ / ৪': 'Step 1 / 4', 'ধাপ ২ / ৪': 'Step 2 / 4',
    'ধাপ ৩ / ৪': 'Step 3 / 4', 'ধাপ ৪ / ৪': 'Step 4 / 4',
    'PDF প্রিভিউ': 'PDF preview',
    // progress overlay
    'কাজ চলছে…': 'Working…', 'কাজ চলছে': 'Working',
    'ফাইল তৈরি হচ্ছে': 'Creating your file', 'উক্তি আসছে…': 'Quote coming…',
    'পরিকল্পনা': 'Planning', 'সাজানো': 'Formatting', 'শেষ': 'Done',
    'বাতিল করো': 'Cancel', 'বিজ্ঞপ্তি': 'Notification',
    'এখন যা হচ্ছে': 'What’s happening', 'পরের উক্তি': 'Next quote',
    'সময় কেটেছে': 'Time elapsed', 'অপেক্ষায় আছে': 'Waiting',
    'শেষ হয়েছে': 'Finished', 'সমস্যা হয়েছে': 'Something went wrong',
    'কাজ শুরু হয়েছে': 'Started', 'এইমাত্র আপডেট হয়েছে': 'Just updated',
    'বাতিল করা হচ্ছে…': 'Cancelling…',
    'বাতিল হয়েছে — কাজ এখনই থামানো হয়েছে।': 'Cancelled — stopped right away.',
    'নতুন উক্তি লেখা হচ্ছে…': 'Writing a new quote…',
    // page range / edit page modals
    'কোন পৃষ্ঠা থেকে কোন পৃষ্ঠা?': 'Which pages?',
    'শুরুর আর শেষের পৃষ্ঠার নম্বর দাও (১ থেকে গোনা)।':
      'Enter the first and last page numbers (counting from 1).',
    'থেকে': 'to', 'সবগুলো': 'All', 'প্রথম ১০টা': 'First 10',
    'শেষ ১০টা': 'Last 10', 'আবার শুরু': 'Reset', 'ঠিক আছে': 'OK',
    'কোন পৃষ্ঠা ঠিক করবে?': 'Which pages to fix?',
    'পৃষ্ঠার নম্বরগুলো ফাঁক দিয়ে লিখো (যেমন': 'Write page numbers separated by spaces (e.g.',
    'যেমন 5 অথবা 9 10 11': 'e.g. 5 or 9 10 11', 'ঠিক করো': 'Fix',
    'অন্তত একটা পৃষ্ঠার নম্বর দাও।': 'Enter at least one page number.',
    'পৃষ্ঠার নম্বর ঠিক নেই। ফাঁক দিয়ে নম্বর লিখো (যেমন 9 10 11)।':
      'Invalid page numbers. Write them separated by spaces (e.g. 9 10 11).',
    // settings modal
    'তোমার পছন্দ আর AI model এখান থেকে ঠিক করো':
      'Set your preferences and AI models here',
    'তথ্য': 'Info', 'সেটিংসের অংশ': 'Settings sections',
    'অনুমতি': 'Permissions',
    'আরো অনুমতির option এখানে আসবে। এখন তোমার AI model-এর সেটিং অনুযায়ী অনুমতিগুলো নিজে নিজেই ঠিক হয়ে যায়, তোমাকে কিছু করতে হবে না।':
      'More permission options will appear here. For now they follow your AI model settings automatically — nothing for you to do.',
    'সংযোগ': 'Connection', 'বিকল্প model': 'Fallback models',
    'ক্রম বদলানো': 'Reordering',
    'OpenAI-compatible, Gemini, Anthropic আর Ollama — সব ধরনের model-ই যোগ করতে পারো (cloud বা নিজের computer-এ চলা)। শুধু URL-টাই দিতে হবে। তোমার API key এই browser-এই থাকে।':
      'You can add any kind of model — OpenAI-compatible, Gemini, Anthropic and Ollama (cloud or running on your own computer). Only the URL is required. Your API key stays in this browser.',
    'একটা model কাজ না করলে নিচের তালিকার ক্রম অনুযায়ী পরেরটা চেষ্টা করা হবে।':
      'If one model fails, the next in the list below is tried.',
    'Model card-এর বাঁয়ের হাতলটা টেনে কোনটা আগে চেষ্টা হবে সেটা বদলাতে পারো।':
      'Drag the handle on the left of a model card to change which is tried first.',
    'নতুন model যোগ করো': 'Add a new model',
    'নতুন AI model যোগ করো': 'Add new AI model',
    'Model যোগ করো': 'Add model',
    'শুধু': 'Only', '-টাই দিতে হবে। Key, Model ID আর নাম না দিলেও চলবে — নিজের computer-এর server-এ (FreeLLMAPI, Ollama, LM Studio…) এগুলো লাগেই না।':
      ' is required. Key, Model ID and name are optional — a server on your own computer (FreeLLMAPI, Ollama, LM Studio…) needs none of them.',
    'যেকোনো লেখা paste করো (curl, URL, JSON, .env, "url key model")':
      'Paste anything (curl, URL, JSON, .env, "url key model")',
    'এই লেখা থেকে form ভরো': 'Fill the form from this text',
    '(দিতেই হবে)': '(required)',
    '(না দিলেও চলবে — নিজের server হলে খালি রাখো)':
      '(optional — leave empty for your own server)',
    '(না দিলেও চলবে)': '(optional)', 'নাম': 'Name',
    'খালি রাখলে server ঠিক করবে': 'Leave empty and the server decides',
    'যেমন: আমার local router': 'e.g. my local router',
    'API-এর ধরন': 'API type',
    'URL দেখে নিজে বুঝে নেবে': 'Detect from the URL',
    'Ollama (সরাসরি)': 'Ollama (direct)',
    'Key পাঠানোর নিয়ম': 'How to send the key',
    'নিজে বুঝে নেবে (Bearer দিয়ে; key না থাকলে কিছু পাঠাবে না)':
      'Auto (Bearer; sends nothing if there is no key)',
    'কোনো key পাঠাবে না': 'Send no key',
    'আরো অপশন: বাড়তি header / বাড়তি body (JSON)':
      'More options: extra headers / extra body (JSON)',
    'বাড়তি header': 'Extra headers', 'বাড়তি body field': 'Extra body fields',
    '(null দিলে ওই field বাদ যাবে, যেমন {"temperature": null})':
      '(null removes that field, e.g. {"temperature": null})',
    'JSON উত্তরের format চলবে': 'Allow JSON response format',
    'Google Search দিয়ে যাচাই চালু রাখো (শুধু Gemini-তে)':
      'Keep Google Search verification on (Gemini only)',
    'মুছে ফেলো': 'Clear', 'Model খুঁজে দেখো': 'Detect models',
    'Server-কে জিজ্ঞেস করো ওর কাছে কোন কোন model আছে':
      'Ask the server which models it has',
    'যাচাই করে যোগ করো': 'Verify & add',
    'Model-এর তালিকা': 'Model list', 'ফাইল থেকে আনো': 'Import from file',
    'ফাইলে রাখো': 'Export to file', 'সব test করো': 'Test all',
    'সব model একে একে নিজে test করবে': 'Tests every model one by one',
    'সরাও': 'Remove', 'Model বেছে একসাথে সরিয়ে ফেলো':
      'Select models to remove together',
    'অথবা': 'or',
    // settings switches (tab-manager)
    'চালু': 'On', 'বন্ধ': 'Off', 'বিস্তারিত দেখো': 'Show details',
    'বিস্তারিত লুকাও': 'Hide details', 'আগের মতো করে দাও': 'Reset to defaults',
    'সেটিংস আগের মতো করে দেওয়া হয়েছে': 'Settings reset to defaults',
    'AI দিয়ে ছবি পড়ো': 'Read images with AI',
    'স্ক্যান করা পেজ আর ছবি, যেগুলো ফোনের OCR পড়তে পারে না, সেগুলো AI দিয়ে পড়া হবে।':
      'Scanned pages and images that phone OCR cannot read will be read with AI.',
    'আগে ফোনের OCR চেষ্টা করবে; পড়তে না পারলেই AI আসবে।':
      'Phone OCR is tried first; AI steps in only if that fails.',
    'AI দিয়ে ছবি পড়া বন্ধ। পড়া না গেলে ছবি/scan যেমন আছে তেমনই থাকবে।':
      'AI image reading is off. Unreadable images/scans stay as they are.',
    'ছবি/চিত্র ছবি হিসেবেই রাখো': 'Keep figures as images',
    'লেখার পেজে থাকা ডায়াগ্রাম আর চিত্র কীভাবে রাখা হবে।':
      'How diagrams and figures on document pages are kept.',
    'চিত্র পেজ থেকে কেটে ছবি হিসেবে বসানো হবে।':
      'Figures are cropped from the page and placed as images.',
    'AI পেজের লেখা থেকে চিত্র আবার বানাবে। আসলের সাথে নাও মিলতে পারে।':
      'AI redraws figures from the page text. They may not match the original.',
    '“AI দিয়ে ছবি পড়ো” বন্ধ থাকলে এটা চালুই থাকবে। AI দিয়ে চিত্র বানাতে চাইলে ওটা চালু করো।':
      'While “Read images with AI” is off, this stays on. Turn that on if you want AI-drawn figures.',
    'উক্তি দেখাও': 'Show quotes',
    'তোমার ফাইল তৈরি হওয়ার সময় ছোট্ট একটা উক্তি দেখানো হবে।':
      'A short quote is shown while your file is being created.',
    'কাজ চলার সময় AI-এর লেখা নতুন একটা উক্তি দেখাবে।':
      'Shows a fresh AI-written quote while working.',
    'কোনো উক্তি দেখাবে না, উক্তির জন্য AI-কেও ডাকা হবে না।':
      'No quote is shown, and the AI is not called for one.',
    'ছোট বার্তা দেখাও': 'Show toasts',
    'স্ক্রিনের ধারে কিছুক্ষণের জন্য ভেসে ওঠা ছোট বার্তা (যেমন নোট তৈরি হলে)।':
      'The small messages that briefly appear at the edge of the screen (e.g. when a note is ready).',
    'ছোট বার্তাগুলো দেখানো হবে।': 'Toasts will be shown.',
    'ছোট বার্তা দেখানো হবে না। চ্যাটের লেখায় কোনো বদল হবে না।':
      'Toasts will not be shown. Chat text is unaffected.',
    'PDF বানানোর আগে রূপরেখা দেখাও': 'Show outline before making the PDF',
    'PDF লেখার আগে চ্যাটে ছোট্ট রূপরেখা দেখাবে, তুমি দেখে নিতে পারবে।':
      'Shows a short outline in chat before writing the PDF, so you can check it.',
    'আগে রূপরেখা দেখে তুমি ঠিক বললে, তারপর সেই অনুযায়ী PDF লেখা হবে।':
      'You approve the outline first, then the PDF is written to match.',
    'রূপরেখার ধাপ বাদ। তোমার কথা অনুযায়ী সরাসরি PDF লেখা হবে।':
      'Outline step skipped. The PDF is written directly from your request.',
    'PDF তৈরির পর সারসংক্ষেপ': 'Summary after PDF creation',
    'PDF তৈরি হলে চ্যাটে সারসংক্ষেপের কার্ড দেখাবে (কয় পেজ, কয় শব্দ, পড়তে কতক্ষণ, কোন কোন অংশ)।':
      'When the PDF is ready, shows a summary card in chat (pages, words, reading time, sections).',
    'PDF তৈরি হলে চ্যাটে সারসংক্ষেপের কার্ড আসবে।':
      'A summary card appears in chat when the PDF is ready.',
    'PDF তৈরি হলেও সারসংক্ষেপের কার্ড দেখাবে না।':
      'No summary card even when the PDF is ready.',
    'AI-এর পরামর্শ': 'AI suggestions',
    'AI চাপ দিয়ে বেছে নেওয়ার মতো পরামর্শ দিতে পারবে: PDF, প্রশ্নপত্র বা স্লাইড বানানোর আগে অপশনসহ প্রশ্ন, আর চ্যাটে ৩–৫টা ধারণা।':
      'The AI can offer tappable suggestions: questions with options before making a PDF, question paper or slides, and 3–5 ideas in chat.',
    'AI আগে অপশনসহ প্রশ্ন করতে পারে, আর চাপ দেওয়ার মতো পরামর্শের বাটন দেখাবে।':
      'The AI may ask questions with options first, and shows tappable suggestion buttons.',
    'কোনো প্রশ্ন বা পরামর্শের বাটন না। সরাসরি কাজ শুরু হবে, আর চ্যাটে ছোট্ট সাধারণ উত্তর আসবে।':
      'No questions or suggestion buttons. Work starts directly, with a short plain reply in chat.',
    'ডার্ক মোডে লেখার পেজ কালো রাখো': 'Keep document page dark in dark mode',
    'অ্যাপ ডার্ক মোডে থাকলে লেখার পেজটা কালো হবে কিনা বেছে নাও।':
      'Choose whether the document page turns dark when the app is in dark mode.',
    'ডার্ক মোডে লেখার পেজ কালোই থাকবে।': 'The document page stays dark in dark mode.',
    'ডার্ক মোডেও লেখার পেজ সাদা থাকবে, লাইট মোডের মতো।':
      'The document page stays white even in dark mode, like light mode.',
    'AI কীভাবে কাজ করবে': 'How the AI works',
    'ভুল হলে নিজে মডেল বদলাও': 'Switch model automatically on error',
    'এখনকার মডেল কাজ না করলে নিজে নিজে অন্য চলতি মডেলে চলে যাবে।':
      'If the current model fails, it moves to another working model by itself.',
    'নিজে model বদলানো চালু — ভুল হলে পরের model-এ যাবে।':
      'Auto model switching on — on error it moves to the next model.',
    'নিজে model বদলানো বন্ধ — ভুল হলেও এখনকার model-এই থাকবে।':
      'Auto model switching off — stays on the current model even on error.',
    // AI model cards / statuses
    'আমার model': 'My model', 'নিজের model': 'Custom model',
    'সব বেছে নাও': 'Select all', 'সব বাছাই তুলে দাও': 'Clear selection',
    'সংযোগ হয়েছে': 'Connected', 'API-তে সমস্যা': 'API problem',
    'Model-এর তথ্য': 'Model info', 'quota/সীমা শেষ': 'quota/limit reached',
    'নিজে বুঝে নেবে': 'Auto-detect', 'Test করা যায়নি': 'Could not test',
    'টেনে ক্রম বদলাও': 'Drag to reorder', 'Model ঠিকমতো চলছে': 'Model works fine',
    'key পাঠানোর নিয়ম': 'How the key is sent',
    'সরানোর জন্য বেছে নাও': 'Select to remove',
    'Model যাচাই করা যায়নি': 'Could not verify the model',
    'model পাওয়া যাচ্ছে না': 'model not found',
    'আনা বাদ দেওয়া হয়েছে।': 'Import cancelled.',
    'Model-এর সেটিং ঠিক নেই।': 'The model settings are not valid.',
    'Gemini-র সাথে সংযোগ হয়েছে': 'Connected to Gemini',
    'সেটিং বদলেছে — আবার test করো': 'Settings changed — test again',
    'Test করার মতো কোনো model নেই।': 'No model to test.',
    'কোনো model বেছে নেওয়া হয়নি।': 'No model selected.',
    'ফাইলে রাখার মতো কোনো model নেই।': 'No model to export.',
    'API URL-টা ঠিক নেই।': 'The API URL is not valid.',
    'আগে API URL-টা দাও।': 'Enter the API URL first.',
    'Test করা হয়নি': 'Not tested', 'এখন এই model চলছে': 'This model is active',
    'কোনো তথ্য নেই।': 'No information.',
    'একটু অপেক্ষা করো… সংযোগ যাচাই করছি।': 'Wait a moment… checking the connection.',
    'Server-কে জিজ্ঞেস করছি ওর কাছে কোন কোন model আছে…':
      'Asking the server which models it has…',
    'Test হচ্ছে': 'Testing',
    'এখনো কোনো model যোগ করা হয়নি।': 'No model added yet.',
    'দিয়ে একটা যোগ করো।': 'to add one.',
    'আনা যায়নি:': 'Could not import:',
    // action labels & hints
    'কাজ': 'Action', 'ছবি': 'Image', 'ডিজাইন': 'Design',
    'সবকিছু': 'Everything', 'সমীকরণ': 'Equations', 'আধুনিক': 'Modern',
    'একাডেমিক': 'Academic', 'ফরম্যাট': 'Format', 'সংক্ষেপে': 'Brief',
    'বিস্তারিত': 'Detailed', 'তৈরি করো': 'Create', 'সুন্দর করো': 'Polish',
    'সাজিয়ে দাও': 'Arrange', 'ছবি সাজাও': 'Fix images',
    'সমীকরণ ঠিক করো': 'Fix equations', 'স্লাইড ঠিক করো': 'Fix slides',
    'স্লাইড তৈরি করো': 'Create slides', 'সংক্ষেপে স্লাইড': 'Brief slides',
    'বিস্তারিত স্লাইড': 'Detailed slides', 'নতুন ফাইল': 'New file',
    'কী তৈরি করবে?': 'What will you create?', 'কী করতে চাও?': 'What do you want to do?',
    'আরো দেখো': 'Show more', 'কম দেখো': 'Show less', 'আরো ▾': 'More ▾',
    'কম ▴': 'Less ▴', 'আরো বিস্তারিত': 'More detail',
    'সবচেয়ে বেশি': 'Maximum', 'বেশি': 'More', 'ঘন': 'Dense',
    'থিম ও লেখার ধরন': 'Theme & text style', 'লেখার font': 'Text font',
    'আগের লেখার ধরন': 'Previous text style',
    'শুধু বাংলা': 'Bangla only', 'শুধু English': 'English only',
    'সবকিছু বাংলায় লিখবে': 'Writes everything in Bangla',
    'সবকিছু English-এ লিখবে': 'Writes everything in English',
    'English + বাংলা ব্যাখ্যা': 'English + Bangla explanation',
    'বাংলা ব্যাখ্যা:': 'Bangla explanation:',
    'বেছে বেছে: শুধু কঠিন বা নতুন ধারণা': 'Selective: only hard or new concepts',
    'আরো বেশি বিষয়ে বাংলা ব্যাখ্যা পাবে': 'Bangla explanations for more topics',
    'প্রায় প্রতিটা ধারণাতেই বাংলা ব্যাখ্যা পাবে':
      'Bangla explanation for almost every concept',
    'তুমি যে ভাষায় লিখবে, সেই ভাষাতেই হবে': 'In whichever language you write',
    'চ্যাট: AI-এর পরামর্শ নাও': 'Chat: get AI advice',
    'মিলছে এমন কাজ নেই': 'No matching action',
    'অ্যাপ এখনো তৈরি নয়': 'The app is not ready yet',
    'আগে স্লাইড তৈরি করো': 'Create slides first',
    'আগে ফাইল তৈরি করো বা খোলো': 'Create or open a file first',
    'থিম ডিফল্টে ফিরিয়ে নাও': 'Reset theme to default',
    'ফরম্যাট ডিফল্টে ফিরিয়ে নাও': 'Reset format to default',
    'সব ফরম্যাট ডিফল্টে ফিরিয়ে নাও': 'Reset all formats to default',
    'PDF-এর পেছনের রঙ আর লেখা ডিফল্টে ফিরিয়ে আনা হলো':
      'PDF background and text reset to default',
    'আরো ঠিক করে নাও (না করলেও চলবে)': 'Fine-tune more (optional)',
    'আগে AI-কে জিজ্ঞেস করো (না করলেও চলবে)': 'Ask the AI first (optional)',
    'শুধু স্লাইড mode-এই পাওয়া যায়': 'Only available in Slide mode',
    'শুধু PDF/Word mode-এই পাওয়া যায়': 'Only available in PDF/Word mode',
    'লেখা হুবহু copy করে সাজাও': 'Copy the text exactly and format it',
    'যোগ করা ফাইল বা লেখা copy করে সুন্দর করো':
      'Copy the attached file or text and polish it',
    'আগেরটায় যোগ করো': 'Add to the previous one',
    'ঠিক কী ঠিক করবে?': 'Exactly what should be fixed?',
    'চ্যাট চালু: AI শুধু পরামর্শ দেবে, কিছু বদলাবে না':
      'Chat on: the AI only advises, changes nothing',
    'বিস্তারিতের চেয়েও অনেক গভীর: প্রতিটা ধারণা, প্রমাণ, উদাহরণ আর অনুশীলনী':
      'Far deeper than detailed: every concept, proof, example and exercise',
    'ঘন লেখা · জায়গা বাঁচে': 'Dense text · saves space',
    'কথাবার্তা': 'Conversation', 'তৈরি ও বদল': 'Create & edit',
    'ছবি/ডায়াগ্রাম': 'Images/diagrams', 'দেখার ধরন': 'View style',
    'সাধারণ কথা; ডকুমেন্ট বদলায় না': 'General chat; does not change the document',
    'ডকুমেন্ট তৈরি করো, বদলাও আর আরো ভালো করো':
      'Create, change and improve documents',
    'PDF, লেখা আর দেখানোর অপশন': 'PDF, text and display options',
    'ক্লাসিক নীল': 'Classic blue', 'পান্না সবুজ': 'Emerald green',
    'বেগুনি': 'Purple', 'গ্রাফাইট': 'Graphite', 'সূর্যাস্ত': 'Sunset',
    'এডিটোরিয়াল সেরিফ': 'Editorial serif',
    'গাঢ় নীল · Sora + Inter': 'Deep blue · Sora + Inter',
    'টিল রঙ · Outfit + Inter': 'Teal · Outfit + Inter',
    'নীল · Montserrat + Open Sans': 'Blue · Montserrat + Open Sans',
    'গাঢ় কালো · Archivo + Atkinson': 'Deep black · Archivo + Atkinson',
    'Serif · আনুষ্ঠানিক · ফাঁকা ফাঁকা': 'Serif · formal · spacious',
    'Sans-serif · মোটা · পরিষ্কার': 'Sans-serif · bold · clean',
    'হালকা গোলাপি · Cormorant + Nunito': 'Light pink · Cormorant + Nunito',
    'আগের PDF-এর চেহারা · Arial + Times': 'Classic PDF look · Arial + Times',
    'ক্রিম রঙ · Playfair Display + Lora': 'Cream · Playfair Display + Lora',
    'শান্ত সাদা · Manrope + Source Serif': 'Calm white · Manrope + Source Serif',
    'হালকা সবুজ · DM Serif + Nunito Sans': 'Light green · DM Serif + Nunito Sans',
    'টেকনিক্যাল · Space Grotesk + IBM Plex': 'Technical · Space Grotesk + IBM Plex',
    // wizard + tour
    'কতটা বিস্তারিত হবে?': 'How detailed should it be?',
    'ছোট, মূল কথা': 'Short, the essentials', 'মাঝারি আকার': 'Medium size',
    'লম্বা, সবকিছুসহ': 'Long, with everything',
    'কোন ভাষায় হবে?': 'Which language?',
    'যেভাবে লিখেছি': 'As I wrote it', 'তোমার লেখার ভাষা': 'The language you wrote in',
    'সব English-এ': 'All in English', 'সব বাংলায়': 'All in Bangla',
    'কঠিন জায়গায় বাংলা বোঝানো': 'Bangla explanations for hard parts',
    'বাদ দিয়ে শুরু করো': 'Skip and start', '← আগের': '← Back',
    'শুরু করো': 'Start', 'পরের ধাপ →': 'Next step →',
    'Paperly-তে স্বাগতম!': 'Welcome to Paperly!',
    'নোট, স্লাইড আর প্রশ্নপত্র বানানো এখন খুব সহজ। মাত্র ৩ ধাপ।':
      'Making notes, slides and question papers is now very easy. Just 3 steps.',
    'স্বাগতম! ধাপ ১: API key বসাও': 'Welcome! Step 1: Add your API key',
    'key আনো / ছবি দেখো': 'Get a key / see pictures',
    'উপরে সেটিংস বাটনে চাপ দাও (মোবাইলে ⋮ মেনুতে পাবে) → API key-তে গিয়ে ফ্রি Gemini key-টা বসিয়ে সেভ করো। একবারই লাগবে।':
      'Tap the Settings button at the top (on mobile it is in the ⋮ menu) → API key, paste your free Gemini key and save. Only needed once.',
    'ধাপ ২: লিখো কী চাও': 'Step 2: Write what you want',
    'নিচের ঘরে সাধারণ ভাষায় লিখো, যেমন: "Probability-র উপর নোট বানাও"।':
      'Write in plain words in the box below, e.g. "Make a note on Probability".',
    'ধাপ ৩: Download করো': 'Step 3: Download',
    'তৈরি হয়ে গেলে উপরের Download বাটনে চাপ দিলেই PDF নেমে যাবে। ব্যস — মাত্র এই ৩ ধাপ!':
      'When it is ready, tap the Download button at the top and the PDF downloads. That is it — just these 3 steps!',
    'বাদ দাও': 'Skip', 'শুরু করি': 'Let’s start',
    // side panel / drawer / account
    'অ্যাকাউন্ট আর ইতিহাস': 'Account & history', 'নতুন সেশন': 'New session',
    'ব্যাকআপ': 'Backup', 'এখনই ব্যাকআপ নাও': 'Back up now',
    'নির্দেশনা': 'Instruction', 'পুরোনো passphrase ব্যাকআপ': 'Old passphrase backup',
    'ফিরিয়ে আনো': 'Restore', 'আগের কাজ': 'Previous work',
    'ইতিহাসে খুঁজো…': 'Search history…', 'ইতিহাসে খুঁজো': 'Search history',
    'Google দিয়ে লগইন করো': 'Log in with Google', 'লগআউট করো': 'Log out',
    'অতিথি': 'Guest', 'অ্যাকাউন্ট': 'Account', 'লগইন করা হয়নি': 'Not logged in',
    'Offline · শুধু এই device-এ': 'Offline · only on this device',
    'হচ্ছে': 'Working', 'সমস্যা': 'Problem', 'এখনকার': 'Current',
    'আজ': 'Today', 'গতকাল': 'Yesterday', 'আগের': 'Earlier',
    'ক্লাউড থেকে মুছে ফেলো': 'Delete from cloud',
    'ইতিহাস আনছি…': 'Loading history…',
    'তোমার ব্যাকআপ সেটআপ করছি…': 'Setting up your backup…',
    'সেটআপ মোডে লগইন চালু নেই।': 'Login is not enabled in setup mode.',
    'মিলে এমন কোনো সেশন নেই।': 'No matching session.',
    'এখনো কোনো সেশন নেই। তুমি যা বানাবে সব নিজে থেকেই এখানে থাকবে।':
      'No sessions yet. Everything you make will appear here automatically.',
    'অতিথি মোড পুরোপুরি offline, তাই সেশন ইতিহাসে রাখা হয় না।':
      'Guest mode is fully offline, so sessions are not kept in history.',
    'নিজে থেকে ব্যাকআপ আর ইতিহাস পেতে যেকোনো সময় Google দিয়ে লগইন করো — তোমার API key আর এখনকার কাজ তোমার সাথেই যাবে।':
      'Log in with Google anytime for automatic backup and history — your API key and current work come with you.',
    'লগআউট করবে?': 'Log out?',
    'লগআউট করলে এই device থেকে API key, ইতিহাস আর সেটিংস সরে যাবে। তোমার ক্লাউড ব্যাকআপ নিরাপদে থাকবে আর আবার লগইন করলেই ফিরে আসবে।':
      'Logging out removes the API key, history and settings from this device. Your cloud backup stays safe and returns when you log in again.',
    'তোমার সবশেষ বদলগুলো ব্যাকআপ করা যায়নি।': 'Your latest changes could not be backed up.',
    'মোছা যায়নি': 'Could not delete',
    'নিজে থেকে ব্যাকআপ হয় · শেষ:': 'Backs up automatically · last:',
    'কখনো না': 'never', 'এইমাত্র': 'just now',
    'ব্যাকআপ হচ্ছে…': 'Backing up…', '☁️ ব্যাকআপ হয়েছে': '☁️ Backed up',
    'ব্যাকআপে সমস্যা': 'Backup problem', 'ক্লাউডে সমস্যা:': 'Cloud problem:',
    'Offline আছো — আবার online হলে চেষ্টা করবে':
      'You are offline — will retry when back online',
    '⏳ ব্যাকআপ আগেই চলছে…': '⏳ Backup already running…',
    'ক্লাউডে যোগাযোগ করছি…': 'Contacting the cloud…',
    'যোগাযোগ করা যাচ্ছে না': 'Cannot connect',
    'অতিথি মোড — offline, কিছুই ব্যাকআপ হচ্ছে না':
      'Guest mode — offline, nothing is backed up',
    'অতিথি মোড (offline) — অ্যাকাউন্ট': 'Guest mode (offline) — account',
    // login gate
    'লগইন': 'Log in', 'লোড হচ্ছে…': 'Loading…', 'খোলো': 'Open',
    'আবার স্বাগতম': 'Welcome back',
    'আগে যে Google account ব্যবহার করেছিলে সেটা দিয়ে লগইন করো। তোমার API key আর ইতিহাস নিজে থেকেই ফিরে আসবে।':
      'Log in with the Google account you used before. Your API key and history will come back automatically.',
    'তোমার অ্যাকাউন্ট খোলো': 'Create your account',
    'Google account দিয়ে অ্যাকাউন্ট খোলো — password লাগবে না, সেটআপও লাগবে না।':
      'Create an account with your Google account — no password, no setup.',
    'নিজে থেকেই ব্যাকআপ — সবসময় চালু': 'Automatic backup — always on',
    'API key আর সেটিংসও ব্যাকআপ হয়': 'API key and settings are backed up too',
    'প্রতিটা সেশন তোমার ইতিহাসে থাকে': 'Every session stays in your history',
    'যেকোনো device-এ ফিরিয়ে আনো': 'Restore on any device',
    'নতুন এসেছো? অ্যাকাউন্ট খোলো': 'New here? Create an account',
    'আগেই অ্যাকাউন্ট আছে? লগইন করো': 'Already have an account? Log in',
    'Google দিয়ে অ্যাকাউন্ট খোলো': 'Create account with Google',
    'অতিথি হিসেবে offline-এ চালাও': 'Continue offline as guest',
    'সেটআপ মোডে চালাও (লগইন ছাড়া)': 'Run in setup mode (no login)',
    'Google লগইনের জন্য অপেক্ষা করছি…': 'Waiting for Google login…',
    'খুলছি…': 'Opening…', 'আনছি…': 'Loading…',
    'বেশি সময় লাগছে? ফিরে যাও': 'Taking too long? Go back',
    'বেশি সময় লাগছে? চালিয়ে যাও (ব্যাকআপ আবার চেষ্টা করতে থাকবে)':
      'Taking too long? Continue (backup will keep retrying)',
    'চালিয়ে যাও — পেছনে ব্যাকআপ আবার চেষ্টা করতে থাকবে':
      'Continue — backup will keep retrying in the background',
    'ক্লাউড ব্যাকআপ ব্যবহার করো': 'Use cloud backup',
    'এনক্রিপশন চালু করো': 'Turn on encryption',
    'আবার PIN দাও': 'Enter PIN again', '৬ সংখ্যার PIN': '6-digit PIN',
    'ভুল PIN।': 'Wrong PIN.', '৬টা সংখ্যাই দাও।': 'Enter all 6 digits.',
    'দুটো PIN মিলছে না।': 'The two PINs do not match.',
    'এনক্রিপ্ট করছি…': 'Encrypting…', 'এনক্রিপশন দেখছি…': 'Checking encryption…',
    'তোমার key সুরক্ষিত করছি…': 'Securing your key…',
    'তোমার ব্যাকআপ ফিরিয়ে আনছি…': 'Restoring your backup…',
    'তোমার ব্যাকআপ আপগ্রেড করছি…': 'Upgrading your backup…',
    'ফিরিয়ে আনা সেটিংস চালু করছি…': 'Applying restored settings…',
    '☁️ তোমার সবশেষ সেটিংস ফিরিয়ে আনা হয়েছে…': '☁️ Your latest settings were restored…',
    '✅ পুরোনো ব্যাকআপ দেখা হয়েছে': '✅ Old backup checked',
    'সেটিংস মিলছে না': 'Settings differ', 'API key মিলছে না': 'API key differs',
    'এই device আর তোমার ক্লাউড ব্যাকআপে আলাদা data আছে। কোনটা থাকবে?':
      'This device and your cloud backup have different data. Which one stays?',
    'এই device-এরটা রাখো': 'Keep this device’s',
    'ক্লাউডেরটা রাখো': 'Keep the cloud’s',
    // instruction panel / skills
    'নিজের': 'Custom', '✅ নির্দেশনা: ডিফল্ট': '✅ Instruction: default',
    '✅ নির্দেশনা সেভ হয়েছে': '✅ Instruction saved',
    '✅ নির্দেশনা বন্ধ করা হয়েছে': '✅ Instruction turned off',
    'বাতিল': 'Cancel', 'ডিফল্টে ফিরিয়ে নাও': 'Reset to default',
    'তোমার সেভ না করা পরিবর্তন আছে। বাদ দেবে?':
      'You have unsaved changes. Discard them?',
    'এটা AI-কে বলে দেয় কীভাবে উত্তর দেবে। প্রতিটি নতুন উত্তরে এটা কাজ করে।':
      'This tells the AI how to answer. It applies to every new reply.',
    'তোমার মেসেজে অন্য নির্দেশনা থাকলে সেটাই আগে। সাইন ইন করা থাকলে তোমার অ্যাকাউন্টে সেভ হয়।':
      'Instructions in your message take priority. Saved to your account when signed in.',
    'AI কীভাবে উত্তর দেবে? (যেমন: সহজ ভাষা, পরীক্ষার ধরন, ছোট পয়েন্ট...)':
      'How should the AI answer? (e.g. simple language, exam style, short points...)',
    'স্কিল': 'Skills', 'সহজে বোঝাও': 'Explain easily',
    'নতুন স্কিল': 'New skill', 'স্কিল সম্পাদনা করো': 'Edit skill',
    'স্কিলের নাম': 'Skill name', 'স্কিলের প্রম্পট': 'Skill prompt',
    'স্কিল সেভ করো': 'Save skill', 'হয়ে গেছে': 'Done',
    'ডিফল্ট ফিরিয়ে আনো': 'Restore defaults',
    'ডিফল্ট স্কিল ফিরিয়ে আনা হয়েছে': 'Default skills restored',
    'স্কিল — AI-কে তোমার নিজের নির্দেশনা দাও':
      'Skills — give the AI your own instructions',
    'একটা বা একাধিক স্কিলে টিক দাও। টিক দেওয়া প্রতিটি স্কিল তোমার AI অনুরোধে কাজ করবে।':
      'Tick one or more skills. Each ticked skill applies to your AI requests.',
    'সম্পাদনা': 'Edit', 'মুছবে?': 'Delete?',
    'নিশ্চিত করতে আবার ট্যাপ করো': 'Tap again to confirm',
    'যেমন: পরীক্ষার জন্য নোট': 'e.g. notes for the exam',
    // tabs / misc toasts & statuses
    'tab বন্ধ করো': 'Close tab', 'ডকুমেন্ট': 'Document',
    'শিরোনামহীন': 'Untitled', 'শিরোনামহীন Slide': 'Untitled Slide',
    'খালি Slide সেট': 'Empty Slide set', 'লোড করা প্রজেক্ট': 'Loaded project',
    'নতুন সেশন শুরু হলো': 'New session started',
    'নতুন খালি ট্যাব তৈরি হলো': 'New empty tab created',
    'নতুন খালি Slide তৈরি হলো': 'New empty Slide created',
    'এখানে লেখা শুরু করো': 'Start writing here',
    'শেষ ট্যাবটা মুছতে পারবে না। নতুন করে শুরু করতে চাইলে নতুন ডকুমেন্ট বানাও।':
      'You cannot delete the last tab. Create a new document to start over.',
    '⚠️ প্রজেক্টের ফরম্যাট ঠিক নেই।': '⚠️ Invalid project format.',
    'নাম ছাড়া': 'Untitled', 'ফাইল': 'File', 'লাইন': 'lines',
    'পেস্ট করা লেখা': 'Pasted text',
    'পেস্ট করা লেখাটা সরাও': 'Remove pasted text',
    'পেস্ট করা লেখাটা সরানো হলো': 'Pasted text removed',
    'পেস্ট করা লেখা সেভ হলো': 'Pasted text saved',
    'পেস্ট করা পুরো লেখা — এখানে বদলাতে পারো': 'Full pasted text — edit it here',
    'চাপ দিলে পুরো লেখা দেখতে ও বদলাতে পারবে':
      'Tap to view and edit the full text',
    'লেখাটা খালি, তাই chip-টা সরানো হলো': 'The text was empty, so the chip was removed',
    'ফাইল download হলো, এখন Messenger/WhatsApp-এ পাঠাও':
      'File downloaded — now send it on Messenger/WhatsApp',
    'একটা export চলছে, একটু অপেক্ষা করো': 'An export is running, please wait',
    'এই ফাইলটা তৈরি হয়ে গেছে, নতুন ফাইলের জন্য + চাপো':
      'This file is ready — tap + for a new file',
    'নিজের নির্দেশনা যোগ করো': 'Add your own instruction',
    'আগে API key বসাও: সেটিংস → API key → key বসিয়ে Save করো।':
      'Add an API key first: Settings → API key → paste the key and Save.',
    'কোনো AI model যোগ করা নেই — সেটিংস → API key-তে key বসাও।':
      'No AI model added — add a key in Settings → API key.',
    'Paperly দিয়ে বানানো:': 'Made with Paperly:',
    'খালি': 'Empty', '(কপি)': '(copy)', 'শুধু': 'Only',
    'Paperly — নোট, স্লাইড ও প্রশ্নপত্র': 'Paperly — Notes, Slides & Question Papers',
    'PDF, ছবি বা ডকুমেন্ট': 'PDF, image or document',
    'লেখা হুবহু সাজিয়ে': 'Format the text exactly as-is',
    'file বা লেখা সুন্দর করে': 'Polish a file or text',
    'বড় লেখাটা chip-এ রাখা হলো — chip-এ চাপ দিলে দেখতে/বদলাতে পারবে, পাঠালে পুরোটাই যাবে':
      'Long text kept in a chip — tap the chip to view/edit; sending sends all of it',
    'লাইন — পাঠালে পুরোটাই যাবে': 'lines — sending sends all of it',
    'অক্ষর। দেখতে বা বদলাতে চাপ দাও': 'characters. Tap to view or edit',
    'একটা বেছে নাও, তারপর শুধু বিষয়টা লিখে পাঠাও। বাকিটা Paperly করে দেবে।':
      'Pick one, then just write the topic and send. Paperly does the rest.',
    'পৃষ্ঠা সাজাও [N]': 'Arrange page [N]', 'পৃষ্ঠা [N ...]': 'Pages [N ...]',
    'ভাষা [X]': 'Language [X]', 'স্লাইড বেছে নাও': 'Choose slides',
    'PDF বেছে নাও': 'Choose PDF', 'তৈরি করেছেন তামিম': 'Created by Tamim',
    'নতুন অ্যাকাউন্ট': 'New account', 'আবার চেষ্টা করো': 'Try again',
    'সেটআপ দরকার': 'Setup needed',
    '👤 অতিথি হিসেবে চালাও': '👤 Continue as guest',
    'অন্য app-এর ভেতরের browser-এ Google লগইন আটকে দেয়। এই page-টা Chrome বা Safari-তে খোলো।':
      'Google login is blocked inside other apps’ browsers. Open this page in Chrome or Safari.',
    'Network-এ সমস্যা। তোমার internet সংযোগ দেখো।':
      'Network problem. Check your internet connection.',
    'ক্লাউডে পৌঁছানো যায়নি। তোমার internet সংযোগ দেখো — অথবা অতিথি হিসেবে offline-এ চালাও।':
      'Could not reach the cloud. Check your internet connection — or continue offline as guest.',
    '— পরামর্শ: Gemini বলছে API key-টা ঠিক নেই; key-টা দেখো।':
      '— Tip: Gemini says the API key is not valid; check the key.',
    '— পরামর্শ: Model ID-টা দেখো (আর URL-এ models/<model-id>:generateContent আছে কিনা দেখো)।':
      '— Tip: check the Model ID (and that the URL has models/<model-id>:generateContent).',
    'Network/CORS সমস্যা: এই URL-এ পৌঁছানো যায়নি।':
      'Network/CORS problem: could not reach this URL.',
    'Network/CORS সমস্যা: এই Gemini URL-এ পৌঁছানো যায়নি।':
      'Network/CORS problem: could not reach this Gemini URL.',
    'সময় শেষ: ৬০ সেকেন্ডেও এই URL থেকে কোনো উত্তর আসেনি।':
      'Timed out: no reply from this URL even after 60 seconds.',
    'Gemini উত্তর দিয়েছে, কিন্তু যেমন format আশা করা হয়েছিল তেমন না।':
      'Gemini replied, but not in the expected format.',
    'ফাইলটা ঠিক নেই — API URL-সহ কোনো model পাওয়া যায়নি।':
      'Invalid file — no model with an API URL was found.',
    'বাড়তি header / body ঠিক JSON object হতে হবে, যেমন {"key": "value"}।':
      'Extra headers / body must be a valid JSON object, e.g. {"key": "value"}.',
    'বাড়তি header / বাড়তি body ঠিক JSON object হতে হবে, যেমন {"key": "value"}।':
      'Extra headers / extra body must be a valid JSON object, e.g. {"key": "value"}.',
    // simple API key card + picture guide (remote-model-control / ai-models)
    'শুরু করতে শুধু API key বসাও': 'Just add your API key to start',
    'Gemini API key': 'Gemini API key',
    'Key বদলাতে চাইলে নতুন key বসিয়ে Save করো।': 'To change the key, paste a new one and Save.',
    'key বদলাও': 'Change key', 'আরো option': 'More options',
    'এখানে চাপ দাও': 'Tap here',
    'Google account দিয়ে লগইন করো': 'sign in with your Google account',
    'বাটনে চাপ দাও → key-টা copy করো': 'button → copy the key',
    'এই page-এ ফিরে এসে নিচে paste করে': 'Come back to this page, paste it below and tap',
    'চাপ দাও': 'Tap',
    'একবারই করতে হবে। key শুধু তোমার ফোনেই থাকবে।': 'Only needed once. The key stays on your phone only.',
    'তোমার Gemini API key': 'Your Gemini API key',
    'Save করো': 'Save', 'ছবি দেখে শেখো': 'Learn with pictures',
    'আগে key-টা বসাও।': 'Paste the key first.',
    'যাচাই করছি…': 'Checking…',
    'Key-টা কাজ করলো না। ঠিকমতো copy হয়েছে কিনা দেখো।': 'That key did not work. Check that you copied it fully.',
    'হয়ে গেছে! এখন নোট/স্লাইড বানাতে পারো।': 'Done! Now you can make notes and slides.',
    'দেখাও': 'Show', 'লুকাও': 'Hide', 'Paste করো': 'Paste',
    'এখনকার key:': 'Current key:',
    'বদলাতে নতুন key বসিয়ে Save করো।': 'Paste a new key and Save to change it.',
    'আবার চেষ্টা করো': 'Try again',
    'key বসানোর ঘরে যাও': 'Go to the key box',
    'ধাপ ১: AI Studio খুলে Google account দিয়ে লগইন করো।': 'Step 1: Open AI Studio and sign in with your Google account.',
    'ধাপ ২: “Create API key” বাটনে চাপ দাও।': 'Step 2: Tap the “Create API key” button.',
    'ধাপ ৩: তৈরি key-টা copy করো — পুরোটা copy হয়েছে কিনা দেখো।': 'Step 3: Copy the new key — make sure you copied all of it.',
    'ধাপ ৪: Paperly-তে ফিরে key বসানোর ঘরে paste করে Save করো।': 'Step 4: Back in Paperly, paste it in the key box and Save.',
    'ছবিটা লোড হয়নি। internet দেখে আবার চেষ্টা করো।': 'The picture did not load. Check your internet and try again.',
    'আগের': 'Back', 'পরের ধাপ →': 'Next step →', 'বুঝেছি': 'Got it',
    'API key ধাপ': 'API key step',
    // model edit / export / reorder
    'Model বদলাও': 'Edit model',
    'API key এখান থেকে বদলাতে পারো। API URL বদলাতে হলে নতুন model যোগ করো।':
      'You can change the API key here. To change the API URL, add a new model.',
    'API key (বদলাতে পারো)': 'API key (you can change it)',
    'কোনো key বসানো নেই।': 'No key saved.',
    'Paste করা গেল না — ঘরে চাপ দিয়ে নিজে paste করো।': 'Paste failed — tap the box and paste it yourself.',
    'Save না করা বদল আছে। বন্ধ করলে সেগুলো হারিয়ে যাবে — তবুও বন্ধ করবে?':
      'You have unsaved changes. Closing will lose them — close anyway?',
    'Model ফাইলে রাখো': 'Export models to a file',
    'সতর্কতা:': 'Warning:',
    'key-সহ export করলে ফাইলের ভেতরে তোমার API key থাকবে। ফাইলটা অন্য কাউকে পাঠালে সে তোমার key ব্যবহার করতে পারবে।':
      'Exporting with keys puts your API key inside the file. Anyone you send it to could use your key.',
    'তোমার model-গুলোতে কোনো API key নেই।': 'Your models have no API key.',
    'key ছাড়া export করো (নিরাপদ)': 'Export without keys (safe)',
    'key-সহ export করো': 'Export with keys',
    'আগে নাও (আগে চেষ্টা হবে)': 'Move up (tried first)', 'আগে নাও': 'Move up',
    'পরে নাও': 'Move down', 'API key বদলাও': 'Change API key',
    // settings groups
    'ছবি ও scan পড়া': 'Reading images & scans', 'চ্যাট ও বার্তা': 'Chat & messages',
    'PDF তৈরি': 'Making PDFs', 'AI ও চ্যাট': 'AI & chat', 'দেখতে কেমন': 'Appearance',
    // side panel / drawer
    'অতিথি মোড — offline, শুধু এই device-এ থাকে; ব্যাকআপ আর ইতিহাস নেই।':
      'Guest mode — offline, stays on this device only; no backup or history.',
    'ব্যাকআপ আর ইতিহাস পেতে যেকোনো সময় Google দিয়ে লগইন করো — তোমার API key আর এখনকার কাজ তোমার সাথেই যাবে।':
      'Sign in with Google any time for backup and history — your API key and current work come with you.',
    'খুলছি…': 'Opening…', 'খোঁজা মুছে ফেলো': 'Clear search',
    'এখনকার কাজটা এখনো ব্যাকআপ হয়নি। পুরোনো সেশন খুললে এখনকার কাজটা হারিয়ে যেতে পারে — তবুও খুলবে?':
      'Your current work is not backed up yet. Opening an old session could lose it — open anyway?',
    // export menu explanations
    'কাজটা সেভ করো (পরে আবার খুলতে)': 'Save your work (reopen it later)',
    'এখনকার কাজটা ফাইলে সেভ করো, পরে Paperly-তে আবার খুলতে পারবে':
      'Save your current work to a file so you can reopen it in Paperly later',
    'দ্রুত, কিন্তু browser-এর print জানালা আসবে — সেখানে “Save as PDF” বেছে নাও।':
      'Fast, but the browser print window opens — choose “Save as PDF” there.',
    'এক চাপেই PDF নেমে যাবে, print জানালা আসবে না। একটু সময় লাগতে পারে।':
      'One tap downloads the PDF, no print window. May take a little while.',
    'ফাইল download হলো — এখন Messenger/WhatsApp-এ পাঠাও।':
      'File downloaded — now send it on Messenger/WhatsApp.',
    'PowerPoint তৈরি হচ্ছে…': 'Making PowerPoint…',
    'Word তৈরি হচ্ছে…': 'Making Word file…',
    'উত্তরমালা আলাদা পেজে': 'Answer key on a separate page',

    // clarify chrome + exam clarify groups/chips
    'নিজের উত্তর লেখো': 'Write my own answer',
    'নিজের উত্তর লিখে নিচে পাঠাও।': 'Write your answer below and send.',
    'এই উত্তরটাই পাঠাবে?': 'Send this answer?',
    'হ্যাঁ, পাঠাও': 'Yes, send', 'বদলাও': 'Change',
    'এগুলো দিয়ে এগোও': 'Continue with these',
    'বাদ দেওয়া হলো — তোমার লেখা আগের মতোই আছে': 'Cancelled — your text is unchanged',
    'কোন ক্লাসের জন্য?': 'Which class is it for?',
    'কয়টা প্রশ্ন?': 'How many questions?',
    'চাইলে আরো বেছে নাও (না বাছলেও চলবে)': 'Optional extras (fine to skip)',
    'ক্লাস নির্দিষ্ট নয়': 'No specific class',
    'ভর্তি পরীক্ষা': 'Admission test', 'বিশ্ববিদ্যালয়': 'University',
    'নবম-দশম (SSC)': 'Class 9-10 (SSC)', 'একাদশ-দ্বাদশ (HSC)': 'Class 11-12 (HSC)',
    'OMR sheet-সহ': 'With OMR sheet', 'OMR ছাড়া': 'Without OMR',
    'OMR grid-সহ': 'With OMR grid', 'OMR compact': 'OMR compact',
    'কঠিন প্রশ্ন': 'Hard questions', 'সহজ-কঠিন মিশিয়ে': 'Mixed difficulty',
    'উত্তরপত্র আলাদা পৃষ্ঠায়': 'Answer key on a separate page',
    'উত্তরসহ': 'With answers', 'উত্তর ছাড়া': 'Without answers',
    // wizard leftovers
    'সংক্ষেপে': 'Brief', 'বিস্তারিত': 'Detailed', 'বাংলা': 'Bangla',
    'আগের পছন্দেই বানাও': 'Use my previous choices',
    'বাতিল হলো — কিছু বানানো হয়নি': 'Cancelled — nothing was created',
    'আনুমানিক ২–৩ পৃষ্ঠা': 'About 2–3 pages',
    'আনুমানিক ৪–৬ পৃষ্ঠা': 'About 4–6 pages',
    'আনুমানিক ৮–১২ পৃষ্ঠা': 'About 8–12 pages',
    // avatar key status
    'key ঠিক আছে': 'key is set',
    'অন্য model-এ key আছে, এখনকারটায় নেই': 'another model has a key, this one does not',
    'key নেই — সেটিংসে key বসাও': 'no key — add one in Settings',
    'অ্যাকাউন্ট ও আগের কাজ — key ঠিক আছে': 'Account & previous work — key is set',
    // upload toasts
    'লোড হয়েছে': 'Loaded',
    'ডকুমেন্টের লেখা বের করা হয়েছে': 'document text extracted',
    'Studio OCR দিয়ে পড়া হয়ে গেছে': 'read with Studio OCR',
    'এই ধরনের ফাইল চলবে না। PDF, ছবি (PNG/JPG/WebP/BMP), DOCX, TXT বা Markdown দাও।':
      'This file type is not supported. Use PDF, image (PNG/JPG/WebP/BMP), DOCX, TXT or Markdown.',
    'অনেক বড়': 'too large', 'সর্বোচ্চ ২৫ MB পর্যন্ত ফাইল চলবে।': 'Files up to 25 MB are allowed.',
    'ফাঁকা ফাইল — এতে কিছু নেই।': 'empty file — nothing in it.',
    'থেকে কোনো লেখা পাওয়া যায়নি।': 'contained no readable text.',
    'পেস্ট করা লেখাটা সরানো হলো': 'Pasted text removed',
    // plus menu descriptions
    'PDF, ছবি বা ডকুমেন্ট': 'PDF, image or document',
    'নিজের নির্দেশনা যোগ করো': 'Add your own instruction',
    'লেখা হুবহু সাজিয়ে': 'Format text exactly as-is',
    'file বা লেখা সুন্দর করে': 'Polish a file or text',

  };

  // Dynamic patterns (numbers etc.) applied after exact/substring passes.
  var PATTERNS = [
    [/মোট:\s*(\d+)\s*পৃষ্ঠা/g, 'Total: $1 pages'],
    [/এই ফাইলে\s*(\d+)\s*পৃষ্ঠা আছে/g, 'This file has $1 pages'],
    [/ধাপ\s*(\d+)\s*\/\s*(\d+)/g, 'Step $1 / $2'],
    [/(\d+)\s*টা সেশন/g, '$1 sessions'],
    [/(\d+)\s*টা মেসেজ/g, '$1 messages'],
    [/(\d+)\s*মিনিট আগে/g, '$1 minutes ago'],
    [/(\d+)\s*সেকেন্ড আগে/g, '$1 seconds ago'],
    [/সময় কেটেছে\s*(\d+)s/g, 'Elapsed $1s'],
    [/পেস্ট করা লেখা\s*·\s*(\d+)\s*অক্ষর/g, 'Pasted text · $1 characters'],
    [/(\d+)\s*অক্ষর/g, '$1 characters'],
    [/পৃষ্ঠা\s*(\d+)/g, 'Page $1']
  ];

  var BN_RE = /[\u0980-\u09FF]/;
  // Longest first so phrases win over their parts. Short words are
  // exact-match only (no substring), to avoid mangling unknown phrases.
  var SUB_KEYS = Object.keys(DICT)
    .filter(function (k) { return k.length >= 6 || k.indexOf(' ') !== -1; })
    .sort(function (a, b) { return b.length - a.length; });

  function translateText(s) {
    if (!s || !BN_RE.test(s)) return s;
    var trimmed = s.trim();
    if (Object.prototype.hasOwnProperty.call(DICT, trimmed)) {
      var lead = s.slice(0, s.indexOf(trimmed));
      var trail = s.slice(s.indexOf(trimmed) + trimmed.length);
      return lead + DICT[trimmed] + trail;
    }
    var out = s;
    for (var i = 0; i < PATTERNS.length; i++) out = out.replace(PATTERNS[i][0], PATTERNS[i][1]);
    for (var j = 0; j < SUB_KEYS.length; j++) {
      var k = SUB_KEYS[j];
      if (out.indexOf(k) !== -1) out = out.split(k).join(DICT[k]);
    }
    return out;
  }

  function getLanguage() {
    try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'bn'; }
    catch (e) { return 'bn'; }
  }

  // ---- scoped DOM translation -------------------------------------------
  // Chrome roots whose text + attributes may be translated.
  var ROOTS = [
    '#topbar', '#mobile-nav-bar', '#chat-empty-state', '#chat-form',
    '#paperly-quick-actions',
    '#preview-tabs', '#preview-tabs-desktop', '#editor-toolbar',
    '#mobile-back-to-chat-btn', '.slide-empty-state', '#pdf-preview-loading',
    '#global-progress-overlay', '#toast-notification', '#export-menu-panel',
    '#page-range-modal', '#edit-page-modal', '#ai-models-modal',
    '#paperly-gate', '#paperly-drawer', '#paperly-tour', '#paperly-pdf-setup', '#paperly-theme-picker',
    '#paperly-plus-menu', '#paperly-toolbar-more', '#paperly-modal', '#paperly-key-guide',
    '#slide-edit-toolbar', '.slide-studio-sheet-head', '#paperly-confirm-dialog',
    '#paperly-instruction', '#skill-modal', '.ai-models-dialog-overlay',
    '#paste-chip-modal', '#progress-activity', '.pa-wrap',
    '.clarify-confirm-bar', '.clarify-option-cancel', '.clarify-option-custom',
    '.clarify-group-label', '.chat-message-actions'
  ].join(',');
  // Ribbon/toolbar: English always, in Bangla UI too.
  var ALWAYS_EN = ['#editor-toolbar', '#slide-edit-toolbar', '.slide-studio-sheet-head'].join(',');
  // Attributes only (tab titles are user filenames — never touch their text).
  var ATTR_ONLY_ROOTS = '#tab-bar';
  // Never translate inside these, even within a root.
  var EXCLUDE = [
    '[contenteditable="true"]', '#document-view-container', '#slide-view-container .slide-canvas',
    '#chat-history', '#attachment-bar', '#paste-chip-bar',
    '#progress-live-preview-scroll', '#progress-quote-content',
    '.pd-t', '#pd-name', '#pd-mail', '#pd-inst-sub',
    '.ai-model-card-title strong', '#active-model-select option:not([value=""])', '.paste-chip-modal-textarea',
    '[data-paperly-i18n-skip]', 'script', 'style'
  ].join(',');
  var ATTRS = ['title', 'aria-label', 'placeholder'];

  var textState = new WeakMap(); // node -> {orig, last}
  var attrState = new WeakMap(); // el -> {attr: {orig, last}}
  var applying = false;

  function isExcluded(el) {
    if (!el || el.nodeType !== 1) return true;
    if (el.closest && el.closest(EXCLUDE)) {
      // The chat empty state lives inside #chat-history but is chrome.
      if (el.closest('#chat-empty-state') && !el.closest('[contenteditable="true"]')) return false;
      // Clarify chrome (confirm/cancel/own-answer/group labels) inside
      // #chat-history is UI, not AI content — option pills stay untouched.
      if (el.closest('.clarify-confirm-bar, .clarify-option-cancel, .clarify-option-custom, .clarify-group-label')) return false;
      // Message action buttons (Edit/Copy/আবার চেষ্টা) inside
      // #chat-history are UI chrome, not message content.
      if (el.closest('.chat-message-actions')) return false;
      return true;
    }
    return false;
  }
  function inRoots(el) {
    return !!(el && el.closest && (el.closest(ROOTS) || el.closest(ATTR_ONLY_ROOTS)));
  }
  function attrOnly(el) {
    return !!(el && el.closest && el.closest(ATTR_ONLY_ROOTS) && !el.closest(ROOTS));
  }

  function translateTextNode(node) {
    var parent = node.parentElement;
    if (!parent || isExcluded(parent) || !inRoots(parent) || attrOnly(parent)) return;
    var cur = node.nodeValue;
    var st = textState.get(node);
    if (!st || (cur !== st.last && cur !== st.orig)) st = { orig: cur, last: cur };
    var next = translateText(st.orig);
    st.last = next;
    textState.set(node, st);
    if (next !== cur) node.nodeValue = next;
  }
  function restoreTextNode(node) {
    var st = textState.get(node);
    if (st && node.nodeValue === st.last && st.orig !== st.last) node.nodeValue = st.orig;
    if (st) st.last = node.nodeValue;
  }
  function translateAttrs(el) {
    if (isExcluded(el) || !inRoots(el)) return;
    var rec = attrState.get(el) || {};
    ATTRS.forEach(function (a) {
      if (!el.hasAttribute || !el.hasAttribute(a)) return;
      var cur = el.getAttribute(a);
      var st = rec[a];
      if (!st || (cur !== st.last && cur !== st.orig)) st = { orig: cur, last: cur };
      var next = translateText(st.orig);
      st.last = next; rec[a] = st;
      if (next !== cur) el.setAttribute(a, next);
    });
    attrState.set(el, rec);
  }
  function restoreAttrs(el) {
    var rec = attrState.get(el);
    if (!rec) return;
    ATTRS.forEach(function (a) {
      var st = rec[a];
      if (st && el.getAttribute(a) === st.last && st.orig !== st.last) {
        el.setAttribute(a, st.orig); st.last = st.orig;
      }
    });
  }

  function walk(root, fnText, fnEl) {
    if (!root) return;
    if (root.nodeType === 3) { fnText(root); return; }
    if (root.nodeType !== 1) return;
    fnEl(root);
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    var n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 3) fnText(n); else fnEl(n);
    }
  }
  function applyTo(root) {
    applying = true;
    try { walk(root, translateTextNode, translateAttrs); } finally { applying = false; }
  }
  function restoreAll() {
    applying = true;
    try { walk(document.body, restoreTextNode, restoreAttrs); } finally { applying = false; }
  }
  function applyAll() {
    document.querySelectorAll(ROOTS + ',' + ATTR_ONLY_ROOTS).forEach(applyTo);
  }
  function applyAlwaysEn() {
    document.querySelectorAll(ALWAYS_EN).forEach(applyTo);
  }
  function inAlwaysEn(el) {
    return !!(el && el.closest && el.closest(ALWAYS_EN));
  }

  var observer = null;
  function startObserver() {
    if (observer || typeof MutationObserver === 'undefined') return;
    observer = new MutationObserver(function (muts) {
      if (applying) return;
      var en = getLanguage() === 'en';
      muts.forEach(function (m) {
        // Bangla UI: only the always-English ribbon/toolbar roots.
        if (!en) {
          var t = m.target;
          var el = t && t.nodeType === 1 ? t : (t && t.parentElement);
          var added = m.addedNodes ? Array.prototype.slice.call(m.addedNodes) : [];
          var hit = inAlwaysEn(el) || added.some(function (n) {
            return n.nodeType === 1 && (n.matches(ALWAYS_EN) || inAlwaysEn(n) ||
              (n.querySelector && n.querySelector(ALWAYS_EN)));
          });
          if (!hit) return;
          if (el && inAlwaysEn(el)) applyTo(el.closest(ALWAYS_EN));
          added.forEach(function (n) {
            if (n.nodeType !== 1) return;
            if (n.matches(ALWAYS_EN)) applyTo(n);
            else if (n.querySelector) n.querySelectorAll(ALWAYS_EN).forEach(applyTo);
          });
          return;
        }
        if (m.type === 'characterData') {
          var p = m.target.parentElement;
          if (p && inRoots(p) && !isExcluded(p)) applyTo(p);
        } else if (m.type === 'attributes') {
          if (inRoots(m.target)) { applying = true; try { translateAttrs(m.target); } finally { applying = false; } }
        } else {
          m.addedNodes.forEach(function (node) {
            if (node.nodeType === 3) {
              var p = node.parentElement;
              if (p && inRoots(p)) applyTo(p);
            } else if (node.nodeType === 1) {
              if (inRoots(node) || node.matches(ROOTS + ',' + ATTR_ONLY_ROOTS)) applyTo(node);
              else if (node.querySelector) {
                node.querySelectorAll(ROOTS + ',' + ATTR_ONLY_ROOTS).forEach(applyTo);
              }
            }
          });
        }
      });
    });
    observer.observe(document.documentElement, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ATTRS
    });
  }

  // ---- language selector (Settings → সাধারণ/General, top) --------------
  function buildSelector() {
    var panel = document.querySelector('.settings-tab-panel[data-panel="preference"]');
    if (!panel || document.getElementById('paperly-language-row')) return false;
    var row = document.createElement('div');
    row.id = 'paperly-language-row';
    row.setAttribute('data-paperly-i18n-skip', '1');
    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;' +
      'padding:12px 2px 14px;border-bottom:1px solid var(--line,#e5e7eb);margin-bottom:6px';
    row.innerHTML =
      '<div><div style="font-weight:700;font-size:.95rem">ভাষা / Language</div>' +
      '<div style="font-size:.82rem;opacity:.65;margin-top:2px">অ্যাপের ভাষা বেছে নাও / Choose the app language</div></div>' +
      '<div role="group" aria-label="ভাষা / Language" style="display:inline-flex;border:1px solid var(--line,#e5e7eb);' +
      'border-radius:999px;padding:3px;gap:2px;flex:none">' +
      '<button type="button" data-lang="bn" style="border:0;border-radius:999px;padding:6px 14px;font-weight:700;cursor:pointer;background:transparent;color:inherit">বাংলা</button>' +
      '<button type="button" data-lang="en" style="border:0;border-radius:999px;padding:6px 14px;font-weight:700;cursor:pointer;background:transparent;color:inherit">English</button>' +
      '</div>';
    panel.insertBefore(row, panel.firstChild);
    row.querySelectorAll('[data-lang]').forEach(function (b) {
      b.addEventListener('click', function () { setLanguage(b.dataset.lang); });
    });
    syncSelector();
    return true;
  }
  function syncSelector() {
    var lang = getLanguage();
    document.querySelectorAll('#paperly-language-row [data-lang]').forEach(function (b) {
      var on = b.dataset.lang === lang;
      b.style.background = on ? 'var(--brand,#1d4ed8)' : 'transparent';
      b.style.color = on ? '#fff' : 'inherit';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function setLanguage(lang) {
    lang = lang === 'en' ? 'en' : 'bn';
    try { localStorage.setItem(KEY, lang); } catch (e) {}
    document.documentElement.lang = lang;
    syncSelector();
    if (lang === 'en') { startObserver(); applyAll(); }
    else { restoreAll(); applyAlwaysEn(); } // live switch back; ribbon/toolbar stay English
    try {
      window.dispatchEvent(new CustomEvent('paperly:language-changed', { detail: { language: lang } }));
    } catch (e) {}
    return lang;
  }

  function init() {
    buildSelector();
    // Settings panel may be restructured later; keep the selector at the top.
    var tries = 0;
    var iv = setInterval(function () {
      if (buildSelector() || ++tries > 20) clearInterval(iv);
    }, 500);
    document.documentElement.lang = getLanguage();
    if (getLanguage() === 'en') { startObserver(); applyAll(); }
    else { startObserver(); applyAlwaysEn(); } // Bangla UI, English ribbon/toolbar
  }

  window.PaperlyI18n = {
    t: function (s) { return getLanguage() === 'en' ? translateText(s) : s; },
    translateText: translateText,
    getLanguage: getLanguage,
    setLanguage: setLanguage,
    apply: applyAll,
    dict: DICT,
    _test: { isExcluded: isExcluded, inRoots: inRoots, ROOTS: ROOTS, EXCLUDE: EXCLUDE }
  };

  if (typeof document !== 'undefined' && document.body) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { DICT: DICT, translateText: translateText, PATTERNS: PATTERNS };
  }
})();
