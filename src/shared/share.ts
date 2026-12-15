import type { District } from './districts.ts';
import { DISTRICT_INFO, stopName } from './districts.ts';
import type { NightResult } from './api.ts';

const SPARK_ON = '\u25cf';
const SPARK_OFF = '\u25cb';

export function sparksGlyph(sparks: 1 | 2 | 3): string {
  return SPARK_ON.repeat(sparks) + SPARK_OFF.repeat(3 - sparks);
}

function nightsWord(streak: number): string {
  return `${streak}-night streak`;
}

/**
 * The comment a player may post after a night. It shares a number and a place
 * name, never a mirror position, so the puzzle stays intact for everyone else,
 * and it ends with a question others can actually answer.
 */
export function shareText(input: {
  readonly night: number;
  readonly district: District;
  readonly result: NightResult;
  readonly streak: number;
}): string {
  const { night, district, result, streak } = input;
  const lines = [
    `Lumen Lane \u2014 Night ${night} \u00b7 ${DISTRICT_INFO[district].label}`,
    `Lit in ${result.taps} ${result.taps === 1 ? 'turn' : 'turns'} \u00b7 par ${result.par} \u00b7 ${sparksGlyph(result.sparks)}`,
  ];
  if (result.lastStop > 0)
    lines.push(`Last stop: ${stopName(district, result.lastStop)}`);
  if (streak > 1) lines.push(nightsWord(streak));
  lines.push(
    '',
    'How many turns did you need, and which stop was your last? Please keep mirror positions out of the comments.'
  );
  return lines.join('\n');
}

/** The pinned prompt under every night post, written by the app account. */
export function promptComment(input: {
  readonly night: number;
  readonly district: District;
  readonly townName: string;
}): string {
  const { night, district, townName } = input;
  return [
    `**Night ${night} in ${townName}: ${DISTRICT_INFO[district].label}.**`,
    '',
    'Turn the loose mirrors so the beam lights every lamp. The numbers on the lamps trace the route the light wants to take. Locked mirrors never move.',
    `Tonight's par is the fewest turns possible. Solved it? Share your result as a reply to this comment.`,
    '',
    'Please keep mirror positions out of the comments so everyone gets their own aha moment.',
  ].join('\n');
}
