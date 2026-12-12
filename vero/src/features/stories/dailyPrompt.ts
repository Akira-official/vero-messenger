/**
 * "Daily question" (beta idea "Daily motion"): one question a day, the same for everyone, answered
 * as a story — text, or a photo/video (memes welcome). The question travels inside the encrypted
 * story so friends see what you were answering. Picked by date, so no server is involved.
 */

export const MAX_STORY_PROMPT = 120;

const PROMPTS = [
  'What made you smile today?',
  'Show us the view from where you are right now.',
  'What are you listening to on repeat?',
  'Your comfort food, in one photo.',
  'What’s one small win from this week?',
  'Share a meme that describes your mood today.',
  'What’s on your desk right now?',
  'The best thing you ate today?',
  'One place you want to visit this year?',
  'What are you learning these days?',
  'Show your favourite corner at home.',
  'What’s your go-to song for a long drive?',
  'Something you’re grateful for today?',
  'Your current phone wallpaper — and why?',
  'What would your perfect Sunday look like?',
  'A photo of the sky where you are.',
  'What’s a skill you wish you had?',
  'Your favourite snack for late nights?',
  'What show or movie are you watching now?',
  'Share something that made you laugh this week.',
  'Tea or coffee — show your cup.',
  'What’s the last photo in your gallery (that you’re okay sharing)?',
  'Your go-to outfit this season?',
  'Best advice you got recently?',
  'What are you looking forward to this month?',
  'Your favourite street food?',
  'Something you made recently.',
  'One app you can’t live without (besides Vero)?',
  'A childhood favourite you still love?',
  'Your mood today as a meme.',
  'What’s outside your window right now?',
] as const;

/** Today's question (changes at midnight India time). */
export function todaysPrompt(now = new Date()): string {
  const istDay = Math.floor((now.getTime() + 5.5 * 3600_000) / 86_400_000);
  return PROMPTS[((istDay % PROMPTS.length) + PROMPTS.length) % PROMPTS.length];
}
