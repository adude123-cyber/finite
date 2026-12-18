// Things to do instead of scrolling. Small, concrete, doable right now.
// kind: move | make | read | people | outside | rest | learn
// when: any | day (07–19) | evening (17–23)
// where: home | out | either

export const KINDS = {
  move: 'Move', make: 'Make', read: 'Read', people: 'People', outside: 'Outside', rest: 'Rest', learn: 'Learn',
};

export const IDEAS = [
  { id: 'walk-block', text: 'Walk around the block without your phone', minutes: 10, kind: 'move', when: 'any', where: 'out' },
  { id: 'stretch', text: 'Stretch your neck, shoulders and back', minutes: 5, kind: 'move', when: 'any', where: 'either' },
  { id: 'pushups', text: 'Do as many push-ups as you can, then rest, then again', minutes: 5, kind: 'move', when: 'any', where: 'home' },
  { id: 'dance', text: 'Put on one song you love and actually dance to it', minutes: 4, kind: 'move', when: 'any', where: 'home' },
  { id: 'stairs', text: 'Take the stairs up and down a few times', minutes: 5, kind: 'move', when: 'day', where: 'either' },
  { id: 'run', text: 'Go for a short run, any pace', minutes: 20, kind: 'move', when: 'day', where: 'out' },
  { id: 'bike', text: 'Ride somewhere you’d usually drive', minutes: 30, kind: 'move', when: 'day', where: 'out' },
  { id: 'yoga', text: 'Follow a short yoga routine on the floor', minutes: 15, kind: 'move', when: 'any', where: 'home' },

  { id: 'sky', text: 'Go outside and look at the sky for two minutes', minutes: 2, kind: 'outside', when: 'any', where: 'out' },
  { id: 'park', text: 'Walk to the nearest park and sit on a bench', minutes: 30, kind: 'outside', when: 'day', where: 'out' },
  { id: 'sunset', text: 'Find a spot to watch the sunset', minutes: 20, kind: 'outside', when: 'evening', where: 'out' },
  { id: 'new-street', text: 'Walk down a street you’ve never been on', minutes: 20, kind: 'outside', when: 'day', where: 'out' },
  { id: 'plants', text: 'Water your plants, or go buy one', minutes: 10, kind: 'outside', when: 'day', where: 'either' },
  { id: 'stars', text: 'Step outside and find three stars', minutes: 5, kind: 'outside', when: 'evening', where: 'out' },
  { id: 'coffee-out', text: 'Get a coffee and drink it there, not on the go', minutes: 20, kind: 'outside', when: 'day', where: 'out' },

  { id: 'chapter', text: 'Read one chapter of a book', minutes: 20, kind: 'read', when: 'any', where: 'either' },
  { id: 'poem', text: 'Read a poem out loud', minutes: 3, kind: 'read', when: 'any', where: 'either' },
  { id: 'longread', text: 'Read one long article start to finish', minutes: 20, kind: 'read', when: 'any', where: 'either' },
  { id: 'library', text: 'Go to the library and borrow whatever catches your eye', minutes: 45, kind: 'read', when: 'day', where: 'out' },
  { id: 'reread', text: 'Re-read the first pages of a book you loved', minutes: 10, kind: 'read', when: 'evening', where: 'home' },

  { id: 'call', text: 'Call someone instead of texting them', minutes: 10, kind: 'people', when: 'any', where: 'either' },
  { id: 'text-miss', text: 'Text someone you miss, just to say so', minutes: 2, kind: 'people', when: 'any', where: 'either' },
  { id: 'letter', text: 'Write a short letter or postcard to a friend', minutes: 15, kind: 'people', when: 'any', where: 'home' },
  { id: 'make-plan', text: 'Make a plan with a friend for this week', minutes: 5, kind: 'people', when: 'any', where: 'either' },
  { id: 'family', text: 'Ask someone at home how their day really was', minutes: 10, kind: 'people', when: 'evening', where: 'home' },
  { id: 'neighbor', text: 'Say hello to a neighbor', minutes: 5, kind: 'people', when: 'day', where: 'out' },
  { id: 'cook-for', text: 'Cook something and share it with someone', minutes: 45, kind: 'people', when: 'evening', where: 'home' },

  { id: 'sketch', text: 'Draw the thing closest to you', minutes: 10, kind: 'make', when: 'any', where: 'either' },
  { id: 'journal', text: 'Write one page about today, by hand', minutes: 10, kind: 'make', when: 'evening', where: 'home' },
  { id: 'cook-new', text: 'Cook something you’ve never made', minutes: 45, kind: 'make', when: 'evening', where: 'home' },
  { id: 'fix', text: 'Fix one small broken thing', minutes: 15, kind: 'make', when: 'any', where: 'home' },
  { id: 'instrument', text: 'Play an instrument, badly is fine', minutes: 15, kind: 'make', when: 'any', where: 'home' },
  { id: 'photo-walk', text: 'Take one good photo on a walk, then post it to Finite', minutes: 20, kind: 'make', when: 'day', where: 'out' },
  { id: 'bake', text: 'Bake something simple', minutes: 40, kind: 'make', when: 'any', where: 'home' },
  { id: 'tidy', text: 'Clear one drawer or one shelf', minutes: 10, kind: 'make', when: 'any', where: 'home' },

  { id: 'words', text: 'Learn five words in a language you’d like to speak', minutes: 10, kind: 'learn', when: 'any', where: 'either' },
  { id: 'how-works', text: 'Look up how one everyday thing works, then explain it to someone', minutes: 15, kind: 'learn', when: 'any', where: 'either' },
  { id: 'map', text: 'Look at a map of somewhere you’ve never been', minutes: 10, kind: 'learn', when: 'any', where: 'either' },
  { id: 'museum', text: 'Visit a museum or gallery nearby', minutes: 60, kind: 'learn', when: 'day', where: 'out' },
  { id: 'chess', text: 'Play a game of chess or cards with someone', minutes: 20, kind: 'learn', when: 'any', where: 'either' },
  { id: 'puzzle', text: 'Do today’s crossword or one chess puzzle, then stop', minutes: 15, kind: 'learn', when: 'any', where: 'either' },

  { id: 'breathe', text: 'Breathe slowly: in for four, out for six, ten times', minutes: 2, kind: 'rest', when: 'any', where: 'either' },
  { id: 'nothing', text: 'Sit and do nothing for five minutes', minutes: 5, kind: 'rest', when: 'any', where: 'either' },
  { id: 'tea', text: 'Make tea and drink it without a screen', minutes: 10, kind: 'rest', when: 'any', where: 'home' },
  { id: 'nap', text: 'Lie down for twenty minutes', minutes: 20, kind: 'rest', when: 'day', where: 'home' },
  { id: 'bath', text: 'Take a long shower or a bath', minutes: 20, kind: 'rest', when: 'evening', where: 'home' },
  { id: 'early-bed', text: 'Go to bed early, phone in another room', minutes: 0, kind: 'rest', when: 'evening', where: 'home' },
  { id: 'meditate', text: 'Do one ten-minute guided meditation', minutes: 10, kind: 'rest', when: 'any', where: 'home' },
  { id: 'podcast-walk', text: 'Listen to one podcast episode on a walk', minutes: 30, kind: 'move', when: 'day', where: 'out' },
  { id: 'album', text: 'Listen to a whole album, start to finish', minutes: 40, kind: 'rest', when: 'any', where: 'either' },
];

export const BY_ID = Object.fromEntries(IDEAS.map((i) => [i.id, i]));

function fits(idea, hour) {
  if (idea.when === 'day') return hour >= 7 && hour < 19;
  if (idea.when === 'evening') return hour >= 17 && hour < 23;
  return true;
}

function hash(s) {
  let h = 2166136261;
  for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Three ideas for right now, stable for the same user, day, hour block and shuffle count,
 * from different kinds, skipping what you already did today.
 * `ctx` (from the Today card) bends them toward the actual day:
 *   rain or extreme heat/cold → nothing outdoors; something on the calendar soon → short ones;
 *   a clear sunset in the next hours → watch it; a free evening → make a plan.
 * Ideas with an `at` time keep a "{at}" placeholder for the reader's clock format.
 */
export function pick({ userId, day, hour, shuffle = 0, doneToday = [], count = 3, ctx = {} }) {
  const block = Math.floor(hour / 3);
  const stayIn = !!(ctx.rainAt || ctx.wetNow || ctx.tooCold || ctx.tooHot);
  const short = !!ctx.nextEvent;
  const pool = IDEAS.filter((i) => fits(i, hour) && !doneToday.includes(i.id)
    && !(stayIn && i.where === 'out')
    && !(short && (i.minutes > 10 || i.minutes === 0)));
  const ranked = pool
    .map((i) => ({ i, r: hash(`${userId}|${day}|${block}|${shuffle}|${i.id}`) }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.i);

  const lead = [];
  if (shuffle === 0 && ctx.sunset && !stayIn && !short && !doneToday.includes('sunset')) {
    lead.push({ ...BY_ID.sunset, text: 'Sunset is at {at}. Find a spot to watch it', at: ctx.sunset, why: 'Clear enough to see it' });
  }
  if (shuffle === 0 && ctx.freeEvening && !short && !doneToday.includes('make-plan')) {
    lead.push({ ...BY_ID['make-plan'], text: 'Your evening is free. Ask a friend to do something', why: 'Nothing on your calendar after 5' });
  }

  const out = [...lead];
  const kinds = new Set(out.map((i) => i.kind));
  for (const i of ranked) {
    if (out.length >= count) break;
    if (kinds.has(i.kind) || out.some((o) => o.id === i.id)) continue;
    kinds.add(i.kind); out.push(i);
  }
  for (const i of ranked) { if (out.length >= count) break; if (!out.some((o) => o.id === i.id)) out.push(i); }
  return out.slice(0, count);
}

/** One line explaining why the ideas lean the way they do, or null. "{at}" is filled in by the reader. */
export function contextNote(ctx = {}) {
  if (ctx.nextEvent) return { text: `${ctx.nextEvent.title} at {at}, so these are short.`, at: ctx.nextEvent.at };
  if (ctx.wetNow) return { text: 'It’s wet out, so these are indoors.' };
  if (ctx.rainAt) return { text: 'Rain likely around {at}, so these are indoors.', at: ctx.rainAt };
  if (ctx.tooCold) return { text: 'It’s bitterly cold, so these are indoors.' };
  if (ctx.tooHot) return { text: 'It’s very hot out, so these are indoors.' };
  return null;
}
