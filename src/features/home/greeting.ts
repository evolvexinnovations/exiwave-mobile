import type { Lang } from '../../core/prefs/appPrefs'
import type { StringKey } from '../../core/i18n/strings'

/**
 * Home-screen greeting: a playful Gen-Z style hello + a chaotic one-liner (NOT motivational — the
 * product brief explicitly wants "crazy like genz"). Everything is deterministic per day so the card
 * stays the same all day and rotates tomorrow; all four languages stay in step by index.
 * Rules for the lines: slang, self-aware, meme-y; no brands, no song lyrics, no real people, nothing
 * toxic or offensive. te/ta/hi are the natural Tenglish/Tanglish/Hinglish youth register, not translations.
 */

export type Slot = 'morning' | 'afternoon' | 'evening' | 'night'

export function slotOf(d = new Date()): Slot {
  const h = d.getHours()
  if (h < 12) return 'morning'
  if (h < 17) return 'afternoon'
  if (h < 21) return 'evening'
  return 'night'
}

/** Legacy time-of-day key (still used by a few callers / notifications). */
export function greetingKey(d = new Date()): StringKey {
  return `home.greet.${slotOf(d)}` as StringKey
}

export function greetingEmoji(d = new Date()): string {
  const h = d.getHours()
  return h < 12 ? '🌤️' : h < 17 ? '☀️' : h < 21 ? '🌆' : '🌙'
}

/** First name for the greeting: the user's own display name, first word, trimmed. */
export function firstName(displayName?: string | null): string {
  const n = (displayName ?? '').trim().split(/\s+/)[0] ?? ''
  return n.length > 20 ? n.slice(0, 20) : n
}

/** Day number in local time — the rotation seed for greeting + quote. */
export function dayIndex(d = new Date()): number {
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000)
}

// ---------------------------------------------------------------- greetings ({name} is optional)

const GREETINGS: Record<Lang, Record<Slot, string[]>> = {
  en: {
    morning: ['gm bestie {name}', 'rise and grind? nah. rise and scroll, {name}', 'morning {name}, you made it to another episode', 'good morning {name}, main character loading…'],
    afternoon: ['afternoon {name}, still unbothered I see', 'hey {name}, lunch era > work era', 'yo {name}, peak scroll hours have begun', 'good afternoon {name}, respectfully it’s nap o’clock'],
    evening: ['evening {name}, we survived the day fr', 'hey {name}, golden hour energy unlocked', 'gn soon {name}? lol no, evening just started', 'good evening {name}, chaos arc begins now'],
    night: ['it’s late {name}, and yet here we are', 'night owl {name} has entered the chat', 'good night {name}… in like 3 more scrolls', 'hey {name}, sleep is a suggestion apparently']
  },
  te: {
    morning: ['gm bestie {name}', 'లేవడం అయిపోయింది {name}, ఇంక scroll చేద్దాం', 'morning {name}, ఇంకో episode start అయింది', 'good morning {name}, main character loading…'],
    afternoon: ['afternoon {name}, ఇంకా chill mode లోనే ఉన్నావా', 'hey {name}, lunch era > work era', 'yo {name}, peak scroll hours start అయ్యాయి', 'good afternoon {name}, ఇప్పుడు nap time అంతే'],
    evening: ['evening {name}, ఈ రోజు survive అయ్యాం fr', 'hey {name}, golden hour vibe unlock అయింది', 'ఇంకా evening ఏ {name}, chaos ఇప్పుడే start', 'good evening {name}, సాయంత్రం arc మొదలు'],
    night: ['late అయింది {name}, ఐనా మనం ఇక్కడే', 'night owl {name} chat లోకి వచ్చేసాడు', 'good night {name}… ఇంకో 3 scrolls తర్వాత', 'hey {name}, నిద్ర just ఒక suggestion అంట']
  },
  ta: {
    morning: ['gm bestie {name}', 'எழுந்தாச்சு {name}, இனி scroll தான்', 'morning {name}, இன்னொரு episode start ஆச்சு', 'good morning {name}, main character loading…'],
    afternoon: ['afternoon {name}, இன்னும் chill mode ஆ', 'hey {name}, lunch era > work era', 'yo {name}, peak scroll hours ஆரம்பம்', 'good afternoon {name}, இது nap time தான் da'],
    evening: ['evening {name}, இந்த நாள survive பண்ணிட்டோம் fr', 'hey {name}, golden hour vibe unlock ஆச்சு', 'இன்னும் evening தான் {name}, chaos இப்போதான் start', 'good evening {name}, சாயங்கால arc ஆரம்பம்'],
    night: ['late ஆச்சு {name}, ஆனாலும் நாம இங்கதான்', 'night owl {name} chat ல வந்தாச்சு', 'good night {name}… இன்னும் 3 scrolls கழிச்சு', 'hey {name}, தூக்கம் just ஒரு suggestion போல']
  },
  hi: {
    morning: ['gm bestie {name}', 'उठ गए {name}? अब scroll करते हैं', 'morning {name}, एक और episode शुरू', 'good morning {name}, main character loading…'],
    afternoon: ['afternoon {name}, अभी भी chill mode में हो', 'hey {name}, lunch era > work era', 'yo {name}, peak scroll hours शुरू', 'good afternoon {name}, अब nap time है bas'],
    evening: ['evening {name}, आज का दिन survive कर लिया fr', 'hey {name}, golden hour vibe unlock', 'अभी तो evening है {name}, chaos अब शुरू', 'good evening {name}, शाम का arc on है'],
    night: ['late हो गया {name}, फिर भी हम यहीं हैं', 'night owl {name} chat में आ गया', 'good night {name}… बस 3 scroll और', 'hey {name}, नींद तो बस एक suggestion है']
  }
}

/** Playful greeting with the name folded in (or cleanly dropped when there is none). Same variant all day. */
export function greetingLine(lang: Lang, name: string, d = new Date()): string {
  const list = GREETINGS[lang]?.[slotOf(d)] ?? GREETINGS.en[slotOf(d)]
  const line = list[dayIndex(d) % list.length]
  const n = name.trim()
  if (n) return line.replace('{name}', n)
  return line.replace(/[ ,]*\{name\}/, '').replace(/\s{2,}/g, ' ').trim()
}

// ---------------------------------------------------------------- quotes (per time of day)

const QUOTES: Record<Lang, Record<Slot, string[]>> = {
  en: {
    morning: [
      'woke up. chose chaos. standard procedure.',
      'my alarm and I are in a situationship.',
      'today’s plan: vibe first, think never.',
      'brain loading… 12%… please hold.',
      'the bed said “stay” and honestly, valid.',
      'me vs my to-do list: 0–47.',
      'coffee is a personality and I’m fine with that.',
      'manifesting that the day skips itself.',
      'snoozed 9 times, that’s basically a workout.',
      'hair: messy. vibes: immaculate.',
      'morning people are a myth, prove me wrong.',
      'my hoodie is my emotional support outfit.',
      'running on 3 hours of sleep and pure delusion.',
      'rise and shine? rise and whine, actually.',
      'today I will be productive (for the plot).',
      'eyes open, standards closed.',
      'pov: you opened the app before your eyes.',
      'it’s giving “pls don’t perceive me yet.”',
      'yawned so hard I unlocked a new jaw.',
      'the sun is up and so is my audacity.',
      'daily reminder that mornings are a scam.',
      'schedule says busy, soul says cat.',
      'my toast burnt and so did my will.',
      'glow up starts after one more scroll.',
      'woke up with zero notifications. peaceful or ignored?',
      'ok but why do mornings start so early.',
      'phone at 100%, me at 4%.'
    ],
    afternoon: [
      'lunch hit and now I’m a loading screen.',
      'me: locked in. also me: 47 tabs open.',
      'the 3 pm slump has entered the chat.',
      'productive? no. hydrated? also no.',
      'my attention span just left for a snack.',
      'napping is not quitting, it’s buffering.',
      'currently pretending this is a lunch break.',
      'why is the afternoon just morning’s sequel nobody asked for?',
      'brain has one tab open: “snacks?”',
      'ate lunch, got main-character hungry anyway.',
      'this is my villain origin story: no snacks left.',
      'not procrastinating, I’m marinating.',
      'day halfway done, dignity fully gone.',
      'replying to texts from 3 days ago like nothing happened.',
      'my plans today: delulu is the solulu.',
      'out of office mentally since noon.',
      'typing “sounds good!” with my whole chest.',
      'pls tell the afternoon to lower its volume.',
      'overthinking something I said in 2019.',
      'step count: 212. snack count: classified.',
      'calendar says meeting, body says couch.',
      'my brain cells unionised and left for lunch.',
      'the chair is comfy, the deadline is not.',
      'went to get water, came back with a cookie. growth.',
      'afternoon mood: gremlin with wifi.',
      'rizz level: email-signature.',
      'doing my best, and my best is a nap.'
    ],
    evening: [
      'day: survived. dinner: debating.',
      'golden hour hits and suddenly I’m a photographer.',
      'tonight’s plan is a mystery even to me.',
      'closing 40 tabs, keeping the one with the cat.',
      'me after one task: and that’s on hustle.',
      'the sun’s logging off, respectfully same.',
      'my evening skincare is just existing in low light.',
      'dinner options: cooking, ordering, or vibes.',
      'ran errands (opened the fridge twice).',
      'group chat waking up like it’s a boss fight.',
      'posted nothing today, still felt perceived.',
      'low battery: phone 12%, me 3%.',
      'the vibes tonight are aggressively cosy.',
      'evening walk? more like evening scroll.',
      'today had plot holes but we made it.',
      'tomorrow’s problem is tomorrow’s problem. iconic.',
      'nobody: … me: starting a new show at 8 pm.',
      'the dishes can watch me rest.',
      'sunset said “slay” and I said “ok, chill.”',
      'brain: sleep early. heart: one more episode.',
      'treating myself because I breathed today.',
      'the plan was gym. the reality is snacks.',
      'ok but who gave the evening main-character lighting?',
      'reheating leftovers like a gourmet chef.',
      'emotional damage: mild. snack supply: critical.',
      'evening update: still unbothered, slightly hungry.',
      'logging off, mentally, physically, spiritually.'
    ],
    night: [
      'it’s late, my brain decided it’s a podcast now.',
      'one more episode said nobody who slept early.',
      'why do my best ideas arrive at 1 am uninvited?',
      'night mode on, decisions mode off.',
      'bed at 10 was the plan. the plan was fictional.',
      'the ceiling and I are having a deep conversation.',
      'midnight snack: crunchy, loud, regret-free.',
      'scrolling so hard my thumb needs a nap.',
      'rewatching the same comfort show for the 7th time, no shame.',
      'sleep schedule? never heard of her.',
      'my phone brightness: 1%. my chaos: 100%.',
      'nocturnal gremlin mode: activated.',
      'tomorrow me will handle it. she’s strong.',
      'currently negotiating with my pillow.',
      'the night is young and I am sleep-deprived.',
      'thinking about that one meme again. still funny.',
      'goodnight texts sent, still awake though.',
      'stars out, brain also out.',
      '3 am thoughts hitting different (badly).',
      'closing my eyes… for research purposes.',
      'the moon’s up, standards down.',
      'quietest hour, loudest stomach.',
      'not insomnia, just a late-night content curator.',
      'bedtime story: I did nothing and I’m tired.',
      'tonight I rest. tomorrow I rest harder.',
      'last scroll fr fr (lying).',
      'sleep now, slay later.'
    ]
  },
  te: {
    morning: [
      'లేచాను. chaos choose చేసాను. normal routine.',
      'నేను, నా alarm — ఇది ఒక situationship.',
      'ఈరోజు plan: vibe first, think never.',
      'brain loading… 12%… కాస్త wait.',
      'bed “ఉండు” అంది, honestly valid point.',
      'నేను vs నా to-do list: 0–47.',
      'coffee ఒక personality, నాకు ok.',
      'ఈ రోజు వాడే skip అయిపోవాలని manifest చేస్తున్నా.',
      'snooze 9 సార్లు కొట్టా, అదే workout.',
      'జుట్టు: messy. vibes: immaculate.',
      'morning persons అనేది ఒక myth, prove me wrong.',
      'నా hoodie నా emotional support dress.',
      '3 గంటల నిద్ర + pure delusion మీద నడుస్తున్నా.',
      'rise and shine? కాదు, rise and whine.',
      'ఈరోజు productive అవుతా (plot కోసం).',
      'కళ్ళు open, standards close.',
      'pov: కళ్ళకంటే ముందే app open చేసావ్.',
      'ఇంకా నన్ను చూడకండి mode లో ఉన్నా.',
      'ఆవులించి కొత్త దవడ unlock చేసా.',
      'సూర్యుడు లేచాడు, నా audacity కూడా.',
      'daily reminder: mornings ఒక scam.',
      'schedule busy అంటుంది, soul పిల్లి అంటుంది.',
      'toast మాడింది, నా willpower కూడా.',
      'glow up ఇంకో scroll తర్వాత start.',
      'notifications zero. peaceful ఆ, ignore ఆ?',
      'mornings ఇంత early ఎందుకు start అవుతాయి bro.',
      'phone 100%, నేను 4%.'
    ],
    afternoon: [
      'lunch అయింది, ఇప్పుడు నేను ఒక loading screen.',
      'నేను: locked in. నేనే: 47 tabs open.',
      '3 pm slump chat లోకి వచ్చేసింది.',
      'productive ఆ? లేదు. water తాగావా? అదీ లేదు.',
      'నా attention span snack కోసం వెళ్ళిపోయింది.',
      'nap అంటే quit కాదు, buffering.',
      'ఇది lunch break అని pretend చేస్తున్నా.',
      'afternoon అంటే morning కి ఎవరూ అడగని sequel.',
      'brain లో ఒకటే tab: “snacks?”',
      'lunch తిన్నా, ఐనా main-character hunger.',
      'నా villain origin story: snacks అయిపోయాయి.',
      'procrastinate చేయట్లేదు, marinate అవుతున్నా.',
      'రోజు సగం అయింది, dignity పూర్తిగా పోయింది.',
      '3 రోజుల కింద messages కి ఇప్పుడు reply, ఏమీ జరగనట్టు.',
      'ఈరోజు plan: delulu is the solulu.',
      'మధ్యాహ్నం నుంచి mentally out of office.',
      '“sounds good!” అని full confidence తో type చేస్తున్నా.',
      'afternoon కి కాస్త volume తగ్గించమని చెప్పండి.',
      '2019 లో చెప్పిన ఒక మాట గురించి overthinking.',
      'steps: 212. snacks: classified.',
      'calendar meeting అంటుంది, body sofa అంటుంది.',
      'నా brain cells union పెట్టి lunch కి వెళ్ళాయి.',
      'chair comfy, deadline కాదు.',
      'water కోసం వెళ్ళి cookie తో వచ్చా. growth.',
      'afternoon mood: wifi ఉన్న gremlin.',
      'rizz level: email signature.',
      'best try చేస్తున్నా, నా best ఒక nap.'
    ],
    evening: [
      'రోజు: survive. dinner: ఇంకా debate.',
      'golden hour వచ్చింది, హఠాత్తుగా నేను photographer.',
      'ఈ రాత్రి plan నాకే mystery.',
      '40 tabs close చేస్తున్నా, పిల్లి ఉన్నది మాత్రం ఉంచుతున్నా.',
      'ఒక పని చేసాక నేను: and that’s on hustle.',
      'సూర్యుడు logout అవుతున్నాడు, same bro.',
      'నా evening skincare అంటే తక్కువ light లో ఉండడమే.',
      'dinner options: వండడం, order, లేదా vibes.',
      'errands చేసా (fridge రెండు సార్లు open చేసా).',
      'group chat boss fight లా active అయింది.',
      'ఈరోజు ఏమీ post చేయలేదు, ఐనా perceived feel.',
      'low battery: phone 12%, నేను 3%.',
      'ఈ రాత్రి vibes aggressively cosy.',
      'evening walk ఆ? evening scroll అనండి.',
      'ఈరోజుకి plot holes ఉన్నాయ్ కానీ చేరుకున్నాం.',
      'రేపటి problem రేపటిదే. iconic.',
      'ఎవరూ అడగలేదు: 8 pm కి కొత్త show start.',
      'dishes నన్ను rest చేస్తుండగా చూడొచ్చు.',
      'sunset “slay” అంది, నేను “ok chill” అన్నా.',
      'brain: త్వరగా పడుకో. heart: ఇంకో episode.',
      'ఈరోజు breathe చేసినందుకు treat ఇచ్చుకుంటున్నా.',
      'plan gym. reality snacks.',
      'evening కి ఈ main-character lighting ఎవరిచ్చారు.',
      'leftovers వేడి చేస్తున్నా, gourmet chef లా.',
      'emotional damage: mild. snack stock: critical.',
      'evening update: ఇంకా unbothered, కొంచెం ఆకలి.',
      'logging off — mentally, physically, spiritually.'
    ],
    night: [
      'late అయింది, brain ఇప్పుడు podcast mode.',
      '“ఇంకో episode” అని చెప్పి ఎవరూ early పడుకోలేదు.',
      'best ideas 1 am కే ఎందుకు వస్తాయి, invite లేకుండా.',
      'night mode on, decisions mode off.',
      '10 కి bed plan. plan fiction.',
      'ceiling తో deep conversation జరుగుతోంది.',
      'midnight snack: crunchy, loud, regret zero.',
      'scroll ఎక్కువై నా thumb కి nap కావాలి.',
      'అదే comfort show 7వ సారి, no shame.',
      'sleep schedule ఆ? అదెవరు.',
      'brightness 1%, chaos 100%.',
      'nocturnal gremlin mode: on.',
      'రేపటి నేను handle చేస్తుంది. తను strong.',
      'ఇప్పుడు pillow తో negotiations.',
      'రాత్రి young, నేను sleep-deprived.',
      'మళ్ళీ అదే meme గుర్తొచ్చింది. ఇంకా funny.',
      'goodnight texts పంపా, ఐనా awake.',
      'నక్షత్రాలు out, brain కూడా out.',
      '3 am thoughts different గా hit అవుతున్నాయ్ (badly).',
      'కళ్ళు మూస్తున్నా… research కోసం.',
      'చంద్రుడు up, standards down.',
      'quietest hour, loudest కడుపు.',
      'insomnia కాదు, late-night content curator.',
      'bedtime story: ఏమీ చేయలేదు, ఐనా tired.',
      'ఈ రాత్రి rest. రేపు ఇంకా hard rest.',
      'last scroll fr fr (అబద్ధం).',
      'ఇప్పుడు నిద్ర, slay రేపు.'
    ]
  },
  ta: {
    morning: [
      'எழுந்தேன். chaos select பண்ணினேன். routine தான்.',
      'நானும் என் alarm-um ஒரு situationship.',
      'இன்னைக்கு plan: vibe first, think never.',
      'brain loading… 12%… கொஞ்சம் wait.',
      'bed “இரு” னு சொன்னது, honestly valid.',
      'நான் vs என் to-do list: 0–47.',
      'coffee ஒரு personality, எனக்கு ok.',
      'இன்னைக்கு தானா skip ஆகணும்னு manifest பண்றேன்.',
      'snooze 9 தடவ, அதுவே workout.',
      'தலை: messy. vibes: immaculate.',
      'morning person-nu ஒன்னு இல்ல, prove me wrong.',
      'என் hoodie என் emotional support dress.',
      '3 மணி நேர தூக்கம் + pure delusion ல ஓடுறேன்.',
      'rise and shine? இல்ல, rise and whine.',
      'இன்னைக்கு productive ஆ இருப்பேன் (plot-ku).',
      'கண்ணு open, standards close.',
      'pov: கண்ணுக்கு முன்னாடியே app open பண்ணிட்ட.',
      'இன்னும் என்னை பார்க்காதீங்க mode.',
      'கொட்டாவி விட்டு புது தாடை unlock.',
      'சூரியன் எழுந்தாச்சு, என் audacity-um.',
      'daily reminder: mornings ஒரு scam.',
      'schedule busy-nu சொல்லுது, soul பூனை-nu சொல்லுது.',
      'toast கருகிடுச்சு, என் willpower-um.',
      'glow up இன்னொரு scroll கழிச்சு start.',
      'notifications zero. peaceful ஆ, ignore ஆ?',
      'mornings ஏன் இவ்ளோ early start ஆகுது da.',
      'phone 100%, நான் 4%.'
    ],
    afternoon: [
      'lunch முடிஞ்சது, இப்போ நான் ஒரு loading screen.',
      'நான்: locked in. நானே: 47 tabs open.',
      '3 pm slump chat-la வந்தாச்சு.',
      'productive ஆ? இல்ல. தண்ணி குடிச்சியா? அதுவும் இல்ல.',
      'என் attention span snack வாங்க போயிடுச்சு.',
      'nap-nu சொன்னா quit இல்ல, buffering.',
      'இது lunch break-nu pretend பண்றேன்.',
      'afternoon-nu சொன்னா யாரும் கேக்காத morning sequel.',
      'brain-la ஒரே tab: “snacks?”',
      'lunch சாப்டேன், ஆனா main-character hunger.',
      'என் villain origin story: snacks தீர்ந்துடுச்சு.',
      'procrastinate பண்ணல, marinate ஆகுறேன்.',
      'நாள் பாதி முடிஞ்சது, dignity full ஆ போச்சு.',
      '3 நாள் முன்ன msg-ku இப்போ reply, ஒன்னுமே நடக்காத மாதிரி.',
      'இன்னைக்கு plan: delulu is the solulu.',
      'மதியம் முதல் mentally out of office.',
      '“sounds good!”-nu full confidence-la type பண்றேன்.',
      'afternoon-ku கொஞ்சம் volume குறைக்க சொல்லுங்க.',
      '2019-la சொன்ன ஒரு வார்த்தைய பத்தி overthinking.',
      'steps: 212. snacks: classified.',
      'calendar meeting-nu சொல்லுது, body sofa-nu சொல்லுது.',
      'என் brain cells union போட்டு lunch-ku போயிடுச்சு.',
      'chair comfy, deadline இல்ல.',
      'தண்ணி எடுக்க போய் cookie-oda வந்தேன். growth.',
      'afternoon mood: wifi இருக்கற gremlin.',
      'rizz level: email signature.',
      'best try பண்றேன், என் best ஒரு nap.'
    ],
    evening: [
      'நாள்: survive. dinner: இன்னும் debate.',
      'golden hour வந்தது, திடீர்னு நான் photographer.',
      'இன்னைக்கு night plan எனக்கே mystery.',
      '40 tabs close பண்றேன், பூனை இருக்கறத மட்டும் வச்சுக்கறேன்.',
      'ஒரு வேலை முடிச்ச நான்: and that’s on hustle.',
      'சூரியன் logout ஆகுது, same da.',
      'என் evening skincare-nu சொன்னா dim light-la இருக்கறது தான்.',
      'dinner options: சமைக்கறது, order, இல்ல vibes.',
      'errands பண்ணினேன் (fridge ரெண்டு தடவ open).',
      'group chat boss fight மாதிரி active.',
      'இன்னைக்கு ஒன்னும் post பண்ணல, ஆனாலும் perceived feel.',
      'low battery: phone 12%, நான் 3%.',
      'இன்னைக்கு night vibes aggressively cosy.',
      'evening walk ஆ? evening scroll-nu சொல்லுங்க.',
      'இன்னைக்கு plot holes இருந்துச்சு, ஆனா வந்துட்டோம்.',
      'நாளைய problem நாளைக்கு. iconic.',
      'யாரும் கேக்கல: 8 pm-ku புது show start.',
      'dishes நான் rest எடுக்கறத பாக்கலாம்.',
      'sunset “slay”-nu சொன்னது, நான் “ok chill”.',
      'brain: சீக்கிரம் தூங்கு. heart: இன்னொரு episode.',
      'இன்னைக்கு breathe பண்ணதுக்கு treat.',
      'plan gym. reality snacks.',
      'evening-ku இந்த main-character lighting யார் குடுத்தா.',
      'leftovers சூடு பண்றேன், gourmet chef மாதிரி.',
      'emotional damage: mild. snack stock: critical.',
      'evening update: இன்னும் unbothered, கொஞ்சம் பசி.',
      'logging off — mentally, physically, spiritually.'
    ],
    night: [
      'late ஆச்சு, brain இப்போ podcast mode.',
      '“இன்னொரு episode”-nu சொல்லி யாரும் early தூங்கினதில்ல.',
      'best ideas ஏன் 1 am-ku தான் வருது, invite இல்லாம.',
      'night mode on, decisions mode off.',
      '10 மணிக்கு bed plan. plan fiction.',
      'ceiling-oda deep conversation நடக்குது.',
      'midnight snack: crunchy, loud, regret zero.',
      'scroll அதிகமாகி thumb-ku nap வேணும்.',
      'அதே comfort show 7வது தடவ, no shame.',
      'sleep schedule ஆ? அது யாரு.',
      'brightness 1%, chaos 100%.',
      'nocturnal gremlin mode: on.',
      'நாளைய நான் handle பண்ணுவா. அவ strong.',
      'இப்போ pillow-oda negotiations.',
      'night young, நான் sleep-deprived.',
      'அதே meme திரும்ப ஞாபகம். இன்னும் funny.',
      'goodnight texts அனுப்பினேன், ஆனா awake.',
      'நட்சத்திரங்கள் out, brain-um out.',
      '3 am thoughts different-ஆ hit ஆகுது (badly).',
      'கண்ண மூடுறேன்… research-ku.',
      'நிலா up, standards down.',
      'quietest hour, loudest வயிறு.',
      'insomnia இல்ல, late-night content curator.',
      'bedtime story: ஒன்னும் பண்ணல, ஆனா tired.',
      'இன்னைக்கு rest. நாளைக்கு இன்னும் hard rest.',
      'last scroll fr fr (பொய்).',
      'இப்போ தூக்கம், slay நாளைக்கு.'
    ]
  },
  hi: {
    morning: [
      'उठ गया। chaos चुन लिया। standard procedure.',
      'मैं और मेरा alarm — एक situationship में हैं।',
      'आज का plan: vibe first, think never.',
      'brain loading… 12%… थोड़ा रुको।',
      'bed ने कहा “रुक जा”, honestly valid.',
      'मैं vs मेरी to-do list: 0–47.',
      'coffee एक personality है और मुझे ठीक है।',
      'manifest कर रहा हूँ कि दिन खुद को skip कर ले।',
      '9 बार snooze मारा, यही workout है।',
      'बाल: messy. vibes: immaculate.',
      'morning person एक myth है, prove me wrong.',
      'मेरी hoodie मेरा emotional support outfit है।',
      '3 घंटे की नींद और pure delusion पे चल रहा हूँ।',
      'rise and shine? नहीं, rise and whine.',
      'आज productive बनूँगा (plot के लिए)।',
      'आँखें open, standards close.',
      'pov: आँखों से पहले app खोल ली।',
      'अभी मुझे perceive मत करो mode.',
      'इतनी ज़ोर से उबासी ली कि नया जबड़ा unlock हो गया।',
      'सूरज उग गया और मेरी audacity भी।',
      'daily reminder: सुबह एक scam है।',
      'schedule बोले busy, soul बोले बिल्ली।',
      'toast जल गया और मेरी willpower भी।',
      'glow up एक और scroll के बाद शुरू।',
      'zero notifications. peaceful या ignored?',
      'यार सुबह इतनी जल्दी शुरू क्यों होती है।',
      'phone 100%, मैं 4%.'
    ],
    afternoon: [
      'lunch हो गया, अब मैं एक loading screen हूँ।',
      'मैं: locked in. मैं ही: 47 tabs open.',
      '3 pm slump chat में आ चुका है।',
      'productive? नहीं। पानी पिया? वो भी नहीं।',
      'मेरा attention span snack लेने गया है।',
      'nap quit नहीं है, buffering है।',
      'फिलहाल pretend कर रहा हूँ कि ये lunch break है।',
      'दोपहर बस सुबह का sequel है जो किसी ने माँगा नहीं।',
      'brain में एक ही tab: “snacks?”',
      'lunch किया, फिर भी main-character भूख।',
      'मेरी villain origin story: snacks खत्म।',
      'procrastinate नहीं, marinate कर रहा हूँ।',
      'दिन आधा हुआ, dignity पूरी गई।',
      '3 दिन पुराने texts का reply ऐसे जैसे कुछ हुआ ही नहीं।',
      'आज का plan: delulu is the solulu.',
      'दोपहर से mentally out of office.',
      '“sounds good!” पूरे confidence से type कर रहा हूँ।',
      'दोपहर को बोलो थोड़ा volume कम करे।',
      '2019 में कही एक बात पर overthinking.',
      'steps: 212. snacks: classified.',
      'calendar बोले meeting, body बोले sofa.',
      'मेरे brain cells ने union बनाया और lunch पे चले गए।',
      'chair comfy है, deadline नहीं।',
      'पानी लेने गया, cookie लेकर लौटा। growth.',
      'afternoon mood: wifi वाला gremlin.',
      'rizz level: email signature.',
      'best दे रहा हूँ, और मेरा best एक nap है।'
    ],
    evening: [
      'दिन: survive. dinner: अभी debate.',
      'golden hour आया और अचानक मैं photographer.',
      'आज रात का plan मुझे भी नहीं पता।',
      '40 tabs बंद कर रहा हूँ, बिल्ली वाला रखूँगा।',
      'एक काम करके मैं: and that’s on hustle.',
      'सूरज logout कर रहा है, same bro.',
      'मेरा evening skincare बस dim light में रहना है।',
      'dinner options: बनाओ, order करो, या vibes.',
      'errands कर लिए (fridge दो बार खोला)।',
      'group chat boss fight की तरह जाग गया।',
      'आज कुछ post नहीं किया, फिर भी perceived feel.',
      'low battery: phone 12%, मैं 3%.',
      'आज रात vibes aggressively cosy.',
      'evening walk? evening scroll बोलो।',
      'आज plot holes थे पर पहुँच गए।',
      'कल की problem कल की। iconic.',
      'किसी ने नहीं पूछा: 8 pm पर नया show शुरू।',
      'बर्तन मुझे rest करते देख सकते हैं।',
      'sunset ने कहा “slay”, मैंने कहा “ok chill”.',
      'brain: जल्दी सो। heart: एक और episode.',
      'आज साँस ली इसलिए खुद को treat.',
      'plan gym था। reality snacks है।',
      'शाम को ये main-character lighting किसने दी।',
      'leftovers गरम कर रहा हूँ gourmet chef की तरह।',
      'emotional damage: mild. snack stock: critical.',
      'evening update: अभी भी unbothered, थोड़ा hungry.',
      'logging off — mentally, physically, spiritually.'
    ],
    night: [
      'late हो गया, brain अब podcast mode में है।',
      '“एक और episode” बोलकर कोई जल्दी नहीं सोया।',
      'best ideas 1 am पर ही क्यों आते हैं, बिना invite.',
      'night mode on, decisions mode off.',
      '10 बजे bed का plan था। plan fiction था।',
      'छत और मैं deep conversation कर रहे हैं।',
      'midnight snack: crunchy, loud, regret zero.',
      'इतना scroll किया कि अंगूठे को nap चाहिए।',
      'वही comfort show 7वीं बार, no shame.',
      'sleep schedule? वो कौन है।',
      'brightness 1%, chaos 100%.',
      'nocturnal gremlin mode: on.',
      'कल वाला मैं संभाल लेगा। वो strong है।',
      'अभी pillow से negotiation चल रही है।',
      'रात जवान है और मैं sleep-deprived.',
      'वही meme फिर याद आया। अभी भी funny.',
      'goodnight texts भेज दिए, फिर भी जाग रहा हूँ।',
      'तारे out, brain भी out.',
      '3 am thoughts different hit कर रहे हैं (badly).',
      'आँखें बंद कर रहा हूँ… research के लिए।',
      'चाँद up, standards down.',
      'सबसे शांत घंटा, सबसे loud पेट।',
      'insomnia नहीं, late-night content curator.',
      'bedtime story: कुछ नहीं किया फिर भी थक गया।',
      'आज rest. कल और hard rest.',
      'last scroll fr fr (झूठ).',
      'अभी नींद, slay कल।'
    ]
  }
}

/** Line of the day for the current time slot: same all day, rotates daily, same index across languages. */
export function quoteOfTheDay(lang: Lang, d = new Date()): string {
  const slot = slotOf(d)
  const list = QUOTES[lang]?.[slot] ?? QUOTES.en[slot]
  return list[dayIndex(d) % list.length]
}

/** Exposed for tests / content audits. */
export const _content = { GREETINGS, QUOTES }
