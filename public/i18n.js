// Hebrew / English switch. The game is written in English; in Hebrew mode every text the
// page shows is translated on the fly (exact phrases + patterns) and the layout turns right-to-left.
const I18N = (() => {
  let lang = localStorage.getItem('fingler-lang') || 'en';

  const ROLE = { 'Loyalist': 'נאמן', 'Fascist': 'פשיסט', 'The Fingler': 'הפינגלר', 'Fingler': 'הפינגלר' };
  const POWERS = { 'Peek at the next 3 decrees': 'הצצה ב-3 הצווים הבאים', 'Investigate a player': 'חקירת שחקן',
    'Call a special election': 'בחירות מיוחדות', 'Eliminate a player': 'חיסול שחקן' };
  const TURN = {
    'Nominate a Deputy: tap a glowing seat': 'מנה סגן: הקש על מושב זוהר',
    'Vote on the new government': 'הצבע על הממשלה החדשה',
    'Discard one of 3 decrees': 'זרוק אחד מ-3 צווים',
    'Enact one of 2 decrees': 'העבר אחד מ-2 צווים',
    'The Deputy asks for a veto': 'הסגן מבקש וטו',
    'Peek at the next 3 decrees': 'הצץ ב-3 הצווים הבאים',
    'Investigate a player: tap a glowing seat': 'חקור שחקן: הקש על מושב זוהר',
    'Read your investigation': 'קרא את תוצאת החקירה',
    'Pick the next Mayor: tap a glowing seat': 'בחר את ראש העיר הבא: הקש על מושב זוהר',
    'Eliminate a player: tap a glowing seat': 'חסל שחקן: הקש על מושב זוהר',
  };
  const REASONS = { 'Five Loyal decrees were enacted.': 'הועברו חמישה צווי נאמנות.', 'Six Plot decrees were enacted.': 'הועברו שישה צווי מזימה.',
    'The Fingler was elected Deputy.': 'הפינגלר נבחר לסגן.', 'The Fingler was eliminated.': 'הפינגלר חוסל.' };

  const D = Object.assign({
    // Home page: roles and how to play
    '📖 How to play': '📖 איך משחקים', 'Roles': 'תפקידים', 'Loyalists': 'נאמנים', 'Fascists': 'פשיסטים', 'The majority': 'הרוב', "The Fingler's helpers": 'העוזרים של הפינגלר',
    'Secret leader of the Fascists': 'המנהיג הסודי של הפשיסטים',
    "Pass 5 Loyal decrees, or find and eliminate the Fingler. You don't know who anyone is.": 'העבירו 5 צווי נאמנות, או מצאו וחסלו את הפינגלר. אתם לא יודעים מי זה מי.',
    'Pass 6 Plot decrees, or get the Fingler elected Deputy after 3 Plot decrees. Lie, blame others and protect the Fingler.': 'העבירו 6 צווי מזימה, או גרמו לפינגלר להיבחר לסגן אחרי 3 צווי מזימה. שקרו, האשימו אחרים והגנו על הפינגלר.',
    'Look trustworthy and get elected Deputy once 3 Plot decrees are on the board. If you are eliminated, the Fascists lose.': 'תיראה אמין ותיבחר לסגן כשיש 3 צווי מזימה על הלוח. אם תחוסל, הפשיסטים מפסידים.',
    'Each round': 'בכל סיבוב', '🎩 Mayor': '🎩 ראש העיר', '🗳️ Vote': '🗳️ הצבעה', '📜 Decrees': '📜 צווים', '⚡ Powers': '⚡ כוחות',
    'The Mayor nominates a Deputy. The Mayor job moves to the next player every round.': 'ראש העיר ממנה סגן. תפקיד ראש העיר עובר לשחקן הבא בכל סיבוב.',
    'Everyone votes Ya! or Nein! on the pair. If the vote fails 3 times in a row, the top decree is enacted automatically.': 'כולם מצביעים בעד או נגד על הזוג. אם ההצבעה נכשלת 3 פעמים ברצף, הצו העליון עובר אוטומטית.',
    'The Mayor draws 3 decrees, discards 1 in secret and hands 2 to the Deputy. The Deputy enacts 1 of them.': 'ראש העיר שולף 3 צווים, זורק 1 בסוד ומעביר 2 לסגן. הסגן מעביר אחד מהם.',
    'Some Plot decrees give the Mayor a power: peek at the deck, investigate a player, pick the next Mayor, or eliminate a player.': 'חלק מצווי המזימה נותנים לראש העיר כוח: הצצה בחפיסה, חקירת שחקן, בחירת ראש העיר הבא או חיסול שחקן.',
    'Talk, accuse and bluff in voice chat. Nobody can prove what cards they really got.': "דברו, האשימו ובלפו בצ'אט הקולי. אף אחד לא יכול להוכיח אילו קלפים באמת קיבל.",
    // Home, lobby, header
    'Join the table': 'הצטרפות לשולחן', 'PH:Your name': 'השם שלך', 'PH:Room code': 'קוד חדר', 'Join room': 'הצטרף לחדר',
    'Create new room': 'צור חדר חדש', '5 to 12 players (the host can raise it). One person creates a room and shares the code or link.': '5 עד 12 שחקנים (המארח יכול להגדיל). אדם אחד יוצר חדר ומשתף את הקוד או הקישור.',
    'Room': 'חדר', 'TI:Settings': 'הגדרות', 'Max players': 'מספר שחקנים מרבי', 'Share this link:': 'שתף את הקישור:', 'Copy link': 'העתק קישור',
    'Host': 'מארח', 'offline': 'מנותק', 'Add a bot': 'הוסף בוט', 'Easy': 'קל', 'Normal': 'רגיל', 'Smart': 'חכם',
    '🤖 Easy': '🤖 קל', '🤖 Normal': '🤖 רגיל', '🤖 Smart': '🤖 חכם', '🤖 Add bot': '🤖 הוסף בוט', 'TI:Rename bot': 'שנה שם לבוט', 'TI:Remove bot': 'הסר בוט',
    'Start game': 'התחל משחק', 'Leave room': 'עזוב חדר', 'Waiting for the host to start…': 'מחכים שהמארח יתחיל…',
    'A game is in progress in this room.': 'משחק מתנהל בחדר הזה.', 'Game settings': 'הגדרות משחק', 'Only the host can change these.': 'רק המארח יכול לשנות את אלה.',
    'Turn timer': 'טיימר תור', 'Random move if someone takes too long. Slide to the left for off.': 'מהלך אקראי אם מישהו מתעכב. החלק שמאלה כדי לכבות.',
    'Chaos after failed votes': 'כאוס אחרי הצבעות כושלות', 'Top decree is enacted automatically.': 'הצו העליון עובר אוטומטית.',
    'Veto power': 'כוח וטו', 'Unlocks after 5 Plot decrees.': 'נפתח אחרי 5 צווי מזימה.', 'On': 'פועל', 'Off': 'כבוי',
    'Fascists know': 'הפשיסטים יודעים', 'Each other + Fingler': 'אחד את השני + הפינגלר', 'Only the Fingler': 'רק את הפינגלר', 'Nobody': 'אף אחד',
    'Who the Fascists see at the start.': 'את מי הפשיסטים רואים בהתחלה.', 'Fingler knows the Fascists': 'הפינגלר מכיר את הפשיסטים',
    'Small games': 'משחקים קטנים', 'Always': 'תמיד', 'Never': 'אף פעם', 'Small games = 5 or 6 players.': 'משחקים קטנים = 5 או 6 שחקנים.',
    'Votes': 'הצבעות', 'Show names': 'הצג שמות', 'Anonymous': 'אנונימי', 'Reveal role when eliminated': 'חשיפת תפקיד בחיסול', 'No': 'לא', 'Yes': 'כן',
    'Anthem when a Loyalist is eliminated': 'המנון כשנאמן מחוסל', 'Playing it tells everyone the player was a Loyalist.': 'ההמנון מגלה לכולם שהשחקן היה נאמן.',
    // Settings menu, looks
    '⚙️ Settings': '⚙️ הגדרות', '🎵 Music': '🎵 מוזיקה', '🔊 Sound effects': '🔊 אפקטים קוליים', '🔉 Game volume': '🔉 עוצמת המשחק',
    '🎨 Profile picture & looks': '🎨 תמונת פרופיל ומראה', '👤 Profile picture & looks': '👤 תמונת פרופיל ומראה', '🎚️ Player volumes': '🎚️ עוצמת שחקנים',
    '🔗 Copy room link': '🔗 העתק קישור לחדר', '🚪 Leave room': '🚪 עזוב חדר', 'If you leave mid-game, a bot takes over your seat.': 'אם תעזוב באמצע משחק, בוט יתפוס את מקומך.',
    'TI:Close': 'סגור', 'Profile & looks': 'פרופיל ומראה', 'Profile picture': 'תמונת פרופיל', 'Everyone in the room sees it.': 'כולם בחדר רואים אותה.',
    'Upload photo': 'העלה תמונה', 'Remove': 'הסר', 'Or pick one:': 'או בחר אחת:', '🎲 Random': '🎲 אקראי',
    'Background': 'רקע', 'Only changes your screen.': 'משנה רק את המסך שלך.', 'Highlight color': 'צבע הדגשה',
    'Buttons, glows and your-turn banner. Only your screen.': 'כפתורים, זוהר ובאנר התור. רק במסך שלך.', '🎨 Custom': '🎨 מותאם', 'TI:Pick any color': 'בחר כל צבע',
    'Table color': 'צבע שולחן', 'Dark': 'כהה', 'Midnight': 'חצות', 'Wine': 'יין', 'Forest': 'יער', 'Wood': 'עץ', 'Sunset': 'שקיעה', 'Ocean': 'אוקיינוס',
    'Parlor': 'טרקלין', 'Chess floor': 'רצפת שחמט', 'Starry night': 'ליל כוכבים', 'Bricks': 'לבנים', 'Sunburst': 'קרני שמש', 'Art deco': 'ארט דקו',
    'Blueprint': 'שרטוט', 'Fingers': 'אצבעות', 'Green': 'ירוק', 'Blue': 'כחול', 'Red': 'אדום', 'Purple': 'סגול', 'Black': 'שחור', 'Gold': 'זהב',
    'Mustard': 'חרדל', 'Mint': 'מנטה', 'Sky': 'שמיים', 'Rose': 'ורוד', 'Violet': 'סגלגל', 'Orange': 'כתום', 'Lime': 'ליים', 'Silver': 'כסף',
    'TI:Mustard': 'חרדל', 'TI:Mint': 'מנטה', 'TI:Sky': 'שמיים', 'TI:Rose': 'ורוד', 'TI:Violet': 'סגלגל', 'TI:Orange': 'כתום', 'TI:Lime': 'ליים', 'TI:Red': 'אדום', 'TI:Silver': 'כסף',
    // Voice, chat
    'Voice chat': "צ'אט קולי", '🎧 Join voice': '🎧 הצטרף לקול', '🎤 Mute': '🎤 השתק', '🔇 Unmute': '🔇 בטל השתקה', '🎚️ Volumes': '🎚️ עוצמות',
    'Leave voice': 'צא מהקול', 'TI:Reconnect voice': 'חבר מחדש את הקול', 'Right-click or long-press a player to set their volume': 'לחיצה ימנית או לחיצה ארוכה על שחקן לשינוי העוצמה שלו',
    'Only changes what you hear. 100% is normal, up to 250% for quiet players.': 'משנה רק את מה שאתה שומע. 100% רגיל, עד 250% לשחקנים שקטים.',
    'Nobody else is in voice yet.': 'אף אחד אחר עוד לא בקול.', 'Join voice to hear players.': 'הצטרף לקול כדי לשמוע שחקנים.', 'TI:Mute': 'השתק', 'TI:Mute / unmute': 'השתק / בטל השתקה',
    'Room chat': "צ'אט החדר", 'No messages yet.': 'אין הודעות עדיין.', 'PH:Say something…': 'כתוב משהו…', 'Send': 'שלח',
    // Game
    'Loyal decrees': 'צווי נאמנות', 'Plot decrees': 'צווי מזימה', 'Failed votes': 'הצבעות כושלות', 'History': 'היסטוריה',
    'TI:Peek': 'הצצה', 'TI:Investigate': 'חקירה', 'TI:Special election': 'בחירות מיוחדות', 'TI:Eliminate': 'חיסול',
    'Mayor': 'ראש העיר', 'Deputy': 'סגן', '🎩 Mayor': '🎩 ראש העיר', '📜 Deputy': '📜 סגן', 'Term-limited': 'מוגבל קדנציה',
    '🂠 Your secret role': '🂠 התפקיד הסודי שלך', 'Tap to reveal your role and your allies (keep your screen private)': 'הקש כדי לחשוף את התפקיד ובני הברית שלך (שמור על המסך פרטי)',
    'Tap to hide': 'הקש להסתרה', 'Team Loyalists': 'צוות הנאמנים', "Team Fascists (the Fingler's side)": 'צוות הפשיסטים (הצד של הפינגלר)',
    'Pass Loyal decrees and stop the Fingler.': 'העבירו צווי נאמנות ועצרו את הפינגלר.', "You don't know who is on your side.": 'אתה לא יודע מי בצד שלך.',
    'Loyalist': 'נאמן', 'Fascist': 'פשיסט', 'The Fingler': 'הפינגלר', 'Fingler': 'פינגלר',
    '🗳️ Vote on the new government': '🗳️ הצבעה על הממשלה החדשה', 'Ya!': 'Ya!', 'Nein!': 'Nein!', 'You voted': 'הצבעת',
    '. You can change it until everyone votes.': '. אפשר לשנות עד שכולם מצביעים.', 'voted': 'הצביעו',
    'Tap a decree to discard it': 'הקש על צו כדי לזרוק אותו', 'Tap a decree to enact it': 'הקש על צו כדי להעביר אותו',
    'LOYAL': 'נאמנות', 'PLOT': 'מזימה', 'Ask to veto both': 'בקש וטו על שניהם', 'Agree (discard both)': 'הסכם (זרוק את שניהם)', 'Refuse': 'סרב',
    'Next 3 decrees (top first)': '3 הצווים הבאים (העליון ראשון)', 'Done': 'סיום', 'Only you see this. Share it (or lie) as you like.': 'רק אתה רואה את זה. שתף (או שקר) כרצונך.',
    '💀 You were eliminated': '💀 חוסלת', "You can watch and listen, but don't reveal anything!": 'אפשר לצפות ולהקשיב, אבל אל תגלה כלום!',
    '🕊️ Loyalists win!': '🕊️ הנאמנים ניצחו!', '🗡️ Fascists win!': '🗡️ הפשיסטים ניצחו!', 'Loyalists win!': 'הנאמנים ניצחו!', 'Fascists win!': 'הפשיסטים ניצחו!',
    'Play again (same room)': 'שחק שוב (אותו חדר)', 'The host can start a new game.': 'המארח יכול להתחיל משחק חדש.',
    '☭ A Loyalist has fallen!': '☭ נאמן נפל!', 'Lior (you)': null,
    // History fragments (names are in separate bold parts)
    'is Mayor': 'ראש העיר', 'nominated': 'מינה את', 'as Deputy': 'לסגן', 'enacted a': 'העביר צו', 'decree': '', 'Loyal': 'נאמנות', 'Plot': 'מזימה',
    'investigated': 'חקר את', 'eliminated': 'חיסל את', 'called a special election and picked': 'קרא לבחירות מיוחדות ובחר ב',
    'is confirmed NOT the Fingler': 'מאושר שהוא לא הפינגלר', 'was a Loyalist': 'היה נאמן', 'was a Fascist': 'היה פשיסט',
    '(Deputy) asked to veto both decrees': '(סגן) ביקש וטו על שני הצווים', '(Mayor) agreed. Both decrees were thrown away': '(ראש העיר) הסכים. שני הצווים נזרקו',
    '(Mayor) refused the veto': '(ראש העיר) סירב לווטו', 'The decree pile was reshuffled.': 'ערימת הצווים עורבבה מחדש.',
    'Time ran out, so a random move was made': 'הזמן נגמר, אז בוצע מהלך אקראי',
    // Turn banner fragments
    '⏳ Everyone is voting on': '⏳ כולם מצביעים על', '(Mayor) and': '(ראש העיר) ו', '(Deputy)': '(סגן)',
    '(Mayor) is nominating a Deputy': '(ראש העיר) ממנה סגן', '(Mayor) is choosing decrees': '(ראש העיר) בוחר צווים',
    '(Deputy) is enacting a decree': '(סגן) מעביר צו', '(Mayor) is deciding on a veto': '(ראש העיר) מחליט על וטו',
    '(Mayor) is peeking at the next decrees': '(ראש העיר) מציץ בצווים הבאים', '(Mayor) is choosing who to investigate': '(ראש העיר) בוחר את מי לחקור',
    '(Mayor) is reading an investigation': '(ראש העיר) קורא תוצאת חקירה', '(Mayor) is calling a special election': '(ראש העיר) קורא לבחירות מיוחדות',
    '(Mayor) is choosing who to eliminate': '(ראש העיר) בוחר את מי לחסל',
    // Toasts and errors
    'Reconnecting… try again in a moment.': 'מתחבר מחדש… נסה שוב בעוד רגע.', "That move didn't go through. Reconnecting… try again in a moment.": 'המהלך לא עבר. מתחבר מחדש… נסה שוב בעוד רגע.',
    'Connection hiccup, sending your move again…': 'תקלה בחיבור, שולח שוב את המהלך שלך…', "That move didn't go through. Please try again.": 'המהלך לא עבר. נסה שוב.',
    'Link copied': 'הקישור הועתק', 'Room link copied': 'הקישור לחדר הועתק', 'Reconnecting voice…': 'מחבר מחדש את הקול…',
    'Microphone blocked. Allow mic access to use voice.': 'המיקרופון חסום. אפשר גישה למיקרופון כדי להשתמש בקול.',
    'Microphone stopped. Tap 🔄 to reconnect voice.': 'המיקרופון נעצר. הקש 🔄 כדי לחבר מחדש.',
    "🔄 Updating the game… you'll be right back in your room.": '🔄 המשחק מתעדכן… תחזור לחדר שלך מיד.',
    'Server updating, reconnecting…': 'השרת מתעדכן, מתחבר מחדש…', 'Connection lost, reconnecting…': 'החיבור אבד, מתחבר מחדש…',
    'That room no longer exists. The server may have restarted or updated, which closes all rooms. Create a new room to play.': 'החדר הזה כבר לא קיים. ייתכן שהשרת עודכן. צור חדר חדש כדי לשחק.',
    'Your last room no longer exists. The server may have restarted or updated, which closes all rooms. Create a new room to play.': 'החדר האחרון שלך כבר לא קיים. ייתכן שהשרת עודכן. צור חדר חדש כדי לשחק.',
    'Enter a name.': 'הכנס שם.', 'Game in progress.': 'משחק מתנהל.', 'No room with that code.': 'אין חדר עם הקוד הזה.', 'That name is taken in this room.': 'השם הזה תפוס בחדר.',
    'That game already started.': 'המשחק כבר התחיל.', 'That picture is too big.': 'התמונה גדולה מדי.', 'Only the host can start.': 'רק המארח יכול להתחיל.',
    'Only the host can change settings.': 'רק המארח יכול לשנות הגדרות.', 'Settings are locked during a game.': 'ההגדרות נעולות במהלך משחק.',
    'Only the host can add or remove bots.': 'רק המארח יכול להוסיף או להסיר בוטים.', 'Only the host can rename bots.': 'רק המארח יכול לשנות שמות לבוטים.',
    'Only the host can change the limit.': 'רק המארח יכול לשנות את המגבלה.', 'The room is full. Raise the max players first.': 'החדר מלא. הגדל קודם את מספר השחקנים המרבי.',
    'Bots can only change between games.': 'אפשר לשנות בוטים רק בין משחקים.', 'Bots can only be renamed between games.': 'אפשר לשנות שמות לבוטים רק בין משחקים.',
    'Not your move': 'זה לא התור שלך', 'Pick someone else': 'בחר מישהו אחר', 'That player cannot be Deputy': 'השחקן הזה לא יכול להיות סגן',
  }, REASONS);

  const R = [
    [/^Round (\d+)$/, 'סיבוב $1'],
    [/^Lobby \((\d+)\/(\d+)\)$/, 'לובי ($1/$2)'],
    [/^(\d+) players: (\d+) Loyalists, (\d+) Fascists? and the Fingler\.$/, (m, n, l, f) => `${n} שחקנים: ${l} נאמנים, ${f === '1' ? 'פשיסט אחד' : f + ' פשיסטים'} והפינגלר.`],
    [/^Need (\d+) more player\(s\)\.$/, 'צריך עוד $1 שחקנים.'],
    [/^(\d+):(\d\d) min$/, '$1:$2 דק׳'], [/^(\d+) sec$/, '$1 שנ׳'],
    [/^⏱ (\d+)s$/, '⏱ $1 שנ׳'],
    [/^(\d+) in voice$/, '$1 בקול'],
    [/^🎙️ Voice on · (\d+) others?$/, '🎙️ קול פעיל · $1 נוספים'],
    [/^🎯 Your turn: (.+)$/, (m, a) => '🎯 תורך: ' + (TURN[a] || a)],
    [/^Vote (passed|failed): (\d+) Ya, (\d+) Nein(?: \(failed votes: (\d+)\/(\d+)\))?$/, (m, r, y, n, f, c) =>
      `ההצבעה ${r === 'passed' ? 'עברה' : 'נכשלה'}: ${y} בעד, ${n} נגד${f ? ` (הצבעות כושלות: ${f}/${c})` : ''}`],
    [/^gets a power: (.+)$/, (m, p) => 'מקבל כוח: ' + (POWERS[p] || p)],
    [/^Chaos! (\d+) failed votes in a row, so the top decree was enacted:$/, 'כאוס! $1 הצבעות כושלות ברצף, אז הצו העליון הועבר:'],
    [/^The other two go to (.+)\.$/, 'השניים האחרים עוברים ל$1.'],
    [/^(.+) wants to veto$/, '$1 רוצה וטו'],
    [/^(.+) is on team 🕊️ Loyalists$/, '$1 בצוות 🕊️ הנאמנים'],
    [/^(.+) is on team 🗡️ Fascists \(Fingler's side\)$/, '$1 בצוות 🗡️ הפשיסטים (הצד של הפינגלר)'],
    [/^Your side: (.+)$/, (m, s) => 'הצד שלך: ' + s.replace(/\((Fascist|The Fingler)\)/g, (x, r) => `(${ROLE[r]})`)],
    [/^Room is full \((\d+) players\)\. The host can raise the limit\.$/, 'החדר מלא ($1 שחקנים). המארח יכול להגדיל את המגבלה.'],
    [/^Need at least (\d+) players\.$/, 'צריך לפחות $1 שחקנים.'],
    [/^(.+) left the game\. A bot took over their seat\.$/, '$1 עזב את המשחק. בוט תפס את מקומו.'],
    [/^Leave this game\? A bot will take over your seat\.$/, 'לעזוב את המשחק? בוט יתפוס את מקומך.'],
  ];
  // Confirm/prompt texts go through tr() directly
  D['Leave this room?'] = 'לעזוב את החדר?';

  function tr(s) {
    if (lang !== 'he' || s == null) return s;
    const t = String(s).trim();
    if (!t) return s;
    let out = D[t];
    if (out === null) return s;
    if (out === undefined) for (const [re, f] of R) { if (re.test(t)) { out = t.replace(re, f); break; } }
    if (out === undefined) return s;
    const str = String(s);
    return str.match(/^\s*/)[0] + out + str.match(/\s*$/)[0];
  }
  const SKIP = '.cmsg, .chatBubble, .sname, #roomInfo b, h1, script, style';
  function doNode(n) {
    if (n.nodeType === 3) {
      if (!n.nodeValue.trim() || n.nodeValue === n.__he || n.parentElement?.closest(SKIP)) return;
      n.__en = n.nodeValue; n.__he = tr(n.nodeValue);
      if (n.__he !== n.nodeValue) n.nodeValue = n.__he;
    } else if (n.nodeType === 1) {
      if (n.closest(SKIP)) return;
      for (const [a, k] of [['placeholder', 'PH:'], ['title', 'TI:']]) {
        const v = n.getAttribute(a); if (!v) continue;
        if (n['__' + a] === v) continue;
        const he = D[k + v]; if (he) { n['__en' + a] = v; n['__' + a] = he; n.setAttribute(a, he); }
      }
      const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let c; while ((c = w.nextNode())) { if (c.nodeType === 3) doNode(c); else if (c.hasAttribute('placeholder') || c.hasAttribute('title')) doAttrs(c); }
    }
  }
  function doAttrs(e) {
    if (e.closest(SKIP)) return;
    for (const [a, k] of [['placeholder', 'PH:'], ['title', 'TI:']]) {
      const v = e.getAttribute(a); if (!v || e['__' + a] === v) continue;
      const he = D[k + v]; if (he) { e['__' + a] = he; e.setAttribute(a, he); }
    }
  }
  const mo = new MutationObserver(list => {
    if (lang !== 'he') return;
    for (const m of list) {
      if (m.type === 'characterData') doNode(m.target);
      else m.addedNodes.forEach(doNode);
    }
  });
  function applyDir() {
    document.documentElement.lang = lang; document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
    const b = document.getElementById('langBtn'); if (b) { b.textContent = lang === 'he' ? 'EN' : 'עב'; b.title = lang === 'he' ? 'English' : 'עברית'; }
  }
  function set(l) {
    lang = l; localStorage.setItem('fingler-lang', l); applyDir();
    location.reload(); // simplest way to rebuild every text in the new language
  }
  function start() {
    applyDir();
    document.getElementById('langBtn').onclick = () => set(lang === 'he' ? 'en' : 'he');
    if (lang === 'he') doNode(document.body);
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  // Wrap the browser's confirm so its questions are translated too.
  const _confirm = window.confirm.bind(window);
  window.confirm = msg => _confirm(tr(msg));
  return { start, tr, get lang() { return lang; } };
})();
I18N.start();
